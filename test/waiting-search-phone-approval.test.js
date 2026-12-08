// EPIC-071: the "Menunggu Kamu" list, search across one's own conversations,
// a command answered from the owner's linked Telegram (off until switched on),
// and a delegation that repeats on set days.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const { startServer, tempDir } = require('./helpers');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const { createDelegationSchedules } = require('../lib/delegation-schedules');

const TOKEN = '123456789:AAHfakeTokenForTestsOnly_abcdefghijk';
const CMD = 'hapus-cache --semua /tmp/cache';
const frame = (event, data) => (event ? `event: ${event}\n` : '') + `data: ${JSON.stringify(data)}\n\n`;
const chunk = (delta, finish = null) => frame(null, { id: 'run-7', choices: [{ index: 0, delta, finish_reason: finish }] });
const until = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 40)); } };
const client = (srv, cookie) => async (method, p, body) => {
  const r = await fetch(srv.base + p, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: srv.base }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};

// A Hermes that asks before a "bersihkan" request and answers anything else at once.
function hermes() {
  const calls = [];
  let held = null;
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ url: req.url, body });
      if (req.url.includes('/approval')) {
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}');
        if (held) { held.end(chunk({ content: body.choice === 'once' ? 'Perintah jalan.' : 'Perintah tidak dijalankan.' }) + chunk({}, 'stop')); held = null; }
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (!/bersihkan/.test(JSON.stringify(body))) return res.end(chunk({ role: 'assistant' }) + chunk({ content: 'Diskon 100% berlaku sampai Jumat.' }) + chunk({}, 'stop'));
      res.write(chunk({ role: 'assistant' }) + frame('approval.request', { run_id: 'run-7', request_id: 'req-1', command: CMD, choices: ['once', 'session', 'deny'] }));
      held = res;
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: 'http://127.0.0.1:' + server.address().port, calls, close: () => new Promise((d) => { if (held) held.end(); server.closeAllConnections(); server.close(d); }) })));
}

function fakeTelegram() {
  const sent = [];
  let pending = [], waiter = null, nextId = 1;
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const m = /^\/bot([^/]+)\/(\w+)$/.exec(req.url);
      const reply = (result) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, result })); };
      const body = /json/.test(req.headers['content-type'] || '') ? JSON.parse(raw || '{}') : {};
      if (m[2] === 'getMe') return reply({ id: 4242, is_bot: true, first_name: 'Reddie', username: 'reddie_test_bot' });
      if (m[2] === 'getUpdates') {
        const give = () => { const out = pending; pending = []; reply(out); };
        if (pending.length) return give();
        const t = setTimeout(() => { waiter = null; reply([]); }, 300);
        waiter = () => { clearTimeout(t); waiter = null; give(); };
        return;
      }
      if (m[2] === 'sendMessage') sent.push(body);
      reply(true);
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    url: `http://127.0.0.1:${server.address().port}`, sent,
    push(message) { pending.push({ update_id: nextId++, message: { message_id: nextId * 10, date: 0, ...message } }); if (waiter) waiter(); },
    close: () => new Promise((d) => { server.closeAllConnections(); server.close(d); })
  })));
}

test('HTTP: waiting list, search per user, and a command answered from Telegram only after the owner switches it on', async () => {
  const h = await hermes(), tg = await fakeTelegram();
  const srv = await startServer([
    { username: 'ana', displayName: 'Ana', password: 'ana-password-1', role: 'admin' },
    { username: 'budi', displayName: 'Budi', password: 'budi-password-1', role: 'member' }
  ], { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_URL: h.url, CHAT_TELEGRAM_API: tg.url });
  const OWNER = { id: 999, first_name: 'Ana', username: 'ana_tg' };
  const dm = (text) => ({ from: OWNER, chat: { id: OWNER.id, type: 'private', first_name: 'Ana' }, text });
  const told = (re) => tg.sent.some((m) => m.chat_id === OWNER.id && re.test(m.text));
  const approvals = () => h.calls.filter((c) => c.url.includes('/approval'));
  try {
    const ana = client(srv, (await srv.login('ana', 'ana-password-1')).cookie);
    const budi = client(srv, (await srv.login('budi', 'budi-password-1')).cookie);
    assert.strictEqual((await fetch(srv.base + '/api/waiting')).status, 401);
    assert.deepStrictEqual((await ana('GET', '/api/waiting')).json, { items: [], count: 0 });

    // ── search: own conversations only, wildcards are plain text ──
    const c1 = (await ana('POST', '/api/conversations', { agentId: 'reddie' })).json.conversation;
    await ana('POST', `/api/conversations/${c1.id}/messages`, { text: 'Berapa diskon untuk pelanggan lama?' });
    const hits = (await ana('GET', '/api/search?q=' + encodeURIComponent('DISKON'))).json.results;
    assert.strictEqual(hits.length, 1, 'one hit per conversation');
    assert.strictEqual(hits[0].conversationId, c1.id);
    assert.match(hits[0].snippet, /diskon/i);
    assert.strictEqual((await ana('GET', '/api/search?q=' + encodeURIComponent('100%'))).json.results.length, 1);
    assert.deepStrictEqual((await ana('GET', '/api/search?q=' + encodeURIComponent('1_0%'))).json.results, [], '_ and % match themselves only');
    assert.deepStrictEqual((await ana('GET', '/api/search?q=d')).json.results, [], 'too short');
    assert.deepStrictEqual((await budi('GET', '/api/search?q=diskon')).json.results, [], "never someone else's conversation");

    // ── the owner links Telegram ──
    assert.strictEqual((await ana('POST', '/api/telegram/connect', { token: TOKEN })).status, 200);
    const link = (await ana('POST', '/api/telegram/link', {})).json;
    tg.push(dm('/start ' + link.code));
    await until(() => told(/Satu langkah lagi/));
    assert.strictEqual((await ana('POST', '/api/telegram/requests/999', { owner: true })).status, 200);
    await until(() => told(/Terhubung/));

    // ── off by default: the phone hears that something waits, never the command ──
    assert.strictEqual((await ana('GET', '/api/notices')).json.approveOutside, false);
    const c2 = (await ana('POST', '/api/conversations', { agentId: 'reddie' })).json.conversation;
    let sending = ana('POST', `/api/conversations/${c2.id}/messages`, { text: 'bersihkan cache' });
    const w = await until(async () => { const r = (await ana('GET', '/api/waiting')).json; return r.items.some((i) => i.kind === 'approval') && r; });
    assert.deepStrictEqual([w.items[0].kind, w.items[0].conversationId, w.items[0].body], ['approval', c2.id, CMD], 'approvals come first');
    assert.ok(!(await budi('GET', '/api/waiting')).json.items.some((i) => i.kind === 'approval'), 'only its owner sees it');
    await until(() => told(/menunggu izinmu/));
    assert.ok(!told(/hapus-cache/), 'the command stays in the console');
    assert.ok(!told(/IZINKAN/));
    assert.strictEqual((await ana('POST', `/api/conversations/${c2.id}/approval`, { choice: 'deny' })).status, 200);
    await sending;
    assert.strictEqual(approvals().length, 1);

    // ── switched on: the command is shown, and "izinkan" allows it once ──
    assert.strictEqual((await ana('PATCH', '/api/notices/prefs', { approveOutside: 'ya' })).status, 400);
    assert.strictEqual((await ana('PATCH', '/api/notices/prefs', { approveOutside: true })).json.approveOutside, true);
    assert.strictEqual((await budi('GET', '/api/notices')).json.approveOutside, false);
    sending = ana('POST', `/api/conversations/${c2.id}/messages`, { text: 'bersihkan cache lagi' });
    await until(() => told(/Perintah: hapus-cache --semua \/tmp\/cache.*balas IZINKAN atau TOLAK/));
    tg.push(dm('Izinkan'));
    await until(() => told(/Perintah diizinkan sekali/));
    const out = (await sending).json;
    assert.strictEqual(out.reply.content, 'Perintah jalan.');
    assert.strictEqual(out.reply.trace.tools.find((t) => t.tool === 'approval').status, 'approved');
    assert.deepStrictEqual(approvals()[1].body, { choice: 'once', request_id: 'req-1' }, 'never a wider choice');
    assert.ok(!(await ana('GET', '/api/waiting')).json.items.some((i) => i.kind === 'approval'));

    // ── "tolak" from the phone denies ──
    sending = ana('POST', `/api/conversations/${c2.id}/messages`, { text: 'bersihkan cache sekali lagi' });
    await until(async () => (await ana('GET', '/api/waiting')).json.items.some((i) => i.kind === 'approval'));
    tg.push(dm('tolak.'));
    await until(() => told(/Perintah ditolak/));
    assert.strictEqual((await sending).json.reply.content, 'Perintah tidak dijalankan.');
    assert.strictEqual(approvals()[2].body.choice, 'deny');

    // ── delegation schedules over HTTP: per user, refused without reports ──
    assert.deepStrictEqual((await ana('GET', '/api/delegation-schedules')).json, { schedules: [], max: 5 });
    const no = await ana('POST', '/api/delegation-schedules', { agent: 'main', goal: 'Rekap mingguan', time: '08:00', days: '1' });
    assert.strictEqual(no.status, 400);
    assert.match(no.json.error, /belum punya bawahan/);
    assert.strictEqual((await ana('DELETE', '/api/delegation-schedules/7')).status, 404);
  } finally { await srv.stop(); await h.close(); await tg.close(); }
});

test('delegation schedules: due once a day on its days, a late day is skipped, off means off', async () => {
  const db = openDb(path.join(tempDir(), 't.db'));
  const mk = async (name) => { const u = await auth.createUser(db, { username: name, displayName: name, password: 'rahasia-panjang-1' }); return { id: u.id, username: name }; };
  const sari = await mk('sari'), budi = await mk('budi');
  const clock = { t: Date.parse('2026-12-08T09:00:00+07:00') };   // a Tuesday
  const started = [];
  let fail = null;
  const delegations = {
    team: (user, key) => ({ personaId: key === 'main' ? null : key, sup: { name: 'Kepala Sales' }, reports: key === 'p_0000000d' ? [] : [{ personaId: 'p_0000000b', name: 'Riset' }] }),
    create: (user, body) => { if (fail) throw new Error(fail); started.push({ user: user.username, ...body }); return { id: 40 + started.length }; }
  };
  const s = createDelegationSchedules({ db, delegations, userOf: (id) => [sari, budi].find((u) => u.id === id) || null, now: () => clock.t, maxPerUser: 2 });

  for (const bad of [{ goal: '', time: '10:00', days: '2' }, { goal: 'x', time: '25:00', days: '2' }, { goal: 'x', time: '10:00', days: '' }, { goal: 'x', time: '10:00', days: '7' }]) {
    assert.throws(() => s.create(sari, { agent: 'p_0000000a', ...bad }), (e) => e.status === 400);
  }
  assert.throws(() => s.create(sari, { agent: 'p_0000000d', goal: 'x', time: '10:00', days: '2' }), /belum punya bawahan/);

  const made = s.create(sari, { agent: 'p_0000000a', goal: 'Rekap penjualan', time: '10:00', days: '21' }).schedules;
  assert.deepStrictEqual([made[0].time, made[0].days, made[0].schedule, made[0].enabled], ['10:00', '12', 'Sen, Sel 10.00 WIB', true]);
  s.create(sari, { agent: 'p_0000000a', goal: 'Sudah lewat hari ini', time: '08:30', days: '0123456' });
  assert.throws(() => s.create(sari, { agent: 'p_0000000a', goal: 'ketiga', time: '11:00', days: '2' }), /maksimal 2/);
  assert.deepStrictEqual(s.list(budi).schedules, []);
  assert.throws(() => s.update(budi, made[0].id, { enabled: false }), (e) => e.status === 404);

  assert.strictEqual(s.tick(), 0, 'not yet 10:00, and 08:30 already passed when it was made');
  clock.t = Date.parse('2026-12-08T10:01:00+07:00');
  assert.strictEqual(s.tick(), 1);
  assert.deepStrictEqual(started, [{ user: 'sari', agent: 'p_0000000a', goal: 'Rekap penjualan' }]);
  assert.strictEqual(s.list(sari).schedules.find((x) => x.time === '10:00').lastDelegationId, 41);
  assert.strictEqual(s.tick(), 0, 'once a day');

  clock.t = Date.parse('2026-12-09T08:31:00+07:00');   // Wednesday: only the daily one
  assert.strictEqual(s.tick(), 1);
  assert.strictEqual(started[1].goal, 'Sudah lewat hari ini');

  clock.t = Date.parse('2026-12-10T11:00:00+07:00');   // server was down past the 2 hours
  assert.strictEqual(s.tick(), 0, 'a late day is skipped, not run at a strange hour');
  clock.t = Date.parse('2026-12-11T08:30:00+07:00');
  fail = 'sudah ada 3 delegasi yang berjalan';
  assert.strictEqual(s.tick(), 0);
  assert.match(s.list(sari).schedules.find((x) => x.time === '08:30').lastError, /3 delegasi/);
  assert.strictEqual(s.tick(), 0, 'a failure is not retried every minute');
  fail = null;

  const daily = s.list(sari).schedules.find((x) => x.time === '08:30');
  s.update(sari, daily.id, { enabled: false });
  clock.t = Date.parse('2026-12-12T08:30:00+07:00');
  assert.strictEqual(s.tick(), 0);
  assert.strictEqual(s.remove(sari, daily.id).schedules.length, 1);
  db.close();
});
