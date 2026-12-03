// EPIC-039: a console account links a dedicated WhatsApp number through the wa
// service (a fake one here). Every inbound message is kept for WA Summary;
// only the owner and allowed numbers get answers.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { toWhatsApp } = require('../lib/whatsapp-bot');

const ILHAM = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };
const BOT = '6281100000001';

// A stand-in for wa/supervisor.js.
function fakeWa() {
  const s = { state: 'off', qr: null, me: null, queue: [], sent: [], typing: 0, logouts: 0, seenSecret: null };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      s.seenSecret = req.headers['x-reddie-wa'];
      const ok = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      const body = raw ? JSON.parse(raw) : {};
      const u = req.url;
      if (req.method === 'GET' && /^\/a\/\d+$/.test(u)) return ok({ state: s.state, qr: s.qr, me: s.me, error: null });
      if (u.endsWith('/pair')) { s.state = 'pairing'; s.qr = 'data:image/png;base64,QR'; return ok({ state: s.state }); }
      if (u.endsWith('/messages')) { const out = s.queue; s.queue = []; return ok(out); }
      if (u.endsWith('/send')) { s.sent.push(body); return ok({ success: true }); }
      if (u.endsWith('/typing')) { s.typing++; return ok({ success: true }); }
      if (u.includes('/chat/')) return ok({ name: 'Tim Gudang', isGroup: true });
      if (u.endsWith('/logout')) { s.logouts++; s.state = 'off'; s.me = null; return ok({ state: 'off' }); }
      res.writeHead(404); res.end('{}');
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(Object.assign(s, {
    url: `http://127.0.0.1:${server.address().port}`,
    link() { s.state = 'connected'; s.qr = null; s.me = { id: BOT + ':3@s.whatsapp.net', phone: BOT, name: 'Reddie Bot' }; },
    push(ev) { s.queue.push({ messageId: 'M' + Math.random().toString(36).slice(2), botIds: [BOT + '@s.whatsapp.net'], mentionedIds: [], isGroup: false, hasMedia: false, ...ev }); },
    close: () => new Promise((d) => { server.closeAllConnections(); server.close(d); })
  }))));
}

let wa, gw, srv, a;
const OWNER = '6281234567890';
const BUDI = '6285511112222';
const dm = (from, name, body) => ({ chatId: from + '@s.whatsapp.net', senderId: from + '@s.whatsapp.net', senderName: name, body });
async function waitFor(fn, ms = 5000) {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await new Promise((r) => setTimeout(r, 30)); }
}
// Only turns of this bot's agent count: the server's own scheduled jobs
// (e.g. the weekly team report) also call the gateway now and then.
const turns = () => gw.calls.filter((c) => c.path === '/p/reddie/v1/chat/completions');
const lastTo = (chatId) => [...wa.sent].reverse().find((m) => m.chatId === chatId);

test.before(async () => {
  wa = await fakeWa();
  gw = await startFakeGateway((body) => {
    const t = (body.messages && body.messages[0] && body.messages[0].content) || '';
    if (/Buat ringkasan percakapan WhatsApp/.test(t)) return { json: { choices: [{ message: { content: '{"overall":"Gudang menanyakan stok.","sentiment":{"positif":50,"netral":40,"perhatian":10},"chats":[{"title":"Tim Gudang","summary":"Stok menipis.","sentiment":"Perlu perhatian","actions":["Pesan stok"]}]}' } }] } };
    return { json: { choices: [{ message: { content: '**Siap**, sudah dicek.' } }] } };
  });
  srv = await startServer([ILHAM], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_WA_URL: wa.url });
  a = (await srv.login('ilham', ILHAM.password)).cookie;
});
test.after(async () => { await srv.stop(); await gw.close(); await wa.close(); });

test('link by QR: the page shows the QR, then the linked number, and polling starts', async () => {
  const secret = fs.readFileSync(path.join(path.dirname(srv.dbPath), 'wa', '.secret'), 'utf8').trim();
  const none = await srv.json(a, 'GET', '/api/whatsapp');
  assert.deepStrictEqual([none.body.available, none.body.linked], [true, false]);
  const p = await srv.json(a, 'POST', '/api/whatsapp/pair', {});
  assert.strictEqual(p.body.qr, 'data:image/png;base64,QR');
  assert.strictEqual(wa.seenSecret, secret, 'the wa service gets the shared secret');
  wa.link();
  const v = await srv.json(a, 'GET', '/api/whatsapp');
  assert.strictEqual(v.body.linked, true);
  assert.strictEqual(v.body.bot.phone, BOT);
  assert.strictEqual(v.body.bot.storeAll, true, 'keeping messages for WA Summary is on by default');
});

test('before the owner links, a sender gets one note a day and shows up as a request', async () => {
  const before = turns().length;
  wa.push(dm(OWNER, 'Ilham K', 'halo'));
  await waitFor(() => lastTo(OWNER + '@s.whatsapp.net'));
  assert.match(lastTo(OWNER + '@s.whatsapp.net').message, /belum punya pemilik.*Ini saya/);
  const n = wa.sent.length;
  wa.push(dm(OWNER, 'Ilham K', 'halo lagi'));
  await new Promise((r) => setTimeout(r, 1800));
  assert.strictEqual(wa.sent.length, n, 'no second note the same day');
  assert.strictEqual(turns().length, before, 'nothing reached the agent');
  const reqs = (await srv.json(a, 'GET', '/api/whatsapp')).body.requests;
  assert.deepStrictEqual(reqs.map((r) => r.phone), [OWNER]);
});

test('the owner links with the console code and then speaks as themself', async () => {
  const link = (await srv.json(a, 'POST', '/api/whatsapp/link', {})).body;
  assert.match(link.code, /^REDDIE-[A-Z0-9]{6}$/);
  assert.strictEqual(link.url, `https://wa.me/${BOT}?text=${link.code}`);
  wa.push(dm(OWNER, 'Ilham K', link.code.toLowerCase()));
  // EPIC-051: the code only asks; the console confirms "Ini saya".
  await waitFor(() => /Satu langkah lagi.*Ini saya/.test(lastTo(OWNER + '@s.whatsapp.net').message));
  const asked = (await srv.json(a, 'GET', '/api/whatsapp')).body;
  assert.strictEqual(asked.bot.ownerLinked, false, 'sending the code alone links nothing');
  const claim = asked.requests.find((r) => r.phone === OWNER);
  assert.strictEqual(claim.ownerClaim, true);
  assert.strictEqual((await srv.json(a, 'POST', '/api/whatsapp/requests/' + encodeURIComponent(claim.id), { owner: true })).status, 200);
  await waitFor(() => /Terhubung/.test(lastTo(OWNER + '@s.whatsapp.net').message));
  const v = (await srv.json(a, 'GET', '/api/whatsapp')).body;
  assert.strictEqual(v.bot.ownerLinked, true);
  assert.strictEqual(v.requests.length, 0);

  const n = wa.sent.length;
  wa.push(dm(OWNER, 'Ilham K', 'cek stok'));
  await waitFor(() => wa.sent.length > n);
  assert.strictEqual(lastTo(OWNER + '@s.whatsapp.net').message, '*Siap*, sudah dicek.', 'Markdown to WhatsApp formatting');
  assert.match(turns().at(-1).body.messages[0].content, /^\[Dari: Ilham \(@ilham\) via Reddie\]/);
  assert.ok(wa.typing > 0);
  const c = (await srv.json(a, 'GET', '/api/conversations')).body.conversations.find((x) => x.channel === 'whatsapp');
  assert.ok(c, 'stored as a WhatsApp conversation of the account');
});

test('allowed numbers chat under their own name; others are refused', async () => {
  wa.push(dm(BUDI, 'Budi', 'boleh tanya?'));
  await waitFor(() => lastTo(BUDI + '@s.whatsapp.net'));
  assert.match(lastTo(BUDI + '@s.whatsapp.net').message, /belum diizinkan/);
  const r = await srv.json(a, 'POST', '/api/whatsapp/requests/' + encodeURIComponent(BUDI + '@s.whatsapp.net'), {});
  assert.deepStrictEqual(r.body.bot.allowed, [BUDI]);
  const n = turns().length;
  wa.push(dm(BUDI, 'Budi', 'stok kopi berapa?'));
  await waitFor(() => turns().length > n);
  assert.match(turns().at(-1).body.messages[0].content, /^\[Dari: Budi \(\+6285511112222\) via WhatsApp — bot milik Ilham \(@ilham\)\]/);

  assert.strictEqual((await srv.json(a, 'PUT', '/api/whatsapp', { allowed: ['abc'] })).status, 400);
  const ok = await srv.json(a, 'PUT', '/api/whatsapp', { allowed: ['0812-3456-0000', BUDI] });
  assert.deepStrictEqual(ok.body.bot.allowed, ['6281234560000', BUDI], '0812… becomes 62812…');
});

test('groups: every message is kept for the summary; the bot answers only when mentioned', async () => {
  const G = '120363000000000001@g.us';
  const before = turns().length;
  wa.push({ chatId: G, senderId: BUDI + '@s.whatsapp.net', senderName: 'Budi', isGroup: true, body: 'stok kopi gayo tinggal 3 karung' });
  await new Promise((r) => setTimeout(r, 1800));
  assert.strictEqual(turns().length, before, 'not addressed: no answer');
  wa.push({ chatId: G, senderId: BUDI + '@s.whatsapp.net', senderName: 'Budi', isGroup: true, body: `@${BOT} pesan stok lagi ya`, mentionedIds: [BOT + '@s.whatsapp.net'], messageId: 'GM1' });
  await waitFor(() => turns().length > before);
  assert.match(turns().at(-1).body.messages[0].content, /pesan stok lagi ya$/);
  await waitFor(() => lastTo(G));
  assert.strictEqual(lastTo(G).replyTo, 'GM1', 'replies to the message in a group');
});

test('WA Summary counts every stored message, with group names, and an AI summary on request', async () => {
  const s = (await srv.json(a, 'GET', '/api/whatsapp/summary?range=today')).body;
  assert.ok(s.stats.messages >= 8);
  assert.ok(s.chats.some((c) => c.title === 'Tim Gudang' && c.type === 'group' && c.messages === 2));
  assert.ok(s.stats.replies >= 3);
  assert.strictEqual(s.hours.reduce((x, y) => x + y, 0), s.stats.messages);
  const made = (await srv.json(a, 'POST', '/api/whatsapp/summary', { range: 'today' })).body;
  assert.strictEqual(made.ai.overall, 'Gudang menanyakan stok.');
  assert.deepStrictEqual(made.ai.chats[0].actions, ['Pesan stok']);
});

test('turning storage off can wipe what was kept; disconnect logs the number out', async () => {
  const off = await srv.json(a, 'PUT', '/api/whatsapp', { storeAll: false, purge: true });
  assert.strictEqual(off.body.bot.storeAll, false);
  assert.strictEqual((await srv.json(a, 'GET', '/api/whatsapp/summary')).body.stats.messages, 0);
  const d = await srv.json(a, 'DELETE', '/api/whatsapp', {});
  assert.strictEqual(d.body.linked, false);
  assert.strictEqual(wa.logouts, 1);
});

test('WhatsApp formatting', () => {
  assert.strictEqual(toWhatsApp('# Judul\n**tebal** dan [link](https://x.id)'), '*Judul*\n*tebal* dan link (https://x.id)');
});
