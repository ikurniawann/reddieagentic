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

test('the wizard sends a style with the first agent', () => {
  assert.match(read('trial/live-wizard.js'), /style:'professional'\}/);
  assert.match(read('trial/live-wizard.js'), /#lwS button/);
});

test('the built page carries the tutorial, the forge and agent faces', () => {
  execFileSync(process.execPath, ['scripts/build-trial-page.js', 'trial/reddie-agent-dashboard.src.html'], { cwd: ROOT, stdio: 'ignore' });
  const page = read('trial/console.html');
  for (const s of ['function tutPage()', 'function forgeOpen(a)', 'function agentFace(a,', 'agentFace(liveWho())']) assert.ok(page.includes(s), s);
  const script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(script));
});
