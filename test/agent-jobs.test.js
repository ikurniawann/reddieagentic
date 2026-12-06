// EPIC-063: "Berikan tugas". One task for one agent, run once, now or at a set
// time, through the same turn as a chat; the result lands on the row and in a
// conversation of its own.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const { createAgentJobs } = require('../lib/agent-jobs');
const { createAgentDetail } = require('../lib/agent-detail');

const wib = (s) => Date.parse(s + ':00+07:00');
const tickLoop = () => new Promise((r) => setTimeout(r, 20));

async function setup({ reply = () => ({ role: 'assistant', content: 'Selesai: 3 hal.' }), maxOpen = 10 } = {}) {
  const db = openDb(path.join(tempDir(), 't.db'));
  const mk = async (name) => { const u = await auth.createUser(db, { username: name, displayName: name, password: 'rahasia-panjang-1' }); return { id: u.id, username: name, displayName: name, role: 'member' }; };
  const user = await mk('sari'), other = await mk('budi');
  const clock = { t: wib('2026-12-01T12:00') };
  const turns = [];
  let n = 0;
  const api = {
    agentChoices: () => [{ personaId: null }, { personaId: 'p_00000001' }],
    channelTurn: async (o) => {
      turns.push(o);
      const id = 'c' + (++n);
      db.prepare('INSERT INTO conversations (id, user_id, agent_id, title, created_at, updated_at, persona_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, o.user.id, 'reddie', 't', clock.t, clock.t, o.personaId);
      const r = await reply(o);
      return { conversation: { id }, reply: r };
    }
  };
  const events = [];
  const jobs = createAgentJobs({ db, apiFor: () => api, now: () => clock.t, maxOpen, onEvent: (...e) => events.push(e) });
  return { db, user, other, clock, turns, jobs, events };
}

test('a task for now runs once, keeps its result and counts as a run', async () => {
  const { db, user, jobs, turns, events, clock } = await setup();
  const j = jobs.create(user, { agent: 'p_00000001', title: '  Rekap   penjualan ', instruction: 'Rangkum penjualan minggu ini.' });
  assert.deepStrictEqual([j.title, j.personaId, j.dueAt], ['Rekap penjualan', 'p_00000001', null]);
  await tickLoop();
  jobs.tick();   // a tick after it ran must not run it again
  await tickLoop();
  assert.strictEqual(turns.length, 1);
  assert.deepStrictEqual([turns[0].channel, turns[0].personaId, turns[0].conversationId], ['task', 'p_00000001', null]);
  assert.match(turns[0].text, /Tugas dari pemilik akun "Rekap penjualan"[\s\S]*cukup kamu usulkan[\s\S]*\nRangkum penjualan minggu ini\.$/);
  const done = jobs.list(user, 'p_00000001').jobs[0];
  assert.deepStrictEqual([done.status, done.result, done.error, done.conversationId], ['done', 'Selesai: 3 hal.', null, 'c1']);
  assert.strictEqual(db.prepare('SELECT title FROM conversations WHERE id = ?').get('c1').title, 'Tugas: Rekap penjualan');
  const run = db.prepare('SELECT * FROM agent_runs').all();
  assert.deepStrictEqual([run.length, run[0].status, run[0].schedule_id, run[0].title], [1, 'done', null, 'Rekap penjualan']);
  assert.deepStrictEqual(events[0].slice(0, 2), ['agent_job_created', 'sari']);
  assert.strictEqual(jobs.list(user, 'main').jobs.length, 0, 'listed per agent');

  // The agent's page shows it under today.
  const d = createAgentDetail({ db, now: () => clock.t }).detail({ user, agent: { key: 'p_00000001', personaId: 'p_00000001', enabled: true, answers: 0 } });
  assert.deepStrictEqual(d.today.map((x) => [x.id, x.time, x.state]), [['job-' + j.id, '12:00', 'done']]);
  assert.strictEqual(d.performance.totals.runsOk, 1);
});

test('a task for later waits for its time; a failed turn is kept as the reason', async () => {
  const { user, jobs, turns, clock } = await setup({ reply: () => ({ role: 'error', content: 'Agent sibuk.' }) });
  const j = jobs.create(user, { agent: 'main', title: 'Nanti', instruction: 'x', dueAt: clock.t + 3600000 });
  jobs.tick(); await tickLoop();
  assert.strictEqual(turns.length, 0, 'not before its time');
  assert.strictEqual(jobs.list(user).jobs[0].status, 'pending');
  clock.t += 3600000;
  jobs.tick(); await tickLoop();
  const done = jobs.list(user, 'main').jobs.find((x) => x.id === j.id);
  assert.deepStrictEqual([turns.length, done.status, done.error, done.result], [1, 'error', 'Agent sibuk.', null]);
});

test('validation, the open-task cap, cancel and recovery', async () => {
  const { db, user, other, jobs, turns, clock } = await setup({ maxOpen: 2 });
  const bad = (body, re) => assert.throws(() => jobs.create(user, body), re);
  bad(null, /tidak valid/);
  bad({ agent: 'p_deadbeef', title: 'a', instruction: 'b' }, /tidak ada atau sedang istirahat/);
  bad({ agent: 'main', title: ' ', instruction: 'b' }, /judul tugas wajib/);
  bad({ agent: 'main', title: 'a'.repeat(101), instruction: 'b' }, /maksimal 100/);
  bad({ agent: 'main', title: 'a', instruction: '' }, /instruksi tugas wajib/);
  bad({ agent: 'main', title: 'a', instruction: 'b'.repeat(2001) }, /maksimal 2000/);
  bad({ agent: 'main', title: 'a', instruction: 5 }, /harus berupa teks/);
  bad({ agent: 'main', title: 'a', instruction: 'b', dueAt: clock.t - 3600000 }, /sudah lewat/);
  bad({ agent: 'main', title: 'a', instruction: 'b', dueAt: clock.t + 91 * 864e5 }, /90 hari/);
  bad({ agent: 'main', title: 'a', instruction: 'b', dueAt: 'besok' }, /sudah lewat/);

  const later = clock.t + 7200000;
  const one = jobs.create(user, { agent: 'main', title: 'Satu', instruction: 'x', dueAt: later });
  jobs.create(user, { agent: 'main', title: 'Dua', instruction: 'x', dueAt: later });
  bad({ agent: 'main', title: 'Tiga', instruction: 'x', dueAt: later }, /2 tugas yang belum selesai/);
  assert.throws(() => jobs.cancel(other, one.id), /tidak ditemukan/, "someone else's task");
  assert.strictEqual(jobs.cancel(user, one.id).status, 'cancelled');
  assert.throws(() => jobs.cancel(user, one.id), /belum berjalan/);
  clock.t = later;
  jobs.tick(); await tickLoop();
  assert.deepStrictEqual(turns.map((t) => t.text.includes('"Dua"')), [true], 'the cancelled one never runs');

  db.prepare("INSERT INTO agent_jobs (user_id, title, instruction, status, created_at, started_at) VALUES (?, 'Macet', 'x', 'running', ?, ?)").run(user.id, clock.t, clock.t);
  assert.strictEqual(jobs.recover(), 1);
  const stuck = jobs.list(user).jobs.find((x) => x.title === 'Macet');
  assert.deepStrictEqual([stuck.status, /dimulai ulang/.test(stuck.error)], ['error', true]);
});

test('routes: a person gives, lists and cancels only their own tasks', async () => {
  const gw = await startFakeGateway(async () => ({ json: { choices: [{ message: { content: 'Rekap siap.' } }] } }));
  const srv = await startServer([
    { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' },
    { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1', role: 'member' }
  ], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir() });
  try {
    const a = (await srv.login('ilham', 'ilham-password-1')).cookie;
    const b = (await srv.login('irfan', 'irfan-password-1')).cookie;
    assert.strictEqual((await fetch(srv.base + '/api/agent-jobs?agent=main')).status, 401);
    assert.strictEqual((await srv.json(b, 'POST', '/api/agent-jobs', { agent: 'main', title: '', instruction: 'x' })).status, 400);
    let r = await srv.json(b, 'POST', '/api/agent-jobs', { agent: 'main', title: 'Rekap', instruction: 'Rangkum.' });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    let job;
    for (let i = 0; i < 100; i++) {
      job = (await srv.json(b, 'GET', '/api/agent-jobs?agent=main')).body.jobs[0];
      if (job.status === 'done' || job.status === 'error') break;
      await new Promise((d) => setTimeout(d, 50));
    }
    assert.deepStrictEqual([job.status, job.result], ['done', 'Rekap siap.'], JSON.stringify(job));
    assert.match(gw.calls[gw.calls.length - 1].body.messages[0].content, /Tugas dari pemilik akun "Rekap"/);
    const conv = await srv.json(b, 'GET', `/api/conversations/${job.conversationId}`);
    assert.strictEqual(conv.status, 200, 'the result is a conversation the owner can open');
    assert.strictEqual((await srv.json(a, 'GET', '/api/agent-jobs?agent=main')).body.jobs.length, 0, "an admin does not see a member's tasks");

    r = await srv.json(b, 'POST', '/api/agent-jobs', { agent: 'main', title: 'Besok', instruction: 'x', dueAt: Date.now() + 86400000 });
    assert.strictEqual(r.body.job.status, 'pending');
    assert.strictEqual((await srv.json(a, 'POST', `/api/agent-jobs/${r.body.job.id}/cancel`)).status, 404);
    assert.strictEqual((await srv.json(b, 'POST', `/api/agent-jobs/${r.body.job.id}/cancel`)).body.job.status, 'cancelled');
    assert.strictEqual((await srv.json(b, 'POST', `/api/agent-jobs/${job.id}/cancel`)).status, 409);
    const d = await srv.json(b, 'GET', '/api/console-agents/detail/main');
    assert.ok(d.body.today.some((x) => x.id === 'job-' + job.id && x.state === 'done'), JSON.stringify(d.body.today));
  } finally { await srv.stop(); await gw.close(); }
});
