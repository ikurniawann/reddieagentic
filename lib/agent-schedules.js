// Schedules for a member's own console agents (EPIC-045), first for trial
// accounts. Each schedule sends its task to one agent at a WIB time on the
// chosen days. The answer lands in one conversation per schedule
// ("Jadwal: <name>") through api.channelTurn, so the same rules as a chat
// apply: the account's own Hermes (trial or team), the trial daily cap, a
// resting agent, and the owner's own connections. Nothing is shared between
// accounts.
const conv = require('./conversations');
const { describeDays } = require('./routines');

const WIB_MS = 7 * 3600 * 1000;
const CATCH_UP_MS = 30 * 60 * 1000;   // after a restart, a run missed by up to 30 min still runs
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const badRequest = (msg) => httpError(400, msg);
const wibDate = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const wibDay = (ms) => new Date(ms + WIB_MS).getUTCDay();
const todayAt = (ms, hhmm) => Date.parse(wibDate(ms) + 'T00:00:00Z') - WIB_MS + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * 60000;

function createAgentSchedules({ db, apiFor, now = () => Date.now(), tickMs = 60000, maxPerUser = 3, onEvent = () => {}, notices = null }) {
  const running = new Set();
  let timer = null;
  const row = (user, id) => db.prepare('SELECT * FROM agent_schedules WHERE id = ? AND user_id = ?').get(Number(id), user.id);
  const agentsOf = (user) => { const api = apiFor(user); return api ? api.agentChoices(user) : []; };

  function nextRun(r) {
    if (!r.enabled) return null;
    const t = now();
    for (let i = 0; i < 8; i++) {
      const at = todayAt(t + i * 864e5, r.run_time);
      if (at > t && r.days.includes(String(wibDay(at)))) return at;
    }
    return null;
  }
  function view(r, names) {
    return {
      id: r.id, personaId: r.persona_id, agentName: names.get(r.persona_id || '') || 'Agent (tidak aktif)',
      title: r.title, instruction: r.instruction, time: r.run_time, days: r.days, schedule: describeDays(r.days) + ' ' + r.run_time.replace(':', '.'),
      enabled: !!r.enabled, running: running.has(r.id), next: nextRun(r), conversationId: r.conversation_id,
      last: r.last_run_at ? { at: r.last_run_at, status: r.last_status, error: r.last_error } : null
    };
  }
  function list(user) {
    const agents = agentsOf(user);
    const names = new Map(agents.map((a) => [a.personaId || '', a.name]));
    const rows = db.prepare('SELECT * FROM agent_schedules WHERE user_id = ? ORDER BY run_time, id').all(user.id);
    return { schedules: rows.map((r) => view(r, names)), agents, max: maxPerUser };
  }

  function fields(user, body, cur) {
    const b = body || {};
    const title = b.title !== undefined ? String(b.title).trim().slice(0, 100) : cur && cur.title;
    if (!title) throw badRequest('nama jadwal wajib diisi');
    const instruction = b.instruction !== undefined ? String(b.instruction).trim().slice(0, 4000) : cur && cur.instruction;
    if (!instruction) throw badRequest('tugas untuk agent wajib diisi');
    const time = b.time !== undefined ? String(b.time) : cur && cur.run_time;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) throw badRequest('jam harus HH:MM');
    const days = b.days !== undefined ? [...new Set(String(b.days))].sort().join('') : cur && cur.days;
    if (!/^[0-6]{1,7}$/.test(days || '')) throw badRequest('hari tidak valid');
    const personaId = b.personaId !== undefined ? (b.personaId === null || b.personaId === '' ? null : String(b.personaId)) : cur ? cur.persona_id : null;
    if (b.personaId !== undefined || !cur) {
      if (!agentsOf(user).some((a) => (a.personaId || null) === personaId)) throw badRequest('pilih agent yang aktif');
    }
    const enabled = b.enabled !== undefined ? (b.enabled ? 1 : 0) : cur ? cur.enabled : 1;
    return { title, instruction, time, days, personaId, enabled };
  }

  function create(user, body) {
    if (db.prepare('SELECT COUNT(*) AS n FROM agent_schedules WHERE user_id = ?').get(user.id).n >= maxPerUser) throw badRequest(`maksimal ${maxPerUser} jadwal untuk akun ini`);
    const f = fields(user, body, null);
    const t = now();
    db.prepare(`INSERT INTO agent_schedules (user_id, persona_id, title, instruction, run_time, days, enabled, last_key, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(user.id, f.personaId, f.title, f.instruction, f.time, f.days, f.enabled, todayAt(t, f.time) <= t ? wibDate(t) : null, t, t);
    try { onEvent('schedule_created', user.username, `${f.title} · ${describeDays(f.days)} ${f.time}`); } catch (e) { /* audit only */ }
    return list(user);
  }
  function update(user, id, body) {
    const cur = row(user, id);
    if (!cur) throw httpError(404, 'jadwal tidak ditemukan');
    const f = fields(user, body, cur);
    const t = now();
    // A new time later today still runs today; one already past waits for tomorrow.
    const lastKey = f.time !== cur.run_time ? (todayAt(t, f.time) <= t ? wibDate(t) : null) : cur.last_key;
    db.prepare('UPDATE agent_schedules SET persona_id = ?, title = ?, instruction = ?, run_time = ?, days = ?, enabled = ?, last_key = ?, updated_at = ? WHERE id = ?')
      .run(f.personaId, f.title, f.instruction, f.time, f.days, f.enabled, lastKey, t, cur.id);
    return list(user);
  }
  function remove(user, id) {
    const cur = row(user, id);
    if (!cur) throw httpError(404, 'jadwal tidak ditemukan');
    db.prepare('DELETE FROM agent_schedules WHERE id = ?').run(cur.id);
    try { onEvent('schedule_deleted', user.username, cur.title); } catch (e) { /* audit only */ }
    return list(user);
  }

  async function run(r, user) {
    if (running.has(r.id)) return;
    running.add(r.id);
    const startedAt = now();
    let status = 'done', error = null, convId = r.conversation_id || null;
    try {
      const api = apiFor(user);
      if (!api) throw httpError(503, 'agent tidak tersedia');
      const text = `[Tugas terjadwal "${r.title}" · ${describeDays(r.days)} ${r.run_time} WIB. Kerjakan sekarang dan tulis hasilnya untuk pemilik akun.]\n${r.instruction}`;
      const out = await api.channelTurn({ user, conversationId: r.conversation_id, personaId: r.persona_id, channel: 'schedule', text, via: 'Jadwal', allowLocal: true });
      convId = out.conversation.id;
      if (out.conversation.id !== r.conversation_id) {
        conv.update(db, user.id, out.conversation.id, { title: 'Jadwal: ' + r.title });
        db.prepare('UPDATE agent_schedules SET conversation_id = ? WHERE id = ?').run(out.conversation.id, r.id);
      }
      if (out.reply && out.reply.role === 'error') { status = 'error'; error = String(out.reply.content || '').slice(0, 300); }
    } catch (e) {
      status = 'error';
      error = e.status === 409 ? 'Agent sedang mengerjakan pesan lain.' : String(e.message || e).slice(0, 300);
    } finally {
      running.delete(r.id);
      db.prepare('UPDATE agent_schedules SET last_run_at = ?, last_status = ?, last_error = ? WHERE id = ?').run(now(), status, error, r.id);
      // EPIC-061: the history the agent's page counts from.
      try {
        db.prepare(`INSERT INTO agent_runs (user_id, persona_id, schedule_id, title, status, error, conversation_id, started_at, finished_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(r.user_id, r.persona_id || null, r.id, r.title, status, error, convId, startedAt, now());
      } catch (e) { console.error('agent runs:', e.message); }
      // EPIC-068: a routine that failed is the one the owner has to hear about.
      try {
        if (notices && status === 'error') notices.push(r.user_id, { kind: 'schedule', agent: r.persona_id || 'main', conversationId: convId, title: `Jadwal "${r.title}" gagal`, body: error });
      } catch (e) { console.error('agent schedules notice:', e.message); }
    }
  }
  const userOf = (id) => {
    const u = db.prepare('SELECT id, username, display_name, role, disabled FROM users WHERE id = ?').get(id);
    return u && !u.disabled ? { id: u.id, username: u.username, displayName: u.display_name, role: u.role } : null;
  };
  // Runs in the background; the page polls the list.
  function runNow(user, id) {
    const cur = row(user, id);
    if (!cur) throw httpError(404, 'jadwal tidak ditemukan');
    if (running.has(cur.id)) throw httpError(409, 'jadwal ini sedang berjalan');
    run(cur, user).catch(() => {});
    return list(user);
  }

  function tick() {
    const t = now();
    const today = wibDate(t), day = String(wibDay(t));
    for (const r of db.prepare('SELECT * FROM agent_schedules WHERE enabled = 1 AND (last_key IS NULL OR last_key != ?)').all(today)) {
      if (!r.days.includes(day)) continue;
      const at = todayAt(t, r.run_time);
      if (at > t) continue;
      db.prepare('UPDATE agent_schedules SET last_key = ? WHERE id = ?').run(today, r.id);
      if (t - at > CATCH_UP_MS) continue;   // long past (server was down): skip, next time is tomorrow
      const user = userOf(r.user_id);
      if (user) run(r, user).catch(() => {});
    }
  }
  function safeTick() { try { tick(); } catch (e) { console.error('agent schedules:', e.message); } }
  function start() { if (!timer) { timer = setInterval(safeTick, tickMs); timer.unref(); setTimeout(safeTick, 5000).unref(); } }
  function stop() { clearInterval(timer); timer = null; }

  return { list, create, update, remove, runNow, tick, start, stop };
}

module.exports = { createAgentSchedules };
