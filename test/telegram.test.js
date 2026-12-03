// EPIC-037: a console account connects its own Telegram bot. The server
// long-polls a fake Bot API here; messages go to the agent like web chats.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { toTelegramHtml, chunks } = require('../lib/telegram');

const TOKEN = '123456789:AAHfakeTokenForTestsOnly_abcdefghijk';
const ILHAM = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };

// A stand-in for api.telegram.org.
function fakeTelegram() {
  const sent = [];
  const calls = [];
  let pending = [];
  let waiter = null;
  let nextId = 1;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const m = /^\/bot([^/]+)\/(\w+)$/.exec(req.url);
      const reply = (result) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, result })); };
      if (!m || m[1] !== TOKEN) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"ok":false,"error_code":401,"description":"Unauthorized"}'); }
      const method = m[2];
      const body = /json/.test(req.headers['content-type'] || '') ? JSON.parse(raw || '{}') : { raw };
      calls.push({ method, body });
      if (method === 'getMe') return reply({ id: 4242, is_bot: true, first_name: 'Reddie', username: 'reddie_test_bot', can_read_all_group_messages: false });
      if (method === 'getUpdates') {
        const give = () => { const out = pending.filter((u) => u.update_id >= (body.offset || 0)); pending = []; reply(out); };
        if (pending.length) return give();
        const t = setTimeout(() => { waiter = null; reply([]); }, 300);
        waiter = () => { clearTimeout(t); waiter = null; give(); };
        return;
      }
      if (method === 'sendMessage') sent.push(body);
      reply(true);
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    url: `http://127.0.0.1:${server.address().port}`, sent, calls,
    push(message) { pending.push({ update_id: nextId++, message: { message_id: nextId * 10, date: 0, ...message } }); if (waiter) waiter(); },
    close: () => new Promise((d) => { server.closeAllConnections(); server.close(d); })
  })));
}

let tg, gw, srv, a;
const OWNER = { id: 999, first_name: 'Ilham', username: 'ilhamk' };
const BUDI = { id: 555, first_name: 'Budi', username: 'budi_s' };
const dm = (from, text) => ({ from, chat: { id: from.id, type: 'private', first_name: from.first_name }, text });
async function waitFor(fn, ms = 4000) {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await new Promise((r) => setTimeout(r, 30)); }
}
// Only turns of the bot's agent count: the server's own scheduled jobs also call the gateway.
const turns = () => gw.calls.filter((c) => c.path === '/p/reddie/v1/chat/completions');
const lastTo = (chatId) => [...tg.sent].reverse().find((m) => m.chat_id === chatId);

test.before(async () => {
  tg = await fakeTelegram();
  gw = await startFakeGateway((body) => {
    const t = body.messages[0].content;
    if (/Buat ringkasan percakapan Telegram/.test(t)) {
      return { json: { choices: [{ message: { role: 'assistant', content: '```json\n{"overall":"Ilham dan Budi bertanya soal laporan.","sentiment":{"positif":60,"netral":40,"perhatian":0},"chats":[{"title":"Ilham","summary":"Tanya laporan","sentiment":"Positif","actions":["Kirim laporan"]}]}\n```' } }] } };
    }
    return { json: { choices: [{ message: { role: 'assistant', content: '**Siap**, ini jawaban <aman>.' } }] } };
  });
  srv = await startServer([ILHAM], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_TELEGRAM_API: tg.url });
  a = (await srv.login('ilham', ILHAM.password)).cookie;
});
test.after(async () => { await srv.stop(); await gw.close(); await tg.close(); });

test('connect checks the token with Telegram and starts polling', async () => {
  const none = await srv.json(a, 'GET', '/api/telegram');
  assert.deepStrictEqual([none.body.available, none.body.connected], [true, false]);
  assert.deepStrictEqual(none.body.agents.map((x) => x.personaId), [null], 'the main agent');
  assert.strictEqual((await srv.json(a, 'POST', '/api/telegram/connect', { token: 'bukan-token' })).status, 400);
  assert.match((await srv.json(a, 'POST', '/api/telegram/connect', { token: '123456789:AAHwrongTokenxxxxxxxxxxxxxxxxxxxxxxxxx' })).body.error, /ditolak/);
  const ok = await srv.json(a, 'POST', '/api/telegram/connect', { token: TOKEN });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.body.bot.username, 'reddie_test_bot');
  assert.strictEqual(ok.body.bot.ownerLinked, false);
  assert.ok(!JSON.stringify(ok.body).includes(TOKEN), 'the token never goes back to the browser');
  assert.ok(tg.calls.some((c) => c.method === 'setMyCommands' && c.body.commands.some((x) => x.command === 'baru')));
  await waitFor(() => tg.calls.some((c) => c.method === 'getUpdates'));
});

test('the owner links with a one-time code, then chats with the agent', async () => {
  const before = turns().length;
  tg.push(dm(OWNER, 'halo'));
  await waitFor(() => lastTo(OWNER.id));
  assert.match(lastTo(OWNER.id).text, /belum mengenal pemiliknya.*Ini saya/, 'not linked yet: refused, with how to fix it');
  assert.strictEqual(turns().length, before, 'nothing reached the agent');
  const req = (await srv.json(a, 'GET', '/api/telegram')).body.requests;
  assert.deepStrictEqual(req.map((r) => r.id), [999]);

  const link = (await srv.json(a, 'POST', '/api/telegram/link', {})).body;
  assert.match(link.url, /^https:\/\/t\.me\/reddie_test_bot\?start=L[0-9a-f]+$/);
  tg.push(dm(OWNER, '/start ' + link.code));
  // EPIC-051: the code only asks; the console confirms "Ini saya".
  await waitFor(() => /Satu langkah lagi.*Ini saya/.test(lastTo(OWNER.id).text));
  const asked = (await srv.json(a, 'GET', '/api/telegram')).body;
  assert.strictEqual(asked.bot.ownerLinked, false, 'opening the link alone links nothing');
  assert.deepStrictEqual(asked.requests.map((r) => [r.id, r.ownerClaim]), [[999, true]]);
  tg.push(dm(OWNER, '/start ' + link.code));
  await waitFor(() => /Kode penghubung tidak berlaku/.test(lastTo(OWNER.id).text), 'the code works once');
  assert.strictEqual((await srv.json(a, 'POST', '/api/telegram/requests/999', { owner: true })).status, 200);
  await waitFor(() => /Terhubung/.test(lastTo(OWNER.id).text));
  const v = (await srv.json(a, 'GET', '/api/telegram')).body;
  assert.strictEqual(v.bot.ownerLinked, true);
  assert.strictEqual(v.requests.length, 0);

  const n = tg.sent.length;
  tg.push(dm(OWNER, 'cek laporan minggu ini'));
  await waitFor(() => tg.sent.length > n && /Siap/.test(lastTo(OWNER.id).text));
  const out = lastTo(OWNER.id);
  assert.strictEqual(out.parse_mode, 'HTML');
  assert.strictEqual(out.text, '<b>Siap</b>, ini jawaban &lt;aman&gt;.', 'Markdown to safe Telegram HTML');
  assert.match(turns().at(-1).body.messages[0].content, /^\[Dari: Ilham \(@ilham\) via Reddie\]/, 'the owner speaks as themself');
  assert.ok(tg.calls.some((c) => c.method === 'sendChatAction'));

  const convs = (await srv.json(a, 'GET', '/api/conversations')).body.conversations;
  const c = convs.find((x) => x.channel === 'telegram');
  assert.ok(c, 'the chat is a conversation of the account');
  const msgs = (await srv.json(a, 'GET', `/api/conversations/${c.id}/messages`)).body.messages;
  assert.deepStrictEqual(msgs.map((m) => [m.role, m.sender || null]), [['user', 'Ilham'], ['assistant', null]]);
});

test('others need approval; then they speak under their own name', async () => {
  tg.push(dm(BUDI, 'boleh tanya?'));
  await waitFor(() => lastTo(BUDI.id));
  assert.match(lastTo(BUDI.id).text, /ID Telegram kamu: 555/);
  const allowed = await srv.json(a, 'POST', '/api/telegram/requests/555', {});
  assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
  assert.deepStrictEqual(allowed.body.bot.allowed, ['555']);
  const n = tg.sent.length;
  tg.push(dm(BUDI, 'stok gudang?'));
  await waitFor(() => tg.sent.length > n && /Siap/.test(lastTo(BUDI.id).text));
  assert.match(turns().at(-1).body.messages[0].content, /^\[Dari: Budi \(@budi_s\) via Telegram — bot milik Ilham \(@ilham\)\]/);

  const bad = await srv.json(a, 'PUT', '/api/telegram', { allowed: ['@ok_name', 'x y'] });
  assert.strictEqual(bad.status, 400);
  const good = await srv.json(a, 'PUT', '/api/telegram', { allowed: ['@Teman_Kantor', '555'], commands: [['ringkas', 'Ringkas hari ini'], ['baru', 'Baru']] });
  assert.strictEqual(good.status, 200, JSON.stringify(good.body));
  assert.deepStrictEqual(good.body.bot.allowed, ['@Teman_Kantor', '555']);
  assert.ok(tg.calls.filter((c) => c.method === 'setMyCommands').at(-1).body.commands.some((x) => x.command === 'ringkas'));
});

test('in a group the bot answers only when called; /baru starts over', async () => {
  const group = { id: -100777, type: 'supergroup', title: 'Tim Gudang' };
  const before = turns().length;
  tg.push({ from: OWNER, chat: group, text: 'ngobrol biasa' });
  await new Promise((r) => setTimeout(r, 500));
  assert.strictEqual(turns().length, before, 'not addressed: ignored');
  tg.push({ from: OWNER, chat: group, text: '@reddie_test_bot rangkum diskusi' });
  await waitFor(() => turns().length > before);
  assert.match(turns().at(-1).body.messages[0].content, /rangkum diskusi$/);

  const s1 = turns().at(-1).headers['x-hermes-session-id'];
  tg.push({ from: OWNER, chat: group, text: '/baru@reddie_test_bot' });
  await waitFor(() => /percakapan baru/.test((lastTo(group.id) || {}).text || ''));
  tg.push({ from: OWNER, chat: group, text: '@reddie_test_bot lanjut' });
  await waitFor(() => turns().at(-1).body.messages[0].content.endsWith('lanjut'));
  assert.notStrictEqual(turns().at(-1).headers['x-hermes-session-id'], s1, 'a new Hermes session');
});

test('Telegram Summary: numbers from the stored chats, and an AI summary on request', async () => {
  const s = (await srv.json(a, 'GET', '/api/telegram/summary?range=today')).body;
  assert.ok(s.stats.messages >= 6);
  assert.strictEqual(s.stats.users, 2, 'Ilham and Budi');
  assert.ok(s.chats.some((c) => c.title === 'Tim Gudang' && c.type === 'supergroup'));
  assert.strictEqual(s.hours.reduce((x, y) => x + y, 0), s.stats.messages);
  assert.strictEqual(s.ai, null);
  const made = (await srv.json(a, 'POST', '/api/telegram/summary', { range: 'today' })).body;
  assert.strictEqual(made.ai.overall, 'Ilham dan Budi bertanya soal laporan.');
  assert.deepStrictEqual(made.ai.chats[0].actions, ['Kirim laporan']);
  assert.strictEqual((await srv.json(a, 'GET', '/api/telegram/summary?range=7d')).body.ai, null, 'kept per range');
  assert.strictEqual((await srv.json(a, 'GET', '/api/telegram/summary?range=1y')).status, 400);
});

test('"this is me" on a request makes that Telegram user the owner', async () => {
  const SARI = { id: 31337, first_name: 'Sari', username: 'sari_k' };
  await srv.json(a, 'PUT', '/api/telegram', { allowed: [] });
  // The signed-in owner can claim a request as their own Telegram.
  tg.push(dm(SARI, 'halo'));
  await waitFor(() => lastTo(SARI.id));
  const r = await srv.json(a, 'POST', '/api/telegram/requests/31337', { owner: true });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.bot.ownerLinked, true);
  await waitFor(() => /Terhubung/.test(lastTo(SARI.id).text));
  const n = turns().length;
  tg.push(dm(SARI, 'sekarang boleh?'));
  await waitFor(() => turns().length > n);
  assert.match(turns().at(-1).body.messages[0].content, /^\[Dari: Ilham \(@ilham\) via Reddie\]/, 'speaks as the owner');
});

test('an allowed Telegram id can be claimed as the owner; other ids cannot', async () => {
  await srv.json(a, 'PUT', '/api/telegram', { allowed: ['555', '@teman'] });
  assert.strictEqual((await srv.json(a, 'POST', '/api/telegram/owner', { tgUserId: '424242' })).status, 400, 'not on the list');
  const r = await srv.json(a, 'POST', '/api/telegram/owner', { tgUserId: '555' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.bot.allowed, ['@teman'], 'moved from allowed to owner');
  const n = turns().length;
  tg.push(dm(BUDI, 'cek file di laptopku'));
  await waitFor(() => turns().length > n);
  assert.match(turns().at(-1).body.messages[0].content, /^\[Dari: Ilham \(@ilham\) via Reddie\]/, 'now speaks as the owner');
});

// EPIC-051: an owner link shared with someone else gives them nothing until
// the account confirms; allowed people get only the access chosen for them.
test('a shared owner link only asks; the account can refuse it', async () => {
  const TAMU = { id: 777, first_name: 'Tamu', username: 'tamu_x' };
  const link = (await srv.json(a, 'POST', '/api/telegram/link', {})).body;
  tg.push(dm(TAMU, '/start ' + link.code));
  await waitFor(() => /Satu langkah lagi/.test((lastTo(TAMU.id) || {}).text || ''));
  const v = (await srv.json(a, 'GET', '/api/telegram')).body;
  assert.strictEqual(v.bot.ownerLinked, true, 'the owner stays');
  assert.deepStrictEqual(v.requests.filter((r) => r.id === 777).map((r) => r.ownerClaim), [true]);
  const n = turns().length;
  tg.push(dm(TAMU, 'buka file di PC pemilik'));
  await waitFor(() => /belum diizinkan/.test(lastTo(TAMU.id).text));
  assert.strictEqual(turns().length, n, 'nothing reached the agent');
  assert.strictEqual((await srv.json(a, 'DELETE', '/api/telegram/requests/777', {})).status, 200);
  assert.strictEqual(v.bot.shareUrl, 'https://t.me/reddie_test_bot');
});

test('each allowed person gets only the access set for them', async () => {
  const TAMU = { id: 777, first_name: 'Tamu', username: 'tamu_x' };
  await srv.json(a, 'PUT', '/api/telegram', { allowed: ['@teman', '777'] });
  let v = (await srv.json(a, 'GET', '/api/telegram')).body;
  assert.deepStrictEqual(v.bot.access['777'], { personaId: null, local: false, files: true, dailyLimit: null }, 'defaults');
  assert.strictEqual((await srv.json(a, 'PUT', '/api/telegram/access', { who: '888', files: false })).status, 404, 'not on the list');
  assert.strictEqual((await srv.json(a, 'PUT', '/api/telegram/access', { who: '777', personaId: 'p_00000000' })).status, 400, 'unknown agent');
  assert.strictEqual((await srv.json(a, 'PUT', '/api/telegram/access', { who: '777', dailyLimit: 5000 })).status, 400);
  assert.strictEqual((await srv.json(a, 'PUT', '/api/telegram/access', { who: '777', local: 'ya' })).status, 400);
  const set = await srv.json(a, 'PUT', '/api/telegram/access', { who: '777', dailyLimit: 1, files: false, local: true });
  assert.strictEqual(set.status, 200);
  assert.deepStrictEqual(set.body.bot.access['777'], { personaId: null, local: true, files: false, dailyLimit: 1 });

  const n = turns().length;
  tg.push(dm(TAMU, 'pertanyaan pertama'));
  await waitFor(() => turns().length > n);
  assert.match(turns().at(-1).body.messages[0].content, /^\[Dari: Tamu \(@tamu_x\) via Telegram/);
  await waitFor(() => /Siap/.test(lastTo(TAMU.id).text));
  tg.push(dm(TAMU, 'pertanyaan kedua'));
  await waitFor(() => /Batas 1 pesan hari ini/.test(lastTo(TAMU.id).text));
  assert.strictEqual(turns().length, n + 1, 'the second message did not reach the agent');

  // Off the list: the access goes too.
  await srv.json(a, 'PUT', '/api/telegram', { allowed: ['@teman'] });
  v = (await srv.json(a, 'GET', '/api/telegram')).body;
  assert.deepStrictEqual(Object.keys(v.bot.access), ['@teman']);
});

test('disconnect stops the bot', async () => {
  const r = await srv.json(a, 'DELETE', '/api/telegram', {});
  assert.strictEqual(r.body.connected, false);
  const n = tg.calls.filter((c) => c.method === 'getUpdates').length;
  await new Promise((res) => setTimeout(res, 700));
  assert.ok(tg.calls.filter((c) => c.method === 'getUpdates').length <= n + 1, 'no more polling');
});

test('Telegram HTML stays safe; long replies are split', () => {
  assert.strictEqual(toTelegramHtml('<script>x</script> **b** `c`'), '&lt;script&gt;x&lt;/script&gt; <b>b</b> <code>c</code>');
  assert.strictEqual(toTelegramHtml('[t](javascript:alert(1))'), '[t](javascript:alert(1))');
  assert.strictEqual(toTelegramHtml('```\n<a>\n```'), '<pre>&lt;a&gt;</pre>');
  const parts = chunks('a'.repeat(3000) + '\n\n' + 'b'.repeat(3000));
  assert.deepStrictEqual(parts.map((p) => p.length), [3000, 3000]);
});
