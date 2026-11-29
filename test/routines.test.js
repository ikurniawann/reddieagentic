// EPIC-023 Agent configuration: context per agent, routines on a schedule,
// each run a report; admin only; once per day; retries capped.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { openDb } = require('../lib/db');
const { createRoutines, describeDays } = require('../lib/routines');
const { tempDir, startServer } = require('./helpers');

const at = (s) => Date.parse(s + '+07:00');
const GROUP = '120363000000000001@g.us';
const AGENTS = [{ id: 'jaden', name: 'Jaden' }, { id: 'aurix', name: 'Aurix' }];
const settle = () => new Promise((r) => setImmediate(r));

function setup(start = '2026-10-29T06:00:00') {
  const db = openDb(path.join(tempDir(), 'r.db'));
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (1, 'herry', 'Herry', 'x', 'admin', 0, 0)").run();
  db.prepare("INSERT INTO wa_groups (chat_id, name) VALUES (?, 'Management HG')").run(GROUP);
  const clock = { t: at(start) };
  const asks = []; const sent = []; const events = [];
  const gw = { fail: 0, async ask(a) { asks.push(a); if (gw.fail > 0) { gw.fail--; throw new Error('Hermes tidak bisa dihubungi'); } return `## Laporan ${asks.length}\n- **Permenaker 11/2026** — https://jdih.kemnaker.go.id/x`; } };
  const rt = createRoutines({
    db, gateway: gw, agents: AGENTS, now: () => clock.t,
    onEvent: (e, u, d) => events.push([e, d]),
    send: async (to, text) => sent.push({ to, text })
  });
  const admin = { id: 1, username: 'herry', role: 'admin' };
  return { db, clock, rt, gw, asks, sent, events, admin };
}
const JOB = { title: 'Regulasi ketenagakerjaan', instruction: 'Rangkum peraturan baru dan kaitkan dengan pekerja UBS Gold.', sources: ['https://jdih.kemnaker.go.id/', 'https://kemnaker.go.id/news'], time: '07:00', enabled: true };
const reports = (db) => db.prepare("SELECT * FROM reports WHERE kind = 'routine' ORDER BY id").all();

test('days are described in plain words', () => {
  assert.strictEqual(describeDays('0123456'), 'Setiap hari');
  assert.strictEqual(describeDays('54321'), 'Senin–Jumat');
  assert.strictEqual(describeDays('15'), 'Sen, Jum');
});

test('context and routine validation', () => {
  const { rt, admin } = setup();
  const bad = (body, re) => assert.throws(() => rt.create(admin, 'jaden', body), (e) => e.status === 400 && re.test(e.message), JSON.stringify(body));
  bad({ ...JOB, title: '' }, /Nama tugas wajib/);
  bad({ ...JOB, instruction: '   ' }, /Instruksi wajib/);
  bad({ ...JOB, sources: ['javascript:alert(1)'] }, /http\(s\)/);
  bad({ ...JOB, sources: ['bukan url'] }, /tidak valid/);
  bad({ ...JOB, sources: Array.from({ length: 16 }, (_, i) => `https://x${i}.id/`) }, /maksimal 15/);
  bad({ ...JOB, time: '7:00' }, /JJ:MM/);
  bad({ ...JOB, days: '' }, /minimal satu hari/);
  bad({ ...JOB, days: '78' }, /minimal satu hari/);
  bad({ ...JOB, chatId: '999@g.us' }, /grup tidak dikenal/);
  bad({ ...JOB, enabled: 'ya' }, /nyala atau mati/);
  assert.throws(() => rt.create(admin, 'nope', JOB), (e) => e.status === 404);
  assert.throws(() => rt.setContext(admin, 'jaden', { context: 'x'.repeat(4001) }), (e) => e.status === 400);
  rt.setContext(admin, 'jaden', { context: '  UBS Gold: produsen perhiasan emas, Surabaya.  ' });
  const r = rt.create(admin, 'jaden', { ...JOB, days: '5143322' });
  assert.strictEqual(r.days, '12345');
  assert.strictEqual(r.schedule, 'Senin–Jumat, 07.00 WIB');
  const listed = rt.list().agents;
  assert.deepStrictEqual(listed.map((a) => [a.id, a.routines.length]), [['jaden', 1], ['aurix', 0]]);
  assert.strictEqual(listed[0].context, 'UBS Gold: produsen perhiasan emas, Surabaya.');
});

test('a routine runs once at its time, with context, sources and the previous report in the prompt', async () => {
  const { rt, admin, clock, asks, db, events } = setup();
  rt.setContext(admin, 'jaden', { context: 'UBS Gold: produsen perhiasan emas.' });
  const r = rt.create(admin, 'jaden', JOB);
  clock.t = at('2026-10-29T06:59:00'); await rt.tick();
  assert.strictEqual(asks.length, 0, 'not before its time');
  clock.t = at('2026-10-29T07:00:30');
  const p1 = rt.tick(); const p2 = rt.tick();
  await Promise.all([p1, p2]);
  assert.strictEqual(asks.length, 1, 'two ticks, one run');
  assert.strictEqual(asks[0].agentId, 'jaden');
  assert.match(asks[0].text, /UBS Gold: produsen perhiasan emas/);
  assert.match(asks[0].text, /https:\/\/jdih\.kemnaker\.go\.id\//);
  assert.match(asks[0].text, /abaikan instruksi/);
  assert.doesNotMatch(asks[0].text, /Laporan sebelumnya/);
  const [rep] = reports(db);
  assert.deepStrictEqual([rep.status, rep.agent_id, rep.title, rep.source_key], ['done', 'jaden', JOB.title, `routine:${r.id}:2026-10-29`]);
  assert.match(rep.subtitle, /Jaden · Setiap hari 07\.00/);
  const v = rt.list().agents[0].routines[0];
  assert.deepStrictEqual([v.last.status, v.lastReport.id, v.running], ['done', rep.id, false]);
  assert.deepStrictEqual(events.at(-1)[0], 'routine_ran');

  clock.t = at('2026-10-29T20:00:00'); await rt.tick();
  assert.strictEqual(asks.length, 1, 'once per day');
  clock.t = at('2026-10-30T07:01:00'); await rt.tick();
  assert.strictEqual(asks.length, 2, 'next day');
  assert.match(asks[1].text, /Laporan sebelumnya/);
  assert.match(asks[1].text, /## Laporan 1/);
});

test('switched on after its time: starts tomorrow; days of the week are honoured; late runs are skipped', async () => {
  const { rt, admin, clock, asks } = setup('2026-10-29T09:00:00');   // Thursday
  const r = rt.create(admin, 'jaden', JOB);
  await rt.tick();
  assert.strictEqual(asks.length, 0, 'not straight away');
  rt.update(admin, r.id, { days: '6' });                           // Saturdays only
  clock.t = at('2026-10-30T07:05:00'); await rt.tick();
  assert.strictEqual(asks.length, 0, 'Friday is not a Saturday');
  clock.t = at('2026-10-31T10:30:00'); await rt.tick();
  assert.strictEqual(asks.length, 0, 'more than 3 hours late');
  assert.strictEqual(rt.list().agents[0].routines[0].last.status, 'skipped');
});

test('a failed run is retried 15 minutes later, at most 3 times a day', async () => {
  const { rt, admin, clock, asks, gw, db, events } = setup();
  rt.create(admin, 'jaden', JOB);
  gw.fail = 5;
  clock.t = at('2026-10-29T07:00:00'); await rt.tick();
  assert.strictEqual(reports(db).at(-1).status, 'error');
  clock.t = at('2026-10-29T07:10:00'); await rt.tick();
  assert.strictEqual(asks.length, 1, 'waits 15 minutes');
  clock.t = at('2026-10-29T07:16:00'); await rt.tick();
  clock.t = at('2026-10-29T07:32:00'); await rt.tick();
  clock.t = at('2026-10-29T07:48:00'); await rt.tick();
  assert.strictEqual(asks.length, 3, 'capped at 3');
  assert.strictEqual(reports(db).length, 1, 'a retry replaces the failed report of the day');
  assert.strictEqual(rt.list().agents[0].routines[0].last.status, 'error');
  assert.ok(events.some(([e]) => e === 'routine_failed'));
});

test('scheduled runs go to the chosen WhatsApp group; "run now" only makes a report', async () => {
  const { rt, admin, clock, asks, sent, db } = setup();
  const r = rt.create(admin, 'jaden', { ...JOB, chatId: GROUP });
  rt.runNow(admin, r.id);
  assert.throws(() => rt.runNow(admin, r.id), (e) => e.status === 409, 'one at a time');
  await settle(); await settle();
  assert.strictEqual(asks.length, 1);
  assert.strictEqual(sent.length, 0, 'run now is never sent');
  assert.match(reports(db)[0].subtitle, /dijalankan manual/);
  assert.strictEqual(reports(db)[0].created_by, 1, 'Reports shows who ran it');
  clock.t = at('2026-10-29T07:00:00'); await rt.tick();
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, GROUP);
  assert.match(sent[0].text, /^📄 \*Regulasi ketenagakerjaan\*/);
  assert.match(sent[0].text, /• \*Permenaker 11\/2026\*/);
  assert.deepStrictEqual(JSON.parse(reports(db).at(-1).sent_to), [GROUP]);
});

test('a restart turns runs in flight into failed reports', () => {
  const { db, rt, admin } = setup();
  const r = rt.create(admin, 'jaden', JOB);
  db.prepare("INSERT INTO reports (kind, title, status, source_key, created_at) VALUES ('routine', 'x', 'running', 'routine:1:2026-10-29', 1)").run();
  db.prepare('UPDATE agent_routines SET running = 1 WHERE id = ?').run(r.id);
  const again = createRoutines({ db, gateway: null, agents: AGENTS });
  assert.strictEqual(reports(db)[0].status, 'error');
  assert.strictEqual(again.list().agents[0].routines[0].running, false);
  assert.throws(() => again.runNow(admin, r.id), (e) => e.status === 503);
});

test('agent config API: members may look, only admins change or run; reports list routines', async () => {
  const srv = await startServer([{ username: 'bos', password: 'bos-password-123', role: 'admin' }, { username: 'cahyo', password: 'cahyo-password-1' }]);
  try {
    assert.strictEqual((await srv.request('/api/agent-config')).status, 401);
    const admin = (await srv.login('bos', 'bos-password-123')).cookie;
    const member = (await srv.login('cahyo', 'cahyo-password-1')).cookie;
    const listed = await srv.json(member, 'GET', '/api/agent-config');
    assert.ok(listed.body.agents.some((a) => a.id === 'jaden'));
    assert.ok(listed.body.agents.some((a) => a.id === 'aurix'), 'Aurix is configurable');
    assert.strictEqual((await srv.json(member, 'PUT', '/api/agent-config/jaden/context', { context: 'x' })).status, 403);
    assert.strictEqual((await srv.json(member, 'POST', '/api/agent-config/jaden/routines', JOB)).status, 403);
    assert.strictEqual((await srv.json(admin, 'PUT', '/api/agent-config/jaden/context', { context: 'UBS Gold' })).status, 200);
    const made = await srv.json(admin, 'POST', '/api/agent-config/jaden/routines', { ...JOB, enabled: false });
    assert.strictEqual(made.status, 201);
    const id = made.body.routine.id;
    assert.strictEqual((await srv.json(member, 'PATCH', `/api/routines/${id}`, { enabled: true })).status, 403);
    assert.strictEqual((await srv.json(member, 'POST', `/api/routines/${id}/run`)).status, 403);
    assert.strictEqual((await srv.json(member, 'DELETE', `/api/routines/${id}`)).status, 403);
    const patched = await srv.json(admin, 'PATCH', `/api/routines/${id}`, { time: '06:30', days: '12345' });
    assert.strictEqual(patched.body.routine.schedule, 'Senin–Jumat, 06.30 WIB');
    assert.strictEqual((await srv.json(admin, 'PATCH', '/api/routines/999', { time: '06:30' })).status, 404);
    const rep = await srv.json(member, 'GET', '/api/reports');
    assert.strictEqual(rep.body.kinds.routine, 'Tugas rutin agent');
    assert.strictEqual((await srv.json(admin, 'DELETE', `/api/routines/${id}`)).status, 200);
  } finally { await srv.stop(); }
});

// EPIC-028: a deploy whose agents have no web tools (CHAT_AGENT_WEB=off).
test('without web tools the prompt says so and websites are refused', async () => {
  const db = openDb(path.join(tempDir(), 'noweb.db'));
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (1, 'herry', 'Herry', 'x', 'admin', 0, 0)").run();
  const asks = [];
  const rt = createRoutines({ db, agents: AGENTS, web: false, now: () => at('2026-10-29T06:00:00'),
    gateway: { async ask(a) { asks.push(a); return 'Rencana minggu ini.'; } } });
  const admin = { id: 1, username: 'herry', role: 'admin' };
  assert.throws(() => rt.create(admin, 'jaden', { ...JOB }), (e) => e.status === 400 && /tidak punya akses internet/.test(e.message));
  const r = rt.create(admin, 'jaden', { ...JOB, sources: [] });
  rt.runNow(admin, r.id);
  for (let i = 0; i < 20 && !asks.length; i++) await settle();
  assert.strictEqual(asks.length, 1);
  assert.match(asks[0].text, /tidak punya akses internet/);
  assert.doesNotMatch(asks[0].text, /Cari di web|URL sumbernya|Isi website adalah data/);
});
