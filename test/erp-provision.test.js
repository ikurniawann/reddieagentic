'use strict';
// EPIC-074: a saved Reddie ERP setup becomes an ERP tenant through the ERP's
// own provisioning endpoint. The console sends the saved choice, keeps one
// tenant per account, and never holds an ERP password.
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../lib/db');
const { createErpSetup } = require('../lib/erp-setup');
const { createErpProvision } = require('../lib/erp-provision');

function setup(reply) {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES ('sari', 'Sari', 'x', 'member', 1)").run();
  const user = db.prepare("SELECT * FROM users WHERE username = 'sari'").get();
  const calls = [];
  const events = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = typeof reply === 'function' ? reply(calls.length) : reply;
    if (r instanceof Error) throw r;
    return { status: r.status, json: async () => r.json };
  };
  const erpSetup = createErpSetup({ db });
  const prov = createErpProvision({ db, url: 'https://erp.test/', token: 'arkiv_rahasia', fetchImpl, now: () => 5000, onEvent: (e, u, d) => events.push([e, u, d]) });
  return { db, user, calls, events, erpSetup, prov };
}
const OK = { status: 201, json: { success: true, data: { company_id: 'c-1', status: 'trial', trial_ends_at: '2027-01-01T00:00:00.000Z', enabled_modules: ['warehouse'], pending_modules: ['pos'], login_url: 'https://erp.test/login' } } };
const FORM = { company: 'Kopi Senja', name: 'Sari', email: ' Sari@Contoh.ID ', phone: '0812 3456 7890' };
const save = (t) => t.erpSetup.save(t.user, { industry: 'fnb', size: 'small', needs: [], modules: ['pos', 'warehouse'], mode: 'manual' });

test('sends the saved setup to the ERP with the machine token and records the tenant', async () => {
  const t = setup(OK);
  save(t);
  const out = await t.prov.create(t.user, FORM);
  assert.strictEqual(t.calls.length, 1);
  const c = t.calls[0];
  assert.strictEqual(c.url, 'https://erp.test/api/provisioning/tenants');
  assert.strictEqual(c.headers.authorization, 'Bearer arkiv_rahasia');
  assert.strictEqual(c.body.pic_email, 'sari@contoh.id');
  assert.strictEqual(c.body.industry, 'fnb');
  assert.strictEqual(c.body.business_size, 'small');
  assert.strictEqual(c.body.source, 'console');
  assert.ok(c.body.modules.includes('pos') && c.body.modules.includes('warehouse'));
  assert.deepStrictEqual(out.tenant, { email: 'sari@contoh.id', status: 'trial', pending: ['pos'], loginUrl: 'https://erp.test/login', createdAt: 5000 });
  assert.strictEqual(t.events[0][0], 'erp_tenant_created');
  // Nothing secret reaches the caller or the saved row.
  assert.ok(!JSON.stringify(out).includes('arkiv_'));
  assert.ok(!JSON.stringify(t.db.prepare('SELECT * FROM erp_setups').all()).includes('arkiv_'));
});

test('an initial password goes to the ERP and back to the owner, never into the database or the audit', async () => {
  const t = setup(OK);
  save(t);
  await t.prov.create(t.user, FORM);
  assert.ok(!('initial_password' in t.calls[0].body));
  const p = setup(OK);
  save(p);
  const bodies = [];
  const prov = createErpProvision({ db: p.db, url: 'https://erp.test', token: 'arkiv_x', initialPassword: 'Contohawal2026', onEvent: (...e) => p.events.push(e),
    fetchImpl: async (u, init) => { bodies.push(JSON.parse(init.body)); return { status: 201, json: async () => OK.json }; } });
  assert.strictEqual(prov.status(p.user).tenant, null);
  assert.strictEqual((await prov.create(p.user, FORM)).tenant.initialPassword, 'Contohawal2026');
  assert.strictEqual(bodies[0].initial_password, 'Contohawal2026');
  assert.ok(!JSON.stringify(p.db.prepare('SELECT * FROM erp_setups').all()).includes('Contohawal2026'));
  assert.ok(!JSON.stringify(p.events).includes('Contohawal2026'));
});

test('one tenant per account, and the modules come from the saved setup, not from the request', async () => {
  const t = setup(OK);
  save(t);
  await t.prov.create(t.user, { ...FORM, modules: ['bi', 'karangan'], industry: 'legal' });
  assert.strictEqual(t.calls[0].body.industry, 'fnb');
  assert.ok(!t.calls[0].body.modules.includes('bi'));
  await assert.rejects(() => t.prov.create(t.user, FORM), (e) => e.status === 409);
  assert.strictEqual(t.calls.length, 1);
});

test('refuses before calling the ERP: no saved setup, bad form, feature off', async () => {
  const t = setup(OK);
  await assert.rejects(() => t.prov.create(t.user, FORM), (e) => e.status === 400 && /Simpan setup/.test(e.message));
  save(t);
  for (const bad of [{ ...FORM, email: 'bukan-email' }, { ...FORM, phone: 'abc' }, { ...FORM, name: '' }, { ...FORM, company: '' }]) {
    await assert.rejects(() => t.prov.create(t.user, bad), (e) => e.status === 400);
  }
  assert.strictEqual(t.calls.length, 0);
  const off = createErpProvision({ db: t.db, url: '', token: '' });
  assert.strictEqual(off.status(t.user).available, false);
  await assert.rejects(() => off.create(t.user, FORM), (e) => e.status === 503);
});

test('ERP answers are turned into plain messages and nothing is recorded on failure', async () => {
  const cases = [
    [{ status: 409, json: { success: false, error: 'x' } }, 409, /sudah punya akun/],
    [{ status: 400, json: { success: false, error: 'Modul tidak dikenal: abc' } }, 400, /Modul tidak dikenal/],
    [{ status: 401, json: { success: false, error: 'Token tidak valid' } }, 502, /Hubungi admin/],
    [{ status: 201, json: { success: true, data: {} } }, 502, /Hubungi admin/],
    [new Error('ECONNREFUSED'), 502, /tidak menjawab/],
  ];
  for (const [reply, status, msg] of cases) {
    const t = setup(reply);
    save(t);
    await assert.rejects(() => t.prov.create(t.user, FORM), (e) => e.status === status && msg.test(e.message) && !/arkiv_|Token/.test(e.message));
    assert.strictEqual(t.prov.status(t.user).tenant, null);
    // A failed try does not lock the account: the next one may succeed.
  }
  const t = setup((n) => (n === 1 ? new Error('down') : OK));
  save(t);
  await assert.rejects(() => t.prov.create(t.user, FORM));
  assert.strictEqual((await t.prov.create(t.user, FORM)).tenant.status, 'trial');
});

test('a second click while the ERP is still answering is refused', async () => {
  let release;
  const t = setup(OK);
  save(t);
  const slow = createErpProvision({ db: t.db, url: 'https://erp.test', token: 'arkiv_x', fetchImpl: () => new Promise((r) => { release = () => r({ status: 201, json: async () => OK.json }); }) });
  const first = slow.create(t.user, FORM);
  await assert.rejects(() => slow.create(t.user, FORM), (e) => e.status === 409 && /sedang dibuat/.test(e.message));
  release();
  assert.strictEqual((await first).tenant.status, 'trial');
});
