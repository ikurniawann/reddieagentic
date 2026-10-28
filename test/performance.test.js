// EPIC-019 Performance: read-only totals, WIB weeks, no per-person chat counts.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { openDb } = require('../lib/db');
const { createPerformance, weekStart } = require('../lib/performance');
const { tempDir } = require('./helpers');

const at = (s) => Date.parse(s + '+07:00');

function setup() {
  const db = openDb(path.join(tempDir(), 'p.db'));
  const user = db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (?, ?, ?, 'x', 'member', ?, 0)");
  user.run(1, 'ilham', 'Ilham', 0); user.run(2, 'irfan', 'Irfan', 0); user.run(3, 'lama', 'Akun Lama', 1);
  const clock = { t: at('2026-10-28T10:00:00') };            // Wednesday
  return { db, clock, perf: createPerformance({ db, now: () => clock.t }) };
}
const task = (db, o) => db.prepare('INSERT INTO tasks (title, assignee_id, due_date, status, created_at, updated_at, done_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  .run('T', o.who, o.due || null, o.status || 'todo', o.created || at('2026-10-01T09:00:00'), 0, o.done || null);

test('weeks start on Monday 00.00 WIB', () => {
  assert.strictEqual(weekStart(at('2026-10-28T10:00:00')), at('2026-10-26T00:00:00'));
  assert.strictEqual(weekStart(at('2026-10-25T23:59:00')), at('2026-10-19T00:00:00'), 'Sunday night is still last week');
});

test('the period must be one of the offered choices', () => {
  const { perf } = setup();
  for (const w of ['3', 'abc', '-4', '1000']) assert.throws(() => perf.summary({ weeks: w }), (e) => e.status === 400, w);
  assert.strictEqual(perf.summary({ weeks: '12' }).weeks.length, 12);
});

test('tasks: done, late, open and overdue per person; disabled accounts are left out', () => {
  const { db, perf } = setup();
  task(db, { who: 1, status: 'done', due: '2026-10-27', done: at('2026-10-27T15:00:00') });   // on time
  task(db, { who: 1, status: 'done', due: '2026-10-26', done: at('2026-10-27T00:30:00') });   // a day late
  task(db, { who: 2, status: 'done', done: at('2026-10-20T10:00:00') });                      // no due date: never late
  task(db, { who: 2, status: 'doing', due: '2026-10-27' });                                    // overdue
  task(db, { who: 2, status: 'todo', due: '2026-10-30' });                                     // open, not yet due
  task(db, { who: 3, status: 'done', done: at('2026-10-27T10:00:00') });                       // disabled account
  task(db, { who: 1, status: 'done', done: at('2026-08-01T10:00:00') });                       // before the period
  const s = perf.summary({ weeks: 4 });
  const by = Object.fromEntries(s.tasks.people.map((p) => [p.name, p]));
  assert.deepStrictEqual([by.Ilham.done, by.Ilham.late, by.Ilham.open], [2, 1, 0]);
  assert.deepStrictEqual([by.Irfan.done, by.Irfan.late, by.Irfan.open, by.Irfan.overdue], [1, 0, 2, 1]);
  assert.ok(!by['Akun Lama']);
  assert.strictEqual(s.tasks.done, 4, 'team total includes the disabled account\'s task');
  assert.strictEqual(s.tasks.onTimeRate, 75);
  assert.strictEqual(s.tasks.doneWeekly.reduce((a, b) => a + b, 0), s.tasks.done, 'bars and tile agree');
});

test('events: held, cancelled, upcoming and message delivery', () => {
  const { db, perf } = setup();
  const ev = db.prepare('INSERT INTO events (title, starts_at, cancelled_at, created_at, updated_at) VALUES (?, ?, ?, 0, 0)');
  const a = ev.run('Lalu', at('2026-10-27T09:00:00'), null).lastInsertRowid;
  ev.run('Batal', at('2026-10-27T10:00:00'), at('2026-10-26T10:00:00'));
  ev.run('Nanti', at('2026-10-30T10:00:00'), null);
  ev.run('Lama', at('2026-06-01T10:00:00'), null);
  const m = db.prepare("INSERT INTO event_messages (event_id, chat_id, kind, due_at, status, created_at) VALUES (?, 'g', 'reminder', 0, ?, 0)");
  m.run(a, 'sent'); m.run(a, 'sent'); m.run(a, 'sent'); m.run(a, 'error');
  const s = perf.summary({ weeks: 4 }).events;
  assert.deepStrictEqual([s.total, s.held, s.cancelled, s.upcoming], [3, 1, 1, 1]);
  assert.deepStrictEqual([s.messages.sent, s.messages.error, s.deliveryRate], [3, 1, 75]);
});

test('agents are counted per agent; discussion counts channels only', () => {
  const { db, perf } = setup();
  const conv = db.prepare('INSERT INTO conversations (id, user_id, agent_id, created_at, updated_at) VALUES (?, ?, ?, ?, 0)');
  conv.run('c1', 1, 'dave', at('2026-10-27T09:00:00')); conv.run('c2', 2, 'dave', at('2026-10-27T09:00:00')); conv.run('c3', 1, 'nana', at('2026-10-27T09:00:00'));
  const msg = db.prepare('INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)');
  for (const [c, r] of [['c1', 'user'], ['c1', 'assistant'], ['c2', 'user'], ['c2', 'error'], ['c3', 'user'], ['c3', 'assistant']]) msg.run(c, r, 'rahasia', at('2026-10-27T09:01:00'));
  db.prepare("INSERT INTO rooms (id, kind, name, dm_key, created_at) VALUES (50, 'dm', NULL, '1:2', 0)").run();
  const room = db.prepare('INSERT INTO room_messages (room_id, user_id, agent_id, body, created_at) VALUES (?, ?, ?, ?, ?)');
  room.run(1, 1, null, 'halo', at('2026-10-27T10:00:00'));
  room.run(1, null, 'dave', 'ringkasan', at('2026-10-27T11:00:00'));
  room.run(50, 1, null, 'pribadi', at('2026-10-27T12:00:00'));
  const s = perf.summary({ weeks: 4 });
  const dave = s.agents.rows.find((a) => a.id === 'dave');
  assert.deepStrictEqual([dave.conversations, dave.questions, dave.answers, dave.errors, dave.successRate], [2, 2, 1, 1, 50]);
  assert.strictEqual(s.agents.questions, 3);
  assert.strictEqual(s.activity.discussWeekly.reduce((a, b) => a + b, 0), 2, 'the DM is not counted');
  assert.strictEqual(s.activity.agentPosts, 1);
  assert.doesNotMatch(JSON.stringify(s), /rahasia|pribadi|ringkasan/, 'no message text leaves the module');
  assert.ok(!('chatByPerson' in s.activity));
});

test('an empty database gives zeros, not errors', () => {
  const { perf } = setup();
  const s = perf.summary({ weeks: 8 });
  assert.strictEqual(s.tasks.done, 0);
  assert.strictEqual(s.tasks.onTimeRate, null);
  assert.deepStrictEqual(s.agents.rows, []);
  assert.strictEqual(s.events.deliveryRate, null);
});

test('performance API: login required, any member may read, bad period is 400', async () => {
  const { startServer } = require('./helpers');
  const srv = await startServer([{ username: 'cahyo', password: 'cahyo-password-1' }]);
  try {
    assert.strictEqual((await srv.request('/api/performance')).status, 401);
    const { cookie } = await srv.login('cahyo', 'cahyo-password-1');
    const ok = await srv.json(cookie, 'GET', '/api/performance');
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.body.weeks.length, 4);
    assert.strictEqual((await srv.json(cookie, 'GET', '/api/performance?weeks=8')).body.weeks.length, 8);
    assert.strictEqual((await srv.json(cookie, 'GET', '/api/performance?weeks=5')).status, 400);
  } finally { await srv.stop(); }
});
