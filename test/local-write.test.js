// EPIC-058: the owner lets agents edit, move, and delete files on one PC.
// The server gates it per PC and per turn (owner only); the bridge checks the
// permission and the folders again, and a delete goes to the Reddie trash.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir } = require('./helpers');

// The bridge reads HOME and REDDIE_HOME when it loads.
const home = tempDir();
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.REDDIE_HOME = path.join(home, '.reddie');
const br = require('../bridge/reddie-bridge.js');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const { createLocalBridge } = require('../lib/local-bridge');

const docs = path.join(home, 'Documents');
const kantor = path.join(docs, 'Kantor');
function freshFiles() {
  fs.rmSync(docs, { recursive: true, force: true });
  fs.mkdirSync(path.join(kantor, 'Arsip'), { recursive: true });
  fs.writeFileSync(path.join(kantor, 'catatan.md'), '# Catatan\nlama');
  fs.writeFileSync(path.join(kantor, 'invoice-01.pdf'), '%PDF-1.4');
  fs.mkdirSync(path.join(kantor, 'Rahasia'));
  fs.writeFileSync(path.join(kantor, 'Rahasia', '.env'), 'KEY=1');
  fs.writeFileSync(path.join(home, 'luar.txt'), 'di luar');
}

test('bridge: nothing changes while the permission is off', () => {
  freshFiles();
  br.setFolders([docs]);
  br.setPerms(null);
  assert.throws(() => br.write({ path: path.join(kantor, 'baru.md'), text: 'x' }), /belum mengizinkan edit/);
  assert.throws(() => br.move({ from: path.join(kantor, 'catatan.md'), to: path.join(kantor, 'Arsip') }), /belum mengizinkan pindah/);
  assert.throws(() => br.remove({ path: path.join(kantor, 'catatan.md') }), /belum mengizinkan hapus/);
  assert.ok(fs.existsSync(path.join(kantor, 'catatan.md')));
});

test('bridge: edit creates and replaces text files, keeping the old text in the trash', () => {
  freshFiles();
  br.setFolders([docs]);
  br.setPerms({ edit: true });
  const made = br.write({ path: path.join(kantor, 'Baru', 'ringkasan.md'), text: '# Ringkasan' });
  assert.strictEqual(made.created, true);
  assert.strictEqual(fs.readFileSync(path.join(kantor, 'Baru', 'ringkasan.md'), 'utf8'), '# Ringkasan');
  const edited = br.write({ path: path.join(kantor, 'catatan.md'), text: '# Catatan\nbaru' });
  assert.strictEqual(edited.created, false);
  assert.strictEqual(fs.readFileSync(path.join(kantor, 'catatan.md'), 'utf8'), '# Catatan\nbaru');
  assert.strictEqual(fs.readFileSync(edited.backup, 'utf8'), '# Catatan\nlama', 'the old text is kept');
  assert.ok(edited.backup.startsWith(br.TRASH));
  br.write({ path: path.join(kantor, 'catatan.md'), text: '\ntambahan', append: true });
  assert.match(fs.readFileSync(path.join(kantor, 'catatan.md'), 'utf8'), /baru\ntambahan$/);

  for (const [p, why] of [
    [path.join(kantor, 'jalan.sh'), /hanya boleh menulis file teks/],
    [path.join(kantor, 'skrip.bat'), /hanya boleh menulis file teks/],
    [path.join(kantor, '.env'), /tidak boleh dipakai/],
    [path.join(kantor, 'Rahasia', '.env'), /tidak boleh dipakai/],
    [path.join(home, 'luar.txt'), /di luar folder/],
    [path.join(kantor, '..', '..', 'luar.txt'), /di luar folder/],
    [path.join(home, 'Lain', 'baru.md'), /di luar folder/]
  ]) assert.throws(() => br.write({ path: p, text: 'x' }), why, p);
  assert.throws(() => br.write({ path: path.join(kantor, 'besar.md'), text: 'x'.repeat(201 * 1024) }), /200 KB/);
  assert.strictEqual(fs.readFileSync(path.join(home, 'luar.txt'), 'utf8'), 'di luar');
});

test('bridge: move renames and files things away, never over another file', () => {
  freshFiles();
  br.setFolders([docs]);
  br.setPerms({ move: true });
  const into = br.move({ from: path.join(kantor, 'invoice-01.pdf'), to: path.join(kantor, 'Arsip') });
  assert.strictEqual(into.to, path.join(kantor, 'Arsip', 'invoice-01.pdf'), 'an existing folder as target keeps the name');
  br.move({ from: path.join(kantor, 'Arsip', 'invoice-01.pdf'), to: path.join(kantor, '2026', 'Januari', 'inv-jan.pdf') });
  assert.ok(fs.existsSync(path.join(kantor, '2026', 'Januari', 'inv-jan.pdf')), 'missing folders are made');
  fs.writeFileSync(path.join(kantor, 'b.md'), 'b');
  assert.throws(() => br.move({ from: path.join(kantor, 'catatan.md'), to: path.join(kantor, 'b.md') }), /sudah ada/);
  assert.throws(() => br.move({ from: path.join(kantor, 'catatan.md'), to: path.join(kantor, 'catatan.bat') }), /ekstensi/);
  assert.throws(() => br.move({ from: path.join(kantor, 'catatan.md'), to: path.join(home, 'catatan.md') }), /di luar folder/);
  assert.throws(() => br.move({ from: docs, to: path.join(docs, 'X') }), /folder yang diizinkan|di luar/);
  assert.throws(() => br.move({ from: path.join(kantor, 'Arsip'), to: path.join(kantor, 'Arsip', 'Dalam') }), /dirinya sendiri/);
  assert.throws(() => br.move({ from: path.join(kantor, 'Rahasia'), to: path.join(kantor, 'Rahasia2') }), /tersembunyi atau rahasia/);
  assert.strictEqual(fs.readFileSync(path.join(kantor, 'b.md'), 'utf8'), 'b');
});

test('bridge: delete moves into the Reddie trash, never the allowed folder itself', () => {
  freshFiles();
  br.setFolders([docs]);
  br.setPerms({ delete: true });
  const r = br.remove({ path: path.join(kantor, 'catatan.md') });
  assert.ok(!fs.existsSync(path.join(kantor, 'catatan.md')));
  assert.strictEqual(fs.readFileSync(r.trash, 'utf8'), '# Catatan\nlama', 'still there in the trash');
  assert.strictEqual(fs.readFileSync(path.join(path.dirname(r.trash), 'asal.txt'), 'utf8').trim(), path.join(kantor, 'catatan.md'));
  const folder = br.remove({ path: path.join(kantor, 'Arsip') });
  assert.ok(fs.statSync(folder.trash).isDirectory());
  assert.throws(() => br.remove({ path: docs }), /tidak bisa dihapus/);
  assert.throws(() => br.remove({ path: path.join(kantor, 'Rahasia') }), /tersembunyi atau rahasia/);
  assert.throws(() => br.remove({ path: path.join(home, 'luar.txt') }), /di luar folder/);
  assert.ok(fs.existsSync(path.join(home, 'luar.txt')));
});

// The server side, with the bridge answering its jobs in-process.
test('server: per PC permission, owner turns only, and every attempt logged', async () => {
  freshFiles();
  const db = openDb(path.join(tempDir(), 't.db'));
  const u = await auth.createUser(db, { username: 'sari', displayName: 'Sari', password: 'rahasia-panjang-1' });
  const other = await auth.createUser(db, { username: 'budi', displayName: 'Budi', password: 'rahasia-panjang-2' });
  const user = { id: u.id, username: 'sari', displayName: 'Sari', role: 'admin' };
  const budi = { id: other.id, username: 'budi', displayName: 'Budi', role: 'member' };
  const lb = createLocalBridge({ db, pollWaitMs: 50, jobTimeoutMs: 2000 });
  const { token, deviceId } = lb.pair({ code: lb.newPairCode(user).code, name: 'Laptop', os: 'linux', folders: [docs] });

  // A tiny bridge loop: poll, apply what the server says, answer jobs.
  let running = true;
  const loop = (async () => {
    while (running) {
      const r = await lb.poll(token, null);
      br.setFolders(r.folders); br.setPerms(r.perms);
      for (const job of r.jobs || []) {
        let out;
        try { out = { id: job.id, ok: true, data: br.TOOLS[job.tool](job.args) }; } catch (e) { out = { id: job.id, ok: false, error: e.message }; }
        lb.result(token, out);
      }
    }
  })();
  const call = async (key, name, args) => {
    const r = await lb.handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { session: key, ...args } } });
    return { error: !!r.result.isError, text: r.result.content[0].text };
  };
  try {
    assert.deepStrictEqual(lb.overview(user).devices[0].perms, { edit: false, move: false, delete: false, browser: false }, 'read-only by default');
    let owner = lb.startTurn(user, null, 'main', { write: true });
    assert.match(owner.line, /tidak bisa mengubah/);
    const off = await call(owner.key, 'local_write', { path: path.join(kantor, 'a.md'), text: 'x' });
    assert.ok(off.error && /belum mengizinkan edit file di Laptop/.test(off.text), off.text);

    assert.throws(() => lb.setPerms(budi, deviceId, { edit: true }), /tidak ditemukan/, "not Budi's PC");
    assert.throws(() => lb.setPerms(user, deviceId, 'semua'), /tidak valid/);
    lb.setPerms(user, deviceId, { edit: true, delete: true });
    assert.deepStrictEqual(lb.overview(user).devices[0].perms, { edit: true, move: false, delete: true, browser: false });
    lb.setPerms(user, deviceId, { delete: false });
    assert.deepStrictEqual(lb.overview(user).devices[0].perms, { edit: true, move: false, delete: false, browser: false }, 'a partial update keeps the rest');

    owner = lb.startTurn(user, null, 'main', { write: true });
    assert.match(owner.line, /mengizinkan local_write/);
    assert.doesNotMatch(owner.line, /local_delete/);
    await new Promise((r) => setTimeout(r, 120));   // the bridge picks up the new permissions
    const made = await call(owner.key, 'local_write', { path: path.join(kantor, 'rapat.md'), text: '# Rapat' });
    assert.ok(!made.error, made.text);
    assert.strictEqual(fs.readFileSync(path.join(kantor, 'rapat.md'), 'utf8'), '# Rapat');
    const st = JSON.parse((await call(owner.key, 'local_status', {})).text);
    assert.deepStrictEqual(st.canChange, ['local_write']);
    const del = await call(owner.key, 'local_delete', { path: path.join(kantor, 'rapat.md') });
    assert.ok(del.error && /belum mengizinkan hapus/.test(del.text));
    assert.ok(fs.existsSync(path.join(kantor, 'rapat.md')));

    // Someone else writing to the owner's bot on WhatsApp/Telegram: read only.
    const guest = lb.startTurn(user, null, 'main', { write: false });
    assert.match(guest.line, /tidak bisa mengubah/);
    const g = await call(guest.key, 'local_write', { path: path.join(kantor, 'tamu.md'), text: 'x' });
    assert.ok(g.error && /pemilik PC sendiri/.test(g.text));
    assert.ok(!fs.existsSync(path.join(kantor, 'tamu.md')));
    assert.strictEqual(JSON.parse((await call(guest.key, 'local_status', {})).text).canChange.length, 0);

    const log = lb.overview(user).actions;
    assert.ok(log.some((a) => a.tool === 'local_write' && a.ok));
    assert.ok(log.some((a) => a.tool === 'local_delete' && !a.ok));
    assert.ok(log.some((a) => a.tool === 'perms' && /edit file/.test(a.target)));
  } finally {
    running = false;
    lb.revoke(user, deviceId);
    await loop.catch(() => {});
    lb.close();
  }
});

test('server: an old bridge that does not know the tool gets a clear update message', async () => {
  const db = openDb(path.join(tempDir(), 't.db'));
  const u = await auth.createUser(db, { username: 'ani', displayName: 'Ani', password: 'rahasia-panjang-3' });
  const user = { id: u.id, username: 'ani', displayName: 'Ani', role: 'admin' };
  const lb = createLocalBridge({ db, pollWaitMs: 50, jobTimeoutMs: 2000 });
  const { token, deviceId } = lb.pair({ code: lb.newPairCode(user).code, name: 'PC Lama', os: 'win', folders: [] });
  lb.setPerms(user, deviceId, { move: true });
  let running = true;
  const loop = (async () => {
    while (running) {
      const r = await lb.poll(token, null);
      for (const job of r.jobs || []) lb.result(token, { id: job.id, ok: false, error: 'perintah tidak dikenal' });
    }
  })();
  try {
    const t = lb.startTurn(user, null, 'main', { write: true });
    const r = await lb.handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'local_move', arguments: { session: t.key, from: 'C:\\a.pdf', to: 'C:\\b.pdf' } } });
    assert.match(r.result.content[0].text, /versi lama.*memperbarui Reddie Bridge/);
    assert.strictEqual(lb.overview(user).bridgeVersion, '1.2.0');
  } finally {
    running = false; lb.revoke(user, deviceId); await loop.catch(() => {}); lb.close();
  }
});
