// EPIC-061: the page of one agent. Its overview, performance and activity log
// are counted from recorded chats, schedule runs, files and requests.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const { createAgentDetail } = require('../lib/agent-detail');
const { createAgentSchedules } = require('../lib/agent-schedules');

// 2026-12-01 is a Tuesday. WIB = UTC+7.
const wib = (s) => Date.parse(s + ':00+07:00');

async function setup() {
  const db = openDb(path.join(tempDir(), 't.db'));
  const u = await auth.createUser(db, { username: 'sari', displayName: 'Sari', password: 'rahasia-panjang-1' });
  const user = { id: u.id, username: 'sari', displayName: 'Sari', role: 'admin' };
  const clock = { t: wib('2026-12-01T12:00') };
  const msg = (cid, role, at) => db.prepare('INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(cid, role, 'x', at);
  const conv = (id, personaId) => db.prepare('INSERT INTO conversations (id, user_id, agent_id, title, created_at, updated_at, persona_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, user.id, 'reddie', 't', clock.t, clock.t, personaId);
  return { db, user, clock, msg, conv, d: createAgentDetail({ db, now: () => clock.t }) };
}
const AGENT = { key: 'p_00000001', personaId: 'p_00000001', name: 'Jessie', persona: 'Bantu CEO.', style: null, avatar: null, enabled: true, supervisor: '', answers: 3 };

test('performance counts replies, failed turns and schedule runs per WIB day', async () => {
  const { db, user, msg, conv, d } = await setup();
  conv('c1', 'p_00000001'); conv('c2', 'p_0000000f'); conv('c3', null);
  msg('c1', 'assistant', wib('2026-12-01T08:00'));
  msg('c1', 'assistant', wib('2026-11-30T23:30'));   // Monday in WIB
  msg('c1', 'error', wib('2026-11-30T09:00'));
  msg('c1', 'assistant', wib('2026-11-24T10:00'));   // previous period
  msg('c1', 'user', wib('2026-12-01T08:00'));        // not counted
  msg('c2', 'assistant', wib('2026-12-01T08:00'));   // another agent
  msg('c3', 'assistant', wib('2026-12-01T08:00'));   // the main agent
  const run = (status, at, title = 'Briefing') => db.prepare(`INSERT INTO agent_runs (user_id, persona_id, schedule_id, title, status, error, started_at, finished_at)
    VALUES (?, 'p_00000001', 1, ?, ?, ?, ?, ?)`).run(user.id, title, status, status === 'error' ? 'Agent sibuk.' : null, at, at + 1000);
  run('done', wib('2026-12-01T07:30')); run('error', wib('2026-11-29T07:30'));

  const out = d.detail({ user, agent: AGENT, days: 7 });
  assert.strictEqual(out.performance.series.length, 7);
  assert.deepStrictEqual([out.from, out.to], ['2026-11-25', '2026-12-01']);
  const t = out.performance.totals;
  assert.deepStrictEqual([t.answers, t.failed, t.prevAnswers, t.runs, t.runsOk, t.runsFail], [2, 1, 1, 2, 1, 1]);
  assert.strictEqual(out.performance.successRate, 66.7);
  const day = (date) => out.performance.series.find((s) => s.date === date);
  assert.deepStrictEqual([day('2026-12-01').answers, day('2026-12-01').runsOk, day('2026-12-01').day], [1, 1, 'Sel']);
  assert.deepStrictEqual([day('2026-11-30').answers, day('2026-11-30').failed], [1, 1]);
  assert.strictEqual(day('2026-11-29').runsFail, 1);
  assert.ok(out.activity.some((a) => a.kind === 'run' && !a.ok && a.note === 'Agent sibuk.'));

  const main = d.detail({ user, agent: { key: 'main', personaId: null, baseAgentId: 'reddie', enabled: true, answers: 1 }, days: 30 });
  assert.strictEqual(main.performance.totals.answers, 1, 'the main agent counts only conversations without a console agent');
  assert.strictEqual(main.performance.series.length, 30);
  assert.throws(() => d.detail({ user, agent: AGENT, days: 5 }), /periode harus 7 atau 30 hari/);
  assert.strictEqual(d.detail({ user, agent: { ...AGENT, personaId: 'p_000000aa', key: 'p_000000aa' } }).performance.successRate, null, 'no attempts: no rate, not 0% or 100%');
});

test('overview: today, checklist, attention and activity come from real rows', async () => {
  const { db, user, clock, d } = await setup();
  const sched = (title, time, days, extra = {}) => db.prepare(`INSERT INTO agent_schedules (user_id, persona_id, title, instruction, run_time, days, enabled, last_run_at, last_status, last_error, created_at, updated_at)
    VALUES (?, 'p_00000001', ?, 'x', ?, ?, ?, ?, ?, ?, ?, ?)`).run(user.id, title, time, days, extra.enabled === 0 ? 0 : 1, extra.at || null, extra.status || null, extra.error || null, clock.t, clock.t);
  sched('Briefing', '08:00', '12345', { at: wib('2026-12-01T08:00'), status: 'done' });
  sched('Rekap', '16:00', '0123456');
  sched('Follow-up', '10:00', '2', { at: wib('2026-12-01T10:00'), status: 'error', error: 'Agent sibuk.' });
  sched('Terlewat', '09:00', '2', { at: wib('2026-11-24T09:00'), status: 'done' });
  sched('Akhir pekan', '09:00', '06');
  sched('Mati', '09:00', '2', { enabled: 0 });
  const files = [
    { name: 'a.pdf', originalName: 'SOP.pdf', size: 2000, modified: wib('2026-12-01T09:00'), source: 'upload' },
    { name: 'b.md', originalName: 'Rekap.md', size: 900, modified: wib('2026-11-30T09:00'), source: 'agent' },
    { name: 'c.md', originalName: 'Lama.md', size: 900, modified: wib('2026-10-01T09:00'), source: 'agent' }
  ];
  const requests = [
    { id: 'cr_1', status: 'pending', title: 'Kontrol browser', createdAt: wib('2026-12-01T11:00') },
    { id: 'cr_2', status: 'approved', title: 'Akses internet', createdAt: wib('2026-11-30T11:00'), decidedAt: wib('2026-11-30T12:00'), decidedBy: 'sari' }
  ];
  const out = d.detail({ user, agent: AGENT, files, requests, options: [{ id: 'web', on: true }], schedulesAvailable: true });

  assert.deepStrictEqual(out.today.map((x) => [x.title, x.state]), [['Briefing', 'done'], ['Terlewat', 'waiting'], ['Follow-up', 'error'], ['Rekap', 'scheduled']]);
  assert.deepStrictEqual(out.stats, { answers: 3, schedules: 5, knowledge: 3 });
  const item = (id) => out.checklist.items.find((i) => i.id === id);
  assert.deepStrictEqual(['persona', 'style', 'supervisor', 'caps', 'knowledge', 'schedule', 'chat'].map((i) => item(i).done), [true, false, false, true, true, true, true]);
  assert.deepStrictEqual([out.checklist.done, out.checklist.total, out.checklist.percent], [5, 7, 71]);
  assert.deepStrictEqual(out.attention.map((x) => x.kind), ['requests', 'schedule', 'setup']);
  assert.strictEqual(out.performance.totals.outputs, 1, 'only files the agent made in the period');
  assert.strictEqual(out.performance.totals.pending, 1);
  assert.deepStrictEqual(out.outputs.map((f) => f.originalName), ['Rekap.md', 'Lama.md']);
  assert.strictEqual(out.activity[0].text, 'Mengajukan kemampuan: Kontrol browser');
  assert.ok(out.activity.some((a) => a.kind === 'decision' && a.ok && a.note === 'oleh sari'));
  assert.ok(out.activity.every((a, i, l) => !i || l[i - 1].at >= a.at), 'newest first');

  const resting = d.detail({ user, agent: { ...AGENT, enabled: false }, schedulesAvailable: false });
  assert.strictEqual(resting.attention[0].kind, 'resting');
  assert.ok(!resting.checklist.items.some((i) => i.id === 'schedule'), 'no schedule step where schedules do not exist');
});

test('every run of a schedule is kept in agent_runs', async () => {
  const db = openDb(path.join(tempDir(), 't.db'));
  const u = await auth.createUser(db, { username: 't-1', displayName: 'Sari', password: 'rahasia-panjang-1' });
  const user = { id: u.id, username: u.username, displayName: 'Sari', role: 'admin' };
  let reply = { role: 'assistant', content: 'Ini ringkasannya.' };
  const api = { agentChoices: () => [{ personaId: 'p_kopita', name: 'Kopita' }], channelTurn: async () => ({ conversation: { id: 'c_sched' }, reply }) };
  const clock = { t: wib('2026-12-01T07:00') };
  db.prepare('INSERT INTO conversations (id, user_id, agent_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run('c_sched', user.id, 'reddie', 't', clock.t, clock.t);
  const s = createAgentSchedules({ db, apiFor: () => api, now: () => clock.t, maxPerUser: 2 });
  const id = s.create(user, { title: 'Ringkasan pagi', instruction: 'Tiga prioritas.', time: '07:30', days: '12345', personaId: 'p_kopita' }).schedules[0].id;
  const settle = () => new Promise((r) => setTimeout(r, 20));
  s.runNow(user, id); await settle();
  reply = { role: 'error', content: 'Agent tidak menjawab.' };
  clock.t += 60000; s.runNow(user, id); await settle();
  const rows = db.prepare('SELECT * FROM agent_runs ORDER BY id').all();
  assert.deepStrictEqual(rows.map((r) => [r.persona_id, r.schedule_id, r.title, r.status, r.error, r.conversation_id]),
    [['p_kopita', id, 'Ringkasan pagi', 'done', null, 'c_sched'], ['p_kopita', id, 'Ringkasan pagi', 'error', 'Agent tidak menjawab.', 'c_sched']]);
  s.remove(user, id);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM agent_runs').get().n, 2, 'history outlives the schedule');
});

test('GET /api/console-agents/detail: signed in, a known agent, a valid period', async () => {
  const gw = await startFakeGateway(async () => ({ json: { choices: [{ message: { content: 'Halo.' } }] } }));
  const srv = await startServer([{ username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' }],
    { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir() });
  try {
    assert.strictEqual((await fetch(srv.base + '/api/console-agents/detail/main')).status, 401);
    const a = (await srv.login('ilham', 'ilham-password-1')).cookie;
    const conv = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;
    await srv.json(a, 'POST', `/api/conversations/${conv.id}/messages`, { text: 'Halo' });
    let r;
    for (let i = 0; i < 60; i++) {
      r = await srv.json(a, 'GET', '/api/console-agents/detail/main');
      if (r.body.stats && r.body.stats.answers) break;
      await new Promise((res) => setTimeout(res, 50));
    }
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.deepStrictEqual([r.body.agent.id, r.body.agent.name, r.body.agent.editable, r.body.days], ['main', 'Reddie', false, 7]);
    assert.strictEqual(r.body.stats.answers, 1);
    assert.strictEqual(r.body.performance.totals.answers, 1);
    assert.ok(!('profile' in r.body.agent) && !('baseAgentId' in r.body.agent));
    assert.ok(r.body.checklist.items.find((i) => i.id === 'chat').done);
    assert.strictEqual((await srv.json(a, 'GET', '/api/console-agents/detail/main?days=30')).body.performance.series.length, 30);
    assert.strictEqual((await srv.json(a, 'GET', '/api/console-agents/detail/main?days=5')).status, 400);
    assert.strictEqual((await srv.json(a, 'GET', '/api/console-agents/detail/p_deadbeef')).status, 404);
  } finally { await srv.stop(); await gw.close(); }
});
