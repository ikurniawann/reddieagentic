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
//   - never writes, deletes, or runs anything on this PC.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '1.0.0';
const SERVER = process.env.REDDIE_SERVER || '__REDDIE_SERVER__';
const DIR = process.env.REDDIE_HOME || path.join(os.homedir(), '.reddie');
const CONFIG = path.join(DIR, 'config.json');
const PIDFILE = path.join(DIR, 'bridge.pid');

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

const TOOLS = { list, search, read, copy };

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
  const what = (job.args && (job.args.path || job.args.query)) || '';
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

module.exports = { setFolders, check, list, search, read, copy, deniedName, TOOLS };
