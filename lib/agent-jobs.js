// Pekerjaan (EPIC-063): one task a person gives one of their agents, run once.
// "Berikan tugas" on the agent's page makes a row; it runs right away or at
// the time set, through api.channelTurn like a schedule, so the same rules as
// a chat apply (the account's own Hermes, the trial daily cap, a resting
// agent, the owner's connections). The answer lands in a conversation of its
// own ("Tugas: <title>") and its first part is kept on the row.
//
// Nobody is in the chat while a task runs, so anything that needs the owner's
// confirmation (sending mail, writing to Notion) is proposed and then waits
// in that conversation: a task never sends by itself.
const conv = require('./conversations');

const WIB_MS = 7 * 3600 * 1000;
const MAX_AHEAD_MS = 90 * 864e5;
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const badRequest = (msg) => httpError(400, msg);
const clean = (v) => String(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
const wibClock = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 16).replace('T', ' ');

function createAgentJobs({ db, apiFor, now = () => Date.now(), tickMs = 30000, maxOpen = 10, onEvent = () => {}, notices = null }) {
  // EPIC-068: set by the delegations module; told when a task that belongs to a delegation ends.
  let onDelegated = null;
  const running = new Set();
  let timer = null;
  const row = (user, id) => db.prepare('SELECT * FROM agent_jobs WHERE id = ? AND user_id = ?').get(Number(id), user.id);
  const view = (r) => ({
    id: r.id, personaId: r.persona_id, title: r.title, instruction: r.instruction, dueAt: r.due_at, status: r.status,
    result: r.result, error: r.error, conversationId: r.conversation_id, createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at, delegationId: r.delegation_id || null
  });

  // agentKey: 'main' or a console agent's id; undefined lists every task of the user.
  function list(user, agentKey) {
    const rows = agentKey === undefined
      ? db.prepare('SELECT * FROM agent_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(user.id)
      : db.prepare('SELECT * FROM agent_jobs WHERE user_id = ? AND persona_id IS ? ORDER BY id DESC LIMIT 100').all(user.id, agentKey === 'main' ? null : String(agentKey));
    return { jobs: rows.map(view), max: maxOpen };
  }

  // delegationId (EPIC-068): the task is one part of a goal a supervisor agent split up.
  function create(user, body, { delegationId = null } = {}) {
    if (!body || typeof body !== 'object') throw badRequest('data tugas tidak valid');
    const api = apiFor(user);
    if (!api) throw httpError(503, 'agent tidak tersedia');
    const personaId = body.agent === 'main' || body.agent === null || body.agent === undefined ? null : String(body.agent);
    if (!api.agentChoices(user).some((a) => (a.personaId || null) === personaId)) throw badRequest('agent ini tidak ada atau sedang istirahat');
    if (typeof body.title !== 'string' || typeof body.instruction !== 'string') throw badRequest('judul dan instruksi harus berupa teks');
    const title = clean(body.title).replace(/\s+/g, ' ');
    const instruction = clean(body.instruction);
    if (!title) throw badRequest('judul tugas wajib diisi');
    if (title.length > 100) throw badRequest('judul tugas maksimal 100 karakter');
    if (!instruction) throw badRequest('instruksi tugas wajib diisi');
    if (instruction.length > 2000) throw badRequest('instruksi tugas maksimal 2000 karakter');
    const t = now();
    let dueAt = null;
    if (body.dueAt !== undefined && body.dueAt !== null) {
      dueAt = Number(body.dueAt);
      if (!Number.isFinite(dueAt) || dueAt < t - 60000) throw badRequest('waktu tugas sudah lewat');
      if (dueAt > t + MAX_AHEAD_MS) throw badRequest('waktu tugas paling jauh 90 hari dari sekarang');
      dueAt = Math.floor(dueAt);
    }
    const open = db.prepare("SELECT COUNT(*) AS n FROM agent_jobs WHERE user_id = ? AND status IN ('pending', 'running')").get(user.id).n;
    if (open >= maxOpen) throw badRequest(`sudah ada ${open} tugas yang belum selesai; tunggu atau batalkan dulu`);
    const id = Number(db.prepare(`INSERT INTO agent_jobs (user_id, persona_id, title, instruction, due_at, status, created_at, delegation_id) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`)
      .run(user.id, personaId, title, instruction, dueAt, t, delegationId).lastInsertRowid);
    try { onEvent('agent_job_created', user.username, `${personaId || 'main'} ${title}`.slice(0, 190)); } catch (e) { /* audit only */ }
    if (dueAt === null || dueAt <= t) run(row(user, id), user).catch(() => {});
    return view(row(user, id));
  }

  function cancel(user, id) {
    const cur = row(user, id);
    if (!cur) throw httpError(404, 'tugas tidak ditemukan');
    if (cur.status !== 'pending' || running.has(cur.id)) throw httpError(409, 'hanya tugas yang belum berjalan yang bisa dibatalkan');
    db.prepare("UPDATE agent_jobs SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'pending'").run(now(), cur.id);
    return view(row(user, id));
  }

  async function run(r, user) {
    if (!r || running.has(r.id)) return;
    running.add(r.id);
    const startedAt = now();
    // Claimed in one statement: a second tick or a cancel cannot take the same row.
    if (!db.prepare("UPDATE agent_jobs SET status = 'running', started_at = ? WHERE id = ? AND status = 'pending'").run(startedAt, r.id).changes) { running.delete(r.id); return; }
    let status = 'done', error = null, result = null, convId = null;
    try {
      const api = apiFor(user);
      if (!api) throw httpError(503, 'agent tidak tersedia');
      const text = `[Tugas dari pemilik akun "${r.title}", diberikan ${wibClock(r.created_at)} WIB. Kerjakan sekarang dan tulis hasilnya. Pemilik tidak sedang di chat: aksi yang butuh persetujuannya cukup kamu usulkan, lalu jelaskan apa yang menunggu persetujuan.]\n${r.instruction}`;
      const out = await api.channelTurn({ user, conversationId: null, personaId: r.persona_id, channel: 'task', text, via: 'Tugas', allowLocal: true });
      convId = out.conversation.id;
      conv.update(db, user.id, convId, { title: ('Tugas: ' + r.title).slice(0, 120) });
      if (out.reply && out.reply.role === 'error') { status = 'error'; error = String(out.reply.content || '').slice(0, 300); }
      else result = String((out.reply && out.reply.content) || '').slice(0, 2000);
    } catch (e) {
      status = 'error';
      error = String(e.message || e).slice(0, 300);
    } finally {
      running.delete(r.id);
      const t = now();
      db.prepare('UPDATE agent_jobs SET status = ?, result = ?, error = ?, conversation_id = ?, finished_at = ? WHERE id = ?').run(status, result, error, convId, t, r.id);
      // The same history as schedule runs, so Kinerja counts both (schedule_id stays NULL).
      try {
        db.prepare(`INSERT INTO agent_runs (user_id, persona_id, schedule_id, title, status, error, conversation_id, started_at, finished_at)
                    VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`).run(r.user_id, r.persona_id || null, r.title, status, error, convId, startedAt, t);
      } catch (e) { console.error('agent runs:', e.message); }
      // EPIC-068: tell the owner. A part of a delegation reports to its supervisor instead.
      try {
        if (r.delegation_id) { if (onDelegated) onDelegated(r.delegation_id, user); }
        else if (notices) notices.push(r.user_id, { kind: 'job', agent: r.persona_id || 'main', conversationId: convId,
          title: status === 'done' ? `Tugas "${r.title}" selesai` : `Tugas "${r.title}" gagal`,
          body: status === 'done' ? 'Hasilnya ada di chat agent.' : error });
      } catch (e) { console.error('agent jobs notice:', e.message); }
    }
  }

  const userOf = (id) => {
    const u = db.prepare('SELECT id, username, display_name, role, disabled FROM users WHERE id = ?').get(id);
    return u && !u.disabled ? { id: u.id, username: u.username, displayName: u.display_name, role: u.role } : null;
  };
  function tick() {
    const t = now();
    for (const r of db.prepare("SELECT * FROM agent_jobs WHERE status = 'pending' AND (due_at IS NULL OR due_at <= ?) ORDER BY id LIMIT 20").all(t)) {
      const user = userOf(r.user_id);
      if (user) run(r, user).catch(() => {});
      else db.prepare("UPDATE agent_jobs SET status = 'cancelled', finished_at = ? WHERE id = ?").run(t, r.id);
    }
  }
  // A task that was running when the server stopped never finished: say so instead of leaving it "running".
  function recover() {
    return db.prepare("UPDATE agent_jobs SET status = 'error', error = 'Server dimulai ulang saat tugas berjalan.', finished_at = ? WHERE status = 'running'").run(now()).changes;
  }
  const safeTick = () => { try { tick(); } catch (e) { console.error('agent jobs:', e.message); } };
  function start() { if (!timer) { try { recover(); } catch (e) { console.error('agent jobs:', e.message); } timer = setInterval(safeTick, tickMs); timer.unref(); setTimeout(safeTick, 5000).unref(); } }
  function stop() { clearInterval(timer); timer = null; }

  return { list, create, cancel, tick, recover, start, stop, userOf, onDelegated: (fn) => { onDelegated = fn; } };
}

module.exports = { createAgentJobs };
