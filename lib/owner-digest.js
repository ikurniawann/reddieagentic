// Ringkasan pagi (EPIC-070): once a day the owner gets one notice with what
// their agents did the day before and what waits for them.
//
// Every number is counted from rows the app already writes (answers, runs of
// tasks and schedules, delegations, capability requests, unread
// conversations). No model is asked, so the digest costs nothing and cannot
// invent anything. A day with nothing done and nothing waiting sends nothing.
const WIB_MS = 7 * 3600 * 1000;
const DAY_MS = 864e5;
const LATE_MS = 4 * 3600 * 1000;   // a server that was down at the set time still sends within this window
const wibDate = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const wibClock = (ms) => new Date(ms + WIB_MS).toISOString().slice(11, 16);
const dayStart = (ms) => Date.parse(wibDate(ms) + 'T00:00:00Z') - WIB_MS;
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

function createOwnerDigest({ db, notices, now = () => Date.now(), tickMs = 60000, log = console }) {
  let timer = null;

  // What happened in the WIB day before `t`, and what waits now.
  function compute(userId, t = now()) {
    const to = dayStart(t), from = to - DAY_MS;
    const answers = db.prepare(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
                                WHERE c.user_id = ? AND m.role = 'assistant' AND m.created_at >= ? AND m.created_at < ?`).get(userId, from, to).n;
    const runs = db.prepare('SELECT title, status, schedule_id FROM agent_runs WHERE user_id = ? AND finished_at >= ? AND finished_at < ? ORDER BY finished_at').all(userId, from, to);
    const failed = runs.filter((r) => r.status !== 'done');
    const delegations = db.prepare(`SELECT status FROM agent_delegations WHERE user_id = ? AND finished_at >= ? AND finished_at < ?`).all(userId, from, to);
    const requests = db.prepare(`SELECT COUNT(*) AS n FROM capability_requests WHERE user_id = ? AND status = 'pending'`).get(userId).n;
    const unread = db.prepare(`SELECT COUNT(*) AS n FROM conversations c WHERE c.user_id = ? AND COALESCE(c.archived, 0) = 0 AND EXISTS (
                                 SELECT 1 FROM messages m WHERE m.id = (SELECT MAX(id) FROM messages WHERE conversation_id = c.id)
                                 AND m.role != 'user' AND m.created_at > COALESCE(c.read_at, 0))`).get(userId).n;
    return {
      date: wibDate(from), answers, done: runs.length - failed.length, failed: failed.length, failedTitles: failed.slice(0, 2).map((r) => r.title),
      delegationsDone: delegations.filter((d) => d.status === 'done').length, delegationsFailed: delegations.filter((d) => d.status !== 'done').length,
      requests, unread
    };
  }

  // The notice for a digest, or null when there is nothing to say.
  function compose(d) {
    const did = [];
    if (d.answers) did.push(`${d.answers} jawaban`);
    if (d.done) did.push(`${d.done} pekerjaan selesai`);
    if (d.failed) did.push(`${d.failed} gagal`);
    if (d.delegationsDone + d.delegationsFailed) did.push(`${d.delegationsDone + d.delegationsFailed} delegasi${d.delegationsFailed ? ` (${d.delegationsFailed} gagal)` : ''}`);
    const waits = [];
    if (d.requests) waits.push(`${d.requests} permintaan kemampuan`);
    if (d.unread) waits.push(`${d.unread} percakapan belum dibuka`);
    if (!did.length && !waits.length) return null;
    const body = [
      d.failedTitles.length ? `Gagal: ${d.failedTitles.map((t) => `"${t}"`).join(', ')}${d.failed > d.failedTitles.length ? ', dan lainnya' : ''}.` : '',
      waits.length ? `Menunggu kamu: ${waits.join(', ')}.` : ''
    ].filter(Boolean).join(' ');
    return { kind: 'digest', title: did.length ? `Ringkasan kemarin: ${did.join(', ')}` : 'Ringkasan pagi: agent tidak bekerja kemarin', body };
  }

  // Everyone whose time has come today and who has not had today's digest.
  function tick() {
    const t = now(), today = wibDate(t), clock = wibClock(t);
    const due = db.prepare(`SELECT u.id, COALESCE(p.digest_time, '07:00') AS at FROM users u LEFT JOIN owner_notice_prefs p ON p.user_id = u.id
                            WHERE COALESCE(u.disabled, 0) = 0 AND COALESCE(p.digest, 1) = 1 AND COALESCE(p.digest_last, '') != ? AND COALESCE(p.digest_time, '07:00') <= ?`).all(today, clock);
    let sent = 0;
    for (const u of due) {
      // Marked first: a failure below must not send the same digest every minute.
      db.prepare(`INSERT INTO owner_notice_prefs (user_id, digest_last) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET digest_last = excluded.digest_last`).run(u.id, today);
      if ((minutes(clock) - minutes(u.at)) * 60000 > LATE_MS) continue;
      try {
        const n = compose(compute(u.id, t));
        if (n) { notices.push(u.id, n); sent++; }
      } catch (e) { log.error('owner digest:', e.message); }
    }
    return sent;
  }

  const safeTick = () => { try { tick(); } catch (e) { log.error('owner digest:', e.message); } };
  function start() { if (!timer) { timer = setInterval(safeTick, tickMs); timer.unref(); } }
  function stop() { clearInterval(timer); timer = null; }

  return { compute, compose, tick, start, stop };
}

module.exports = { createOwnerDigest };
