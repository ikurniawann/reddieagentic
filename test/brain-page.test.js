'use strict';
// EPIC-055: the Second Brain page is wired into the console and keeps file
// content from running script.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('Second Brain is a menu of the console and its page is built in', () => {
  const SRC = read('trial/reddie-agent-dashboard.src.html');
  assert.match(SRC, /\{id:'brain',t:'Second Brain',i:'cpu'\}/);
  assert.match(SRC, /PAGES\.brain=\(\)=>typeof brainPage==='function'/);
  execFileSync(process.execPath, ['scripts/build-trial-page.js', 'trial/reddie-agent-dashboard.src.html'], { cwd: ROOT, stdio: 'ignore' });
  const page = read('trial/console.html');
  assert.ok(page.includes('const BRN=(()=>{'));
  const script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(script));
});

test('the page keeps to its own names and never makes a script link', () => {
  const B = read('trial/live-brain.js');
  assert.doesNotMatch(B, /function page\(/, 'the console owns the name "page"');
  assert.match(B, /\/\^\(https\?:\|mailto:\)\/i\.test\(raw\)\?`<a href=/, 'only web and mail links become links');
  assert.doesNotMatch(B, /<img[^>]*src="\$/, 'no images from file content');
  assert.match(B, /if\(!page_on\(\)\|\|page!=='brain'\)\{running=false;return\}/, 'the animation stops off the page');
});
