// EPIC-008 T-122: the Hermes plugin that tells Aurix who is in a WhatsApp group.
// Its own Python tests run here so the gates cover it.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFile } = require('node:child_process');

test('wa-group-context plugin: python unit tests pass', async () => {
  const dir = path.join(__dirname, '..', 'deploy', 'hermes', 'plugins', 'wa-group-context');
  const r = await new Promise((resolve) => execFile('python3', ['-m', 'unittest', 'discover', '-s', 'tests'],
    { cwd: dir, env: { PATH: process.env.PATH } }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, out: stdout + stderr })));
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /Ran \d+ tests[\s\S]*OK/);
});
