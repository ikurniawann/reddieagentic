// Delegasi (EPIC-068): the owner gives one goal to an agent that has direct
// reports ("Atasan langsung" of other agents names it). Three steps follow:
//
//   1. planning     the supervisor agent splits the goal, one part per report
//   2. working      each part runs as a task (agent_jobs) of that report
//   3. summarizing  the supervisor reads the results and reports to the owner
//
// Only a person starts a delegation, and it goes one level down: a report does
// not delegate further. Every turn goes through api.channelTurn, so the rules
// of a task apply (the account's Hermes, the trial daily cap, a resting agent),
// and nobody is in the chat: a command that needs the owner's leave is refused,
// an outward action is proposed and waits in that agent's conversation.
const conv = require('./conversations');

const MAX_GOAL = 1500;
const MAX_REPORTS = 8;
const OPEN = ['planning', 'working', 'summarizing'];
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const badRequest = (msg) => httpError(400, msg);
const clean = (v) => String(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
const short = (v, n) => { const s = String(v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// The supervisor's answer should be a JSON list; models wrap it in prose or a
// code fence often enough that the list is cut out before parsing.
function parsePlan(text, reports) {
  const s = String(text || '');
  const a = s.indexOf('['), b = s.lastIndexOf(']');
  if (a < 0 || b <= a) return [];
  let list;
  try { list = JSON.parse(s.slice(a, b + 1)); } catch (e) { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const r = reports.find((x) => norm(x.name) === norm(it.agent));
    const task = typeof it.tugas === 'string' ? clean(it.tugas).slice(0, 1600) : '';
    if (r && task && !out.some((o) => o.personaId === r.personaId)) out.push({ personaId: r.personaId, name: r.name, task });
  }
  return out;
}

function createAgentDelegations({ db, apiFor, jobs, notices = null, now = () => Date.now(), maxOpen = 3, onEvent = () => {} }) {
  const row = (id) => db.prepare('SELECT * FROM agent_delegations WHERE id = ?').get(Number(id));
  const jobsOf = (id) => db.prepare('SELECT id, persona_id, status, result, error, conversation_id FROM agent_jobs WHERE delegation_id = ? ORDER BY id').all(id);
  function view(r) {
    const plan = r.plan_json ? JSON.parse(r.plan_json) : [];
    const js = jobsOf(r.id);
    return {
      id: r.id, agent: r.persona_id || 'main', goal: r.goal, status: r.status, result: r.result, error: r.error,
      conversationId: r.conversation_id, createdAt: r.created_at, finishedAt: r.finished_at,
      parts: plan.map((p) => {
        const j = p.jobId ? js.find((x) => x.id === p.jobId) : null;
        return { agent: p.personaId, name: p.name, task: p.task, jobId: p.jobId || null, status: j ? j.status : 'error', error: j ? j.error : p.error || null, conversationId: j ? j.conversation_id : null };
      })
    };
  }

  // Who reports to the agent `key` ('main' or a console agent's id), by the
  // same rule the Agent Structure tab draws: "Atasan langsung" equals its name.
  function team(user, key) {
    const api = apiFor(user);
    if (!api) throw httpError(503, 'agent tidak tersedia');
    const all = api.agentChoices(user);
    const personaId = key === 'main' || key === null || key === undefined ? null : String(key);
    const sup = all.find((a) => (a.personaId || null) === personaId);
    if (!sup) throw badRequest('agent ini tidak ada atau sedang istirahat');
    const reports = all.filter((a) => a !== sup && a.personaId && norm(a.supervisor) === norm(sup.name));
    return { api, sup, personaId, reports };
  }

  function list(user) {
    return { delegations: db.prepare('SELECT * FROM agent_delegations WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(user.id).map(view), max: maxOpen };
  }
  function get(user, id) {
    const r = row(id);
    if (!r || r.user_id !== user.id) throw httpError(404, 'delegasi tidak ditemukan');
    return view(r);
  }

  function create(user, body) {
    if (!body || typeof body !== 'object' || typeof body.goal !== 'string') throw badRequest('tujuan harus berupa teks');
    const goal = clean(body.goal);
    if (!goal) throw badRequest('tujuan wajib diisi');
    if (goal.length > MAX_GOAL) throw badRequest(`tujuan maksimal ${MAX_GOAL} karakter`);
    const { sup, personaId, reports } = team(user, body.agent);
    if (!reports.length) throw badRequest(`${sup.name} belum punya bawahan yang aktif. Isi "Atasan langsung" di profil agent lain dengan nama ${sup.name}.`);
    if (reports.length > MAX_REPORTS) throw badRequest(`maksimal ${MAX_REPORTS} bawahan per delegasi`);
    const open = db.prepare(`SELECT COUNT(*) AS n FROM agent_delegations WHERE user_id = ? AND status IN ('planning', 'working', 'summarizing')`).get(user.id).n;
    if (open >= maxOpen) throw badRequest(`sudah ada ${open} delegasi yang belum selesai; tunggu dulu`);
    const id = Number(db.prepare(`INSERT INTO agent_delegations (user_id, persona_id, goal, status, created_at) VALUES (?, ?, ?, 'planning', ?)`).run(user.id, personaId, goal, now()).lastInsertRowid);
    try { onEvent('agent_delegation_created', user.username, `${personaId || 'main'} ${short(goal, 150)}`); } catch (e) { /* audit only */ }
    plan(row(id), user).catch((e) => console.error('agent delegations:', e.message));
    return view(row(id));
  }

  function fail(id, user, message) {
    const r = row(id);
    if (!r || !OPEN.includes(r.status)) return;
    db.prepare(`UPDATE agent_delegations SET status = 'error', error = ?, finished_at = ? WHERE id = ?`).run(String(message).slice(0, 300), now(), id);
    if (notices) { try { notices.push(r.user_id, { kind: 'delegation', agent: r.persona_id || 'main', conversationId: r.conversation_id, title: `Delegasi "${short(r.goal, 60)}" gagal`, body: message }); } catch (e) { /* notice only */ } }
  }

  async function plan(d, user) {
    let convId = null;
    try {
      const { api, sup, reports } = team(user, d.persona_id || 'main');
      if (!reports.length) throw new Error('tidak ada bawahan yang aktif');
      const text = `[Delegasi dari pemilik akun. Kamu atasan dari agent berikut: ${reports.map((r) => `"${r.name}"`).join(', ')}. Bagi tujuan di bawah menjadi satu tugas untuk tiap bawahan yang relevan; bawahan yang tidak relevan tidak perlu diberi tugas. Jangan kerjakan tugasnya sendiri. Jawab HANYA dengan JSON berbentuk [{"agent":"<nama persis>","tugas":"<instruksi lengkap yang bisa dikerjakan tanpa membaca pesan ini>"}], tanpa kalimat lain.]\nTujuan: ${d.goal}`;
      const out = await api.channelTurn({ user, conversationId: null, personaId: d.persona_id, channel: 'task', text, via: 'Delegasi', allowLocal: false });
      convId = out.conversation.id;
      conv.update(db, user.id, convId, { title: ('Delegasi: ' + short(d.goal, 100)).slice(0, 120) });
      db.prepare('UPDATE agent_delegations SET conversation_id = ? WHERE id = ?').run(convId, d.id);
      if (out.reply && out.reply.role === 'error') throw new Error(String(out.reply.content || 'atasan gagal membagi tugas'));
      let parts = parsePlan(out.reply && out.reply.content, reports);
      // No usable list: every report gets the whole goal instead of nobody getting anything.
      const fallback = !parts.length;
      if (fallback) parts = reports.map((r) => ({ personaId: r.personaId, name: r.name, task: d.goal }));
      let made = 0;
      for (const p of parts) {
        try {
          const j = jobs.create(user, { agent: p.personaId, title: short(d.goal, 90),
            instruction: `Tugas ini dibagikan oleh atasanmu, ${sup.name}, sebagai bagian dari tujuan pemilik akun: "${short(d.goal, 400)}".\n\nBagianmu:\n${p.task}`.slice(0, 2000) }, { delegationId: d.id });
          p.jobId = j.id; made++;
        } catch (e) { p.error = String(e.message || e).slice(0, 200); }
      }
      db.prepare('UPDATE agent_delegations SET plan_json = ? WHERE id = ?').run(JSON.stringify(parts.map((p) => ({ ...p, fallback }))), d.id);
      if (!made) throw new Error(parts[0].error || 'tidak ada tugas yang bisa dibuat');
      db.prepare(`UPDATE agent_delegations SET status = 'working' WHERE id = ? AND status = 'planning'`).run(d.id);
      // A part may have finished before the status changed.
      check(d.id, user);
    } catch (e) {
      fail(d.id, user, e.status === 409 ? 'Agent sedang mengerjakan pesan lain.' : String(e.message || e));
    }
  }

  // Called when a part ends. The last one starts the summary; claimed in one
  // statement so two parts ending together cannot both start it.
  function check(id, user) {
    const left = db.prepare(`SELECT COUNT(*) AS n FROM agent_jobs WHERE delegation_id = ? AND status IN ('pending', 'running')`).get(id).n;
    if (left) return;
    if (!db.prepare(`UPDATE agent_delegations SET status = 'summarizing' WHERE id = ? AND status = 'working'`).run(id).changes) return;
    summarize(row(id), user).catch((e) => console.error('agent delegations:', e.message));
  }

  async function summarize(d, user) {
    try {
      const api = apiFor(user);
      if (!api) throw new Error('agent tidak tersedia');
      const parts = view(d).parts;
      const js = jobsOf(d.id);
      const report = parts.map((p) => {
        const j = js.find((x) => x.id === p.jobId);
        const body = !j ? `Tugas tidak dibuat: ${p.error || 'tanpa keterangan'}` : j.status === 'done' ? (j.result || '(tanpa isi)') : `Gagal: ${j.error || 'tanpa keterangan'}`;
        return `### ${p.name} (${j && j.status === 'done' ? 'selesai' : 'gagal'})\n${body}`;
      }).join('\n\n');
      const text = `[Laporan bawahan untuk delegasi "${short(d.goal, 300)}". Tulis laporan untuk pemilik akun: apa yang selesai, apa yang gagal, dan apa yang masih menunggu keputusan pemilik. Pakai hanya isi laporan di bawah; jangan menambah hasil yang tidak tertulis di sana.]\n\n${report}`;
      const out = await api.channelTurn({ user, conversationId: d.conversation_id, personaId: d.persona_id, channel: 'task', text, via: 'Delegasi', allowLocal: false });
      if (out.reply && out.reply.role === 'error') throw new Error(String(out.reply.content || 'atasan gagal merangkum'));
      db.prepare(`UPDATE agent_delegations SET status = 'done', result = ?, conversation_id = ?, finished_at = ? WHERE id = ?`)
        .run(String((out.reply && out.reply.content) || '').slice(0, 4000), out.conversation.id, now(), d.id);
      const ok = parts.filter((p) => p.status === 'done').length;
      if (notices) notices.push(d.user_id, { kind: 'delegation', agent: d.persona_id || 'main', conversationId: out.conversation.id,
        title: `Delegasi "${short(d.goal, 60)}" selesai`, body: `${ok} dari ${parts.length} bagian selesai. Laporannya ada di chat.` });
    } catch (e) {
      fail(d.id, user, e.status === 409 ? 'Agent sedang mengerjakan pesan lain.' : String(e.message || e));
    }
  }

  // EPIC-069: one part that failed runs again, then the supervisor reports
  // again. Only a finished delegation, and only the part that failed.
  function retry(user, id, agentKey) {
    const d = row(id);
    if (!d || d.user_id !== user.id) throw httpError(404, 'delegasi tidak ditemukan');
    if (OPEN.includes(d.status)) throw httpError(409, 'delegasi ini masih berjalan');
    const plan = d.plan_json ? JSON.parse(d.plan_json) : [];
    const part = plan.find((p) => p.personaId === String(agentKey));
    if (!part) throw httpError(404, 'bagian tidak ditemukan');
    const old = part.jobId ? jobsOf(d.id).find((j) => j.id === part.jobId) : null;
    if (old && old.status !== 'error') throw httpError(409, 'hanya bagian yang gagal yang bisa diulangi');
    const { sup } = team(user, d.persona_id || 'main');
    const open = db.prepare(`SELECT COUNT(*) AS n FROM agent_delegations WHERE user_id = ? AND status IN ('planning', 'working', 'summarizing')`).get(user.id).n;
    if (open >= maxOpen) throw badRequest(`sudah ada ${open} delegasi yang belum selesai; tunggu dulu`);
    // Claimed first, so the part ending at once finds the delegation working.
    db.prepare(`UPDATE agent_delegations SET status = 'working', error = NULL, finished_at = NULL WHERE id = ?`).run(d.id);
    try {
      const j = jobs.create(user, { agent: part.personaId, title: short(d.goal, 90),
        instruction: `Tugas ini dibagikan oleh atasanmu, ${sup.name}, sebagai bagian dari tujuan pemilik akun: "${short(d.goal, 400)}". Percobaan sebelumnya gagal, jadi kerjakan dari awal.\n\nBagianmu:\n${part.task}`.slice(0, 2000) }, { delegationId: d.id });
      part.jobId = j.id; delete part.error;
      db.prepare('UPDATE agent_delegations SET plan_json = ? WHERE id = ?').run(JSON.stringify(plan), d.id);
    } catch (e) {
      db.prepare('UPDATE agent_delegations SET status = ?, error = ?, finished_at = ? WHERE id = ?').run(d.status, d.error, d.finished_at, d.id);
      throw e;
    }
    try { onEvent('agent_delegation_retried', user.username, `${d.id} ${part.personaId}`); } catch (e) { /* audit only */ }
    check(d.id, user);
    return view(row(d.id));
  }

  // After a restart: a turn that was running is gone, and parts that all ended
  // while the server was down still need their summary.
  function recover() {
    db.prepare(`UPDATE agent_delegations SET status = 'error', error = 'Server dimulai ulang saat delegasi berjalan.', finished_at = ? WHERE status IN ('planning', 'summarizing')`).run(now());
    for (const d of db.prepare(`SELECT id, user_id FROM agent_delegations WHERE status = 'working'`).all()) {
      const user = jobs.userOf(d.user_id);
      if (user) check(d.id, user); else fail(d.id, null, 'Akun tidak aktif.');
    }
  }

  jobs.onDelegated((id, user) => check(id, user));
  return { list, get, create, retry, team, recover, parsePlan };
}

module.exports = { createAgentDelegations, parsePlan };
