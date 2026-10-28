// EPIC-020 Automation: off by default, one send per day, no spam, admin only.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { openDb } = require('../lib/db');
const { createAutomation } = require('../lib/automation');
const { tempDir, startServer } = require('./helpers');

const at = (s) => Date.parse(s + '+07:00');
const GROUP = '120363000000000001@g.us';

function setup(start = '2026-10-28T07:00:00') {
  const db = openDb(path.join(tempDir(), 'a.db'));
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (1, 'ilham', 'Ilham', 'x', 'admin', 0, 0)").run();
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (2, 'irfan', 'Irfan', 'x', 'member', 0, 0)").run();
  db.prepare("INSERT INTO wa_groups (chat_id, name) VALUES (?, 'Tim HG')").run(GROUP);
  const clock = { t: at(start) };
  const sent = []; const events = []; const failing = { on: false };
  const auto = createAutomation({
    db, now: () => clock.t,
    onEvent: (e, u, d) => events.push([e, d]),
    send: async (to, text) => { if (failing.on) throw new Error('bot mati'); sent.push({ to, text }); }
  });
  const admin = { id: 1, username: 'ilham', role: 'admin' };
  return { db, clock, auto, sent, events, failing, admin };
}
const task = (db, title, due, who = 2, status = 'todo') => db.prepare('INSERT INTO tasks (title, assignee_id, due_date, status, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)').run(title, who, due, status);

test('every automation starts off and nothing is sent', async () => {
  const { auto, sent, clock, db } = setup();
  task(db, 'Rekap', '2026-10-28');
  assert.ok(auto.list().automations.every((a) => !a.enabled && !a.group));
  clock.t = at('2026-10-28T09:00:00');
  await auto.tick();
  assert.strictEqual(sent.length, 0);
});

test('validation: group must be known, time must be HH:MM, group needed to switch on', () => {
  const { auto, admin } = setup();
  const bad = (body, re) => assert.throws(() => auto.update(admin, 'task_digest', body), (e) => e.status === 400 && re.test(e.message), JSON.stringify(body));
  bad({ enabled: true }, /pilih grup/);
  bad({ chatId: '999@g.us' }, /grup tidak dikenal/);
  bad({ chatId: 'bukan-grup' }, /grup tidak dikenal/);
  bad({ chatId: GROUP, time: '25:00' }, /JJ:MM/);
  bad({ enabled: 'ya', chatId: GROUP }, /nyala atau mati/);
  assert.throws(() => auto.update(admin, 'nope', {}), (e) => e.status === 404);
});

test('digest goes out once at its time, listing due-today and late tasks', async () => {
  const { auto, sent, clock, db, admin, events } = setup();
  task(db, 'Rekap absensi', '2026-10-28'); task(db, 'Laporan Q3', '2026-10-25'); task(db, 'Besok saja', '2026-10-29'); task(db, 'Sudah beres', '2026-10-28', 2, 'done');
  auto.update(admin, 'task_digest', { enabled: true, chatId: GROUP, time: '08:00' });
  clock.t = at('2026-10-28T07:59:00'); await auto.tick();
  assert.strictEqual(sent.length, 0, 'not before its time');
  clock.t = at('2026-10-28T08:00:30'); await auto.tick(); await auto.tick();
  assert.strictEqual(sent.length, 1, 'two ticks, one message');
  assert.strictEqual(sent[0].to, GROUP);
  assert.match(sent[0].text, /Rekap absensi/); assert.match(sent[0].text, /Laporan Q3/);
  assert.doesNotMatch(sent[0].text, /Besok saja|Sudah beres/);
  assert.deepStrictEqual(events.at(-1), ['automation_sent', 'task_digest → Tim HG']);
  clock.t = at('2026-10-28T15:00:00'); await auto.tick();
  assert.strictEqual(sent.length, 1, 'not again the same day');
  clock.t = at('2026-10-29T08:01:00'); await auto.tick();
  assert.strictEqual(sent.length, 2, 'next morning the still-open tasks are late, so it goes again');
  assert.match(sent[1].text, /Sudah lewat tenggat \(2\)/);
  db.prepare("UPDATE tasks SET status = 'done'").run();
  clock.t = at('2026-10-30T08:01:00'); await auto.tick();
  assert.strictEqual(sent.length, 2, 'nothing open: nothing sent');
});

test('a "restart" (new instance, same database) does not resend', async () => {
  const { auto, sent, clock, db, admin, events } = setup();
  task(db, 'Rekap', '2026-10-28');
  auto.update(admin, 'task_digest', { enabled: true, chatId: GROUP, time: '08:00' });
  clock.t = at('2026-10-28T08:01:00'); await auto.tick();
  const again = createAutomation({ db, now: () => clock.t, send: async (to, text) => sent.push({ to, text }) });
  await again.tick();
  assert.strictEqual(sent.length, 1);
});

test('switching on after the time has passed waits for the next day', async () => {
  const { auto, sent, clock, db, admin } = setup('2026-10-28T08:30:00');
  task(db, 'Rekap', '2026-10-28'); task(db, 'Lusa', '2026-10-29');
  auto.update(admin, 'task_digest', { enabled: true, chatId: GROUP, time: '08:00' });
  await auto.tick();
  assert.strictEqual(sent.length, 0);
  clock.t = at('2026-10-29T08:00:10'); await auto.tick();
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].text, /Lusa/);
});

test('more than 3 hours late is skipped, not sent', async () => {
  const { auto, sent, clock, db, admin } = setup();
  task(db, 'Rekap', '2026-10-28');
  auto.update(admin, 'task_digest', { enabled: true, chatId: GROUP, time: '08:00' });
  clock.t = at('2026-10-28T14:00:00'); await auto.tick();
  assert.strictEqual(sent.length, 0);
  const last = auto.list().automations.find((a) => a.key === 'task_digest').last;
  assert.strictEqual(last.status, 'skipped'); assert.match(last.error, /terlewat/);
});

test('H-1 lists only tomorrow\'s open tasks', async () => {
  const { auto, sent, clock, db, admin } = setup();
  task(db, 'Besok A', '2026-10-29'); task(db, 'Besok B', '2026-10-29', 1); task(db, 'Hari ini', '2026-10-28'); task(db, 'Besok selesai', '2026-10-29', 2, 'done');
  auto.update(admin, 'task_due_h1', { enabled: true, chatId: GROUP, time: '16:00' });
  clock.t = at('2026-10-28T16:00:05'); await auto.tick();
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].text, /Besok A/); assert.match(sent[0].text, /Besok B/);
  assert.doesNotMatch(sent[0].text, /Hari ini|Besok selesai/);
});

test('a failing bridge retries, gives up after 3, and reports it', async () => {
  const { auto, sent, clock, db, admin, failing, events } = setup();
  task(db, 'Rekap', '2026-10-28');
  auto.update(admin, 'task_digest', { enabled: true, chatId: GROUP, time: '08:00' });
  failing.on = true; clock.t = at('2026-10-28T08:01:00');
  for (let i = 0; i < 6; i++) await auto.tick();
  assert.strictEqual(sent.length, 0);
  const last = auto.list().automations.find((a) => a.key === 'task_digest').last;
  assert.deepStrictEqual([last.status, last.error], ['error', 'bot mati']);
  assert.strictEqual(events.filter((e) => e[0] === 'automation_failed').length, 1);
  assert.strictEqual(db.prepare("SELECT tries FROM automations WHERE key = 'task_digest'").get().tries, 3, 'capped');
});

test('preview shows the text without sending; test goes only to the admin\'s own number', async () => {
  const { auto, sent, db, admin } = setup();
  task(db, 'Rekap', '2026-10-28');
  assert.match(auto.preview('task_digest').text, /Rekap/);
  assert.strictEqual(sent.length, 0);
  await assert.rejects(auto.sendTest(admin, 'task_digest'), (e) => e.status === 400 && /terverifikasi/.test(e.message));
  db.prepare("INSERT INTO user_profiles (user_id, wa_number) VALUES (1, '6281234567890')").run();
  await auto.sendTest(admin, 'task_digest');
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, '6281234567890@s.whatsapp.net');
  assert.match(sent[0].text, /Uji coba/);
});

test('automation API: members may look, only admins change', async () => {
  const srv = await startServer([{ username: 'bos', password: 'bos-password-123', role: 'admin' }, { username: 'cahyo', password: 'cahyo-password-1' }]);
  try {
    assert.strictEqual((await srv.request('/api/automations')).status, 401);
    const admin = (await srv.login('bos', 'bos-password-123')).cookie;
    const member = (await srv.login('cahyo', 'cahyo-password-1')).cookie;
    const listed = await srv.json(member, 'GET', '/api/automations');
    assert.deepStrictEqual(listed.body.automations.map((a) => [a.key, a.enabled]), [['task_digest', false], ['task_due_h1', false]]);
    assert.strictEqual((await srv.json(member, 'PATCH', '/api/automations/task_digest', { enabled: true })).status, 403);
    assert.strictEqual((await srv.json(member, 'POST', '/api/automations/task_digest/test')).status, 403);
    assert.strictEqual((await srv.json(admin, 'PATCH', '/api/automations/task_digest', { enabled: true })).status, 400, 'no group yet');
    assert.strictEqual((await srv.json(admin, 'PATCH', '/api/automations/nope', { time: '09:00' })).status, 404);
    const ok = await srv.json(admin, 'PATCH', '/api/automations/task_digest', { time: '09:30' });
    assert.strictEqual(ok.body.automation.time, '09:30');
    assert.strictEqual((await srv.json(member, 'GET', '/api/automations/task_digest/preview')).status, 200);
  } finally { await srv.stop(); }
});
