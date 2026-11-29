// EPIC-035: with Resend set up, a reddie.id sign-up gets a verification email;
// its link opens a page that sets the password, and then the login works.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { createMailer, verificationEmail } = require('../lib/mailer');

// A stand-in for api.resend.com that keeps every email it is sent.
function fakeResend() {
  const mails = [];
  let failNext = false;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (failNext) { failNext = false; res.writeHead(422, { 'Content-Type': 'application/json' }); return res.end('{"message":"domain belum diverifikasi"}'); }
      mails.push({ auth: req.headers.authorization, ...JSON.parse(body) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"id":"x"}');
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({
    url: `http://127.0.0.1:${server.address().port}/emails`, mails,
    failOnce: () => { failNext = true; },
    close: () => new Promise((d) => server.close(d))
  })));
}

let gw, resend, srv, ipN = 0;
test.before(async () => {
  gw = await startFakeGateway();
  resend = await fakeResend();
  const media = tempDir();
  srv = await startServer([{ username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' }], {
    CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: path.join(media, 'media'),
    CHAT_TRIAL_SIGNUP: 'on', CHAT_TRIAL_HERMES_URL: gw.url, CHAT_TRIAL_MEDIA_DIR: path.join(media, 'media-trial'),
    CHAT_RESEND_API_KEY: 're_test_key', CHAT_MAIL_FROM: 'Reddie <halo@reddie.id>', CHAT_RESEND_URL: resend.url,
    CHAT_PUBLIC_URL: 'https://agenticreddie.reddie.id'
  });
});
test.after(async () => { await srv.stop(); await gw.close(); await resend.close(); });

async function signup(fields) {
  const r = await srv.request('/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://reddie.id', 'CF-Connecting-IP': '198.51.100.' + (++ipN) },
    body: new URLSearchParams(fields).toString()
  });
  return { status: r.status, location: r.headers.get('location'), cookie: r.headers.get('set-cookie') };
}
const tokenOf = (mail) => new URL(mail.text.match(/https:\/\/\S+/)[0]).searchParams.get('token');
const submit = (token, password) => fetch(srv.base + '/verify', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.250' },
  body: JSON.stringify({ token, password })
});

test('sign-up sends a verification email and asks to check it, without a session', async () => {
  const s = await signup({ name: 'Rina', phone: '0812 1111 2222', email: 'Rina@Contoh.id' });
  assert.strictEqual(s.status, 303);
  assert.strictEqual(s.location, 'https://reddie.id/?daftar=cek-email#section-contact');
  assert.strictEqual(s.cookie, null);
  const m = resend.mails.at(-1);
  assert.strictEqual(m.auth, 'Bearer re_test_key');
  assert.deepStrictEqual(m.to, ['rina@contoh.id']);
  assert.strictEqual(m.from, 'Reddie <halo@reddie.id>');
  assert.match(m.html, /Verifikasi email/);
  assert.match(m.text, /^Halo Rina,/);
  assert.ok(tokenOf(m).length >= 40);
});

test('the link opens the password page; saving it verifies once and the login then works', async () => {
  await signup({ name: 'Tono', phone: '0812 3333 4444', email: 'tono@contoh.id' });
  const token = tokenOf(resend.mails.at(-1));
  // Before verifying, the account cannot log in.
  assert.strictEqual((await srv.login('tono@contoh.id', 'tono-rahasia-1')).res.status, 401);

  const page = await srv.request('/verify?token=' + encodeURIComponent(token));
  assert.strictEqual(page.status, 200);
  assert.strictEqual(page.headers.get('referrer-policy'), 'no-referrer');
  const html = await page.text();
  assert.match(html, /Buat password kamu/);
  assert.match(html, /const email = "tono@contoh\.id";/);

  assert.strictEqual((await submit(token, 'pendek')).status, 400, 'short password refused, link still valid');
  const ok = await submit(token, 'tono-rahasia-1');
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(await ok.json(), { ok: true, email: 'tono@contoh.id' });
  assert.strictEqual(ok.headers.get('set-cookie'), null, 'no session: the user logs in next');

  assert.strictEqual((await submit(token, 'tono-lain-12345')).status, 410, 'a used link is spent');
  const again = await srv.request('/verify?token=' + encodeURIComponent(token));
  assert.strictEqual(again.headers.get('location'), '/login?verifikasi=gagal');

  const login = await srv.login('tono@contoh.id', 'tono-rahasia-1');
  assert.strictEqual(login.res.status, 200);
  const st = await srv.json(login.cookie, 'GET', '/api/trial/status');
  assert.strictEqual(st.body.trial.passwordSet, true, 'the wizard skips its password step');
  assert.strictEqual(st.body.trial.daysLeft, 7);
});

test('signing up again before verifying sends no second email within a minute; after verifying it goes to login', async () => {
  await signup({ name: 'Ayu', phone: '0812 5555 6666', email: 'ayu@contoh.id' });
  const first = tokenOf(resend.mails.at(-1));
  const n = resend.mails.length;
  const s = await signup({ name: 'Ayu', phone: '0812 5555 6666', email: 'ayu@contoh.id' });
  assert.strictEqual(s.location, 'https://reddie.id/?daftar=cek-email#section-contact');
  assert.strictEqual(resend.mails.length, n, 'no second email within a minute');
  assert.strictEqual((await submit(first, 'ayu-rahasia-12')).status, 200);
  const done = await signup({ name: 'Ayu', phone: '0812 5555 6666', email: 'ayu@contoh.id' });
  assert.strictEqual(done.location, '/login?akun=ada&email=ayu%40contoh.id');
});

test('bad or missing tokens go to the login page with a message', async () => {
  for (const q of ['', '?token=', '?token=abc', '?token=' + 'x'.repeat(43)]) {
    const r = await srv.request('/verify' + q);
    assert.strictEqual(r.headers.get('location'), '/login?verifikasi=gagal', q);
  }
  assert.strictEqual((await submit('x'.repeat(43), 'apa-saja-123')).status, 410);
});

test('a Resend failure still shows "check your email" and does not crash', async () => {
  resend.failOnce();
  const s = await signup({ name: 'Gagal', phone: '0812 7777 8888', email: 'gagal@contoh.id' });
  assert.strictEqual(s.location, 'https://reddie.id/?daftar=cek-email#section-contact');
});

test('mailer: off without key or sender; the email escapes the name', async () => {
  assert.strictEqual(createMailer({ apiKey: '', from: 'a@b.c' }).enabled(), false);
  assert.strictEqual(createMailer({ apiKey: 'k', from: '' }).enabled(), false);
  await assert.rejects(createMailer({ apiKey: '', from: '' }).send({ to: 'a@b.c' }));
  const m = verificationEmail({ name: '<b>x</b>', link: 'https://e.x/verify?token=a&b' });
  assert.ok(!m.html.includes('<b>x</b>'));
  assert.match(m.html, /token=a&amp;b/);
});
