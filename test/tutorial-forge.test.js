'use strict';
// EPIC-050: the sidebar's Agent/Setup toggle is gone, a Tutorial menu sits at
// the bottom of the sidebar, and adding an agent opens the game-style forge
// with a communication style and an avatar. Browser behaviour was checked with
// Playwright; these tests pin the wiring.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { STYLES } = require('../lib/console-agents');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('trial/reddie-agent-dashboard.src.html');
const TUT = read('trial/live-tutorial.js');
const FORGE = read('trial/live-agent-forge.js');

test('the sidebar has no Agent/Setup toggle and ends with the Tutorial menu', () => {
  assert.doesNotMatch(SRC, /id="seg"|data-seg=/);
  const nav = SRC.slice(SRC.indexOf('const NAV=['), SRC.indexOf('const ALL='));
  assert.match(nav, /\{sec:'help',label:'BANTUAN',items:\[\s*\{id:'tutorial',t:'Tutorial',i:'book'\}\]\}\s*\];/);
  assert.match(SRC, /PAGES\.tutorial=\(\)=>typeof tutPage==='function'/);
});

test('every tutorial topic opens directly and has an action', () => {
  const keys = [...TUT.matchAll(/^\s{4}\['([a-z]+)','/gm)].map((m) => m[1]);
  assert.deepStrictEqual(keys, ['agent', 'style', 'wa', 'tg', 'local', 'schedule', 'data', 'tour']);
  assert.match(TUT, /data-tut="\$\{k\}"/);
  assert.match(TUT, /data-tut-act=/);
  for (const go of ["go('wa')", "go('tg')", "go('local')", "go('schedule')", "go('data')", 'ltourStart()', 'forgeOpen(null)']) assert.ok(TUT.includes(go), go);
});

test('the forge offers the same three styles the server knows', () => {
  const keys = [...FORGE.slice(FORGE.indexOf('const FORGE_STYLES={'), FORGE.indexOf('const FORGE_STATS')).matchAll(/^\s{2}([a-z]+):\{t:'([^']+)'/gm)];
  assert.deepStrictEqual(keys.map((m) => m[1]), Object.keys(STYLES));
  assert.deepStrictEqual(keys.map((m) => m[2]), ['Profesional', 'Casual', 'Educative']);
});

test('the forge uploads the avatar only after the agent exists, as a shrunk square', () => {
  assert.match(FORGE, /accept="image\/png,image\/jpeg,image\/webp"/);
  assert.match(FORGE, /const n=256/);
  const save = FORGE.slice(FORGE.indexOf('async function forgeSave'));
  assert.ok(save.indexOf("'/api/console-agents'") < save.indexOf("'/avatar'"));
  assert.match(read('trial/live-multi.js'), /function lmaModal\(a\)\{forgeOpen\(a\|\|null\)\}/);
});

test('the wizard agent step is the same form as "Tambah Agent" and saves style and avatar', () => {
  const WIZ = read('trial/live-wizard.js');
  assert.match(WIZ, /\$\{forgeForm\(\)\}/);
  assert.match(WIZ, /FG\.scope='#wz'/);
  assert.match(WIZ, /\{name:a\.name,role:a\.role,persona:a\.persona,color:a\.color,style:a\.style\}/);
  assert.match(WIZ, /\/avatar',\{data:await forgeAsData\(LWZ\.face\)\}/);
  assert.doesNotMatch(WIZ, /id="lwN"|LWZ_ROLES/, 'the old fields are gone');
});

test('the built page carries the tutorial, the forge and agent faces', () => {
  execFileSync(process.execPath, ['scripts/build-trial-page.js', 'trial/reddie-agent-dashboard.src.html'], { cwd: ROOT, stdio: 'ignore' });
  const page = read('trial/console.html');
  for (const s of ['function tutPage()', 'function forgeOpen(a)', 'function agentFace(a,', 'agentFace(liveWho())']) assert.ok(page.includes(s), s);
  const script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(script));
});

// EPIC-052: preset avatars in three categories; a preset is uploaded as the agent's own picture.
test('every preset avatar is a small WebP file the forge lists by category', () => {
  const FORGE_NOW = read('trial/live-agent-forge.js');
  const cats = FORGE_NOW.slice(FORGE_NOW.indexOf('const FORGE_FACE_CATS=['), FORGE_NOW.indexOf('const forgePresetUrl'));
  // Owner's four categories, in this order. All four now have pictures.
  assert.deepStrictEqual([...cats.matchAll(/^\s{2}\['(\w+)','([^']+)'/gm)].map((m) => m[2]), ['Robot', 'Realistis', 'Doodle', 'Cartoon']);
  assert.match(cats, /\.filter\(c=>c\[0\]==='robot'\|\|c\[2\]\.length\)/, 'an empty category shows no tab');
  const keys = [...cats.matchAll(/'((?:doodle|cartoon|realistis)-\d+)'/g)].map((m) => m[1]);
  assert.strictEqual(keys.length, 11);
  assert.deepStrictEqual(fs.readdirSync(path.join(ROOT, 'public', 'assets', 'avatars')).sort(), keys.map((k) => k + '.webp').sort(), 'no file without a tab, no tab without a file');
  for (const k of keys) {
    const buf = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'avatars', k + '.webp'));
    assert.strictEqual(buf.toString('latin1', 0, 4) + buf.toString('latin1', 8, 12), 'RIFFWEBP', k);
    assert.ok(buf.length < 256 * 1024, k + ' fits the avatar limit');
  }
  // The URL carries a version, so a browser never shows an old file under a reused name.
  assert.match(FORGE_NOW, /const forgePresetUrl=k=>'\/assets\/avatars\/'\+k\+'\.webp\?v='\+FORGE_PRESET_VER;/);
  // A preset is read as a data: URL and sent through the normal avatar upload.
  assert.match(FORGE_NOW, /data:await forgeAsData\(FG\.face\)/);
});

// EPIC-054: the Agentic / ERP switcher; ERP opens Reddie ERP in a new tab.
test('the sidebar ERP switch opens Reddie ERP in a new tab, and the old ERP page still works', () => {
  assert.match(SRC, /<div class="app-sw" id="appSw"[^>]*>\s*<button class="on" data-app="agentic"[^>]*>Agentic<\/button>\s*<a data-app="erp" href="https:\/\/rederp\.reddie\.id" target="_blank" rel="noopener"[^>]*>ERP<svg/);
  assert.match(SRC, /\{id:'erp',t:'Reddie ERP',i:'grid'\}\];/);
  const erp = SRC.slice(SRC.indexOf('PAGES.erp=()=>'), SRC.indexOf('// EPIC-050: Tutorial'));
  assert.match(erp, /Segera hadir/);
  assert.match(erp, /data-go="home"/, 'a way back to Agentic');
  assert.match(SRC, /\$\('#appSw button'\)\.onclick=\(\)=>go\(page==='erp'\?'home':page\);/);
});
