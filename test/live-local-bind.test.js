'use strict';
// Two handlers on one data attribute: the later one wins and the earlier
// control stops working (the agent chips on the pairing form did, 8 Dec 2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-local.js'), 'utf8');

test('Local Connection: one click handler per data attribute', () => {
  const seen = new Map();
  for (const m of src.matchAll(/querySelectorAll\('\[(data-ll[cp]-[a-z-]+)\]'\)\.forEach\(b=>b\.onclick=/g)) {
    seen.set(m[1], (seen.get(m[1]) || 0) + 1);
  }
  assert.ok(seen.size >= 5, 'pola tidak lagi cocok dengan kode');
  const twice = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
  assert.deepEqual(twice, []);
});

test('Local Connection: agent chips and the folder button use different attributes', () => {
  assert.match(src, /llcChip\('data-llc-pick="\*"'/);
  assert.match(src, /data-llc-folder="\$\{d\.id\}"/);
  assert.doesNotMatch(src, /btn-red btn-sm" data-llc-pick=/);
});
