// Performance (EPIC-019): the team's numbers in one view, read only.
//
// Everything is counted from tables that already exist (tasks, events,
// conversations, room_messages, wa_summaries); nothing new is recorded. Weeks
// run Monday-Sunday in WIB. Privacy: only totals leave here. Chat with agents
// is counted per agent, never per person; direct messages are not counted at
// all, and no message text is ever read.
const WIB_MS = 7 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const WEEK_CHOICES = [4, 8, 12];

const wibDate = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);

// Monday 00.00 WIB of the week containing `ms`.
function weekStart(ms) {
  const d = new Date(ms + WIB_MS);
  const dow = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) - WIB_MS;
}

const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : null);

function createPerformance({ db, now = () => Date.now() }) {
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);

  function summary({ weeks = 4 } = {}) {
    weeks = Number(weeks);
    if (!WEEK_CHOICES.includes(weeks)) throw httpError(400, `periode harus ${WEEK_CHOICES.join(', ')} minggu`);
    const t = now();
    const thisWeek = weekStart(t);
    const from = thisWeek - (weeks - 1) * 7 * DAY_MS;
    const to = thisWeek + 7 * DAY_MS;
    const today = wibDate(t);
    const weekIndex = (ms) => Math.floor((weekStart(ms) - from) / (7 * DAY_MS));
    const series = () => new Array(weeks).fill(0);
    const weekList = Array.from({ length: weeks }, (_, i) => wibDate(from + i * 7 * DAY_MS));

    // ── tasks ──
    const people = all('SELECT id, display_name FROM users WHERE disabled = 0 ORDER BY display_name');
    const perPerson = new Map(people.map((u) => [u.id, { id: u.id, name: u.display_name, done: 0, late: 0, open: 0, overdue: 0 }]));
    const doneWeekly = series();
    let doneAll = 0, lateAll = 0;            // team totals include people whose account was since disabled
    for (const r of all('SELECT assignee_id, due_date, done_at FROM tasks WHERE status = ? AND done_at >= ? AND done_at < ?', 'done', from, to)) {
      doneWeekly[weekIndex(r.done_at)]++;
      const late = r.due_date && wibDate(r.done_at) > r.due_date;
      doneAll++;
      if (late) lateAll++;
      const p = perPerson.get(r.assignee_id);
      if (!p) continue;
      p.done++;
      if (late) p.late++;
    }
    for (const r of all("SELECT assignee_id, due_date FROM tasks WHERE status != 'done'")) {
      const p = perPerson.get(r.assignee_id);
      if (!p) continue;
      p.open++;
      if (r.due_date && r.due_date < today) p.overdue++;
    }
    const taskRows = [...perPerson.values()].filter((p) => p.done || p.open);
    const taskTotals = taskRows.reduce((a, p) => ({ open: a.open + p.open, overdue: a.overdue + p.overdue }), { open: 0, overdue: 0 });
    taskTotals.done = doneAll; taskTotals.late = lateAll;
    const created = one('SELECT COUNT(*) AS n FROM tasks WHERE created_at >= ? AND created_at < ?', from, to).n;

    // ── events ──
    const ev = one(`SELECT COUNT(*) AS total,
                           SUM(CASE WHEN cancelled_at IS NOT NULL THEN 1 ELSE 0 END) AS cancelled,
                           SUM(CASE WHEN cancelled_at IS NULL AND starts_at < ? THEN 1 ELSE 0 END) AS held,
                           SUM(CASE WHEN cancelled_at IS NULL AND starts_at >= ? THEN 1 ELSE 0 END) AS upcoming
                    FROM events WHERE starts_at >= ? AND starts_at < ?`, t, t, from, to);
    const msgs = { sent: 0, error: 0, skipped: 0, pending: 0 };
    for (const r of all(`SELECT m.status, COUNT(*) AS n FROM event_messages m JOIN events e ON e.id = m.event_id
                         WHERE e.starts_at >= ? AND e.starts_at < ? GROUP BY m.status`, from, to)) msgs[r.status] = r.n;

    // ── agents (per agent only) ──
    const agents = new Map();
    const agent = (id) => { if (!agents.has(id)) agents.set(id, { id, conversations: 0, questions: 0, answers: 0, errors: 0 }); return agents.get(id); };
    for (const r of all('SELECT agent_id, COUNT(*) AS n FROM conversations WHERE created_at >= ? AND created_at < ? GROUP BY agent_id', from, to)) agent(r.agent_id).conversations = r.n;
    for (const r of all(`SELECT c.agent_id, m.role, COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
                         WHERE m.created_at >= ? AND m.created_at < ? GROUP BY c.agent_id, m.role`, from, to)) {
      const a = agent(r.agent_id);
      if (r.role === 'user') a.questions = r.n;
      else if (r.role === 'assistant') a.answers = r.n;
      else a.errors = r.n;
    }
    const agentRows = [...agents.values()].map((a) => ({ ...a, successRate: pct(a.answers, a.answers + a.errors) }))
      .sort((x, y) => y.questions - x.questions || x.id.localeCompare(y.id));

    // ── activity ──
    const chat = series(), discuss = series();
    for (const r of all("SELECT created_at FROM messages WHERE role = 'user' AND created_at >= ? AND created_at < ?", from, to)) chat[weekIndex(r.created_at)]++;
    let mentions = 0, agentPosts = 0;
    for (const r of all(`SELECT m.created_at, m.agent_id FROM room_messages m JOIN rooms r ON r.id = m.room_id
                         WHERE r.kind = 'channel' AND m.deleted_at IS NULL AND m.created_at >= ? AND m.created_at < ?`, from, to)) {
      discuss[weekIndex(r.created_at)]++;
      if (r.agent_id) agentPosts++;
    }
    mentions = one(`SELECT COUNT(*) AS n FROM room_mentions x JOIN room_messages m ON m.id = x.message_id JOIN rooms r ON r.id = m.room_id
                    WHERE r.kind = 'channel' AND m.deleted_at IS NULL AND m.created_at >= ? AND m.created_at < ?`, from, to).n;

    // ── WhatsApp summaries ──
    const wa = { done: 0, error: 0 };
    for (const r of all("SELECT status, COUNT(*) AS n FROM wa_summaries WHERE created_at >= ? AND created_at < ? AND status IN ('done', 'error') GROUP BY status", from, to)) wa[r.status] = r.n;

    return {
      weeks: weekList, from, to, generatedAt: t,
      tasks: { created, done: taskTotals.done, late: taskTotals.late, open: taskTotals.open, overdue: taskTotals.overdue, onTimeRate: pct(taskTotals.done - taskTotals.late, taskTotals.done), doneWeekly, people: taskRows.sort((a, b) => b.done - a.done || a.name.localeCompare(b.name)) },
      events: { total: ev.total, held: ev.held || 0, cancelled: ev.cancelled || 0, upcoming: ev.upcoming || 0, messages: msgs, deliveryRate: pct(msgs.sent, msgs.sent + msgs.error) },
      agents: { rows: agentRows, questions: agentRows.reduce((s, a) => s + a.questions, 0), errors: agentRows.reduce((s, a) => s + a.errors, 0) },
      activity: { chatWeekly: chat, discussWeekly: discuss, mentions, agentPosts },
      whatsapp: { summariesDone: wa.done, summariesError: wa.error }
    };
  }

  return { summary };
}

module.exports = { createPerformance, weekStart, WEEK_CHOICES };
