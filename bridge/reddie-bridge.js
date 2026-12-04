#!/usr/bin/env node
// Reddie Bridge (EPIC-036): lets the Reddie agent read files on this PC while
// its owner chats with it. Node 18+, no dependencies.
//
//   node reddie-bridge.js pair RD-XXXXXXXX   pair this PC with your account
//   node reddie-bridge.js run                keep the connection (installers start this)
//   node reddie-bridge.js status             show what is configured
//
// What it does, and nothing more:
//   - asks the Reddie server for work (an outgoing HTTPS request every ~25 s;
//     nothing listens on a port here);
//   - lists, searches and reads files, and sends a file when asked to copy it
//     to the Data Room — only inside the folders allowed on the Local
//     Connection page, never hidden files or the secrets on the deny list;
//   - edits text files, moves files, and deletes files only when the owner
//     switched that on for this PC (EPIC-058), in the same folders. A delete
//     moves the file into the Reddie trash (~/.reddie/trash, kept 30 days) and
//     an edit keeps the old text there too;
//   - never runs anything on this PC.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '1.1.0';
const SERVER = process.env.REDDIE_SERVER || '__REDDIE_SERVER__';
const DIR = process.env.REDDIE_HOME || path.join(os.homedir(), '.reddie');
const CONFIG = path.join(DIR, 'config.json');
const PIDFILE = path.join(DIR, 'bridge.pid');
const TRASH = path.join(DIR, 'trash');
const TRASH_DAYS = 30;

const MAX_READ = 200 * 1024;
const MAX_LIST = 500;
const MAX_RESULTS = 50;
const SEARCH_VISITS = 30000;
const SEARCH_MS = 8000;
const SEARCH_DEPTH = 8;
const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'log', 'ini', 'html', 'htm', 'css',
  'js', 'ts', 'jsx', 'tsx', 'py', 'java', 'go', 'rb', 'php', 'c', 'h', 'cpp', 'cs', 'sql', 'sh', 'bat', 'ps1', 'rtf', 'srt', 'vtt']);
// Never touched, whatever folder is allowed: hidden files and folders, and these.
const DENY_NAMES = new Set(['node_modules', 'appdata', 'library', '$recycle.bin', 'system volume information', 'keychains',
  'id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa', 'known_hosts', 'authorized_keys', 'credentials', 'credentials.json',
  'secrets.json', 'wallet.dat', 'login data', 'cookies', 'cookies.sqlite', 'key4.db', 'key3.db', 'logins.json', 'keepass',
  'passwords.csv', 'web data', 'local state', 'program files', 'program files (x86)', 'windows', 'programdata']);
// Files an agent may create or edit: documents and data, never scripts or programs.
const WRITE_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'log', 'html', 'htm', 'css', 'rtf', 'srt', 'vtt']);
const MAX_WRITE = 200 * 1024;
const DENY_EXT = new Set(['pem', 'key', 'p12', 'pfx', 'kdbx', 'keychain', 'ovpn', 'gpg', 'asc', 'jks', 'keystore']);

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isWin = process.platform === 'win32';
const osName = isWin ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux';

function readConfig() { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (e) { return null; } }
function writeConfig(c) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2), { mode: 0o600 });
}

/* ── folder rules ── */

const expand = (p) => (p.startsWith('~/') || p === '~' ? path.join(os.homedir(), p.slice(2)) : p);
const norm = (p) => (isWin ? p.toLowerCase() : p);
function inside(root, p) { const r = norm(root), q = norm(p); return q === r || q.startsWith(r.endsWith(path.sep) ? r : r + path.sep); }
function deniedName(name) {
  const n = name.toLowerCase();
  if (n.startsWith('.')) return true;
  if (DENY_NAMES.has(n)) return true;
  const ext = n.includes('.') ? n.split('.').pop() : '';
  return DENY_EXT.has(ext) || /^\.?env(\..*)?$/.test(n);
}

let allowed = [];   // [{ shown, real }]
let perms = { edit: false, move: false, delete: false };   // from the server, every poll
function setPerms(p) { perms = { edit: !!(p && p.edit === true), move: !!(p && p.move === true), delete: !!(p && p.delete === true) }; }
function setFolders(list) {
  const out = [];
  for (const f of Array.isArray(list) ? list : []) {
    const abs = path.resolve(expand(String(f)));
    let real, home;
    try { real = fs.realpathSync(abs); home = fs.realpathSync(os.homedir()); } catch (e) { continue; }
    // Only a folder inside this user's home (never home itself), with no hidden
    // or denied part on the way: a server cannot widen this to ~/.ssh, a
    // browser profile, /etc or C:\Windows.
    if (!inside(home, real) || norm(real) === norm(home)) { log('folder ditolak (di luar folder home):', abs); continue; }
    if (path.relative(home, real).split(path.sep).some(deniedName)) { log('folder ditolak (tersembunyi/terlarang):', abs); continue; }
    out.push({ shown: abs, real });
  }
  allowed = out;
}

// The real path of `p` when it lies inside an allowed folder and no part of it
// is hidden or denied; otherwise throws.
function check(p) {
  if (!p || typeof p !== 'string') throw new Error('path kosong');
  const abs = path.resolve(expand(p));
  let real;
  try { real = fs.realpathSync(abs); } catch (e) { throw new Error('file atau folder tidak ditemukan'); }
  const root = allowed.find((a) => inside(a.real, real));
  if (!root) throw new Error('di luar folder yang diizinkan');
  const rel = path.relative(root.real, real);
  if (rel && rel.split(path.sep).some(deniedName)) throw new Error('file ini tidak boleh dibaca agent');
  return real;
}

// For a path that may not exist yet (a new file, a move target): the real
// path it would have, when its parent chain lies inside an allowed folder and
// no part of it is hidden or denied; otherwise throws.
function checkNew(p) {
  if (!p || typeof p !== 'string') throw new Error('path kosong');
  const abs = path.resolve(expand(p));
  const rest = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    const up = path.dirname(cur);
    if (up === cur) throw new Error('di luar folder yang diizinkan');
    rest.unshift(path.basename(cur));
    cur = up;
  }
  const real = path.join(fs.realpathSync(cur), ...rest);
  const root = allowed.find((a) => inside(a.real, real));
  if (!root) throw new Error('di luar folder yang diizinkan');
  const rel = path.relative(root.real, real);
  if (!rel) throw new Error('folder yang diizinkan itu sendiri tidak bisa diubah');
  if (rel.split(path.sep).some(deniedName)) throw new Error('nama file atau folder ini tidak boleh dipakai agent');
  return { real, root: root.real };
}
// A folder is moved or deleted whole only when nothing inside is hidden or on
// the deny list: an agent never carries .env files or keys along.
function cleanTree(real) {
  if (!fs.statSync(real).isDirectory()) return;
  const queue = [real];
  let seen = 0;
  while (queue.length) {
    const dir = queue.shift();
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (++seen > 5000) throw new Error('folder terlalu besar untuk dipindah atau dihapus agent (lebih dari 5000 item)');
      if (deniedName(d.name)) throw new Error(`folder ini berisi file tersembunyi atau rahasia (${d.name}); agent tidak boleh memindah atau menghapusnya`);
      if (d.isDirectory()) queue.push(path.join(dir, d.name));
    }
  }
}
const isRoot = (real) => allowed.some((a) => norm(a.real) === norm(real));
function need(k, what) { if (!perms[k]) throw new Error(`pemilik PC belum mengizinkan ${what} di PC ini`); }
const extOf = (p) => path.extname(p).slice(1).toLowerCase();

// Moves a file or folder, also across disks.
function moveAny(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
    fs.rmSync(from, { recursive: true });
  }
}
// The Reddie trash: one folder per removal, named by time.
function toTrash(real, keepOriginal = false) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const box = path.join(TRASH, stamp + '-' + Math.random().toString(36).slice(2, 7));
  fs.mkdirSync(box, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(box, 'asal.txt'), real + '\n');
  const to = path.join(box, path.basename(real));
  if (keepOriginal) fs.copyFileSync(real, to); else moveAny(real, to);
  return to;
}
function emptyOldTrash() {
  let boxes = [];
  try { boxes = fs.readdirSync(TRASH); } catch (e) { return; }
  const old = Date.now() - TRASH_DAYS * 86400e3;
  for (const b of boxes) {
    const p = path.join(TRASH, b);
    try { if (fs.statSync(p).mtimeMs < old) fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* in use */ }
  }
}

/* ── tools ── */

function entry(dir, d) {
  const full = path.join(dir, d.name);
  let st = null;
  try { st = fs.statSync(full); } catch (e) { /* broken link */ }
  return { name: d.name, path: full, type: st && st.isDirectory() ? 'folder' : 'file', size: st && st.isFile() ? st.size : undefined, modified: st ? new Date(st.mtimeMs).toISOString().slice(0, 16) : undefined };
}

function list(args) {
  if (!args.path) return { folders: allowed.map((a) => a.shown) };
  const real = check(args.path);
  if (!fs.statSync(real).isDirectory()) throw new Error('bukan folder');
  const items = fs.readdirSync(real, { withFileTypes: true }).filter((d) => !deniedName(d.name));
  return { path: real, total: items.length, items: items.slice(0, MAX_LIST).map((d) => entry(real, d)), truncated: items.length > MAX_LIST || undefined };
}

function search(args) {
  const q = String(args.query || '').toLowerCase().trim();
  if (!q) throw new Error('query kosong');
  const starts = args.path ? [check(args.path)] : allowed.map((a) => a.real);
  const found = [];
  const queue = starts.map((p) => [p, 0]);
  const t0 = Date.now();
  let visits = 0;
  while (queue.length && found.length < MAX_RESULTS && visits < SEARCH_VISITS && Date.now() - t0 < SEARCH_MS) {
    const [dir, depth] = queue.shift();
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const d of items) {
      visits++;
      if (deniedName(d.name)) continue;
      if (d.isDirectory() && depth < SEARCH_DEPTH) queue.push([path.join(dir, d.name), depth + 1]);
      if (d.name.toLowerCase().includes(q)) { found.push(entry(dir, d)); if (found.length >= MAX_RESULTS) break; }
    }
  }
  return { query: args.query, results: found, complete: !queue.length || undefined };
}

function read(args) {
  const real = check(args.path);
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Error('bukan file');
  const ext = path.extname(real).slice(1).toLowerCase();
  if (!TEXT_EXT.has(ext)) throw new Error(`file .${ext || '?'} bukan teks; pakai local_copy_to_dataroom lalu baca salinannya`);
  if (st.size > MAX_READ) throw new Error(`file terlalu besar untuk dibaca langsung (${Math.round(st.size / 1024)} KB, maks 200 KB); pakai local_copy_to_dataroom`);
  return { path: real, size: st.size, text: fs.readFileSync(real, 'utf8') };
}

function copy(args) {
  const real = check(args.path);
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Error('bukan file');
  const max = Number(args.maxBytes) || 20 * 1024 * 1024;
  if (st.size > max) throw new Error(`file terlalu besar (${Math.round(st.size / 1048576)} MB, maks ${Math.round(max / 1048576)} MB)`);
  return { name: path.basename(real), size: st.size, b64: fs.readFileSync(real).toString('base64') };
}

// EPIC-058: create a text file, or replace/append to one. The old text goes to the trash first.
function write(args) {
  need('edit', 'edit file');
  if (typeof args.text !== 'string') throw new Error('isi file harus teks');
  if (Buffer.byteLength(args.text, 'utf8') > MAX_WRITE) throw new Error('isi file lebih dari 200 KB');
  const { real } = checkNew(args.path);
  if (!WRITE_EXT.has(extOf(real))) throw new Error(`agent hanya boleh menulis file teks/dokumen (${[...WRITE_EXT].slice(0, 8).join(', ')}, ...), bukan .${extOf(real) || '?'}`);
  if (fs.existsSync(real)) {
    check(real);
    const st = fs.statSync(real);
    if (!st.isFile()) throw new Error('bukan file');
    if (args.append && st.size + Buffer.byteLength(args.text, 'utf8') > MAX_WRITE * 5) throw new Error('file terlalu besar untuk ditambah');
    const backup = toTrash(real, true);
    if (args.append) fs.appendFileSync(real, args.text); else fs.writeFileSync(real, args.text);
    return { path: real, size: fs.statSync(real).size, created: false, backup };
  }
  fs.mkdirSync(path.dirname(real), { recursive: true });
  fs.writeFileSync(real, args.text, { flag: 'wx' });
  return { path: real, size: fs.statSync(real).size, created: true };
}

// EPIC-058: move or rename inside the allowed folders. Never overwrites.
function move(args) {
  need('move', 'pindah file');
  const from = check(args.from);
  if (isRoot(from)) throw new Error('folder yang diizinkan itu sendiri tidak bisa dipindah');
  let to = checkNew(args.to).real;
  if (fs.existsSync(to) && fs.statSync(to).isDirectory() && !inside(from, to)) to = checkNew(path.join(to, path.basename(from))).real;
  if (fs.existsSync(to)) throw new Error('di tujuan sudah ada file atau folder dengan nama itu');
  if (inside(from, to)) throw new Error('folder tidak bisa dipindah ke dalam dirinya sendiri');
  const isDir = fs.statSync(from).isDirectory();
  cleanTree(from);
  if (!isDir && extOf(from) !== extOf(to)) throw new Error('ekstensi file tidak boleh berubah saat dipindah');
  moveAny(from, to);
  return { from, to, type: isDir ? 'folder' : 'file' };
}

// EPIC-058: "delete" = move into the Reddie trash on this PC.
function remove(args) {
  need('delete', 'hapus file');
  const real = check(args.path);
  if (isRoot(real)) throw new Error('folder yang diizinkan itu sendiri tidak bisa dihapus');
  cleanTree(real);
  const to = toTrash(real);
  return { deleted: real, trash: to, note: `File dipindah ke Sampah Reddie di PC ini (${TRASH}) dan dihapus permanen setelah ${TRASH_DAYS} hari.` };
}

const TOOLS = { list, search, read, copy, write, move, remove };

/* ── machine info for the console ── */

let lastCpu = null;
function info() {
  const tot = os.cpus().reduce((a, c) => { for (const k in c.times) a.all += c.times[k]; a.idle += c.times.idle; return a; }, { all: 0, idle: 0 });
  let cpu = null;
  if (lastCpu) { const da = tot.all - lastCpu.all, di = tot.idle - lastCpu.idle; cpu = da > 0 ? 100 * (1 - di / da) : null; }
  lastCpu = tot;
  let diskFreeGb = null;
  try { const s = fs.statfsSync(os.homedir()); diskFreeGb = (s.bavail * s.bsize) / 1073741824; } catch (e) { /* old Node */ }
  return { version: VERSION, host: os.hostname(), cpu, ram: 100 * (1 - os.freemem() / os.totalmem()), diskFreeGb, uptime: os.uptime() / 3600 };
}

/* ── talking to the server ── */

async function post(server, route, body, token, timeoutMs = 15000) {
  const res = await fetch(server + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), 'User-Agent': 'ReddieBridge/' + VERSION },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty */ }
  if (!res.ok) throw Object.assign(new Error(data.error || 'HTTP ' + res.status), { status: res.status });
  return data;
}

function defaultFolders() {
  const h = os.homedir();
  return ['Documents', 'Downloads', 'Desktop'].map((n) => path.join(h, n)).filter((p) => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } });
}

async function pair(code) {
  if (!/^RD-[A-Z0-9]{8}$/i.test(String(code || ''))) { console.error('Kode pairing tidak valid. Contoh: RD-AB12CD34'); process.exit(2); }
  if (SERVER.includes('__REDDIE_')) { console.error('Alamat server belum diisi. Unduh ulang bridge dari console.'); process.exit(2); }
  const r = await post(SERVER, '/local/pair', { code: code.toUpperCase(), name: os.hostname().slice(0, 60), os: osName, folders: defaultFolders() });
  writeConfig({ server: SERVER, token: r.token, deviceId: r.deviceId, pairedAt: new Date().toISOString() });
  console.log('PC terhubung ke Reddie (' + os.hostname() + ').');
  console.log('Folder yang boleh dibaca agent: ' + (r.folders.length ? r.folders.join(', ') : '(belum ada — atur di halaman Local Connection)'));
}

function lockOrExit() {
  try {
    const pid = Number(fs.readFileSync(PIDFILE, 'utf8'));
    if (pid && pid !== process.pid) { process.kill(pid, 0); log('Reddie Bridge sudah berjalan (pid ' + pid + ').'); process.exit(0); }
  } catch (e) { /* not running */ }
  fs.writeFileSync(PIDFILE, String(process.pid));
  const drop = () => { try { if (Number(fs.readFileSync(PIDFILE, 'utf8')) === process.pid) fs.unlinkSync(PIDFILE); } catch (e) { /* gone */ } };
  process.on('exit', drop);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
}

async function handle(cfg, job) {
  let out;
  const a = job.args || {};
  const what = a.path || a.query || (a.from ? a.from + ' -> ' + a.to : '');
  try {
    const fn = TOOLS[job.tool];
    if (!fn) throw new Error('perintah tidak dikenal');
    out = { id: job.id, ok: true, data: fn(job.args || {}) };
    log('ok', job.tool, what);
  } catch (e) {
    out = { id: job.id, ok: false, error: e.message };
    log('tolak', job.tool, what, '-', e.message);
  }
  try { await post(cfg.server, '/local/result', out, cfg.token, 120000); } catch (e) { log('gagal mengirim hasil:', e.message); }
}

let lastPurge = 0;
async function run() {
  const cfg = readConfig();
  if (!cfg || !cfg.token) { console.error('PC ini belum dipasangkan. Jalankan installer dari halaman Local Connection.'); process.exit(2); }
  lockOrExit();
  log('Reddie Bridge ' + VERSION + ' berjalan, server ' + cfg.server);
  let backoff = 1000;
  for (;;) {
    try {
      const r = await post(cfg.server, '/local/poll', { info: info() }, cfg.token, 40000);
      backoff = 1000;
      setFolders(r.folders);
      setPerms(r.perms);
      if (Date.now() - lastPurge > 86400e3) { lastPurge = Date.now(); emptyOldTrash(); }
      if (r.revoked) { log('PC ini diputuskan dari console. Bridge berhenti.'); process.exit(3); }
      for (const job of r.jobs || []) handle(cfg, job);
    } catch (e) {
      if (e.status === 401) { log('Token tidak berlaku lagi (PC diputuskan). Jalankan installer lagi untuk pair ulang.'); process.exit(3); }
      if (e.name !== 'TimeoutError') log('koneksi gagal:', e.message, '- coba lagi dalam', Math.round(backoff / 1000), 'detik');
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 30000);
    }
  }
}

function status() {
  const cfg = readConfig();
  if (!cfg) return console.log('Belum dipasangkan.');
  console.log('Server: ' + cfg.server + '\nPC id: ' + cfg.deviceId + '\nDipasangkan: ' + cfg.pairedAt + '\nVersi: ' + VERSION);
}

if (require.main === module) {
  const [cmd, arg] = process.argv.slice(2);
  const go = cmd === 'pair' ? pair(arg) : cmd === 'run' ? run() : cmd === 'status' ? Promise.resolve(status())
    : Promise.resolve(console.log('Pakai: reddie-bridge.js pair RD-XXXXXXXX | run | status'));
  go.catch((e) => { console.error('Gagal: ' + e.message); process.exit(1); });
}

module.exports = { setFolders, setPerms, check, checkNew, list, search, read, copy, write, move, remove, deniedName, TOOLS, TRASH };
