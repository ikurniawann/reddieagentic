// EPIC-072: the owner picks a folder of their own PC by browsing. The bridge
// answers with folder names inside the home folder only; the server lets only
// the PC's owner ask, and no agent tool reaches it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir } = require('./helpers');

const home = fs.realpathSync(tempDir());
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.REDDIE_HOME = path.join(home, '.reddie');
const br = require('../bridge/reddie-bridge.js');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const { createLocalBridge } = require('../lib/local-bridge');

const outside = fs.realpathSync(tempDir());
fs.mkdirSync(path.join(home, 'Documents', 'Kantor', 'Arsip'), { recursive: true });
fs.mkdirSync(path.join(home, 'Documents', 'Kantor', 'node_modules'));
fs.mkdirSync(path.join(home, 'Documents', '.rahasia'));
fs.mkdirSync(path.join(home, 'Desktop'));
fs.mkdirSync(path.join(home, '.ssh'));
fs.mkdirSync(path.join(home, 'Library'));
fs.writeFileSync(path.join(home, 'Documents', 'catatan.md'), 'x');
fs.symlinkSync(outside, path.join(home, 'Documents', 'keluar'));

test('bridge dirs: folder names inside home only, no files, nothing hidden or denied', () => {
  const top = br.TOOLS.dirs({});
  assert.deepStrictEqual([top.path, top.home, top.parent, top.dirs], [home, true, null, ['Desktop', 'Documents']]);
  const docs = br.TOOLS.dirs({ path: path.join(home, 'Documents') });
  assert.deepStrictEqual([docs.home, docs.parent, docs.dirs], [false, home, ['Kantor']], 'no file, no hidden folder, no link');
  assert.deepStrictEqual(br.TOOLS.dirs({ path: '~/Documents/Kantor' }).dirs, ['Arsip']);
  assert.throws(() => br.TOOLS.dirs({ path: path.dirname(home) }), /di luar folder pengguna/);
  assert.throws(() => br.TOOLS.dirs({ path: '/' }), /di luar folder pengguna/);
  assert.throws(() => br.TOOLS.dirs({ path: path.join(home, 'Documents', 'keluar') }), /di luar folder pengguna/, 'a link out of home is followed first');
  assert.throws(() => br.TOOLS.dirs({ path: path.join(home, '.ssh') }), /tidak bisa dipilih/);
  assert.throws(() => br.TOOLS.dirs({ path: path.join(home, 'Documents', '..', 'Library') }), /tidak bisa dipilih/);
  assert.throws(() => br.TOOLS.dirs({ path: path.join(home, 'Documents', 'catatan.md') }), /bukan folder/);
  assert.throws(() => br.TOOLS.dirs({ path: path.join(home, 'TidakAda') }), /tidak ditemukan/);
});

test('server: only the owner of an online, current PC browses; agents have no such tool', async () => {
  const db = openDb(path.join(tempDir(), 't.db'));
  const mk = async (n) => { const u = await auth.createUser(db, { username: n, displayName: n, password: 'rahasia-panjang-1' }); return { id: u.id, username: n, displayName: n, role: 'admin' }; };
  const sari = await mk('sari'), budi = await mk('budi');
  const lb = createLocalBridge({ db, pollWaitMs: 50, jobTimeoutMs: 2000 });
  const { token, deviceId } = lb.pair({ code: lb.newPairCode(sari).code, name: 'Laptop', os: 'linux', folders: [] });
  let running = true, version = '1.2.0';
  const jobs = [];
  const loop = (async () => {
    while (running) {
      const r = await lb.poll(token, { version, host: 'laptop' });
      for (const job of r.jobs || []) {
        jobs.push(job.tool);
        let out;
        try { out = { id: job.id, ok: true, data: br.TOOLS[job.tool](job.args) }; } catch (e) { out = { id: job.id, ok: false, error: e.message }; }
        lb.result(token, out);
      }
    }
  })();
  try {
    await new Promise((r) => setTimeout(r, 120));
    await assert.rejects(lb.consoleDirs(budi, deviceId, ''), (e) => e.status === 404, "someone else's PC");
    await assert.rejects(lb.consoleDirs(sari, deviceId, ''), (e) => e.status === 426 && /Perbarui ke 1\.3\.0/.test(e.message), 'an old bridge is told to update');
    assert.deepStrictEqual(jobs, [], 'nothing was sent to the old bridge');
    version = '1.3.0';
    await new Promise((r) => setTimeout(r, 150));
    const top = await lb.consoleDirs(sari, deviceId, '');
    assert.deepStrictEqual([top.path, top.home, top.sep, top.dirs], [home, true, '/', ['Desktop', 'Documents']]);
    assert.deepStrictEqual((await lb.consoleDirs(sari, deviceId, path.join(home, 'Documents'))).dirs, ['Kantor']);
    await assert.rejects(lb.consoleDirs(sari, deviceId, '/etc'), (e) => e.status === 422 && /di luar folder pengguna/.test(e.message));
    assert.ok(!lb.TOOLS.some((t) => /dirs/.test(t.name)), 'not an agent tool');
    const t = lb.startTurn(sari, null, 'main', { write: true });
    const r = await lb.handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'local_dirs', arguments: { session: t.key } } });
    assert.ok(r.error || r.result.isError, 'an agent cannot ask for it');
    assert.deepStrictEqual(jobs, ['dirs', 'dirs', 'dirs']);
  } finally {
    running = false; lb.revoke(sari, deviceId); await loop.catch(() => {}); lb.close(); db.close();
  }
});
