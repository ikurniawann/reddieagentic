'use strict';
// EPIC-056: "Upgrade ke Reddie ERP" opens the owner's ERP setup wizard in a frame.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startServer } = require('./helpers');
const { PAGE_CSP } = require('../lib/trial');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('the wizard page is served to signed-in users with its own CSP', async () => {
  const srv = await startServer([{ username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' }], { CHAT_AGENTS: 'reddie' });
  try {
    assert.notStrictEqual((await srv.request('/erp-wizard')).status, 200, 'needs a login');
    const { cookie } = await srv.login('ilham', 'ilham-password-1');
    const r = await srv.request('/erp-wizard', { headers: { cookie } });
    assert.strictEqual(r.status, 200);
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /frame-ancestors 'self'/, 'only this site may frame it');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /connect-src 'self'/, 'it talks to this site only (EPIC-073)');
    assert.match(await r.text(), /Reddie ERP &amp; OS — Setup Wizard/);
  } finally { await srv.stop(); }
});

test('the console may frame its own pages, and the upgrade button opens the wizard', () => {
  assert.match(PAGE_CSP, /frame-src 'self'/);
  assert.match(read('scripts/build-trial-page.js'), /'function upgradeModal\(\)\{if\(TRIAL\.live\)\{erpWizardOpen\(\);return\}'/);
  const js = read('trial/live-erp-wizard.js');
  assert.match(js, /<iframe src="\/erp-wizard"/);
  assert.match(js, /e\.origin!==location\.origin/, 'only messages from this site close it');
});

test('the sidebar upgrade card hides for an account that already has a Reddie ERP tenant', () => {
  const js = read('trial/live-erp-wizard.js');
  assert.match(js, /fetch\('\/api\/erp-setup'[\s\S]{0,160}d\.erp&&d\.erp\.tenant[\s\S]{0,120}querySelectorAll\('\.sb-up'\)/);
  assert.match(js, /\nerpUpgradeSync\(\);\n/, 'checked on load');
  assert.match(js, /erpWizardClose\(\);erpUpgradeSync\(\);/, 'and again when the wizard closes');
  assert.match(read('trial/console.html'), /function erpUpgradeSync\(\)/);
});

test('the wizard has one embed block that closes the dialog', () => {
  const W = read('trial/erp-wizard.html');
  assert.strictEqual((W.match(/Reddie console embed \(EPIC-056\)/g) || []).length, 1);
  assert.match(W, /window\.fbSkip = function\(\)\{ if \(confirm\('Keluar dari setup Reddie ERP\?'\)\) tell\('close'\); \};/);
  assert.match(W, /parent\.postMessage\(\{ type: 'reddie-erp-wizard', action \}, location\.origin\)/);
});
