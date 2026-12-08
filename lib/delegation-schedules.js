// Delegasi rutin (EPIC-071): a goal a supervisor agent splits among its
// reports on set days at a set time (WIB), for team and trial accounts alike.
// When the time comes it starts an ordinary delegation (agent-delegations.js),
// so every rule of a delegation holds: its limits, one level down, nobody in
// the chat. A day whose time passed while the server was down is skipped.
const WIB_MS = 7 * 3600 * 1000;
const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const LATE_MS = 2 * 3600 * 1000;
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const badRequest = (msg) => httpError(400, msg);
const wibDate = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const wibClock = (ms) => new Date(ms + WIB_MS).toISOString().slice(11, 16);
const wibDay = (ms) => new Date(ms + WIB_MS).getUTCDay();
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const describeDays = (days) => (days === '0123456' ? 'Setiap hari' : days === '12345' ? 'Senin–Jumat' : [...days].map((d) => DAY_NAMES[Number(d)]).join(', '));

function createDelegationSchedules({ db, delegations, userOf, now = () => Date.now(), tickMs = 60000, maxPerUser = 5, onEvent = () => {}, log = console }) {
  let timer = null;
  const view = (r) => ({ id: r.id, agent: r.persona_id || 'main', goal: r.goal, time: r.run_time, days: r.days, schedule: `${describeDays(r.days)} ${r.run_time.replace(':', '.')} WIB`,
    enabled: !!r.enabled, lastDelegationId: r.last_delegation_id, lastError: r.last_error });
  const mine = (user, id) => {
    const r = db.prepare('SELECT * FROM delegation_schedules WHERE id = ? AND user_id = ?').get(Number(id), user.id);
    if (!r) throw httpError(404, 'delegasi rutin tidak ditemukan');
    return r;
  };
  function list(user) {
    return { schedules: db.prepare('SELECT * FROM delegation_schedules WHERE user_id = ? ORDER BY run_time, id').all(user.id).map(view), max: maxPerUser };
  }
  function create(user, body) {
    if (!body || typeof body !== 'object' || typeof body.goal !== 'string') throw badRequest('tujuan harus berupa teks');
    const goal = body.goal.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
    if (!goal) throw badRequest('tujuan wajib diisi');
    if (goal.length > 1500) throw badRequest('tujuan maksimal 1500 karakter');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.time || ''))) throw badRequest('jam harus berbentuk JJ:MM');
    const days = [...new Set(String(body.days || ''))].sort().join('');
    if (!/^[0-6]{1,7}$/.test(days)) throw badRequest('pilih minimal satu hari');
    // The same check a delegation makes: the agent exists and has active reports.
    const { personaId, reports, sup } = delegations.team(user, body.agent);
    if (!reports.length) throw badRequest(`${sup.name} belum punya bawahan yang aktif`);
    if (db.prepare('SELECT COUNT(*) AS n FROM delegation_schedules WHERE user_id = ?').get(user.id).n >= maxPerUser) throw badRequest(`maksimal ${maxPerUser} delegasi rutin untuk akun ini`);
    const t = now();
    // A time already past today starts tomorrow.
    db.prepare('INSERT INTO delegation_schedules (user_id, persona_id, goal, run_time, days, enabled, last_key, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
      .run(user.id, personaId, goal, String(body.time), days, String(body.time) <= wibClock(t) ? wibDate(t) : null, t);
    try { onEvent('delegation_schedule_created', user.username, `${personaId || 'main'} ${describeDays(days)} ${body.time}`); } catch (e) { /* audit only */ }
    return list(user);
  }
  function update(user, id, body) {
    const r = mine(user, id);
    if (!body || typeof body.enabled !== 'boolean') throw badRequest('enabled harus true atau false');
    db.prepare('UPDATE delegation_schedules SET enabled = ? WHERE id = ?').run(body.enabled ? 1 : 0, r.id);
    return list(user);
  }
  function remove(user, id) {
    const r = mine(user, id);
    db.prepare('DELETE FROM delegation_schedules WHERE id = ? AND user_id = ?').run(r.id, user.id);
    return list(user);
  }

  function tick() {
    const t = now(), today = wibDate(t), clock = wibClock(t), dow = String(wibDay(t));
    const due = db.prepare(`SELECT * FROM delegation_schedules WHERE enabled = 1 AND COALESCE(last_key, '') != ? AND run_time <= ? AND instr(days, ?) > 0`).all(today, clock, dow);
    let started = 0;
    for (const r of due) {
      // Marked first, so a failure is not retried every minute.
      db.prepare('UPDATE delegation_schedules SET last_key = ? WHERE id = ?').run(today, r.id);
      if ((minutes(clock) - minutes(r.run_time)) * 60000 > LATE_MS) continue;
      const user = userOf(r.user_id);
      if (!user) continue;
      try {
        const d = delegations.create(user, { agent: r.persona_id || 'main', goal: r.goal });
        db.prepare('UPDATE delegation_schedules SET last_delegation_id = ?, last_error = NULL WHERE id = ?').run(d.id, r.id);
        started++;
      } catch (e) {
        db.prepare('UPDATE delegation_schedules SET last_error = ? WHERE id = ?').run(String(e.message || e).slice(0, 200), r.id);
      }
    }
    return started;
  }
  const safeTick = () => { try { tick(); } catch (e) { log.error('delegation schedules:', e.message); } };
  function start() { if (!timer) { timer = setInterval(safeTick, tickMs); timer.unref(); } }
  function stop() { clearInterval(timer); timer = null; }

  return { list, create, update, remove, tick, start, stop };
}

module.exports = { createDelegationSchedules };
