'use strict';
// EPIC-075: the "Reddie ID" button in Reddie ERP signs its user in here with a
// one-time ticket, but only into the console account that made that ERP tenant.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { openDb } = require('../lib/db');
const { createErpSso } = require('../lib/erp-sso');
const { startServer } = require('./helpers');

const SECRET = 'rahasia-sso-uji-yang-cukup-panjang-32';
const NOW = 1_800_000_000_000;
function ticket(claims = {}, { secret = SECRET, at = NOW } = {}) {
  const iat = Math.floor(at / 1000);
  const payload = Buffer.from(JSON.stringify({ v: 1, sub: 'erp-u1', email: 'sari@contoh.id', company_id: 'c-1', iat, exp: iat + 60, jti: crypto.randomBytes(16).toString('base64url'), ...claims })).toString('base64url');
  return `${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}`;
}
function linked(db, username, company, email) {
  db.prepare("INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES (?, ?, 'x', 'member', 1)").run(username, username);
  const id = db.prepare('SELECT id FROM users WHERE username = ?').get(username).id;
  db.prepare("INSERT INTO erp_setups (user_id, industry, size, created_at, updated_at, erp_company_id, erp_email) VALUES (?, 'fnb', 'small', 1, 1, ?, ?)").run(id, company, email);
  return id;
}

test('a ticket opens only the account that made the tenant, once, within its minute', () => {
  const db = openDb(':memory:');
  const sari = linked(db, 'sari', 'c-1', 'Sari@Contoh.ID');
  linked(db, 'budi', 'c-2', 'budi@contoh.id');
  let at = NOW;
  const sso = createErpSso({ db, secret: SECRET, now: () => at });

  const good = ticket();
  assert.deepStrictEqual(sso.redeem(good), { user: { id: sari, username: 'sari' }, reason: 'ok' });
  assert.strictEqual(sso.redeem(good).reason, 'replayed');
  // Same company, another ERP user (a colleague of the owner): no account.
  assert.strictEqual(sso.redeem(ticket({ email: 'kasir@contoh.id' })).reason, 'no_linked_account');
  // Owner's email with another company: no account either.
  assert.strictEqual(sso.redeem(ticket({ company_id: 'c-2' })).reason, 'no_linked_account');
  assert.strictEqual(sso.redeem(ticket({}, { secret: 'rahasia-lain-yang-juga-panjang-sekali' })).reason, 'signature');
  assert.strictEqual(sso.redeem(good.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A'))).reason, 'signature');
  assert.strictEqual(sso.redeem('bukan.tiket.sah').reason, 'malformed');
  assert.strictEqual(sso.redeem('').reason, 'malformed');
  at = NOW + 120_000;
  assert.strictEqual(sso.redeem(ticket({}, { at: NOW })).reason, 'expired');

  db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(sari);
  at = NOW;
  assert.strictEqual(sso.redeem(ticket()).reason, 'disabled');
});

test('without a long enough secret the feature is off', () => {
  const db = openDb(':memory:');
  assert.strictEqual(createErpSso({ db, secret: 'pendek' }).available, false);
  assert.strictEqual(createErpSso({ db, secret: 'pendek' }).redeem(ticket()).reason, 'off');
  assert.strictEqual(createErpSso({ db, secret: ' '.repeat(40) }).available, false);
});

test('the secret is trimmed like the ERP trims it', () => {
  const db = openDb(':memory:');
  linked(db, 'sari', 'c-1', 'sari@contoh.id');
  const sso = createErpSso({ db, secret: `  ${SECRET} \n`, now: () => NOW });
  assert.strictEqual(sso.redeem(ticket()).reason, 'ok');
});

test('GET /auth/erp signs the linked user in and sends everyone else to the login page', async () => {
  const srv = await startServer([{ username: 'sari', displayName: 'Sari', password: 'sari-password-1', role: 'member' }], { CHAT_ERP_SSO_SECRET: SECRET });
  try {
    const db = openDb(srv.dbPath);
    const id = db.prepare("SELECT id FROM users WHERE username = 'sari'").get().id;
    db.prepare("INSERT INTO erp_setups (user_id, industry, size, created_at, updated_at, erp_company_id, erp_email) VALUES (?, 'fnb', 'small', 1, 1, 'c-1', 'sari@contoh.id')").run(id);
    db.close();

    const t = ticket({}, { at: Date.now() });
    const ok = await srv.request('/auth/erp?ticket=' + t);
    assert.strictEqual(ok.status, 303);
    assert.strictEqual(ok.headers.get('location'), '/console#home');
    const cookie = (ok.headers.get('set-cookie') || '').split(';')[0];
    const me = await srv.json(cookie, 'GET', '/api/me');
    assert.strictEqual(me.status, 200);
    assert.strictEqual(me.body.username, 'sari');

    const again = await srv.request('/auth/erp?ticket=' + t);
    assert.strictEqual(again.headers.get('location'), '/login?erp=gagal');
    assert.strictEqual(again.headers.get('set-cookie'), null);
    assert.strictEqual((await srv.request('/auth/erp')).headers.get('location'), '/login?erp=gagal');

    // Signed in as Sari already: her own ticket keeps the session as it is.
    const again2 = await srv.request('/auth/erp?ticket=' + ticket({}, { at: Date.now() }), { headers: { cookie } });
    assert.strictEqual(again2.headers.get('location'), '/console#home');
    assert.strictEqual(again2.headers.get('set-cookie'), null);

    const log = openDb(srv.dbPath).prepare("SELECT event, username, detail FROM audit_log WHERE event LIKE 'erp_sso%' ORDER BY id").all();
    assert.deepStrictEqual(log.map((r) => [r.event, r.username, r.detail]), [['erp_sso_ok', 'sari', 'ok'], ['erp_sso_failed', null, 'replayed'], ['erp_sso_failed', null, 'malformed'], ['erp_sso_ok', 'sari', 'ok']]);
  } finally { await srv.stop(); }
});

test('a ticket never replaces the session of another signed-in account', async () => {
  const srv = await startServer([
    { username: 'sari', displayName: 'Sari', password: 'sari-password-1', role: 'member' },
    { username: 'budi', displayName: 'Budi', password: 'budi-password-1', role: 'member' }
  ], { CHAT_ERP_SSO_SECRET: SECRET });
  try {
    const db = openDb(srv.dbPath);
    const id = db.prepare("SELECT id FROM users WHERE username = 'sari'").get().id;
    db.prepare("INSERT INTO erp_setups (user_id, industry, size, created_at, updated_at, erp_company_id, erp_email) VALUES (?, 'fnb', 'small', 1, 1, 'c-1', 'sari@contoh.id')").run(id);
    db.close();
    const budi = (await srv.login('budi', 'budi-password-1')).cookie;

    // Sari's ticket opened in Budi's browser: Budi stays Budi.
    const res = await srv.request('/auth/erp?ticket=' + ticket({}, { at: Date.now() }), { headers: { cookie: budi } });
    assert.strictEqual(res.status, 303);
    assert.strictEqual(res.headers.get('location'), '/console#home');
    assert.strictEqual(res.headers.get('set-cookie'), null);
    assert.strictEqual((await srv.json(budi, 'GET', '/api/me')).body.username, 'budi');

    const log = openDb(srv.dbPath).prepare("SELECT event, username, detail FROM audit_log WHERE event LIKE 'erp_sso%'").all();
    assert.deepStrictEqual(log.map((r) => [r.event, r.username, r.detail]), [['erp_sso_failed', 'sari', 'other_session:budi']]);
  } finally { await srv.stop(); }
});

// EPIC-076: the console's ERP button signs a ticket the ERP redeems.
function claimsOf(t, secret = SECRET) {
  const [payload, sig] = t.split('.');
  assert.strictEqual(sig, crypto.createHmac('sha256', secret).update(payload).digest('base64url'));
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}

test('the ERP button signs a one-minute ticket for the tenant this account made, and only that', () => {
  const db = openDb(':memory:');
  const sari = linked(db, 'sari', 'c-1', 'Sari@Contoh.ID');
  db.prepare("INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES ('budi', 'Budi', 'x', 'member', 1)").run();
  const budi = db.prepare("SELECT id FROM users WHERE username = 'budi'").get().id;
  const sso = createErpSso({ db, secret: SECRET, now: () => NOW });

  const c = claimsOf(sso.issue({ id: sari, username: 'sari' }));
  assert.deepStrictEqual({ ...c, jti: typeof c.jti }, { v: 1, aud: 'rederp', sub: String(sari), email: 'sari@contoh.id', company_id: 'c-1', iat: NOW / 1000, exp: NOW / 1000 + 60, jti: 'string' });
  assert.notStrictEqual(sso.issue({ id: sari }), sso.issue({ id: sari }), 'a fresh jti every time');
  assert.strictEqual(sso.issue({ id: budi, username: 'budi' }), null, 'no tenant, no ticket');
  assert.strictEqual(sso.issue(null), null);
  assert.strictEqual(createErpSso({ db, secret: 'pendek' }).issue({ id: sari }), null, 'feature off');

  // A ticket meant for the ERP cannot be replayed here; the ERP's own tickets still work.
  assert.strictEqual(sso.redeem(sso.issue({ id: sari })).reason, 'audience');
  assert.strictEqual(sso.redeem(ticket({ aud: 'console' })).reason, 'ok');
});

test('GET /erp/buka sends the tenant owner to the ERP with a ticket and everyone else to its front page', async () => {
  const srv = await startServer([
    { username: 'sari', displayName: 'Sari', password: 'sari-password-1', role: 'member' },
    { username: 'budi', displayName: 'Budi', password: 'budi-password-1', role: 'member' }
  ], { CHAT_ERP_SSO_SECRET: SECRET, CHAT_ERP_PUBLIC_URL: 'https://erp.contoh.id/' });
  try {
    const db = openDb(srv.dbPath);
    const id = db.prepare("SELECT id FROM users WHERE username = 'sari'").get().id;
    db.prepare("INSERT INTO erp_setups (user_id, industry, size, created_at, updated_at, erp_company_id, erp_email) VALUES (?, 'fnb', 'small', 1, 1, 'c-1', 'sari@contoh.id')").run(id);
    db.close();

    const sari = (await srv.login('sari', 'sari-password-1')).cookie;
    const res = await srv.request('/erp/buka', { headers: { cookie: sari } });
    assert.strictEqual(res.status, 302);
    assert.strictEqual(res.headers.get('referrer-policy'), 'no-referrer');
    const loc = new URL(res.headers.get('location'));
    assert.strictEqual(loc.origin + loc.pathname, 'https://erp.contoh.id/api/reddie-id/sso');
    assert.strictEqual(claimsOf(loc.searchParams.get('ticket')).company_id, 'c-1');

    const budi = (await srv.login('budi', 'budi-password-1')).cookie;
    assert.strictEqual((await srv.request('/erp/buka', { headers: { cookie: budi } })).headers.get('location'), 'https://erp.contoh.id/');
    assert.strictEqual((await srv.request('/erp/buka')).headers.get('location'), 'https://erp.contoh.id/');
  } finally { await srv.stop(); }
});
