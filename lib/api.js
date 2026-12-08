// JSON API for the chat UI (EPIC-002). Mounted by server.js under /api/ for
// logged-in users only. Every conversation route checks ownership through
// lib/conversations.js: another user's conversation is a 404.
const fs = require('fs');
const path = require('path');
const conv = require('./conversations');
const agentCaps = require('./agent-capabilities');
const { createSecondBrain } = require('./second-brain');
const audit = require('./audit');
const { createRooms } = require('./rooms');
const { createConsoleSummary } = require('./console-summary');
const { createOffice } = require('./office');
const media = require('./media');
const { createAgentDetail } = require('./agent-detail');
const agentSop = require('./agent-sop');

const MAX_TEXT = 20000;
const MAX_ATTACHMENTS = 10;
const UPLOAD_NAME_RE = /^[A-Za-z0-9._-]+---[0-9a-f-]{36}\.[a-z0-9]{1,8}$/;

// Attachment previews (EPIC-011). Text-like files are always served as
// text/plain so nothing uploaded is ever rendered as a page; types not listed
// here are download-only.
const FILE_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  pdf: 'application/pdf',
  txt: 'text/plain', md: 'text/plain', csv: 'text/plain', tsv: 'text/plain', json: 'text/plain', yaml: 'text/plain',
  yml: 'text/plain', xml: 'text/plain', log: 'text/plain', ini: 'text/plain', conf: 'text/plain'
};
class FileResponse { constructor(file, name, download) { Object.assign(this, { file, name, download }); } }
// A browser navigation that ends elsewhere (Google sign-in and back, EPIC-022).
class Redirect { constructor(location) { this.location = location; } }

function sendFile(res, { file, name, download }) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const type = FILE_TYPES[ext];
  const asDownload = download || !type;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const headers = {
    'Content-Type': type ? (type.startsWith('text/') ? type + '; charset=utf-8' : type) : 'application/octet-stream',
    'Content-Disposition': `${asDownload ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=3600',
    // The browser's PDF viewer does not run inside a sandbox; everything else does.
    'Content-Security-Policy': ext === 'pdf' ? "default-src 'none'; object-src 'self'" : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"
  };
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendJson(res, 404, { error: 'file tidak ditemukan' });
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

// A small image kept in the database (EPIC-050 agent avatars). The URL carries
// a version, so the browser may keep it; the CSP keeps it inert.
class BytesResponse { constructor(type, data) { this.type = type; this.data = data; } }
function sendBytes(res, out) {
  res.writeHead(200, {
    'Content-Type': out.type, 'Content-Length': out.data.length, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=604800', 'Content-Security-Policy': "default-src 'none'; sandbox"
  });
  res.end(out.data);
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    let body = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      if (tooBig) return;
      body += chunk;
      if (body.length > limit) { tooBig = true; reject(Object.assign(new Error('body too large'), { status: 413 })); }
    });
    req.on('end', () => {
      if (tooBig) return;
      if (!body) return resolve({});
      try { resolve(JSON.parse(body)); } catch (e) { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });

function createApi({ db, gateway, agents, mediaDir, agentFiles, whatsapp, waArchive, events, tasks, hub, notifier, integrations, settings, reports, performance, automation, routines, google, voice, consoleAgents = null, folders = null,
  // EPIC-034 trial workspace: only `allow`ed routes exist, every conversation
  // is with one of the viewer's agents, and `trialAccounts` caps sending.
  workspace = 'team', allow = null, trialAccounts = null, localBridge = null, hermesData = null, googleConnect = null, appsConnect = null, selfImprove = null, notices = null }) {
  const trialWs = workspace === 'trial';
  const agentDetail = createAgentDetail({ db });
  // One in-flight turn per conversation: id -> AbortController.
  const inflight = new Map();
  // EPIC-048: the Digital Virtual Office, from the real agents and activity.
  const office = createOffice({ db, agents, consoleAgents, inflight, workspace });
  // EPIC-055: Second Brain. The agents this viewer may see, with their Hermes profile
  // (also the id of their Data Room folder).
  const brain = hermesData ? createSecondBrain({
    hermesData,
    agentsFor: (user) => [
      ...(trialWs ? [] : [{ key: 'main', name: agents[0].charAt(0).toUpperCase() + agents[0].slice(1), color: null, avatar: null, profile: agents[0] }]),
      ...(consoleAgents ? consoleAgents.list(user) : []).filter((a) => a.profile).map((a) => ({ key: a.id, name: a.name, color: a.color, avatar: a.avatar, profile: a.profile }))
    ],
    skillsOf: (profile) => agentCaps.skills(hermesData, profile) || [],
    filesOf: (profile, user) => (agentFiles ? agentFiles.list(profile, user) : []),
    fileOf: (profile, name, user) => (agentFiles ? agentFiles.find(profile, name, user) : null)
  }) : null;
  // EPIC-032: the Data Room folders every file check uses (agents + console agents + custom).
  const folderIds = (user) => (folders ? folders.ids(user) : agents);
  const isFolder = (id, user) => (folders ? folders.has(id, user) : agents.includes(id));
  // EPIC-031: the console's home page numbers and recent activity.
  const consoleSummary = createConsoleSummary({ db, agents, agentFiles, folders, workspace });

  // Attachments must be files /upload wrote into the media dir. The agent is
  // handed these paths, so nothing else on disk may be named here.
  function checkAttachments(list, user) {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list) || list.length > MAX_ATTACHMENTS) throw badRequest(`attachments must be a list of at most ${MAX_ATTACHMENTS}`);
    return list.map((a) => {
      const p = path.resolve(String(a && a.path || ''));
      if (!media.isAllowedPath(mediaDir, folderIds(user), p) || !fs.existsSync(p)) {
        throw badRequest('attachment is not an uploaded file');
      }
      return { name: String(a.name || path.basename(p)).slice(0, 200), size: Number(a.size) || 0, path: p };
    });
  }

  // Chat & Discussion (EPIC-012). Changes go out live through the hub.
  const rooms = createRooms({ db, checkAttachments, publish: hub ? hub.publish : () => {}, gateway, agents, notify: notifier ? notifier.enqueue : () => {}, onSummary: reports ? reports.addDiscussion : () => {} });

  // What the agent receives: who is asking, the attachment paths, the text.
  function wireText(user, text, attachments, folderLine, localLine, from, via = 'Telegram') {
    const lines = [from ? `[Dari: ${from} via ${via} — bot milik ${user.displayName} (@${user.username})]` : `[Dari: ${user.displayName} (@${user.username}) via Reddie]`];
    if (folderLine) lines.push(folderLine);
    if (localLine) lines.push(localLine);
    for (const a of attachments) lines.push(`[Lampiran: ${a.name} -> ${a.path}]`);
    return lines.join('\n') + (text ? '\n\n' + text : '');
  }

  // Runs one turn to completion and stores the outcome. It deliberately does
  // not stop when the browser disconnects: the reply lands in history and is
  // there on the next load. Only POST .../stop cancels it.
  // opts.from: who wrote it on an outside channel (Telegram), when not the
  // account owner; opts.allowLocal=false keeps the owner's PC out of the turn.
  // EPIC-064: live trace of a running turn, by conversation id (memory only).
  const progress = new Map();
  const TRACE_THINK_MAX = 4000, TRACE_TOOLS_MAX = 40;
  // Tool previews come from the agent: one line, no control characters, and
  // none of this app's keys (the per-turn keys travel in tool arguments) or
  // other long secrets.
  const traceText = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\b(?:ak|lk|ik|gk|cc|rdb|sk)_[A-Za-z0-9_-]{12,}/g, '…').replace(/[A-Za-z0-9_-]{40,}/g, '…').trim().slice(0, n);
  const traceTool = (v) => String(v == null ? '' : v).replace(/[^A-Za-z0-9_.:-]+/g, '').slice(0, 80);
  // EPIC-067: a command Hermes flagged waits this long for the owner's answer, then is refused.
  // EPIC-068: four minutes, so an owner told on their phone has time to come back.
  // Kept under Hermes' own five, or Hermes would refuse first.
  const APPROVAL_WAIT_MS = Number(process.env.CHAT_APPROVAL_WAIT_MS) || 240000;
  // EPIC-068: an answer nobody opened for this long is worth a notice.
  const UNREAD_NOTICE_MS = Number(process.env.CHAT_UNREAD_NOTICE_MS) || 120000;
  const notify = (userId, n) => { try { if (notices) notices.push(userId, n); } catch (e) { console.error('owner notices:', e.message); } };
  // Only who runs the agents may let a flagged command through: an admin, or a trial account for its own agents.
  const canAllowCommand = (user) => trialWs || user.role === 'admin';
  const progressView = (p) => ({ startedAt: p.startedAt, thinking: p.thinking, writing: p.writing, ...(p.approval ? { approval: { command: p.approval.command, at: p.approval.at, waitMs: APPROVAL_WAIT_MS } } : {}), tools: p.tools.map((t) => ({ tool: t.tool, label: t.label, at: t.at, ms: t.ms, status: t.status })) });

  async function runTurn(c, user, userMsg, opts = {}) {
    const ctrl = new AbortController();
    inflight.set(c.id, ctrl);
    // EPIC-064: what the agent is doing right now, for the person watching the
    // chat. Only for a turn the account owner started from the console; channel
    // turns (WhatsApp, Telegram, tasks) keep the plain request.
    const live = opts.from || opts.via ? null : { startedAt: Date.now(), thinking: '', writing: false, tools: [], approval: null, settle: null };
    if (live) progress.set(c.id, live);
    const onEvent = live && ((ev) => {
      if (ev.type === 'reasoning') live.thinking = (live.thinking + ev.text).slice(-TRACE_THINK_MAX);
      else if (ev.type === 'content') live.writing = true;
      else if (ev.type === 'tool') {
        const t = ev.id && live.tools.find((x) => x.id === ev.id);
        if (ev.status === 'running' && !t) { if (live.tools.length < TRACE_TOOLS_MAX) live.tools.push({ id: ev.id, tool: traceTool(ev.tool), label: traceText(ev.label, 160), at: Date.now(), ms: null, status: 'running' }); live.writing = false; }
        else if (t && ev.status === 'done') { t.status = 'done'; t.ms = Date.now() - t.at; }
      } else if (ev.type === 'approval' && live.tools.length < TRACE_TOOLS_MAX) {
        live.tools.push({ id: 'ap' + live.tools.length, tool: 'approval', label: traceText(ev.command, 160), at: Date.now(), ms: 0, status: 'denied' });
      }
    });
    // EPIC-067: the owner is asked. One request at a time; a second one, or one
    // Hermes does not offer "once" for, is refused as before.
    const onApproval = live && canAllowCommand(user) && ((req) => {
      const entry = [...live.tools].reverse().find((t) => t.tool === 'approval');
      if (live.approval || !req.runId || !req.choices.includes('once')) { gateway.answerApproval(req.agentId, req.runId, 'deny', req.requestId); return; }
      if (entry) entry.status = 'waiting';
      live.settle = async (choice, by) => {
        const a = live.approval;
        if (!a) return false;
        clearTimeout(a.timer); live.approval = null;
        if (entry) { entry.status = choice === 'once' ? 'approved' : 'denied'; entry.ms = Date.now() - entry.at; }
        const ok = await gateway.answerApproval(req.agentId, req.runId, choice, req.requestId);
        try { audit.record(db, { event: choice === 'once' ? 'agent_command_allowed' : 'agent_command_denied', username: by || user.username, detail: `${c.personaId || c.agentId} ${a.command}`.slice(0, 300) }); } catch (e) { /* audit only */ }
        return ok;
      };
      live.approval = { command: traceText(req.command, 400), at: Date.now(), timer: setTimeout(() => { if (live.settle) live.settle('deny', 'timeout'); }, APPROVAL_WAIT_MS) };
      if (live.approval.timer.unref) live.approval.timer.unref();
      live.approval.userId = user.id;
      // EPIC-071: an owner who switched it on sees the command and may answer from their linked phone.
      const byPhone = !!notices && notices.approveOutside(user.id);
      notify(user.id, { kind: 'approval', agent: c.personaId || 'main', conversationId: c.id,
        title: `${agentNameOf(user, c.personaId || 'main')} menunggu izinmu untuk menjalankan satu perintah`,
        body: byPhone
          ? `Perintah: ${traceText(req.command, 110)} — balas IZINKAN atau TOLAK. Tanpa jawaban dalam ${Math.round(APPROVAL_WAIT_MS / 60000)} menit, perintah ditolak.`
          : `Buka chat untuk mengizinkan atau menolak. Tanpa jawaban dalam ${Math.round(APPROVAL_WAIT_MS / 60000)} menit, perintah ditolak.` });
    });
    const traceOf = () => live && ({ seconds: Math.max(1, Math.round((Date.now() - live.startedAt) / 1000)), thinking: live.thinking, tools: live.tools.map((t) => ({ tool: t.tool, label: t.label, ms: t.ms, status: t.status === 'running' ? 'done' : t.status === 'waiting' ? 'denied' : t.status })) });
    // EPIC-021: what the agent makes goes into this person's folder of the agent.
    let turn = null;
    // EPIC-032: a console agent's files go to its own folder (its profile id).
    let fileFolder = c.agentId;
    if (c.personaId && consoleAgents) { try { fileFolder = consoleAgents.routeFor(c.personaId, user); } catch (e) { /* refused below */ } }
    try { turn = agentFiles ? agentFiles.startTurn(fileFolder, user) : null; } catch (e) { console.error('agent files:', e.message); }
    // EPIC-036: a key for this user's PC, valid for this turn only.
    let local = null;
    // EPIC-042: and only when this agent may use the PC connection.
    try { local = localBridge && opts.allowLocal !== false && connAllowed(c.personaId || 'main', 'local') ? localBridge.startTurn(user, turn, c.personaId || 'main', { write: !opts.from }) : null; } catch (e) { console.error('local bridge:', e.message); }
    // EPIC-043: the member's own Google account, same rules (owner only, agent switch on).
    let gk = null;
    try { gk = googleConnect && opts.allowLocal !== false && connAllowed(c.personaId || 'main', 'google') ? googleConnect.startTurn(user, c.id, turn, deniedActions(c.personaId || 'main')) : null; } catch (e) { console.error('google connect:', e.message); }
    // EPIC-044: API-token apps (Notion, ...) this member connected and this agent may use.
    let ak = null;
    try { ak = appsConnect && opts.allowLocal !== false ? appsConnect.startTurn(user, c.id, turn, appsConnect.apps.filter((a) => connAllowed(c.personaId || 'main', a)), deniedActions(c.personaId || 'main')) : null; } catch (e) { console.error('apps connect:', e.message); }
    // EPIC-060: the owner's own message lets the agent ask for what it lacks.
    let ik = null;
    try { ik = selfImprove && !opts.from ? selfImprove.startTurn({ user, workspace, conversationId: c.id, agent: c.personaId || 'main', agentName: agentNameOf(user, c.personaId || 'main'), via: opts.via || null, options: () => capOptions(user, c.personaId || 'main') }) : null; } catch (e) { console.error('self improve:', e.message); }
    try {
      // EPIC-030: a console agent is its own Hermes profile. Throws when it is
      // resting or gone; that becomes the error message of this turn.
      const target = c.personaId && consoleAgents ? consoleAgents.routeFor(c.personaId, user) : c.agentId;
      const reply = await gateway.ask({
        agentId: target, conversationId: c.id,
        text: wireText(user, userMsg.content, userMsg.attachments, turn && agentFiles.folderHint(turn), [local && local.line, gk && gk.line, ak && ak.line, ik && ik.line].filter(Boolean).join('\n'), opts.from, opts.via), signal: ctrl.signal,
        ...(onEvent ? { onEvent } : {}), ...(onApproval ? { onApproval } : {})
      });
      let out = { text: reply, attachments: [] };
      try { if (turn) out = agentFiles.finishTurn(turn, reply, c.id); } catch (e) { console.error('agent files:', e.message); }
      return conv.addMessage(db, c.id, { role: 'assistant', content: out.text, attachments: out.attachments, trace: traceOf() });
    } catch (err) {
      if (!err.stopped && !err.timedOut) console.error(`gateway error (${c.agentId}, ${c.id}):`, err.message);
      return conv.addMessage(db, c.id, { role: 'error', content: err.message || 'Gagal menghubungi gateway.' });
    } finally {
      inflight.delete(c.id);
      if (live && live.approval) { clearTimeout(live.approval.timer); live.approval = null; }
      progress.delete(c.id);
      if (local && localBridge) localBridge.endTurn(local.key);
      if (gk && googleConnect) googleConnect.endTurn(gk.key);
      if (ak && appsConnect) appsConnect.endTurn(ak.key);
      if (ik && selfImprove) selfImprove.endTurn(ik.key);
    }
  }

  // A stored file of an agent this user may see, from a route match (agent, name).
  function agentFileOf(user, m) {
    if (!isFolder(m[1], user)) return null;
    let name;
    try { name = decodeURIComponent(m[2]); } catch (e) { return null; }
    if (!UPLOAD_NAME_RE.test(name)) return null;
    return agentFiles.find(m[1], name, user);
  }

  // EPIC-040: per-agent capabilities (internet access), on the agent's Hermes profile.
  function capsView(user) {
    if (!hermesData) return { available: false, agents: [] };
    const canEdit = trialWs || user.role === 'admin';
    const out = [];
    if (!trialWs) out.push({ id: 'main', name: agents[0].charAt(0).toUpperCase() + agents[0].slice(1), profile: agents[0] });
    for (const a of consoleAgents ? consoleAgents.list(user) : []) if (a.profile) out.push({ id: a.id, name: a.name, profile: a.profile });
    return { available: true, agents: out.map((a) => ({ id: a.id, name: a.name, canEdit, ...(agentCaps.read(hermesData, a.profile) || { web: false }) })) };
  }

  // EPIC-042: the connections an agent may use, one switch each. `ready` ones
  // work today; the others keep the choice until they arrive.
  const CONNECTIONS = [
    { id: 'local', name: 'PC lokal', desc: 'Membaca file di PC pengguna lewat Local Connection', def: true, ready: !!localBridge, note: null },
    { id: 'google', name: 'Google', desc: 'Gmail, Drive, Calendar, Docs, Sheets', def: false, ready: !trialWs && !!googleConnect && googleConnect.enabled(), note: trialWs ? 'Belum untuk akun trial' : 'Disiapkan: menunggu OAuth Client Google' },
    { id: 'notion', name: 'Notion', desc: 'Halaman dan database Notion', def: false, ready: !trialWs && !!appsConnect, note: trialWs ? 'Belum untuk akun trial' : null, token: true },
    { id: 'microsoft', name: 'Microsoft 365', desc: 'Outlook, OneDrive, Excel, Teams', def: false, ready: false, note: 'Rencana' },
    { id: 'canva', name: 'Canva', desc: 'Membuat dan mencari desain', def: false, ready: false, note: 'Rencana' },
    { id: 'tasks', name: 'ClickUp / Asana / Trello', desc: 'Mengubah hasil chat jadi tugas', def: false, ready: false, note: 'Rencana' }
  ];
  const connRow = db.prepare('SELECT enabled FROM agent_connections WHERE workspace = ? AND agent = ? AND conn = ?');
  function connAllowed(agentKey, conn) {
    const c = CONNECTIONS.find((x) => x.id === conn);
    const r = connRow.get(workspace, agentKey, conn);
    return r ? !!r.enabled : !!(c && c.def);
  }
  function connView(agentKey) {
    return CONNECTIONS.map((c) => ({ id: c.id, name: c.name, desc: c.desc, ready: c.ready, note: c.note, token: !!c.token, enabled: connAllowed(agentKey, c.id) }));
  }

  // The Hermes profile of an agent this user may see ('main' = the team's main agent).
  function capsProfile(user, id) {
    if (!hermesData) return null;
    if (id === 'main') return trialWs ? null : agents[0];
    const a = (consoleAgents ? consoleAgents.list(user) : []).find((x) => x.id === id);
    return a && a.profile ? a.profile : null;
  }

  // EPIC-060: what an agent could do once switched on, for improve_capabilities.
  const PC_PERMS = { edit: ['Edit file', 'membuat dan mengubah file teks'], move: ['Pindah file', 'memindah dan mengganti nama file'],
    delete: ['Hapus file', 'memindahkan file ke Sampah Reddie'], browser: ['Kontrol browser', 'membuka dan mengendalikan browser'] };
  function agentNameOf(user, key) {
    if (key === 'main') return agents[0].charAt(0).toUpperCase() + agents[0].slice(1);
    const a = (consoleAgents ? consoleAgents.list(user) : []).find((x) => x.id === key);
    return a ? a.name : key;
  }
  function capOptions(user, agentKey) {
    const out = [];
    const profile = capsProfile(user, agentKey);
    if (profile) out.push({ id: 'web', name: 'Akses internet', desc: 'Mencari dan membaca halaman web', on: !!(agentCaps.read(hermesData, profile) || {}).web });
    for (const c of CONNECTIONS) if (c.ready) out.push({ id: 'conn:' + c.id, name: 'Koneksi ' + c.name, desc: c.desc, on: connAllowed(agentKey, c.id) });
    if (localBridge && connAllowed(agentKey, 'local')) {
      for (const d of localBridge.overview(user).devices) {
        if (Array.isArray(d.agents) && !d.agents.includes(agentKey)) continue;
        for (const [k, [name, desc]] of Object.entries(PC_PERMS)) out.push({ id: `pc:${d.id}:${k}`, name: `${name} di PC ${d.name}`, desc: `Agent ${desc} di PC ${d.name}`, on: !!(d.perms || {})[k] });
      }
    }
    if (profile) for (const k of agentCaps.skills(hermesData, profile) || []) if (!k.enabled && !k.needsTerminal) out.push({ id: 'skill:' + k.name, name: 'Skill ' + k.name, desc: k.description, on: false });
    return out;
  }
  // Who may approve: a PC permission only its owner; an idea for something new
  // the person it came from or an admin; the agent's own switches an admin
  // (in a trial workspace, the trial account itself), as in the console.
  const capKind = (option) => option.split(':')[0];
  function canApprove(user, r) {
    const admin = trialWs || user.role === 'admin';
    const k = capKind(r.option);
    if (k === 'pc') return user.id === r.userId;
    if (k === 'new') return user.id === r.userId || admin;
    return admin;
  }
  async function applyCap(user, r) {
    if (!canApprove(user, r)) throw Object.assign(new Error(capKind(r.option) === 'pc' ? 'hanya pemilik PC yang bisa menyetujui izin ini' : 'hanya admin yang bisa menyetujui permintaan ini'), { status: 403 });
    const [k, a, b] = r.option.split(':');
    if (k === 'new') return 'Dicatat sebagai usulan kemampuan baru.';
    if (k === 'pc') {
      if (!localBridge) throw badRequest('Local Connection tidak aktif di server ini');
      localBridge.setPerms(user, a, { [b]: true });
      return `${PC_PERMS[b][0]} dinyalakan.`;
    }
    if (k === 'conn') {
      const c = CONNECTIONS.find((x) => x.id === a);
      if (!c || !c.ready) throw badRequest('koneksi ini belum tersedia');
      db.prepare(`INSERT INTO agent_connections (workspace, agent, conn, enabled, updated_at) VALUES (?, ?, ?, 1, ?)
                  ON CONFLICT(workspace, agent, conn) DO UPDATE SET enabled = 1, updated_at = excluded.updated_at`).run(workspace, r.agent, a, Date.now());
      return `Koneksi ${c.name} dinyalakan.`;
    }
    const profile = capsProfile(user, r.agent);
    if (!profile) throw Object.assign(new Error('agent ini sudah tidak ada'), { status: 404 });
    if (k === 'web') { agentCaps.set(hermesData, profile, 'web', true); return 'Akses internet dinyalakan.'; }
    if (k === 'skill') { agentCaps.setSkill(hermesData, profile, a, true); return `Skill ${a} dinyalakan.`; }
    throw badRequest('permintaan tidak dikenal');
  }
  // EPIC-063 Kewenangan: outward actions an agent can take. Each is proposed and
  // then confirmed by the owner in chat ('ask', the default, EPIC-043/044); the
  // owner may also forbid one ('deny'), and then the agent cannot propose it.
  // There is no "without asking": a mail the agent read must never be able to
  // make it send one.
  const ACTION_RULES = [
    { id: 'google:email_send', conn: 'google', name: 'Mengirim email', desc: 'Gmail, dari akun Google yang terhubung' },
    { id: 'google:email_draft', conn: 'google', name: 'Menyimpan draf email', desc: 'Draf di Gmail, belum terkirim' },
    { id: 'google:event_create', conn: 'google', name: 'Membuat acara kalender', desc: 'Google Calendar, termasuk undangan ke peserta' },
    { id: 'notion:write', conn: 'notion', name: 'Menulis ke Notion', desc: 'Membuat halaman atau menambah isi halaman' }
  ];
  function actionModes(agentKey) {
    const rows = db.prepare('SELECT action, mode FROM agent_action_rules WHERE workspace = ? AND agent = ?').all(workspace, agentKey);
    return new Map(rows.map((r) => [r.action, r.mode]));
  }
  function deniedActions(agentKey) {
    try { return [...actionModes(agentKey)].filter(([, m]) => m === 'deny').map(([a]) => a); } catch (e) { console.error('action rules:', e.message); return ACTION_RULES.map((a) => a.id); }
  }
  // The whole picture for the page: what is fixed, what a switch elsewhere decides, and the rules above.
  function authorityView(user, key) {
    const profile = capsProfile(user, key);
    const modes = actionModes(key);
    const web = profile ? !!(agentCaps.read(hermesData, profile) || {}).web : false;
    const out = [
      { id: 'dataroom', name: 'Membaca dan membuat file di Data Room', desc: 'Folder agent ini', mode: 'allow', editable: false },
      { id: 'web', name: 'Mencari dan membaca halaman web', desc: 'Saklar Akses internet', mode: web ? 'allow' : 'deny', editable: false }
    ];
    for (const c of CONNECTIONS) {
      if (!c.ready || c.id === 'local') continue;
      const on = connAllowed(key, c.id);
      out.push({ id: 'read:' + c.id, name: `Membaca ${c.name}`, desc: 'Saklar koneksi di Skill & Koneksi', mode: on ? 'allow' : 'deny', editable: false });
      for (const a of ACTION_RULES) if (a.conn === c.id) out.push({ id: a.id, name: a.name, desc: a.desc, mode: on ? modes.get(a.id) || 'ask' : 'deny', editable: on, off: !on });
    }
    if (localBridge && connAllowed(key, 'local')) {
      for (const d of localBridge.overview(user).devices) {
        if (Array.isArray(d.agents) && !d.agents.includes(key)) continue;
        out.push({ id: `pc:${d.id}:read`, name: `Membaca file di PC ${d.name}`, desc: 'Folder yang kamu pilih di Local Connection', mode: 'allow', editable: false });
        for (const [k, [name]] of Object.entries(PC_PERMS)) out.push({ id: `pc:${d.id}:${k}`, name: `${name} di PC ${d.name}`, desc: 'Izin di Local Connection, hanya pemilik PC', mode: (d.perms || {})[k] ? 'allow' : 'deny', editable: false });
      }
    }
    return { canEdit: trialWs || user.role === 'admin', actions: out };
  }

  // EPIC-062: everything the Cara Kerja tab shows for one agent.
  function workView(user, key, profile) {
    const all = agentCaps.skills(hermesData, profile) || [];
    const on = new Map(all.map((k) => [k.name, k.enabled]));
    const a = key === 'main' ? null : (consoleAgents ? consoleAgents.list(user) : []).find((x) => x.id === key);
    const admin = trialWs || user.role === 'admin';
    let soul = null;
    try {
      const file = path.join(hermesData, 'profiles', profile, 'SOUL.md');
      soul = { text: fs.readFileSync(file, 'utf8').slice(0, 20000), updatedAt: fs.statSync(file).mtimeMs };
    } catch (e) { /* a profile without a SOUL */ }
    return {
      canEdit: admin,
      sops: agentSop.list(hermesData, profile).map((s) => ({ ...s, enabled: on.get(s.name) !== false })),
      learned: all.filter((k) => k.origin === 'agent').map((k) => ({ name: k.name, description: k.description, enabled: k.enabled })),
      rules: a ? a.rules || [] : [],
      rulesEditable: !!a && !!(consoleAgents.ownerManaged || user.role === 'admin'),
      soul
    };
  }
  const capReqView = (user, r) => ({ ...r, agentName: agentNameOf(user, r.agent), kind: capKind(r.option), canApprove: r.status === 'pending' && canApprove(user, r), mine: r.userId === user.id });

  const routes = [
    ['GET', /^\/api\/console-agents\/capabilities$/, (req, user) => { req.resume(); return capsView(user); }],
    ['PUT', /^\/api\/console-agents\/capabilities\/([\w-]+)$/, async (req, user, m) => {
      const body = await readJson(req, 1024);
      if (!hermesData) throw badRequest('pengaturan kemampuan tidak tersedia di server ini');
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa mengubah kemampuan agent' }];
      let profile = null;
      if (m[1] === 'main' && !trialWs) profile = agents[0];
      else { const a = (consoleAgents ? consoleAgents.list(user) : []).find((x) => x.id === m[1]); profile = a && a.profile; }
      if (!profile) return null;
      if (typeof body.web !== 'boolean') throw badRequest('web harus true atau false');
      agentCaps.set(hermesData, profile, 'web', body.web);
      return capsView(user);
    }],
    // EPIC-042: the connections an agent may use.
    ['GET', /^\/api\/console-agents\/capabilities\/([\w-]+)\/connections$/, (req, user, m) => {
      req.resume();
      if (!capsProfile(user, m[1]) && !(m[1] === 'main' && !trialWs)) return null;
      return { connections: connView(m[1]), canEdit: trialWs || user.role === 'admin' };
    }],
    ['PUT', /^\/api\/console-agents\/capabilities\/([\w-]+)\/connections$/, async (req, user, m) => {
      const body = await readJson(req, 1024);
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa mengubah koneksi agent' }];
      if (!capsProfile(user, m[1]) && !(m[1] === 'main' && !trialWs)) return null;
      if (!CONNECTIONS.some((c) => c.id === body.conn) || typeof body.enabled !== 'boolean') throw badRequest('conn dan enabled wajib');
      db.prepare(`INSERT INTO agent_connections (workspace, agent, conn, enabled, updated_at) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(workspace, agent, conn) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`)
        .run(workspace, m[1], body.conn, body.enabled ? 1 : 0, Date.now());
      return { connections: connView(m[1]), canEdit: true };
    }],
    // EPIC-041: the agent's Hermes skills, switched one by one.
    ['GET', /^\/api\/console-agents\/capabilities\/([\w-]+)\/skills$/, (req, user, m) => {
      req.resume();
      const profile = capsProfile(user, m[1]);
      if (!profile) return null;
      return { skills: agentCaps.skills(hermesData, profile) || [], canEdit: trialWs || user.role === 'admin', web: (agentCaps.read(hermesData, profile) || {}).web || false };
    }],
    ['PUT', /^\/api\/console-agents\/capabilities\/([\w-]+)\/skills$/, async (req, user, m) => {
      const body = await readJson(req, 1024);
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa mengubah skill agent' }];
      const profile = capsProfile(user, m[1]);
      if (!profile) return null;
      if (typeof body.name !== 'string' || typeof body.enabled !== 'boolean') throw badRequest('name dan enabled wajib');
      try { return { skills: agentCaps.setSkill(hermesData, profile, body.name, body.enabled), canEdit: true }; }
      catch (e) { if (e.status) return [e.status, { error: e.message }]; throw e; }
    }],
    // EPIC-060: what agents asked for, approved or turned down here.
    ['GET', /^\/api\/capability-requests$/, (req, user) => {
      req.resume();
      if (!selfImprove) return { available: false, requests: [] };
      const all = !trialWs && user.role === 'admin';
      return { available: true, all, requests: selfImprove.list({ workspace, user, all }).map((r) => capReqView(user, r)) };
    }],
    ['POST', /^\/api\/capability-requests\/(cr_[a-f0-9]{12})\/(approve|reject)$/, async (req, user, m) => {
      req.resume();
      if (!selfImprove) return null;
      const r = selfImprove.get(workspace, m[1]);
      if (!r || (r.userId !== user.id && (trialWs || user.role !== 'admin'))) return null;
      try {
        const out = await selfImprove.decide({ workspace, id: r.id, user, approve: m[2] === 'approve', apply: (x) => applyCap(user, x) });
        return { request: capReqView(user, out) };
      } catch (e) { if (e.status) return [e.status, { error: e.message }]; throw e; }
    }],
    // EPIC-061: the page of one agent ('main' = the team's main agent): overview,
    // performance and activity, counted from what the app already records.
    ['GET', /^\/api\/console-agents\/detail\/(main|p_[0-9a-f]{8})$/, (req, user, m, url) => {
      req.resume();
      const key = m[1];
      let agent;
      if (key === 'main') {
        if (trialWs) return null;
        agent = { id: 'main', key, personaId: null, baseAgentId: agents[0], name: agentNameOf(user, 'main'), role: 'Agent utama tim', persona: '', style: null,
          avatar: null, color: null, enabled: true, supervisor: '', department: '', folder: agents[0], editable: false,
          answers: consoleAgents ? consoleAgents.baseAnswers(agents[0]) : 0 };
      } else {
        const a = (consoleAgents ? consoleAgents.list(user) : []).find((x) => x.id === key);
        if (!a) return null;
        agent = { ...a, key, personaId: a.id, folder: a.profile, editable: !!(consoleAgents.ownerManaged || user.role === 'admin') };
      }
      const files = agent.folder && agentFiles && isFolder(agent.folder, user) ? agentFiles.list(agent.folder, user) : [];
      const options = capOptions(user, key);
      const requests = selfImprove ? selfImprove.list({ workspace, user }).filter((r) => r.agent === key).map((r) => capReqView(user, r)) : [];
      try {
        const d = agentDetail.detail({ user, agent, files, options, requests, schedulesAvailable: trialWs, days: url.searchParams.get('days') || 7 });
        // The team's main agent runs routines (EPIC-023), not agent_schedules: count those.
        if (key === 'main' && routines) {
          try { d.stats.schedules = ((routines.list().agents || []).find((x) => x.id === agents[0]) || { routines: [] }).routines.filter((r) => r.enabled).length; } catch (e) { /* keeps 0 */ }
        }
        const { profile, baseAgentId, personaId, ...pub } = agent;
        return { agent: pub, options, requests, ...d };
      } catch (e) { if (e.status) return [e.status, { error: e.message }]; throw e; }
    }],
    // EPIC-062 Cara Kerja: the owner's procedures (each a Hermes skill of this
    // agent), what the agent taught itself, the working rules and the SOUL.
    ['GET', /^\/api\/console-agents\/work\/(main|p_[0-9a-f]{8})$/, (req, user, m) => {
      req.resume();
      const profile = capsProfile(user, m[1]);
      if (!profile) return null;
      return workView(user, m[1], profile);
    }],
    ['POST', /^\/api\/console-agents\/work\/(main|p_[0-9a-f]{8})\/sops$/, async (req, user, m) => {
      const body = await readJson(req, 32 * 1024);
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa menulis SOP agent' }];
      const profile = capsProfile(user, m[1]);
      if (!profile) return null;
      try {
        const sop = agentSop.save(hermesData, profile, body, { by: user.username });
        audit.record(db, { event: 'agent_sop_saved', username: user.username, detail: `${m[1]} ${sop.name}` });
        return [201, { sop, ...workView(user, m[1], profile) }];
      } catch (e) { if (e.status) return [e.status, { error: e.message }]; throw e; }
    }],
    ['PUT', /^\/api\/console-agents\/work\/(main|p_[0-9a-f]{8})\/sops\/(sop-[a-z0-9][a-z0-9-]{0,47})$/, async (req, user, m) => {
      const body = await readJson(req, 32 * 1024);
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa mengubah SOP agent' }];
      const profile = capsProfile(user, m[1]);
      if (!profile) return null;
      try {
        const sop = agentSop.save(hermesData, profile, body, { name: m[2], by: user.username });
        audit.record(db, { event: 'agent_sop_saved', username: user.username, detail: `${m[1]} ${sop.name}` });
        return { sop, ...workView(user, m[1], profile) };
      } catch (e) { if (e.status) return [e.status, { error: e.message }]; throw e; }
    }],
    ['DELETE', /^\/api\/console-agents\/work\/(main|p_[0-9a-f]{8})\/sops\/(sop-[a-z0-9][a-z0-9-]{0,47})$/, (req, user, m) => {
      req.resume();
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa menghapus SOP agent' }];
      const profile = capsProfile(user, m[1]);
      if (!profile) return null;
      try {
        agentSop.remove(hermesData, profile, m[2]);
        audit.record(db, { event: 'agent_sop_removed', username: user.username, detail: `${m[1]} ${m[2]}` });
        return workView(user, m[1], profile);
      } catch (e) { if (e.status) return [e.status, { error: e.message }]; throw e; }
    }],
    // EPIC-063: what this agent may do, and the outward actions it may propose.
    ['GET', /^\/api\/console-agents\/authority\/(main|p_[0-9a-f]{8})$/, (req, user, m) => {
      req.resume();
      if (m[1] === 'main' ? trialWs : !(consoleAgents ? consoleAgents.list(user) : []).some((x) => x.id === m[1])) return null;
      return authorityView(user, m[1]);
    }],
    ['PUT', /^\/api\/console-agents\/authority\/(main|p_[0-9a-f]{8})$/, async (req, user, m) => {
      const body = await readJson(req, 1024);
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa mengubah kewenangan agent' }];
      if (m[1] === 'main' ? trialWs : !(consoleAgents ? consoleAgents.list(user) : []).some((x) => x.id === m[1])) return null;
      if (!ACTION_RULES.some((a) => a.id === body.action)) throw badRequest('aksi tidak dikenal');
      if (body.mode !== 'ask' && body.mode !== 'deny') throw badRequest('kewenangan harus "ask" (perlu persetujuan) atau "deny" (tidak diizinkan)');
      db.prepare(`INSERT INTO agent_action_rules (workspace, agent, action, mode, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
                  ON CONFLICT(workspace, agent, action) DO UPDATE SET mode = excluded.mode, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
        .run(workspace, m[1], body.action, body.mode, user.username, Date.now());
      audit.record(db, { event: 'agent_action_rule_changed', username: user.username, detail: `${m[1]} ${body.action} ${body.mode}` });
      return authorityView(user, m[1]);
    }],
    // EPIC-060: take away a skill the agent wrote itself.
    ['DELETE', /^\/api\/console-agents\/capabilities\/([\w-]+)\/skills\/([a-z0-9][a-z0-9_.-]{0,63})$/, (req, user, m) => {
      req.resume();
      if (!trialWs && user.role !== 'admin') return [403, { error: 'hanya admin yang bisa menghapus skill agent' }];
      const profile = capsProfile(user, m[1]);
      if (!profile) return null;
      try { return { skills: agentCaps.removeSkill(hermesData, profile, m[2]), canEdit: true }; }
      catch (e) { if (e.status) return [e.status, { error: e.message }]; throw e; }
    }],
    ['GET', /^\/api\/agents$/, () => ({ agents })],

    ['GET', /^\/api\/conversations$/, (req, user, m, url) => {
      const agentId = url.searchParams.get('agent') || undefined;
      // ?persona=none: conversations without a console agent; ?persona=<id>: that agent's.
      const p = url.searchParams.get('persona');
      const persona = p === null ? undefined : p === 'none' ? null : p;
      const conversations = conv.list(db, user.id, { agentId, includeArchived: url.searchParams.get('archived') === '1', persona });
      return { conversations: conversations.map((c) => ({ ...c, pending: inflight.has(c.id) })) };
    }],

    ['POST', /^\/api\/conversations$/, async (req, user) => {
      const body = await readJson(req, 4 * 1024);
      if (!agents.includes(body.agentId)) throw badRequest('unknown agent');
      // EPIC-034: a trial account talks to its own agents only, never to the shared base profile.
      if (trialWs && (body.personaId === undefined || body.personaId === null)) throw badRequest('pilih agent dulu');
      // EPIC-030: a conversation with a console agent (a persona on this profile).
      let personaId = null;
      if (body.personaId !== undefined && body.personaId !== null) {
        if (!consoleAgents) throw badRequest('unknown persona');
        personaId = consoleAgents.requireActive(String(body.personaId), user);
      }
      return [201, { conversation: conv.create(db, user.id, body.agentId, Date.now(), personaId) }];
    }],

    ['GET', /^\/api\/conversations\/([\w-]+)$/, (req, user, m) => {
      const c = conv.get(db, user.id, m[1]);
      return c ? { conversation: { ...c, pending: inflight.has(c.id) } } : null;
    }],

    ['PATCH', /^\/api\/conversations\/([\w-]+)$/, async (req, user, m) => {
      const body = await readJson(req, 4 * 1024);
      const patch = {};
      if (body.title !== undefined) patch.title = String(body.title);
      if (body.archived !== undefined) patch.archived = !!body.archived;
      const c = conv.update(db, user.id, m[1], patch);
      return c ? { conversation: c } : null;
    }],

    // EPIC-011: delete a session (and its messages). Not while the agent answers.
    ['DELETE', /^\/api\/conversations\/([\w-]+)$/, (req, user, m) => {
      req.resume();
      if (!conv.get(db, user.id, m[1])) return null;
      if (inflight.has(m[1])) return [409, { error: 'agent masih menjawab di sesi ini' }];
      conv.remove(db, user.id, m[1]);
      return { ok: true };
    }],

    // EPIC-011: an attachment of one of the user's own messages, for preview
    // (inline) or ?download=1. Anything else is a 404.
    ['GET', /^\/api\/files\/([^/]+)$/, (req, user, m, url) => {
      let name;
      try { name = decodeURIComponent(m[1]); } catch (e) { return null; }
      if (!UPLOAD_NAME_RE.test(name)) return null;
      const a = conv.findAttachment(db, user.id, name) || rooms.findAttachment(user, name);
      const file = a && path.resolve(a.path);
      if (!file || !media.isAllowedPath(mediaDir, folderIds(user), file)) return null;
      return new FileResponse(file, String(a.name || name), url.searchParams.get('download') === '1');
    }],

    // EPIC-004/021: the files one agent holds — one folder per person inside:
    // their chat attachments, their uploads, and what the agent made for them.
    // Anyone signed in sees the team's files; a private one only its owner.
    ['GET', /^\/api\/agents\/([\w-]+)\/files$/, (req, user, m) => {
      if (!isFolder(m[1], user)) return null;
      return { agentId: m[1], me: media.userSeg(user), files: agentFiles.list(m[1], user) };
    }],

    // One of those files. Found by its stored name inside that agent's folder
    // only, so a name alone can never reach anything else on disk.
    ['GET', /^\/api\/agents\/([\w-]+)\/files\/([^/]+)$/, (req, user, m, url) => {
      const f = agentFileOf(user, m);
      return f && new FileResponse(f.path, f.originalName, url.searchParams.get('download') === '1');
    }],

    // Delete: the owner or an admin. Gone from disk; chat messages that carried
    // it keep their text, the attachment just no longer opens.
    ['DELETE', /^\/api\/agents\/([\w-]+)\/files\/([^/]+)$/, (req, user, m) => {
      req.resume();
      const f = agentFileOf(user, m);
      if (!f) return null;
      agentFiles.remove(m[1], f.name, user);
      audit.record(db, { event: 'file_deleted', username: user.username, detail: `${m[1]}/${f.folder ? f.folder + '/' : ''}${f.originalName}` });
      return { ok: true };
    }],

    // Private or shared with the team: only the owner switches it.
    ['PATCH', /^\/api\/agents\/([\w-]+)\/files\/([^/]+)$/, async (req, user, m) => {
      const body = await readJson(req, 1024);
      if (typeof body.private !== 'boolean') throw badRequest('private must be true or false');
      const f = agentFileOf(user, m);
      if (!f) return null;
      const r = agentFiles.setPrivate(m[1], f.name, user, body.private);
      return { name: r.name, private: r.private };
    }],

    // EPIC-067: the owner opened the conversation.
    ['POST', /^\/api\/conversations\/([\w-]+)\/read$/, (req, user, m) => {
      req.resume();
      if (!conv.markRead(db, user.id, m[1])) return null;
      if (notices) notices.readConversation(user.id, m[1]);
      return { ok: true };
    }],

    // EPIC-068: thumbs up/down on one answer; 0 takes it back.
    ['POST', /^\/api\/conversations\/([\w-]+)\/messages\/(\d{1,12})\/rating$/, async (req, user, m) => {
      const body = await readJson(req, 1024);
      if (![1, -1, 0].includes(body.rating)) return [400, { error: 'rating harus 1, -1, atau 0' }];
      if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') return [400, { error: 'catatan harus berupa teks' }];
      const note = String(body.note || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (note.length > 300) return [400, { error: 'catatan maksimal 300 karakter' }];
      const message = conv.rate(db, user.id, m[1], m[2], body.rating, Date.now(), note);
      return message ? { message } : null;
    }],

    // EPIC-067: the owner's answer to a command the agent needs allowed. "once"
    // lets that one command run; there is no wider choice.
    ['POST', /^\/api\/conversations\/([\w-]+)\/approval$/, async (req, user, m) => {
      const body = await readJson(req, 1024);
      if (!conv.get(db, user.id, m[1])) return null;
      if (body.choice !== 'once' && body.choice !== 'deny') return [400, { error: 'pilihan harus once atau deny' }];
      if (!canAllowCommand(user)) return [403, { error: 'hanya admin yang bisa mengizinkan perintah' }];
      const p = progress.get(m[1]);
      if (!p || !p.approval || !p.settle) return [409, { error: 'tidak ada perintah yang menunggu izin' }];
      const ok = await p.settle(body.choice, user.username);
      return ok ? { ok: true } : [502, { error: 'Hermes tidak menerima jawaban izin' }];
    }],

    ['GET', /^\/api\/conversations\/([\w-]+)\/messages$/, (req, user, m) => {
      const list = conv.messages(db, user.id, m[1]);
      return list ? { messages: list, pending: inflight.has(m[1]), ...(progress.has(m[1]) ? { progress: progressView(progress.get(m[1])) } : {}) } : null;
    }],

    ['POST', /^\/api\/conversations\/([\w-]+)\/messages$/, async (req, user, m) => {
      const c = conv.get(db, user.id, m[1]);
      if (!c) { req.resume(); return null; }
      const body = await readJson(req, 64 * 1024);
      const text = String(body.text || '').trim();
      if (text.length > MAX_TEXT) throw badRequest(`message longer than ${MAX_TEXT} characters`);
      const attachments = checkAttachments(body.attachments, user);
      if (!text && !attachments.length) throw badRequest('empty message');
      if (inflight.has(c.id)) return [409, { error: 'busy' }];
      // EPIC-030: refuse before storing anything when the console agent is resting or gone.
      if (c.personaId && consoleAgents) consoleAgents.routeFor(c.personaId, user);
      if (trialAccounts) trialAccounts.checkSend(user);
      // Writing in an archived session brings it back (EPIC-011).
      if (c.archived) conv.update(db, user.id, c.id, { archived: false });
      const message = conv.addMessage(db, c.id, { role: 'user', content: text, attachments });
      const reply = await runTurn(c, user, message);
      // EPIC-068: the owner left before the answer came and has not opened it since.
      if (notices && reply && reply.role === 'assistant') {
        notices.later(UNREAD_NOTICE_MS, user.id, { kind: 'answer', agent: c.personaId || 'main', conversationId: c.id,
          title: `${agentNameOf(user, c.personaId || 'main')} sudah menjawab`, body: 'Jawabannya menunggu di chat.' },
        () => { const cur = conv.get(db, user.id, c.id); return !!cur && cur.unread && !inflight.has(c.id); });
      }
      return { message, reply };
    }],

    // Re-asks the last user message after a failed turn, without storing it twice.
    ['POST', /^\/api\/conversations\/([\w-]+)\/retry$/, async (req, user, m) => {
      req.resume();
      const c = conv.get(db, user.id, m[1]);
      if (!c) return null;
      if (inflight.has(c.id)) return [409, { error: 'busy' }];
      // EPIC-030: refuse before storing anything when the console agent is resting or gone.
      if (c.personaId && consoleAgents) consoleAgents.routeFor(c.personaId, user);
      if (trialAccounts) trialAccounts.checkSend(user);
      const last = conv.lastMessage(db, c.id);
      const question = conv.lastUserMessage(db, c.id);
      if (!last || last.role !== 'error' || !question) throw badRequest('nothing to retry');
      return { reply: await runTurn(c, user, question) };
    }],

    ['POST', /^\/api\/conversations\/([\w-]+)\/stop$/, (req, user, m) => {
      req.resume();
      if (!conv.get(db, user.id, m[1])) return null;
      const ctrl = inflight.get(m[1]);
      if (ctrl) ctrl.abort();
      return { stopped: !!ctrl };
    }],

    ['POST', /^\/api\/import$/, async (req, user) => {
      const body = await readJson(req, 8 * 1024 * 1024);
      return conv.importBrowserHistory(db, user.id, body.history, agents);
    }],

    // WhatsApp number of the Hermes gateway (EPIC-008 T-042). Any logged-in
    // user may connect or change it (decided by the owner on 2026-10-18);
    // every step is written to the audit log by lib/whatsapp.js.
    ['GET', /^\/api\/wa\/status$/, () => whatsapp.status()],

    ['POST', /^\/api\/wa\/pair$/, (req, user) => {
      req.resume();
      return [202, { pairing: whatsapp.start(user.username) }];
    }],

    ['DELETE', /^\/api\/wa\/pair$/, (req, user) => {
      req.resume();
      return { pairing: whatsapp.cancel(user.username) };
    }],

    // WhatsApp groups (EPIC-008 T-043/T-045), read from Hermes' group archive.
    // Every logged-in user may read every group (owner's decision, 2026-10-18).
    ['GET', /^\/api\/wa\/groups$/, async () => ({ groups: await waArchive.groups() })],

    ['GET', /^\/api\/wa\/groups\/([^/]+)\/messages$/, (req, user, m, url) =>
      waArchive.messages(decodeURIComponent(m[1]), {
        before: url.searchParams.get('before') || undefined,
        limit: url.searchParams.get('limit') || undefined
      })],

    // A group the bot left: off the lists, optionally with its history deleted (admins).
    ['POST', /^\/api\/wa\/groups\/([^/]+)\/hide$/, async (req, user, m) => {
      adminOnly(user);
      const body = await readJson(req, 1024);
      const chatId = decodeURIComponent(m[1]);
      const r = waArchive.hideGroup(user, chatId, { purge: body.purge === true });
      if (!r) return null;
      audit.record(db, { event: r.deleted || body.purge === true ? 'wa_group_purged' : 'wa_group_hidden', username: user.username,
        detail: `${r.name || chatId}${body.purge === true ? ` · ${r.deleted} pesan dihapus` : ''}` });
      return { group: r };
    }],

    ['GET', /^\/api\/wa\/summaries$/, (req, user, m, url) =>
      ({ summaries: waArchive.listSummaries(url.searchParams.get('chatId') || undefined) })],

    ['POST', /^\/api\/wa\/summaries$/, async (req, user) => {
      const body = await readJson(req, 4 * 1024);
      return [202, { summary: waArchive.createSummary(user, body) }];
    }],

    ['GET', /^\/api\/wa\/summaries\/(\d+)$/, (req, user, m) => {
      const s = waArchive.getSummary(m[1]);
      return s ? { summary: s } : null;
    }],

    // Schedule (EPIC-009): team events. Any logged-in user may create, edit
    // and send (owner's decision, 2026-10-19); nothing reaches a WhatsApp
    // group until someone presses "Kirim ke grup" (POST .../send).
    ['GET', /^\/api\/events\/options$/, () => events.options()],

    ['GET', /^\/api\/events$/, (req, user, m, url) => ({
      events: events.list({
        from: url.searchParams.get('from'), to: url.searchParams.get('to'),
        upcoming: url.searchParams.get('upcoming') === '1'
      })
    })],

    ['POST', /^\/api\/events$/, async (req, user) => [201, events.create(user, await readJson(req, 16 * 1024))]],

    ['GET', /^\/api\/events\/(\d+)$/, (req, user, m) => events.get(m[1])],

    ['PATCH', /^\/api\/events\/(\d+)$/, async (req, user, m) => events.update(user, m[1], await readJson(req, 16 * 1024))],

    ['DELETE', /^\/api\/events\/(\d+)$/, (req, user, m) => { req.resume(); return events.remove(m[1]); }],

    ['POST', /^\/api\/events\/(\d+)\/agenda$/, (req, user, m) => { req.resume(); return [202, events.writeAgenda(m[1])]; }],

    ['PUT', /^\/api\/events\/(\d+)\/agenda$/, async (req, user, m) =>
      events.saveAgenda(m[1], (await readJson(req, 32 * 1024)).agenda)],

    ['POST', /^\/api\/events\/(\d+)\/send$/, (req, user, m) => { req.resume(); return events.send(user, m[1]); }],

    ['POST', /^\/api\/events\/(\d+)\/cancel$/, async (req, user, m) =>
      events.cancel(user, m[1], { notify: !!(await readJson(req, 1024)).notify })],

    // Chat & Discussion (EPIC-012): channels open to the whole team, DMs only
    // to their two members (anyone else gets 404). Live updates: /api/stream.
    ['GET', /^\/api\/rooms$/, (req, user) => ({ rooms: rooms.list(user), people: rooms.people(), online: hub ? hub.online() : [] })],

    ['GET', /^\/api\/rooms\/unread$/, (req, user) => rooms.totals(user)],

    ['POST', /^\/api\/rooms$/, async (req, user) => [201, { room: rooms.createChannel(user, await readJson(req, 4 * 1024)) }]],

    ['POST', /^\/api\/rooms\/dm$/, async (req, user) => ({ room: rooms.openDm(user, (await readJson(req, 1024)).username) })],

    ['PATCH', /^\/api\/rooms\/(\d+)$/, async (req, user, m) => ({ room: rooms.setTopic(user, m[1], (await readJson(req, 4 * 1024)).topic) })],

    ['GET', /^\/api\/rooms\/(\d+)\/messages$/, (req, user, m, url) =>
      rooms.messages(user, m[1], { before: url.searchParams.get('before'), parentId: url.searchParams.get('parent') })],

    ['POST', /^\/api\/rooms\/(\d+)\/messages$/, async (req, user, m) =>
      [201, { message: rooms.post(user, m[1], await readJson(req, 64 * 1024)) }]],

    ['POST', /^\/api\/rooms\/(\d+)\/read$/, async (req, user, m) => ({ room: rooms.markRead(user, m[1], (await readJson(req, 1024)).lastId) })],

    // EPIC-016 Voice mode: a call with an agent (LiveKit token + a new conversation).
    ['GET', /^\/api\/voice\/status$/, () => voice.status()],

    ['POST', /^\/api\/voice\/session$/, async (req, user) => [201, voice.startSession(user, String((await readJson(req, 1024)).agentId || ''))]],

    // EPIC-019 Performance: read-only totals for the whole team; any logged-in user.
    ['GET', /^\/api\/performance$/, (req, user, m, url) => performance.summary({ weeks: url.searchParams.get('weeks') || 4 })],

    // EPIC-020 Automation: anyone logged in may look; only admins change or test.
    ['GET', /^\/api\/automations$/, () => automation.list()],

    ['PATCH', /^\/api\/automations\/([a-z0-9_]+)$/, async (req, user, m) => { adminOnly(user); return { automation: automation.update(user, m[1], await readJson(req, 1024)) }; }],

    ['GET', /^\/api\/automations\/([a-z0-9_]+)\/preview$/, (req, user, m) => automation.preview(m[1])],

    ['POST', /^\/api\/automations\/([a-z0-9_]+)\/test$/, async (req, user, m) => { req.resume(); adminOnly(user); return automation.sendTest(user, m[1]); }],

    // EPIC-023 Agent configuration: anyone logged in may look; only admins change or run.
    ['GET', /^\/api\/agent-config$/, () => routines.list()],

    ['PUT', /^\/api\/agent-config\/([a-z0-9_-]+)\/context$/, async (req, user, m) => { adminOnly(user); return routines.setContext(user, m[1], await readJson(req, 16 * 1024)); }],

    ['POST', /^\/api\/agent-config\/([a-z0-9_-]+)\/routines$/, async (req, user, m) => { adminOnly(user); return [201, { routine: routines.create(user, m[1], await readJson(req, 32 * 1024)) }]; }],

    ['PATCH', /^\/api\/routines\/(\d+)$/, async (req, user, m) => { adminOnly(user); return { routine: routines.update(user, m[1], await readJson(req, 32 * 1024)) }; }],

    ['DELETE', /^\/api\/routines\/(\d+)$/, (req, user, m) => { req.resume(); adminOnly(user); return routines.remove(user, m[1]); }],

    ['POST', /^\/api\/routines\/(\d+)\/run$/, (req, user, m) => { req.resume(); adminOnly(user); return [202, routines.runNow(user, m[1])]; }],

    // EPIC-022 Google account: anyone logged in sees the status; admins set it up.
    ['GET', /^\/api\/google$/, () => google.status()],

    ['PUT', /^\/api\/google\/client$/, async (req, user) => { adminOnly(user); return google.setClient(user, await readJson(req, 64 * 1024)); }],

    ['GET', /^\/api\/google\/connect$/, (req, user) => { req.resume(); adminOnly(user); return new Redirect(google.connectUrl(user)); }],

    // Google sends the browser back here; the outcome is shown on the page.
    ['GET', /^\/api\/google\/callback$/, async (req, user, m, url) => {
      req.resume();
      try { await google.callback(user, url); return new Redirect('/?google=ok#agent-config'); }
      catch (e) { return new Redirect('/?google=' + encodeURIComponent(String(e.message).slice(0, 200)) + '#agent-config'); }
    }],

    ['POST', /^\/api\/google\/disconnect$/, async (req, user) => { req.resume(); adminOnly(user); return google.disconnect(user); }],

    // EPIC-015 Reports: the archive of what agents wrote; any logged-in user.
    ['GET', /^\/api\/reports$/, (req, user, m, url) => reports.list(user, { kind: url.searchParams.get('kind') || undefined })],

    ['GET', /^\/api\/reports\/unread$/, (req, user) => ({ unread: reports.unread(user) })],

    ['POST', /^\/api\/reports\/weekly$/, async (req, user) => {
      const body = await readJson(req, 1024);
      const from = body.week === 'this' ? reports.weekStart(Date.now()) : reports.weekStart(Date.now()) - 7 * 86400000;
      return [202, { report: reports.generateWeekly(user, from) }];
    }],

    ['GET', /^\/api\/reports\/(\d+)$/, (req, user, m) => ({ report: reports.get(user, m[1], { markRead: true }) })],

    ['DELETE', /^\/api\/reports\/(\d+)$/, (req, user, m) => { req.resume(); return reports.remove(user, m[1]); }],

    ['POST', /^\/api\/reports\/(\d+)\/send$/, async (req, user, m) => ({ report: await reports.sendToGroup(user, m[1], (await readJson(req, 1024)).chatId) })],

    // EPIC-014 Settings: team accounts and system status — admins only.
    // EPIC-032: Data Room folders. Anyone creates one; its creator or an admin renames or deletes it.
    ['GET', /^\/api\/dataroom\/folders$/, (req, user) => (folders ? { folders: folders.list(user) } : null)],
    ['POST', /^\/api\/dataroom\/folders$/, async (req, user) => {
      if (!folders) { req.resume(); return null; }
      return [201, { folder: folders.create(user, await readJson(req, 2048)) }];
    }],
    ['PATCH', /^\/api\/dataroom\/folders\/([a-z0-9_-]{1,60})$/, async (req, user, m) => {
      if (!folders) { req.resume(); return null; }
      return { folder: folders.rename(user, m[1], await readJson(req, 2048)) };
    }],
    ['DELETE', /^\/api\/dataroom\/folders\/([a-z0-9_-]{1,60})$/, (req, user, m) => { req.resume(); return folders ? folders.remove(user, m[1]) : null; }],

    // EPIC-034: the trial account's own status and its first password.
    ['GET', /^\/api\/trial\/status$/, (req, user) => (trialAccounts ? { trial: trialAccounts.status(user) } : null)],
    // POST /api/trial/password is in server.js: it re-issues the session cookie.

    // EPIC-031: the console's home page, for the viewer.
    ['GET', /^\/api\/console\/summary$/, (req, user) => consoleSummary.summary(user)],
    ['GET', /^\/api\/office$/, (req, user) => office.snapshot(user)],
    // EPIC-055: Second Brain graph, and one note's text.
    ['GET', /^\/api\/brain$/, (req, user, m, url) => { req.resume(); return brain ? { available: true, ...brain.graph(user, { all: url.searchParams.get('all') === '1' }) } : { available: false, notes: [], ghosts: [] }; }],
    ['GET', /^\/api\/brain\/note$/, (req, user, m, url) => { req.resume(); return brain ? brain.read(user, url.searchParams.get('id')) : null; }],

    // EPIC-030: console agents (each a Hermes profile). Everyone sees them; admins change them.
    ['GET', /^\/api\/console-agents$/, (req, user, m, url) => {
      if (!consoleAgents) return null;
      const base = url.searchParams.get('base');
      return { agents: consoleAgents.list(user), baseAnswers: !trialWs && base && agents.includes(base) ? consoleAgents.baseAnswers(base) : 0 };
    }],
    ['POST', /^\/api\/console-agents$/, async (req, user) => {
      if (!consoleAgents || !consoleAgents.ownerManaged) adminOnly(user);
      if (!consoleAgents) { req.resume(); return null; }
      return [201, { agent: await consoleAgents.create(user, await readJson(req, 8 * 1024)) }];
    }],
    ['PATCH', /^\/api\/console-agents\/(p_[0-9a-f]{8})$/, async (req, user, m) => {
      if (!consoleAgents || !consoleAgents.ownerManaged) adminOnly(user);
      if (!consoleAgents) { req.resume(); return null; }
      return { agent: await consoleAgents.update(user, m[1], await readJson(req, 8 * 1024)) };
    }],
    // EPIC-050: the agent's own picture.
    ['GET', /^\/api\/console-agents\/(p_[0-9a-f]{8})\/avatar$/, (req, user, m) => {
      req.resume();
      const a = consoleAgents && consoleAgents.avatar(user, m[1]);
      return a ? new BytesResponse(a.type, a.data) : null;
    }],
    ['PUT', /^\/api\/console-agents\/(p_[0-9a-f]{8})\/avatar$/, async (req, user, m) => {
      if (!consoleAgents || !consoleAgents.ownerManaged) adminOnly(user);
      if (!consoleAgents) { req.resume(); return null; }
      return { agent: consoleAgents.setAvatar(user, m[1], await readJson(req, 400 * 1024)) };
    }],
    ['DELETE', /^\/api\/console-agents\/(p_[0-9a-f]{8})\/avatar$/, (req, user, m) => {
      req.resume();
      if (!consoleAgents || !consoleAgents.ownerManaged) adminOnly(user);
      return consoleAgents ? { agent: consoleAgents.setAvatar(user, m[1], { data: null }) } : null;
    }],
    ['DELETE', /^\/api\/console-agents\/(p_[0-9a-f]{8})$/, async (req, user, m) => {
      req.resume();
      if (!consoleAgents || !consoleAgents.ownerManaged) adminOnly(user);
      return consoleAgents ? await consoleAgents.remove(user, m[1]) : null;
    }],

    ['GET', /^\/api\/settings\/users$/, (req, user) => { adminOnly(user); return { users: settings.users() }; }],

    ['POST', /^\/api\/settings\/users$/, async (req, user) => { adminOnly(user); return [201, await settings.addUser(user, await readJson(req, 2048))]; }],

    ['PATCH', /^\/api\/settings\/users\/([a-z0-9._-]+)$/, async (req, user, m) => {
      adminOnly(user);
      const body = await readJson(req, 1024);
      let out = null;
      if (body.role !== undefined) out = settings.setRole(user, m[1], body.role);
      if (body.disabled !== undefined) out = settings.setDisabled(user, m[1], body.disabled);
      if (!out) throw badRequest('tidak ada yang diubah');
      return { user: out };
    }],

    ['POST', /^\/api\/settings\/users\/([a-z0-9._-]+)\/reset-password$/, async (req, user, m) => { req.resume(); adminOnly(user); return settings.resetPassword(user, m[1]); }],

    ['POST', /^\/api\/settings\/users\/([a-z0-9._-]+)\/revoke-sessions$/, (req, user, m) => { req.resume(); adminOnly(user); return settings.revokeSessions(user, m[1]); }],

    ['GET', /^\/api\/settings\/status$/, async (req, user) => { adminOnly(user); return settings.status(); }],

    // EPIC-013: API keys for integrations — admins only.
    ['GET', /^\/api\/integrations\/keys$/, (req, user) => { adminOnly(user); return { keys: integrations.listKeys(), scopes: integrations.scopes }; }],

    ['POST', /^\/api\/integrations\/keys$/, async (req, user) => { adminOnly(user); return [201, integrations.createKey(user, await readJson(req, 2048))]; }],

    ['DELETE', /^\/api\/integrations\/keys\/(\d+)$/, (req, user, m) => { req.resume(); adminOnly(user); return { apiKey: integrations.revokeKey(user, m[1]) }; }],

    // Stage 3: the person's own profile — verified WhatsApp number and
    // notification settings. Only ever the logged-in user's own.
    ['GET', /^\/api\/profile$/, (req, user) => ({ profile: notifier.profile(user) })],

    ['PATCH', /^\/api\/profile$/, async (req, user) => ({ profile: notifier.updateSettings(user, await readJson(req, 1024)) })],

    ['POST', /^\/api\/profile\/wa$/, async (req, user) => ({ profile: await notifier.requestCode(user, (await readJson(req, 1024)).number) })],

    ['POST', /^\/api\/profile\/wa\/verify$/, async (req, user) => ({ profile: notifier.verify(user, (await readJson(req, 1024)).code) })],

    ['DELETE', /^\/api\/profile\/wa$/, (req, user) => { req.resume(); return { profile: notifier.removeNumber(user) }; }],

    ['POST', /^\/api\/profile\/wa\/test$/, async (req, user) => { req.resume(); return notifier.sendTest(user); }],

    // Stage 2: "Ringkas diskusi" by Aurix (background job, polled), and sharing it.
    ['POST', /^\/api\/rooms\/(\d+)\/summary$/, async (req, user, m) => [202, { summary: rooms.summarize(user, m[1], await readJson(req, 1024)) }]],

    ['GET', /^\/api\/room-summaries\/([0-9a-f-]{36})$/, (req, user, m) => ({ summary: rooms.getSummary(user, m[1]) })],

    ['POST', /^\/api\/room-summaries\/([0-9a-f-]{36})\/share$/, (req, user, m) => { req.resume(); return [201, { message: rooms.shareSummary(user, m[1]) }]; }],

    ['PATCH', /^\/api\/room-messages\/(\d+)$/, async (req, user, m) => ({ message: rooms.edit(user, m[1], (await readJson(req, 64 * 1024)).body) })],

    ['DELETE', /^\/api\/room-messages\/(\d+)$/, (req, user, m) => { req.resume(); return { message: rooms.remove(user, m[1]) }; }],

    // Task Focus (EPIC-010): team tasks. The whole team sees and edits every
    // task (owner's decision, 2026-10-19); only people reach these routes, so
    // only people can mark a task done.
    ['GET', /^\/api\/tasks\/people$/, () => ({ people: tasks.people() })],

    ['GET', /^\/api\/tasks\/summary$/, (req, user) => tasks.summary(user)],

    ['GET', /^\/api\/tasks$/, (req, user, m, url) => ({
      tasks: tasks.list(user, { mine: url.searchParams.get('mine') === '1', assignee: url.searchParams.get('assignee') || undefined })
    })],

    ['POST', /^\/api\/tasks$/, async (req, user) => [201, tasks.create(user, await readJson(req, 16 * 1024))]],

    ['GET', /^\/api\/tasks\/(\d+)$/, (req, user, m) => tasks.get(m[1])],

    ['PATCH', /^\/api\/tasks\/(\d+)$/, async (req, user, m) => tasks.update(user, m[1], await readJson(req, 16 * 1024))],

    ['DELETE', /^\/api\/tasks\/(\d+)$/, (req, user, m) => { req.resume(); return tasks.remove(user, m[1]); }],

    ['POST', /^\/api\/tasks\/(\d+)\/comments$/, async (req, user, m) =>
      [201, tasks.comment(user, m[1], (await readJson(req, 8 * 1024)).body)]]
  ];

  function adminOnly(user) { if (user.role !== 'admin') throw Object.assign(new Error('hanya admin'), { status: 403 }); }

  // EPIC-013: the v1 API for integrations, authenticated by an API key
  // (Authorization: Bearer cc_…) instead of a login session. Errors carry a
  // code and a message the calling agent can pass on to the person.
  const v1 = [
    // The voice worker writes transcript turns (its own key, see lib/voice.js).
    ['POST', /^\/api\/v1\/voice\/turns$/, async (req) => voice.addTurn(req, await readJson(req, 64 * 1024))],
    ['POST', /^\/api\/v1\/events$/, async (req) => [201, integrations.createEvent(req, await readJson(req, 16 * 1024))]],
    ['GET', /^\/api\/v1\/events$/, (req, url) => integrations.listEvents(req, url)],
    // EPIC-022: the office Google account for agents (skill hg-google).
    ['POST', /^\/api\/v1\/google\/(gmail-search|gmail-read|calendar-list|drive-search|drive-read)$/, async (req, url) =>
      google.read(req, url.pathname.split('/').pop(), await readJson(req, 16 * 1024))],
    ['POST', /^\/api\/v1\/google\/actions$/, async (req) => [201, await google.propose(req, await readJson(req, 15 * 1024 * 1024))]],
    ['POST', /^\/api\/v1\/google\/actions\/(\d+)\/confirm$/, async (req, url) => google.confirm(req, url.pathname.split('/')[5], await readJson(req, 16 * 1024))],
    ['POST', /^\/api\/v1\/google\/actions\/(\d+)\/cancel$/, async (req, url) => google.cancel(req, url.pathname.split('/')[5], await readJson(req, 16 * 1024))]
  ];
  function handleV1(req, res, url) {
    if (!url.pathname.startsWith('/api/v1/')) return false;
    const route = v1.find(([method, re]) => re.test(url.pathname) && req.method === method);
    if (!route || !integrations) { req.resume(); sendJson(res, route ? 503 : 404, { error: 'not_found', message: 'tidak ada' }); return true; }
    Promise.resolve()
      .then(() => route[2](req, url))
      .then((out) => { const [code, body] = Array.isArray(out) ? out : [200, out]; sendJson(res, code, body); })
      .catch((err) => {
        const status = err.status || 500;
        if (status === 500) console.error('api v1 error:', err);
        if (!res.headersSent) sendJson(res, status, { error: err.code || (status === 400 ? 'invalid_request' : status === 500 ? 'internal_error' : 'error'), message: status === 500 ? 'kesalahan server' : err.message });
      });
    return true;
  }

  // Returns true when it handled the request.
  function handle(req, res, user, url) {
    // EPIC-034: in the trial workspace only the allowed routes exist.
    if (allow && url.pathname.startsWith('/api/') && !allow.some((re) => re.test(url.pathname))) {
      req.resume(); sendJson(res, 404, { error: 'not found' }); return true;
    }
    for (const [method, re, fn] of routes) {
      const m = url.pathname.match(re);
      if (!m) continue;
      if (req.method !== method) continue;
      Promise.resolve()
        .then(() => fn(req, user, m, url))
        .then((out) => {
          if (out === null) return sendJson(res, 404, { error: 'not found' });
          if (out instanceof FileResponse) return sendFile(res, out);
          if (out instanceof BytesResponse) return sendBytes(res, out);
          if (out instanceof Redirect) { res.writeHead(302, { Location: out.location, 'Cache-Control': 'no-store' }); return res.end(); }
          const [code, body] = Array.isArray(out) ? out : [200, out];
          sendJson(res, code, body);
        })
        .catch((err) => {
          const status = err.status || 500;
          if (status === 500) console.error('api error:', err);
          if (!res.headersSent) sendJson(res, status, { error: status === 500 ? 'internal error' : err.message });
        });
      return true;
    }
    if (url.pathname.startsWith('/api/')) {
      sendJson(res, routes.some(([, re]) => re.test(url.pathname)) ? 405 : 404, { error: 'not found' });
      return true;
    }
    return false;
  }

  /* ── outside channels (EPIC-037 Telegram) ── */

  const httpErr = (status, msg) => Object.assign(new Error(msg), { status });

  // The agents an outside channel may answer with: the main agent (team only)
  // and this user's active console agents.
  function agentChoices(user) {
    const out = trialWs ? [] : [{ personaId: null, name: agents[0].charAt(0).toUpperCase() + agents[0].slice(1), color: null }];
    for (const a of consoleAgents ? consoleAgents.list(user) : []) if (a.enabled) out.push({ personaId: a.id, name: a.name, color: a.color || null, supervisor: a.supervisor || '' });
    return out;
  }

  // One message from an outside channel into a conversation of `user` (made
  // when missing). Same rules as the web: busy, resting agent, trial caps.
  async function channelTurn({ user, conversationId = null, personaId = null, channel, text, sender = null, from = null, via, allowLocal = true }) {
    let c = conversationId ? conv.get(db, user.id, conversationId) : null;
    if (c && c.personaId !== (personaId || null)) c = null;   // the bot now answers with another agent
    if (!c) {
      if (trialWs && !personaId) throw httpErr(400, 'Pilih agent untuk bot ini dulu di console.');
      const pid = personaId ? consoleAgents.requireActive(String(personaId), user) : null;
      c = conv.create(db, user.id, agents[0], Date.now(), pid, channel);
    }
    if (inflight.has(c.id)) throw httpErr(409, 'busy');
    if (c.personaId && consoleAgents) consoleAgents.routeFor(c.personaId, user);
    if (trialAccounts) trialAccounts.checkSend(user);
    if (c.archived) conv.update(db, user.id, c.id, { archived: false });
    const t = String(text || '').trim().slice(0, MAX_TEXT);
    const message = conv.addMessage(db, c.id, { role: 'user', content: t, sender });
    const reply = await runTurn(c, user, message, { from, via, allowLocal });
    return { conversation: c, message, reply };
  }

  // A one-off question (summaries) that is not stored as a conversation.
  async function askOnce({ user, personaId = null, text, sessionKey }) {
    const target = personaId && consoleAgents ? consoleAgents.routeFor(personaId, user) : agents[0];
    return gateway.ask({ agentId: target, conversationId: sessionKey, text });
  }

  // EPIC-071: the command requests of this user that wait right now.
  function pendingApprovals(user) {
    const out = [];
    for (const [id, p] of progress) {
      if (!p.approval || p.approval.userId !== user.id) continue;
      const c = conv.get(db, user.id, id);
      if (c) out.push({ conversationId: id, agent: c.personaId || 'main', agentName: agentNameOf(user, c.personaId || 'main'), command: p.approval.command, at: p.approval.at, waitMs: APPROVAL_WAIT_MS });
    }
    return out;
  }
  // The owner's answer from their linked Telegram/WhatsApp. Same rules as the
  // console: only who may allow commands, only once or deny, only a request
  // that still waits. With two waiting at once nothing is guessed.
  //   'off' | 'none' | 'many' | 'ok' | 'failed'
  async function answerApprovalOutside(user, choice, via) {
    if (choice !== 'once' && choice !== 'deny') return 'none';
    if (!notices || !notices.approveOutside(user.id) || !canAllowCommand(user)) return 'off';
    const waiting = pendingApprovals(user);
    if (!waiting.length) return 'none';
    if (waiting.length > 1) return 'many';
    const p = progress.get(waiting[0].conversationId);
    if (!p || !p.settle) return 'none';
    return (await p.settle(choice, `${user.username} (${via})`)) ? 'ok' : 'failed';
  }

  // EPIC-071: everything that waits for this user, in one list.
  function waiting(user) {
    const items = [];
    for (const a of pendingApprovals(user)) items.push({ kind: 'approval', at: a.at, agent: a.agent, conversationId: a.conversationId, title: `${a.agentName} menunggu izin menjalankan perintah`, body: a.command, until: a.at + a.waitMs });
    const convs = conv.list(db, user.id);
    const since = Date.now() - 30 * 60000;
    for (const c of convs) {
      // An outward action the agent proposed and nobody confirmed yet (the card in the chat lives 30 minutes).
      if (c.lastMessage && c.lastMessage.role === 'assistant' && c.lastMessage.createdAt > since && !inflight.has(c.id)) {
        const last = conv.lastMessage(db, c.id);
        const tools = (last && last.trace && last.trace.tools) || [];
        const p = tools.filter((t) => /propose/.test(t.tool)).pop();
        if (p && !tools.some((t) => /confirm/.test(t.tool))) {
          items.push({ kind: 'proposal', at: c.lastMessage.createdAt, agent: c.personaId || 'main', conversationId: c.id, title: `${agentNameOf(user, c.personaId || 'main')} mengusulkan satu tindakan`, body: p.label || c.title, until: c.lastMessage.createdAt + 30 * 60000 });
          continue;
        }
      }
      if (c.unread) items.push({ kind: 'unread', at: c.lastMessage.createdAt, agent: c.personaId || 'main', conversationId: c.id, title: c.lastMessage.role === 'error' ? `${agentNameOf(user, c.personaId || 'main')} gagal menjawab` : `${agentNameOf(user, c.personaId || 'main')} sudah menjawab`, body: c.title || 'Percakapan' });
    }
    if (selfImprove) {
      for (const r of selfImprove.list({ workspace, user, all: !trialWs && user.role === 'admin' })) {
        if (r.status !== 'pending') continue;
        const v = capReqView(user, r);
        if (v.canApprove) items.push({ kind: 'request', at: r.createdAt, agent: r.agent, requestId: r.id, title: `${v.agentName} meminta kemampuan: ${r.title}`, body: r.asked || r.reason || '' });
      }
    }
    return items;
  }

  // EPIC-071: the user's own conversations that mention `q`, newest first, one hit per conversation.
  function search(user, q) {
    const term = String(q || '').replace(/\s+/g, ' ').trim();
    if (term.length < 2) return [];
    const like = '%' + term.slice(0, 80).replace(/[\\%_]/g, (ch) => '\\' + ch) + '%';
    const rows = db.prepare(`SELECT m.conversation_id AS id, m.role, m.content, m.created_at AS at, c.title, c.persona_id
                             FROM messages m JOIN conversations c ON c.id = m.conversation_id
                             WHERE c.user_id = ? AND m.role IN ('user', 'assistant') AND m.content LIKE ? ESCAPE '\\'
                             ORDER BY m.id DESC LIMIT 200`).all(user.id, like);
    const titled = db.prepare(`SELECT id, title, persona_id, updated_at AS at FROM conversations WHERE user_id = ? AND title LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 20`).all(user.id, like);
    const out = new Map();
    const low = term.toLowerCase();
    for (const r of rows) {
      if (out.has(r.id)) continue;
      const text = String(r.content).replace(/\s+/g, ' ');
      const i = Math.max(0, text.toLowerCase().indexOf(low));
      const from = Math.max(0, i - 40);
      out.set(r.id, { conversationId: r.id, title: r.title || 'Percakapan', agent: r.persona_id || 'main', agentName: agentNameOf(user, r.persona_id || 'main'), role: r.role, at: r.at,
        snippet: (from ? '…' : '') + text.slice(from, i + low.length + 80) + (text.length > i + low.length + 80 ? '…' : '') });
      if (out.size >= 12) break;
    }
    for (const r of titled) {
      if (out.size >= 12) break;
      if (!out.has(r.id)) out.set(r.id, { conversationId: r.id, title: r.title, agent: r.persona_id || 'main', agentName: agentNameOf(user, r.persona_id || 'main'), role: null, at: r.at, snippet: '' });
    }
    return [...out.values()];
  }

  return { handle, handleV1, inflight, agentChoices, channelTurn, askOnce, pendingApprovals, answerApprovalOutside, waiting, search };
}

module.exports = { createApi };
