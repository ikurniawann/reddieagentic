// EPIC-068: thumbs on an answer, notices for the owner, and a goal a
// supervisor agent splits among its direct reports.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const { createAgentJobs } = require('../lib/agent-jobs');
const { createAgentDetail } = require('../lib/agent-detail');
const { createOwnerNotices } = require('../lib/owner-notices');
const { createOwnerDigest } = require('../lib/owner-digest');
const { createAgentDelegations, parsePlan } = require('../lib/agent-delegations');

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timed out waiting'); await wait(20); } };
const client = (srv, cookie) => async (method, p, body) => {
  const r = await fetch(srv.base + p, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: srv.base }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};

async function setup({ reply, maxPerHour = 6 } = {}) {
  const db = openDb(path.join(tempDir(), 't.db'));
  const mk = async (name) => { const u = await auth.createUser(db, { username: name, displayName: name, password: 'rahasia-panjang-1' }); return { id: u.id, username: name, displayName: name, role: 'member' }; };
  const user = await mk('sari'), other = await mk('budi');
  const clock = { t: Date.parse('2026-12-08T12:00:00+07:00') };
  const turns = [];
  let n = 0;
  const team = [
    { personaId: 'p_0000000a', name: 'Kepala Sales', supervisor: '' },
    { personaId: 'p_0000000b', name: 'Riset', supervisor: 'kepala sales' },
    { personaId: 'p_0000000c', name: 'Penulis', supervisor: ' Kepala  Sales ' },
    { personaId: 'p_0000000d', name: 'Lain', supervisor: 'Orang Luar' }
  ];
  const api = {
    agentChoices: () => team,
    channelTurn: async (o) => {
      turns.push(o);
      let id = o.conversationId;
      if (!id) {
        id = 'c' + (++n);
        db.prepare('INSERT INTO conversations (id, user_id, agent_id, title, created_at, updated_at, persona_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, o.user.id, 'reddie', 't', clock.t, clock.t, o.personaId);
      }
      return { conversation: { id }, reply: await reply(o) };
    }
  };
  const sent = [];
  const notices = createOwnerNotices({ db, now: () => clock.t, publicUrl: 'https://console.example', maxPerHour });
  notices.addSender('telegram', async (userId, text) => { sent.push({ userId, text }); return true; }, () => true);
  const jobs = createAgentJobs({ db, apiFor: () => api, now: () => clock.t, notices });
  const delegations = createAgentDelegations({ db, apiFor: () => api, jobs, notices, now: () => clock.t });
  return { db, user, other, clock, turns, jobs, delegations, notices, sent, team };
}

test('parsePlan: reads the list out of prose, keeps only known reports, one part each', () => {
  const reports = [{ personaId: 'p_1', name: 'Riset' }, { personaId: 'p_2', name: 'Penulis' }];
  const text = 'Baik, ini pembagiannya:\n```json\n[{"agent":"riset","tugas":"Cari data."},{"agent":"Orang Lain","tugas":"x"},{"agent":"Riset","tugas":"dua kali"},{"agent":"Penulis","tugas":""}]\n```';
  assert.deepStrictEqual(parsePlan(text, reports), [{ personaId: 'p_1', name: 'Riset', task: 'Cari data.' }]);
  assert.deepStrictEqual(parsePlan('Saya kerjakan sendiri saja.', reports), []);
  assert.deepStrictEqual(parsePlan('[bukan json]', reports), []);
});

test('delegation: the supervisor splits, each report works, the supervisor reports, the owner hears once', async () => {
  const { user, other, delegations, turns, sent, notices, db } = await setup({
    reply: (o) => {
      if (o.via === 'Delegasi' && !o.conversationId) return { role: 'assistant', content: '[{"agent":"Riset","tugas":"Kumpulkan angka penjualan."},{"agent":"Penulis","tugas":"Tulis draf pesan."}]' };
      if (o.via === 'Delegasi') return { role: 'assistant', content: 'Laporan: dua bagian selesai.' };
      return { role: 'assistant', content: 'Hasil ' + o.personaId };
    }
  });
  const d = delegations.create(user, { agent: 'p_0000000a', goal: 'Siapkan rekap penjualan' });
  assert.strictEqual(d.status, 'planning');
  const done = await until(() => { const x = delegations.get(user, d.id); return x.status === 'done' && x; });
  assert.strictEqual(done.result, 'Laporan: dua bagian selesai.');
  assert.deepStrictEqual(done.parts.map((p) => [p.name, p.status]), [['Riset', 'done'], ['Penulis', 'done']]);
  // plan turn, two parts, summary turn; the summary continues the plan's conversation
  assert.strictEqual(turns.length, 4);
  assert.deepStrictEqual(turns.filter((t) => t.via === 'Tugas').map((t) => t.personaId).sort(), ['p_0000000b', 'p_0000000c']);
  assert.match(turns.find((t) => t.personaId === 'p_0000000b').text, /atasanmu, Kepala Sales[\s\S]*Kumpulkan angka penjualan\./);
  const summary = turns[turns.length - 1];
  assert.strictEqual(summary.conversationId, done.conversationId);
  assert.match(summary.text, /### Riset \(selesai\)\nHasil p_0000000b/);
  assert.ok(turns.filter((t) => t.via === 'Delegasi').every((t) => t.allowLocal === false));
  // one notice for the whole delegation, none per part
  const list = notices.list(user).notices;
  assert.deepStrictEqual(list.map((x) => x.kind), ['delegation']);
  assert.match(list[0].body, /2 dari 2 bagian selesai/);
  assert.strictEqual(sent.length, 1);
  assert.ok(!sent[0].text.includes('Laporan: dua bagian'), 'the answer itself never leaves the console');
  assert.throws(() => delegations.get(other, d.id), /tidak ditemukan/);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM agent_runs').get().n, 2);
});

test('delegation: no usable plan gives every report the whole goal; a failed part is reported as failed', async () => {
  const { user, delegations, turns } = await setup({
    reply: (o) => {
      if (o.via === 'Delegasi' && !o.conversationId) return { role: 'assistant', content: 'Saya bagi rata saja ya.' };
      if (o.via === 'Delegasi') return { role: 'assistant', content: 'Satu selesai, satu gagal.' };
      return o.personaId === 'p_0000000c' ? { role: 'error', content: 'Hermes mati' } : { role: 'assistant', content: 'Beres' };
    }
  });
  const d = delegations.create(user, { agent: 'p_0000000a', goal: 'Cek stok gudang' });
  const done = await until(() => { const x = delegations.get(user, d.id); return x.status === 'done' && x; });
  assert.deepStrictEqual(done.parts.map((p) => [p.name, p.task, p.status]), [['Riset', 'Cek stok gudang', 'done'], ['Penulis', 'Cek stok gudang', 'error']]);
  assert.match(turns[turns.length - 1].text, /### Penulis \(gagal\)\nGagal: Hermes mati/);
});

test('delegation retry (EPIC-069): only the failed part runs again, then the supervisor reports again', async () => {
  let dewiFails = true;
  const { user, other, delegations, turns } = await setup({
    reply: (o) => {
      if (o.via === 'Delegasi' && !o.conversationId) return { role: 'assistant', content: '[{"agent":"Riset","tugas":"A"},{"agent":"Penulis","tugas":"B"}]' };
      if (o.via === 'Delegasi') return { role: 'assistant', content: 'Laporan ke-' + turns.filter((t) => t.via === 'Delegasi' && t.conversationId).length };
      return o.personaId === 'p_0000000c' && dewiFails ? { role: 'error', content: 'Hermes mati' } : { role: 'assistant', content: 'Beres ' + o.personaId };
    }
  });
  const d = delegations.create(user, { agent: 'p_0000000a', goal: 'Cek stok' });
  const first = await until(() => { const x = delegations.get(user, d.id); return x.status === 'done' && x; });
  assert.deepStrictEqual(first.parts.map((p) => p.status), ['done', 'error']);
  assert.throws(() => delegations.retry(user, d.id, 'p_0000000b'), /hanya bagian yang gagal/);
  assert.throws(() => delegations.retry(user, d.id, 'p_zzzzzzzz'), /bagian tidak ditemukan/);
  assert.throws(() => delegations.retry(other, d.id, 'p_0000000c'), /tidak ditemukan/);
  dewiFails = false;
  const before = turns.length;
  assert.strictEqual(delegations.retry(user, d.id, 'p_0000000c').status, 'working');
  const second = await until(() => { const x = delegations.get(user, d.id); return x.status === 'done' && x.result === 'Laporan ke-2' && x; });
  assert.deepStrictEqual(second.parts.map((p) => p.status), ['done', 'done']);
  const added = turns.slice(before);
  assert.deepStrictEqual(added.map((t) => [t.via, t.personaId]), [['Tugas', 'p_0000000c'], ['Delegasi', 'p_0000000a']]);
  assert.match(added[0].text, /Percobaan sebelumnya gagal/);
  assert.match(added[1].text, /### Penulis \(selesai\)\nBeres p_0000000c/);
});

test('delegation: refused without reports or a goal; a failed plan ends as error', async () => {
  const { user, delegations, notices } = await setup({ reply: () => ({ role: 'error', content: 'Agent sedang istirahat' }) });
  assert.throws(() => delegations.create(user, { agent: 'p_0000000b', goal: 'x' }), /belum punya bawahan/);
  assert.throws(() => delegations.create(user, { agent: 'p_0000000a', goal: '   ' }), /wajib diisi/);
  assert.throws(() => delegations.create(user, { agent: 'p_zzzzzzzz', goal: 'x' }), /tidak ada/);
  assert.throws(() => delegations.create(user, { agent: 'p_0000000a', goal: 'x'.repeat(1501) }), /maksimal 1500/);
  const d = delegations.create(user, { agent: 'p_0000000a', goal: 'Tujuan gagal' });
  const end = await until(() => { const x = delegations.get(user, d.id); return x.status === 'error' && x; });
  assert.match(end.error, /istirahat/);
  assert.deepStrictEqual(notices.list(user).notices.map((n) => n.title), ['Delegasi "Tujuan gagal" gagal']);
});

test('notices: a plain task tells the owner; the hourly cap holds outside messages, not the bell', async () => {
  const { user, other, jobs, notices, sent, clock } = await setup({ reply: () => ({ role: 'assistant', content: 'Selesai.' }), maxPerHour: 2 });
  jobs.create(user, { agent: 'p_0000000b', title: 'Rekap', instruction: 'Rangkum.' });
  await until(() => notices.list(user).notices.length === 1);
  await wait();
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].text, 'Tugas "Rekap" selesai\nHasilnya ada di chat agent.\nhttps://console.example');
  for (let i = 0; i < 3; i++) notices.push(user.id, { kind: 'schedule', title: 'Jadwal "x" gagal', body: 'galat ' + i });
  await wait();
  assert.strictEqual(sent.length, 2, 'two per hour go out');
  let l = notices.list(user);
  assert.deepStrictEqual([l.notices.length, l.unread, l.outside, l.channels], [4, 4, true, ['telegram']]);
  assert.strictEqual(notices.list(other).notices.length, 0);
  clock.t += 3601 * 1000;
  notices.setPrefs(user, { outside: false });
  notices.push(user.id, { kind: 'job', title: 'Tugas lain selesai' });
  await wait();
  assert.strictEqual(sent.length, 2, 'switched off: the bell only');
  assert.throws(() => notices.setPrefs(user, { outside: 'ya' }), /true atau false/);
  assert.throws(() => notices.push(user.id, { kind: 'iklan', title: 'x' }), /tidak dikenal/);
  l = notices.readAll(user);
  assert.deepStrictEqual([l.unread, l.notices.every((n) => n.read), l.outside], [0, true, false]);
});

test('notices: later() asks again before it speaks; opening the conversation marks its notices read', async () => {
  const { user, notices } = await setup({ reply: () => ({ role: 'assistant', content: 'x' }) });
  let wanted = false;
  notices.later(20, user.id, { kind: 'answer', title: 'A sudah menjawab', conversationId: 'c9' }, () => wanted);
  await wait(60);
  assert.strictEqual(notices.list(user).notices.length, 0);
  wanted = true;
  notices.later(20, user.id, { kind: 'answer', title: 'A sudah menjawab', conversationId: 'c9' }, () => wanted);
  await until(() => notices.list(user).unread === 1);
  notices.readConversation(user.id, 'c9');
  assert.strictEqual(notices.list(user).unread, 0);
});

test('morning digest (EPIC-070): counts yesterday from recorded rows, goes out once at the set time, stays quiet on an empty day', async () => {
  const { db, user, other, notices, sent, clock } = await setup({ reply: () => ({ role: 'assistant', content: 'x' }) });
  const digest = createOwnerDigest({ db, notices, now: () => clock.t });
  const wib = (s) => Date.parse(s + ':00+07:00');
  const y = wib('2026-12-07T10:00');
  db.prepare("INSERT INTO conversations (id, user_id, agent_id, title, created_at, updated_at, read_at) VALUES ('d1', ?, 'reddie', 't', ?, ?, ?)").run(user.id, y, y, y - 1);
  db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('d1', 'user', 'halo', ?), ('d1', 'assistant', 'hai', ?)").run(y, y + 1);
  const run = db.prepare('INSERT INTO agent_runs (user_id, persona_id, schedule_id, title, status, error, started_at, finished_at) VALUES (?, NULL, NULL, ?, ?, NULL, ?, ?)');
  run.run(user.id, 'Rekap', 'done', y, y); run.run(user.id, 'Kirim laporan', 'error', y, y);
  run.run(user.id, 'Hari ini', 'done', wib('2026-12-08T01:00'), wib('2026-12-08T01:00'));   // today: not yesterday's
  db.prepare("INSERT INTO agent_delegations (user_id, goal, status, created_at, finished_at) VALUES (?, 'g', 'done', ?, ?)").run(user.id, y, y);
  db.prepare("INSERT INTO capability_requests (id, workspace, user_id, agent, option, title, status, created_at) VALUES ('cr_1', 'team', ?, 'main', 'web', 'Internet', 'pending', ?)").run(user.id, y);
  assert.deepStrictEqual(digest.compute(user.id, wib('2026-12-08T07:00')), { date: '2026-12-07', answers: 1, done: 1, failed: 1, failedTitles: ['Kirim laporan'],
    delegationsDone: 1, delegationsFailed: 0, requests: 1, unread: 1 });
  assert.strictEqual(digest.compose({ answers: 0, done: 0, failed: 0, failedTitles: [], delegationsDone: 0, delegationsFailed: 0, requests: 0, unread: 0 }), null);

  clock.t = wib('2026-12-08T06:59');
  assert.strictEqual(digest.tick(), 0, 'not yet seven');
  clock.t = wib('2026-12-08T07:00');
  assert.strictEqual(digest.tick(), 1, 'the owner with work gets one; the idle account gets none');
  assert.strictEqual(digest.tick(), 0, 'once a day');
  await wait();
  const n = notices.list(user).notices[0];
  assert.deepStrictEqual([n.kind, n.title], ['digest', 'Ringkasan kemarin: 1 jawaban, 1 pekerjaan selesai, 1 gagal, 1 delegasi']);
  assert.strictEqual(n.body, 'Gagal: "Kirim laporan". Menunggu kamu: 1 permintaan kemampuan, 1 percakapan belum dibuka.');
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(notices.list(other).notices.length, 0);

  // prefs: off, and another time; a server that comes up too late skips the day
  assert.deepStrictEqual([notices.list(user).digest, notices.list(user).digestTime], [true, '07:00']);
  assert.throws(() => notices.setPrefs(user, { digestTime: '7 pagi' }), /JJ:MM/);
  assert.throws(() => notices.setPrefs(user, {}), /tidak ada pengaturan/);
  assert.strictEqual(notices.setPrefs(user, { digestTime: '09:30' }).digestTime, '09:30');
  clock.t = wib('2026-12-09T09:29'); assert.strictEqual(digest.tick(), 0);
  clock.t = wib('2026-12-09T14:00'); assert.strictEqual(digest.tick(), 0, 'more than four hours late: skipped, not sent in the afternoon');
  clock.t = wib('2026-12-10T09:30'); notices.setPrefs(user, { digest: false });
  assert.strictEqual(digest.tick(), 0, 'switched off');
  assert.strictEqual(notices.list(user).outside, true, 'the other switch is untouched');
});

test('HTTP: rating an answer, taking it back, and Kinerja counts it; notices and delegations answer per user', async () => {
  const gw = await startFakeGateway();
  const srv = await startServer([
    { username: 'ana', displayName: 'Ana', password: 'ana-password-1', role: 'admin' },
    { username: 'budi', displayName: 'Budi', password: 'budi-password-1', role: 'member' }
  ], { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_URL: gw.url });
  try {
    const ana = client(srv, (await srv.login('ana', 'ana-password-1')).cookie);
    const budi = client(srv, (await srv.login('budi', 'budi-password-1')).cookie);
    const c = (await ana('POST', '/api/conversations', { agentId: 'reddie' })).json.conversation;
    const turn = (await ana('POST', `/api/conversations/${c.id}/messages`, { text: 'halo' })).json;
    const base = `/api/conversations/${c.id}/messages/`;
    assert.strictEqual((await ana('POST', base + turn.message.id + '/rating', { rating: 1 })).status, 404, 'only an answer can be rated');
    assert.strictEqual((await budi('POST', base + turn.reply.id + '/rating', { rating: 1 })).status, 404, 'not in someone else\'s conversation');
    assert.strictEqual((await ana('POST', base + turn.reply.id + '/rating', { rating: 5 })).status, 400);
    assert.strictEqual((await ana('POST', base + turn.reply.id + '/rating', { rating: -1 })).json.message.rating, -1);
    let msgs = (await ana('GET', `/api/conversations/${c.id}/messages`)).json.messages;
    assert.strictEqual(msgs.find((m) => m.id === turn.reply.id).rating, -1);
    const db = openDb(srv.dbPath);
    const who = { id: db.prepare("SELECT id FROM users WHERE username = 'ana'").get().id };
    const perf = () => createAgentDetail({ db }).detail({ user: who, agent: { key: 'main', personaId: null, baseAgentId: 'reddie', name: 'Reddie', enabled: true, answers: 1 } }).performance;
    assert.deepStrictEqual([perf().totals.liked, perf().totals.disliked, perf().likedRate], [0, 1, 0]);
    await ana('POST', base + turn.reply.id + '/rating', { rating: 1 });
    assert.deepStrictEqual([perf().totals.liked, perf().totals.disliked, perf().likedRate], [1, 0, 100]);
    // EPIC-069: a note goes with a thumbs down only, and Kinerja lists the viewer's own notes
    assert.strictEqual((await ana('POST', base + turn.reply.id + '/rating', { rating: 1, note: 'bagus' })).json.message.ratingNote, undefined);
    assert.strictEqual((await ana('POST', base + turn.reply.id + '/rating', { rating: -1, note: 'x'.repeat(301) })).status, 400);
    assert.strictEqual((await ana('POST', base + turn.reply.id + '/rating', { rating: -1, note: '  Terlalu\n panjang ' })).json.message.ratingNote, 'Terlalu panjang');
    assert.deepStrictEqual(perf().feedback.map((f) => f.note), ['Terlalu panjang']);
    assert.deepStrictEqual(createAgentDetail({ db }).detail({ user: { id: who.id + 1 }, agent: { key: 'main', personaId: null, baseAgentId: 'reddie', name: 'Reddie', enabled: true, answers: 1 } }).performance.feedback, []);
    assert.strictEqual((await ana('POST', base + turn.reply.id + '/rating', { rating: 0 })).json.message.rating, undefined);
    assert.strictEqual(perf().likedRate, null, 'nothing rated: no percentage');
    db.close();

    const n = (await ana('GET', '/api/notices')).json;
    assert.deepStrictEqual([n.notices, n.unread, n.outside], [[], 0, true]);
    assert.strictEqual((await ana('PATCH', '/api/notices/prefs', { outside: false })).json.outside, false);
    assert.strictEqual((await budi('GET', '/api/notices')).json.outside, true);
    assert.strictEqual((await ana('POST', '/api/notices/read')).status, 200);
    assert.deepStrictEqual((await ana('GET', '/api/agent-delegations')).json.delegations, []);
    const refused = await ana('POST', '/api/agent-delegations', { agent: 'main', goal: 'Bagi kerja' });
    assert.strictEqual(refused.status, 400);
    assert.match(refused.json.error, /belum punya bawahan/);
    assert.strictEqual((await fetch(srv.base + '/api/notices')).status, 401);
  } finally { await srv.stop(); await gw.close(); }
});
