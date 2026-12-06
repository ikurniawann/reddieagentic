'use strict';
// EPIC-049: the setup wizard links WhatsApp after the agent is created, then
// offers a tooltip tour; the top bar has a "Tour" button to replay it.
// Browser behaviour was checked with Playwright; these tests pin the wiring.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WIZ = read('trial/live-wizard.js');
const TOUR = read('trial/live-tour.js');
const SRC = read('trial/reddie-agent-dashboard.src.html');

test('the wizard steps end with activation, WhatsApp, then the tour offer', () => {
  assert.match(WIZ, /'agent','brain','channel','done','wa','tour'\]/);
  assert.match(WIZ, /wa:\['WhatsApp'/);
  assert.match(WIZ, /tour:\['Tour'/);
});

test('the WhatsApp step pairs the number with the agent the wizard just created', () => {
  assert.match(WIZ, /liveApi\('POST','\/api\/whatsapp\/pair',\{personaId:LWZ\.created\?LWZ\.created\.id:null\}\)/);
  // Skipping while a QR is up cancels only that pairing, never a linked number.
  assert.match(WIZ, /!LWZ\.wa\.linked&&LWZ\.wa\.state==='pairing'\)\{try\{await liveApi\('DELETE','\/api\/whatsapp'/);
  assert.match(WIZ, /'Lewati, nanti saja'/);
});

test('the tour step starts the tour, or skips it straight to the new agent', () => {
  assert.match(WIZ, /ltourStart\(\{after:/);
  assert.match(WIZ, /function lwzFinish\(\)\{lwzClose\(\);if\(LWZ\.created\)livePick\(LWZ\.created\.id\)\}/);
});

test('every tour step points at a menu that exists in the sidebar', () => {
  const at = SRC.indexOf('const NAV=[');
  const nav = new Set([...SRC.slice(at, at + 1500).matchAll(/\{id:'([a-z]+)'/g)].map((m) => m[1]));
  const groups = new Set([...SRC.slice(at, at + 1500).matchAll(/\{grp:'([a-z]+)'/g)].map((m) => m[1]));
  assert.deepStrictEqual([...groups], ['wa', 'tg']);
  for (const page of ['wa', 'wasum', 'tg', 'tgsum']) assert.ok(nav.has(page), `${page} is still a page under its menu`);
  const sels = [...TOUR.matchAll(/sel:'([^']+)'/g)].map((m) => m[1]);
  assert.ok(sels.length >= 7);
  for (const s of sels) {
    const id = (/data-go="([^"]+)"/.exec(s) || [])[1];
    const grp = (/data-grp="([^"]+)"/.exec(s) || [])[1];   // a menu with pages under it (WhatsApp, Telegram)
    if (id) assert.ok(nav.has(id), `no sidebar menu for ${s}`);
    else if (grp) assert.ok(groups.has(grp), `no sidebar menu group for ${s}`);
    else assert.strictEqual(s, '#tourBtn');
  }
});

test('the Tour button is added only on the live console and nothing is stored', () => {
  assert.match(TOUR, /if\(!TRIAL\.live\|\|\$\('#tourBtn'\)\)return;/);
  assert.match(TOUR, /<span>Tour<\/span>/);
  assert.doesNotMatch(TOUR, /localStorage|liveApi\(/);
});

test('the built console page carries the tour and keeps the avatar on narrow screens', () => {
  execFileSync(process.execPath, ['scripts/build-trial-page.js', 'trial/reddie-agent-dashboard.src.html'], { cwd: ROOT, stdio: 'ignore' });
  const page = read('trial/console.html');
  assert.ok(page.includes('const LTOUR_STEPS=['));
  assert.ok(page.includes('function lwzWaBody()'));
  assert.ok(page.includes('.user div:not(.avatar){display:none}'));
  const script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(script));
});
