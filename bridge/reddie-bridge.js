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
//   - drives a browser of its own (Chrome, Edge, Brave or Chromium with a
//     separate Reddie profile in ~/.reddie/browser) only when the owner
//     switched that on (EPIC-059): open http(s) pages, read them, click, type
//     (never into password fields), scroll, and take screenshots;
//   - never runs any other program on this PC.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const VERSION = '1.3.0';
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
let perms = { edit: false, move: false, delete: false, browser: false };   // from the server, every poll
function setPerms(p) { perms = { edit: !!(p && p.edit === true), move: !!(p && p.move === true), delete: !!(p && p.delete === true), browser: !!(p && p.browser === true) }; }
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

// For the owner picking a folder in the console (never an agent tool): the
// names of the folders inside one folder of this user's home. No files, no
// hidden or denied names, nothing outside home.
function dirs(args) {
  const home = fs.realpathSync(os.homedir());
  let real;
  try { real = fs.realpathSync(args.path ? path.resolve(expand(String(args.path))) : home); } catch (e) { throw new Error('folder tidak ditemukan'); }
  if (!inside(home, real)) throw new Error('di luar folder pengguna');
  const rel = path.relative(home, real);
  if (rel && rel.split(path.sep).some(deniedName)) throw new Error('folder ini tidak bisa dipilih');
  if (!fs.statSync(real).isDirectory()) throw new Error('bukan folder');
  const names = fs.readdirSync(real, { withFileTypes: true }).filter((d) => d.isDirectory() && !deniedName(d.name)).map((d) => d.name).sort((a, b) => a.localeCompare(b));
  const atHome = norm(real) === norm(home);
  return { path: real, sep: path.sep, home: atHome, parent: atHome ? null : path.dirname(real), dirs: names.slice(0, MAX_LIST), truncated: names.length > MAX_LIST || undefined };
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


/* ── browser (EPIC-059) ── */
// One browser window of Reddie's own: its own profile, so the agent never sees
// the owner's usual cookies and passwords. The owner logs in there by hand when
// a site needs it. Driven over the DevTools protocol on 127.0.0.1.
const BROWSER_DIR = path.join(DIR, 'browser');
const NAV_MS = 20000;
const MAX_PAGE_TEXT = 20000;
const MAX_ELEMENTS = 200;
function browserCandidates() {
  if (process.env.REDDIE_BROWSER) return [process.env.REDDIE_BROWSER];
  if (isWin) {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    const rel = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'Chromium\\Application\\chrome.exe'];
    return rel.flatMap((r) => roots.map((x) => path.join(x, r)));
  }
  if (osName === 'mac') {
    const apps = [['Google Chrome', 'Google Chrome'], ['Microsoft Edge', 'Microsoft Edge'], ['Brave Browser', 'Brave Browser'], ['Chromium', 'Chromium']];
    return apps.flatMap(([a, b]) => [path.join('/Applications', a + '.app', 'Contents', 'MacOS', b), path.join(os.homedir(), 'Applications', a + '.app', 'Contents', 'MacOS', b)]);
  }
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser'];
  return names.flatMap((n) => (process.env.PATH || '/usr/bin').split(':').map((d) => path.join(d, n)));
}
const findBrowser = () => browserCandidates().find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || null;

async function livePort() {
  let port;
  try { port = Number(fs.readFileSync(path.join(BROWSER_DIR, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch (e) { return 0; }
  if (!port) return 0;
  try { const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) }); return r.ok ? port : 0; } catch (e) { return 0; }
}

let B = null;   // { ws, send, session, target }
async function browser() {
  if (B && B.ws.readyState === 1) return B;
  if (typeof WebSocket !== 'function') throw new Error('Node.js di PC ini terlalu lama untuk kontrol browser. Jalankan perintah update Reddie Bridge dari halaman Local Connection.');
  fs.mkdirSync(BROWSER_DIR, { recursive: true, mode: 0o700 });
  let port = await livePort();
  if (!port) {
    const exe = findBrowser();
    if (!exe) throw new Error('Chrome, Edge, Brave, atau Chromium tidak ditemukan di PC ini. Pasang salah satunya dulu.');
    try { fs.unlinkSync(path.join(BROWSER_DIR, 'DevToolsActivePort')); } catch (e) { /* none */ }
    const args = ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--user-data-dir=' + BROWSER_DIR, '--no-first-run', '--no-default-browser-check', '--disable-sync', 'about:blank'];
    // Tests only (CI hosts without user namespaces); a PC keeps the sandbox.
    if (process.env.REDDIE_BROWSER_HEADLESS === '1') args.unshift('--headless=new');
    if (process.env.REDDIE_BROWSER_NO_SANDBOX === '1') args.unshift('--no-sandbox');
    const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    for (let i = 0; i < 80 && !port; i++) { await sleep(250); port = await livePort(); }
    if (!port) throw new Error('browser tidak bisa dibuka');
    log('browser dibuka:', exe);
  }
  const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('tidak bisa terhubung ke browser')); });
  const waiters = new Map();
  let id = 0;
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch (x) { return; }
    const w = m.id && waiters.get(m.id);
    if (!w) return;
    waiters.delete(m.id); clearTimeout(w.timer);
    if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result || {});
  };
  ws.onclose = () => { for (const w of waiters.values()) { clearTimeout(w.timer); w.rej(new Error('browser ditutup')); } waiters.clear(); if (B && B.ws === ws) B = null; };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id;
    const timer = setTimeout(() => { waiters.delete(i); rej(new Error('browser tidak menjawab')); }, NAV_MS + 5000);
    waiters.set(i, { res, rej, timer });
    ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  B = { ws, send, session: null, target: null };
  return B;
}

// The tab the agent works in: the one it used last, else any open tab, else a new one.
async function tab() {
  const b = await browser();
  if (b.session) {
    try { await b.send('Runtime.evaluate', { expression: '1' }, b.session); return b; } catch (e) { b.session = null; }
  }
  const { targetInfos } = await b.send('Target.getTargets');
  const pages = targetInfos.filter((t) => t.type === 'page');
  const t = pages.find((x) => x.targetId === b.target) || pages[0];
  const targetId = t ? t.targetId : (await b.send('Target.createTarget', { url: 'about:blank' })).targetId;
  const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
  b.session = sessionId; b.target = targetId;
  await b.send('Page.enable', {}, sessionId);
  return b;
}
async function evalIn(b, expression) {
  const r = await b.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, b.session);
  if (r.exceptionDetails) throw new Error('halaman menolak perintah ini');
  return r.result ? r.result.value : undefined;
}
async function settle(b) {
  const t0 = Date.now();
  await sleep(300);
  while (Date.now() - t0 < NAV_MS) {
    let state = '';
    try { state = await evalIn(b, 'document.readyState'); } catch (e) { /* navigating */ }
    if (state === 'complete') break;
    await sleep(250);
  }
  await sleep(500);
}

// What the agent sees: the page text, and the things it can click or fill, numbered.
const SNAPSHOT = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  document.querySelectorAll('[data-reddie-ref]').forEach((e) => e.removeAttribute('data-reddie-ref'));
  const sel = 'a[href],button,input:not([type=hidden]),textarea,select,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=option],[contenteditable=true],summary';
  const els = [...document.querySelectorAll(sel)].filter(vis).slice(0, ${MAX_ELEMENTS});
  const elements = els.map((el, i) => {
    el.setAttribute('data-reddie-ref', String(i + 1));
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const secret = type === 'password';
    const label = (el.getAttribute('aria-label') || el.innerText || (secret ? '' : el.value) || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
    return { ref: i + 1, kind: tag === 'a' ? 'link' : tag === 'input' ? (type || 'text') : tag, label, href: tag === 'a' ? String(el.href).slice(0, 200) : undefined };
  });
  const text = (document.body ? document.body.innerText : '').replace(/\\n{3,}/g, '\\n\\n');
  return { url: location.href, title: document.title, text: text.slice(0, ${MAX_PAGE_TEXT}), textCut: text.length > ${MAX_PAGE_TEXT} || undefined, elements,
    scroll: { y: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight } };
})()`;
const snapshot = (b) => evalIn(b, SNAPSHOT);

const refOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > MAX_ELEMENTS) throw new Error('ref tidak valid; ambil nomor elemen dari local_browser_read'); return n; };
async function elementPoint(b, n) {
  const p = await evalIn(b, `(() => { const el = document.querySelector('[data-reddie-ref="${n}"]'); if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, password: (el.getAttribute('type') || '').toLowerCase() === 'password' }; })()`);
  if (!p) throw new Error('elemen itu tidak ada lagi di halaman; panggil local_browser_read untuk nomor yang baru');
  return p;
}
async function mouseClick(b, p) {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await b.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 }, b.session);
  }
}

// One browser action at a time, whatever order the jobs arrive in.
let browserQueue = Promise.resolve();
const browserTool = (fn) => (args) => {
  need('browser', 'kontrol browser');
  const run = browserQueue.then(() => fn(args || {}));
  browserQueue = run.catch(() => {});
  return run;
};

const browserTools = {
  b_open: browserTool(async (args) => {
    const url = String(args.url || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 2000) throw new Error('hanya alamat http:// atau https:// yang bisa dibuka');
    const b = await tab();
    await b.send('Page.bringToFront', {}, b.session).catch(() => {});
    const r = await b.send('Page.navigate', { url }, b.session);
    if (r.errorText) throw new Error('halaman tidak bisa dibuka: ' + r.errorText);
    await settle(b);
    return snapshot(b);
  }),
  b_read: browserTool(async () => snapshot(await tab())),
  b_click: browserTool(async (args) => {
    const b = await tab();
    await mouseClick(b, await elementPoint(b, refOf(args.ref)));
    await settle(b);
    return snapshot(b);
  }),
  b_type: browserTool(async (args) => {
    const text = String(args.text == null ? '' : args.text);
    if (text.length > 2000) throw new Error('teks terlalu panjang (maks 2000 karakter)');
    const b = await tab();
    const n = refOf(args.ref);
    const p = await elementPoint(b, n);
    if (p.password) throw new Error('agent tidak mengisi kolom password. Minta pengguna login sendiri di jendela browser Reddie, lalu lanjutkan');
    await mouseClick(b, p);
    await evalIn(b, `(() => { const el = document.querySelector('[data-reddie-ref="${n}"]'); if (!el) return;
      el.focus(); if (typeof el.select === 'function') el.select(); else document.execCommand('selectAll'); })()`);
    if (text) await b.send('Input.insertText', { text }, b.session);
    if (args.submit === true) {
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
      await b.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key }, b.session);
      await b.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key }, b.session);
    }
    await settle(b);
    return snapshot(b);
  }),
  b_scroll: browserTool(async (args) => {
    const b = await tab();
    const dir = args.direction === 'up' ? -1 : args.direction === 'top' ? 0 : 1;
    await evalIn(b, dir === 0 ? 'scrollTo(0, 0)' : `scrollBy(0, ${dir} * innerHeight * 0.8)`);
    await sleep(400);
    return snapshot(b);
  }),
  b_back: browserTool(async () => {
    const b = await tab();
    await evalIn(b, 'history.back()');
    await settle(b);
    return snapshot(b);
  }),
  b_shot: browserTool(async () => {
    const b = await tab();
    const { data } = await b.send('Page.captureScreenshot', { format: 'png' }, b.session);
    const info = await evalIn(b, '({ url: location.href, title: document.title })');
    return { name: 'layar-browser.png', b64: data, url: info.url, title: info.title };
  }),
  b_close: browserTool(async () => {
    if (!(await livePort())) return { closed: true };
    const b = await browser();
    await b.send('Browser.close').catch(() => {});
    B = null;
    return { closed: true };
  })
};

const TOOLS = { list, dirs, search, read, copy, write, move, remove, ...browserTools };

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
  const what = a.path || a.query || a.url || (a.ref ? 'ref ' + a.ref : '') || (a.from ? a.from + ' -> ' + a.to : '');
  try {
    const fn = TOOLS[job.tool];
    if (!fn) throw new Error('perintah tidak dikenal');
    out = { id: job.id, ok: true, data: await fn(job.args || {}) };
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

module.exports = { setFolders, setPerms, check, checkNew, list, search, read, copy, write, move, remove, deniedName, TOOLS, TRASH, findBrowser };
