'use strict';
// EPIC-073: the Reddie ERP setup wizard recommends ERP modules from the
// industry, saves the choice per account, and lets the user's agent read a
// free-text description without ever inventing an industry or a module.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, tempDir } = require('./helpers');
const catalog = require('../lib/erp-catalog');
const { openDb } = require('../lib/db');
const { createErpSetup } = require('../lib/erp-setup');

const client = (srv, cookie) => async (method, p, body) => {
  const r = await fetch(srv.base + p, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: srv.base }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
// A Hermes that answers every turn with the text set in `next`.
function hermes() {
  const state = { next: '{}', calls: [] };
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      state.calls.push(raw ? JSON.parse(raw) : {});
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: state.next }, finish_reason: 'stop' }] }));
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(Object.assign(state, { url: 'http://127.0.0.1:' + server.address().port, close: () => new Promise((d) => { server.closeAllConnections(); server.close(d); }) }))));
}
const USERS = [{ username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' }, { username: 'sari', displayName: 'Sari', password: 'sari-password-1', role: 'member' }];

test('the recommendation matches the answers the ERP itself gave for the same input', () => {
  assert.ok(catalog.samples.length >= 5);
  for (const s of catalog.samples) {
    const r = catalog.recommend(s.input);
    assert.deepStrictEqual(r.recommended.map((x) => x.key), s.recommended, s.input.industry);
    assert.deepStrictEqual(r.optional.map((x) => x.key), s.optional, s.input.industry);
    assert.deepStrictEqual(r.notNeeded, s.notNeeded, s.input.industry);
    assert.deepStrictEqual(r.core, s.core, s.input.industry);
  }
});

test('an industry drives the modules: dependencies come along, clinic types stay with clinics', () => {
  const fnb = catalog.recommend({ industry: 'fnb', size: 'small', needs: [] });
  assert.deepStrictEqual(fnb.recommended.map((x) => x.key).slice(0, 2), ['pos', 'crm']);
  assert.ok(fnb.recommended.every((x) => x.reason), 'every recommendation says why');
  const legal = catalog.recommend({ industry: 'legal', size: 'small' }).recommended.map((x) => x.key);
  assert.ok(legal.includes('projects'), 'legal needs projects');
  const dep = catalog.recommend({ industry: 'legal', size: 'small' }).recommended.find((x) => x.key === 'projects');
  assert.match(dep.reason, /./);
  assert.ok(!catalog.recommend({ industry: 'fnb', size: 'small', needs: ['clinic_dental'] }).recommended.some((x) => x.key === 'clinic-dental'));
  assert.ok(catalog.recommend({ industry: 'clinic', size: 'small', needs: ['clinic_dental'] }).recommended.some((x) => x.key === 'clinic-dental'));
  assert.ok(catalog.recommend({ industry: 'fnb', size: 'large' }).recommended.some((x) => x.key === 'bi'), 'many branches get BI');
  assert.deepStrictEqual(catalog.recommend({ industry: 'ngarang' }).recommended, []);
});

test('a chosen list always holds the core modules and what each module needs', () => {
  const on = catalog.resolve(['legal-litigation', 'modul-karangan']);
  for (const k of ['dashboard', 'settings', 'items', 'accounting', 'hris', 'ess', 'legal', 'projects', 'legal-litigation']) assert.ok(on.includes(k), k);
  assert.ok(!on.includes('modul-karangan'));
});

test('the wizard API: catalog, recommendation, save per account, and validation', async () => {
  const srv = await startServer(USERS, { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir() });
  try {
    assert.notStrictEqual((await fetch(srv.base + '/api/erp-setup')).status, 200, 'needs a login');
    const a = client(srv, (await srv.login('ilham', 'ilham-password-1')).cookie);
    const b = client(srv, (await srv.login('sari', 'sari-password-1')).cookie);

    const first = await a('GET', '/api/erp-setup');
    assert.strictEqual(first.status, 200);
    assert.strictEqual(first.json.saved, null);
    assert.strictEqual(first.json.catalog.industries.length, 14);
    assert.strictEqual(first.json.catalog.modules.length, 50);
    assert.ok(first.json.catalog.industries.every((i) => i.label && i.hint));
    assert.ok(first.json.catalog.modules.find((m) => m.key === 'pos').trialBlocked);

    const rec = await a('POST', '/api/erp-setup/recommend', { industry: 'manufacturing', size: 'medium', needs: ['production', 'clinic_eye'] });
    assert.strictEqual(rec.status, 200);
    assert.ok(rec.json.recommended.some((x) => x.key === 'manufacturing'));
    assert.ok(!rec.json.needs.includes('clinic_eye'));
    assert.ok(rec.json.modules.includes('accounting') && rec.json.modules.includes('quality'));

    assert.strictEqual((await a('PUT', '/api/erp-setup', { industry: 'ngarang', size: 'small', modules: [] })).status, 400);
    assert.strictEqual((await a('PUT', '/api/erp-setup', { industry: 'fnb', size: 'raksasa', modules: [] })).status, 400);
    assert.strictEqual((await a('PUT', '/api/erp-setup', { industry: 'fnb', size: 'small' })).status, 400, 'modules are required');

    const saved = await a('PUT', '/api/erp-setup', { company: '  Kopi   Senja <b> ', industry: 'fnb', industryDetail: 'kafe', size: 'small', needs: ['online', 'clinic_eye', 'ngarang'], modules: ['shop', 'modul-karangan'], mode: 'manual' });
    assert.strictEqual(saved.status, 200);
    assert.strictEqual(saved.json.company, 'Kopi Senja <b>');
    assert.deepStrictEqual(saved.json.needs, ['online']);
    assert.ok(saved.json.modules.includes('shop') && saved.json.modules.includes('pos'), 'shop pulls POS in');
    assert.ok(saved.json.modules.includes('hris') && !saved.json.modules.includes('modul-karangan'));

    await a('PUT', '/api/erp-setup', { industry: 'retail', size: 'micro', modules: [] });
    const again = (await a('GET', '/api/erp-setup')).json.saved;
    assert.strictEqual(again.industry, 'retail', 'one setup per account, the last save wins');
    assert.strictEqual((await b('GET', '/api/erp-setup')).json.saved, null, 'another account sees nothing of it');

    assert.strictEqual((await a('POST', '/api/erp-setup/agent', { messages: [] })).status, 400);
    assert.strictEqual((await a('DELETE', '/api/erp-setup')).status, 404);
  } finally { await srv.stop(); }
});

test('the agent reads a description; only catalog values survive', async () => {
  const h = await hermes();
  const srv = await startServer(USERS, { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_URL: h.url });
  try {
    const a = client(srv, (await srv.login('ilham', 'ilham-password-1')).cookie);
    assert.strictEqual((await a('GET', '/api/erp-setup')).json.agent, true);

    h.next = 'Tentu.\n```json\n{"reply":"Kafe dengan tiga cabang, saya catat.","company":"Kopi Senja","industry":"fnb","industryDetail":"kafe","size":"small","needs":["online","ngarang"],"modules":["hospital"]}\n```';
    const r1 = await a('POST', '/api/erp-setup/agent', { messages: [{ role: 'user', text: 'Kafe Kopi Senja, 3 cabang, jual online juga' }] });
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.json.ready, true);
    assert.deepStrictEqual(r1.json.draft, { company: 'Kopi Senja', industry: 'fnb', industryDetail: 'kafe', size: 'small', needs: ['online'], mode: 'agent' });
    assert.ok(r1.json.recommendation.modules.includes('pos') && r1.json.recommendation.modules.includes('shop'));
    assert.ok(!r1.json.recommendation.modules.includes('hospital'), 'the agent cannot add a module');
    const sent = h.calls[0].messages[0].content;
    assert.match(sent, /- fnb: F&B/);
    assert.match(sent, /Pengguna: Kafe Kopi Senja/);

    // A made-up industry keeps what was known and stays not ready.
    h.next = '{"reply":"Usaha apa tepatnya?","industry":"tambang-emas","size":"raksasa","needs":"semua"}';
    const r2 = await a('POST', '/api/erp-setup/agent', { messages: [{ role: 'user', text: 'tambang' }], draft: { company: 'PT X' } });
    assert.strictEqual(r2.json.ready, false);
    assert.strictEqual(r2.json.draft.industry, null);
    assert.strictEqual(r2.json.draft.company, 'PT X');
    assert.strictEqual(r2.json.recommendation, null);
    assert.strictEqual(r2.json.reply, 'Usaha apa tepatnya?');

    h.next = 'maaf, saya tidak paham';
    assert.strictEqual((await a('POST', '/api/erp-setup/agent', { messages: [{ role: 'user', text: 'halo' }] })).status, 502);
    assert.strictEqual((await a('GET', '/api/erp-setup')).json.saved, null, 'a chat saves nothing by itself');
  } finally { await srv.stop(); await h.close(); }
});

test('the chat is rate limited per account and unavailable without an agent', async () => {
  const db = openDb(':memory:');
  let t = 1e12;
  const s = createErpSetup({ db, now: () => t, maxTurnsPerHour: 2, ask: async () => '{"reply":"ok","industry":"retail","size":"micro"}' });
  const u = { id: 1, username: 'a' };
  const body = { messages: [{ role: 'user', text: 'toko baju' }] };
  assert.strictEqual((await s.agentTurn(u, body)).ready, true);
  await s.agentTurn(u, body);
  await assert.rejects(() => s.agentTurn(u, body), (e) => e.status === 429);
  assert.strictEqual((await s.agentTurn({ id: 2, username: 'b' }, body)).ready, true, 'another account has its own count');
  t += 3601e3;
  assert.strictEqual((await s.agentTurn(u, body)).ready, true, 'the count clears after an hour');
  await assert.rejects(() => createErpSetup({ db }).agentTurn(u, body), (e) => e.status === 503);
  await assert.rejects(() => createErpSetup({ db, ask: async () => { throw new Error('down'); } }).agentTurn(u, body), (e) => e.status === 502);
});

test('the wizard page talks to this site only and no longer carries the mockup steps', () => {
  const W = fs.readFileSync(path.join(__dirname, '..', 'trial', 'erp-wizard.html'), 'utf8');
  assert.match(W, /fbApi\('GET', '\/api\/erp-setup'\)/);
  assert.match(W, /fbApi\('PUT', '\/api\/erp-setup'/);
  assert.doesNotMatch(W, /https?:\/\/(?!fonts\.g|www\.w3\.org)[a-z]/i, 'no other host');
  for (const gone of ['PAY_METHODS', 'fbPaymentHTML', 'runInstall', 'FB_KNOWN', 'witos_config', 'Confirm Payment']) assert.ok(!W.includes(gone), gone);
});
