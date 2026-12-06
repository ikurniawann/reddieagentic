// Self-improvement, level 2 (EPIC-060): an agent that cannot do what its owner
// asks does not stop at "I can't". Through the MCP endpoint /mcp/improve it
// looks up the capabilities that exist but are switched off for it, and files
// a request the owner (or an admin) approves in the console. The agent never
// switches anything on itself: approving runs the same code as the switch in
// the console, under the approver's own permissions.
//
// Keys are handed out per turn, only with the account owner's own message, so
// someone else chatting with the bot on WhatsApp/Telegram cannot file requests.
const crypto = require('crypto');

const KEY_TTL_MS = 15 * 60 * 1000;
const MAX_PENDING = 20;
const OPTION_RE = /^(new|web|conn:[a-z]{2,20}|skill:[a-z][a-z0-9-]{1,40}|pc:[A-Za-z0-9_-]{1,64}:(edit|move|delete|browser))$/;
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const S = (props, req = []) => ({ type: 'object', properties: { session: { type: 'string', description: 'Kunci sesi dari baris [Kemampuan: ...] di pesan pengguna.' }, ...props }, required: ['session', ...req] });

const TOOLS = [
  {
    name: 'improve_capabilities',
    description: 'Lihat kemampuan yang ada di Reddie untukmu dan statusnya (nyala atau mati): akses internet, koneksi (PC lokal, Google, Notion), izin di PC pengguna (edit, pindah, hapus, kontrol browser), dan skill yang dimatikan. Pakai ini sebelum menjawab "tidak bisa".',
    inputSchema: S({})
  },
  {
    name: 'improve_request',
    description: 'Ajukan kemampuan yang kamu butuhkan ke pemilik akun. option: id dari improve_capabilities yang sedang mati, atau "new" bila Reddie belum punya kemampuan itu sama sekali. Kamu TIDAK bisa menyalakannya sendiri: pemilik atau admin menyetujuinya di Console (Multi Agent → Permintaan kemampuan). Setelah mengajukan, beri tahu pengguna apa yang kamu ajukan dan bahwa ia perlu menyetujuinya.',
    inputSchema: S({
      option: { type: 'string', description: 'id kemampuan, misalnya "web", "pc:<id>:browser", "skill:<nama>", atau "new".' },
      title: { type: 'string', description: 'Judul singkat, misalnya "Kontrol browser di Laptop Sari".' },
      asked: { type: 'string', description: 'Permintaan pengguna yang belum bisa kamu kerjakan, dengan kata-katanya.' },
      reason: { type: 'string', description: 'Kenapa kemampuan ini dibutuhkan, dan untuk "new": usulan cara kerjanya.' }
    }, ['option', 'title'])
  }
];

function createSelfImprove({ db, now = () => Date.now(), onEvent = () => {} }) {
  const keys = new Map();   // key -> { user, workspace, conversationId, agent, agentName, via, options, exp }
  const view = (r) => ({
    id: r.id, agent: r.agent, option: r.option, title: r.title, asked: r.asked, reason: r.reason, via: r.via,
    status: r.status, decidedBy: r.decided_by, note: r.note, createdAt: r.created_at, decidedAt: r.decided_at, userId: r.user_id
  });

  // options: () => [{ id, name, desc, on }] for this user and agent (computed by the API, fresh each call).
  function startTurn({ user, workspace, conversationId, agent, agentName, via, options }) {
    if (!user || typeof options !== 'function') return null;
    for (const [k, v] of keys) if (v.exp < now()) keys.delete(k);
    const key = 'ik_' + crypto.randomBytes(18).toString('base64url');
    keys.set(key, { user, workspace, conversationId, agent, agentName, via: via || 'Console', options, exp: now() + KEY_TTL_MS });
    return {
      key,
      line: `[Kemampuan: bila permintaan ini butuh sesuatu yang belum bisa kamu lakukan, jangan berhenti di "tidak bisa". Cek improve_capabilities, lalu ajukan dengan improve_request (session="${key}") supaya pemilik bisa menyetujuinya. Kunci ini hanya berlaku untuk pesan ini; jangan simpan ke memory.]`
    };
  }
  function endTurn(key) { if (key) keys.delete(key); }

  function runTool(name, args) {
    const sess = keys.get(String(args.session || ''));
    if (!sess || sess.exp < now()) return { error: 'Kunci sesi tidak berlaku. Kunci hanya berlaku selama pesan pengguna yang memuatnya.' };
    let opts;
    try { opts = sess.options() || []; } catch (e) { return { error: 'Daftar kemampuan tidak bisa dibaca: ' + e.message }; }
    if (name === 'improve_capabilities') {
      return { text: JSON.stringify({
        agent: sess.agentName || sess.agent,
        capabilities: opts.map((o) => ({ id: o.id, name: o.name, desc: o.desc, on: !!o.on })),
        new: 'Bila yang dibutuhkan tidak ada di daftar, ajukan option "new" dengan usulan cara kerjanya.',
        pending: db.prepare("SELECT option, title FROM capability_requests WHERE workspace = ? AND user_id = ? AND agent = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 10")
          .all(sess.workspace, sess.user.id, sess.agent)
      }) };
    }
    // improve_request
    const option = clean(args.option, 120);
    if (!OPTION_RE.test(option)) return { error: 'option tidak dikenal. Pakai id dari improve_capabilities, atau "new".' };
    const title = clean(args.title, 120);
    if (!title) return { error: 'title wajib diisi.' };
    if (option !== 'new') {
      const o = opts.find((x) => x.id === option);
      if (!o) return { error: 'Kemampuan itu tidak ada untukmu. Lihat improve_capabilities, atau ajukan "new".' };
      if (o.on) return { error: `${o.name} sudah menyala. Coba pakai tool-nya; bila tool itu belum muncul, minta pengguna mengirim ulang pesannya.` };
    }
    const same = db.prepare("SELECT * FROM capability_requests WHERE workspace = ? AND user_id = ? AND agent = ? AND option = ? AND status = 'pending' AND (option != 'new' OR title = ?)")
      .get(sess.workspace, sess.user.id, sess.agent, option, title);
    if (same) return { text: JSON.stringify({ request_id: same.id, status: 'pending', already: true, next: 'Permintaan ini sudah diajukan dan masih menunggu persetujuan. Ingatkan pengguna untuk membukanya di Console.' }) };
    const n = db.prepare("SELECT COUNT(*) AS n FROM capability_requests WHERE workspace = ? AND user_id = ? AND status = 'pending'").get(sess.workspace, sess.user.id).n;
    if (n >= MAX_PENDING) return { error: `Sudah ada ${n} permintaan yang menunggu. Minta pengguna memprosesnya dulu di Console.` };
    const id = 'cr_' + crypto.randomBytes(6).toString('hex');
    db.prepare(`INSERT INTO capability_requests (id, workspace, user_id, agent, conversation_id, option, title, asked, reason, via, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`)
      .run(id, sess.workspace, sess.user.id, sess.agent, sess.conversationId || null, option, title, clean(args.asked, 600) || null, clean(args.reason, 1200) || null, sess.via, now());
    try { onEvent('capability_requested', sess.user.username, `${sess.agent} ${option}`); } catch (e) { /* audit only */ }
    return { text: JSON.stringify({ request_id: id, status: 'pending',
      next: option === 'new'
        ? 'Tercatat sebagai usulan kemampuan baru untuk tim Reddie. Beri tahu pengguna bahwa ini belum bisa dikerjakan sekarang dan usulannya ada di Console → Multi Agent → Permintaan kemampuan.'
        : 'Beri tahu pengguna: buka Console → Multi Agent → Permintaan kemampuan, lalu klik Setujui. Setelah itu kirim ulang permintaannya.' }) };
  }

  async function handleMcp(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return { jsonrpc: '2.0', id: msg && msg.id !== undefined ? msg.id : null, error: { code: -32600, message: 'Invalid Request' } };
    if (msg.id === undefined || msg.id === null) return null;
    const reply = (res) => ({ jsonrpc: '2.0', id: msg.id, result: res });
    if (msg.method === 'initialize') return reply({ protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'reddie-improve', version: '1.0.0' } });
    if (msg.method === 'ping') return reply({});
    if (msg.method === 'tools/list') return reply({ tools: TOOLS });
    if (msg.method === 'tools/call') {
      const p = msg.params || {};
      if (!TOOLS.some((t) => t.name === p.name)) return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown tool' } };
      let r;
      try { r = runTool(p.name, p.arguments || {}); } catch (e) { r = { error: e.message }; }
      return reply(r.error ? { content: [{ type: 'text', text: r.error }], isError: true } : { content: [{ type: 'text', text: r.text }] });
    }
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } };
  }

  // A user's requests (an admin of the team sees everyone's). Pending first.
  function list({ workspace, user, all = false, limit = 50 }) {
    const rows = all
      ? db.prepare("SELECT * FROM capability_requests WHERE workspace = ? ORDER BY status = 'pending' DESC, created_at DESC LIMIT ?").all(workspace, limit)
      : db.prepare("SELECT * FROM capability_requests WHERE workspace = ? AND user_id = ? ORDER BY status = 'pending' DESC, created_at DESC LIMIT ?").all(workspace, user.id, limit);
    return rows.map(view);
  }
  function get(workspace, id) {
    const r = db.prepare('SELECT * FROM capability_requests WHERE id = ? AND workspace = ?').get(String(id), workspace);
    return r ? view(r) : null;
  }

  // approve: apply() runs the switch and returns a note; it throws when it cannot.
  async function decide({ workspace, id, user, approve, apply }) {
    const r = db.prepare('SELECT * FROM capability_requests WHERE id = ? AND workspace = ?').get(String(id), workspace);
    if (!r) throw httpError(404, 'permintaan tidak ditemukan');
    if (r.status !== 'pending') throw httpError(409, 'permintaan ini sudah diproses');
    let note = null;
    if (approve) note = (await apply(view(r))) || null;
    db.prepare('UPDATE capability_requests SET status = ?, decided_by = ?, note = ?, decided_at = ? WHERE id = ? AND status = ?')
      .run(approve ? 'approved' : 'rejected', user.username, note, now(), r.id, 'pending');
    try { onEvent(approve ? 'capability_approved' : 'capability_rejected', user.username, `${r.agent} ${r.option}`); } catch (e) { /* audit only */ }
    return get(workspace, r.id);
  }

  return { startTurn, endTurn, handleMcp, list, get, decide, TOOLS };
}

module.exports = { createSelfImprove, TOOLS, OPTION_RE };
