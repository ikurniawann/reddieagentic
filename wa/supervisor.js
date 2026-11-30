// Reddie WhatsApp supervisor (EPIC-039).
//
// Runs one Hermes WhatsApp bridge (Baileys, "linked device") per Reddie
// account and gives the app one small HTTP API for all of them. Every bridge
// listens on 127.0.0.1 inside this container with its own bearer token; only
// this supervisor talks to it. The app reaches the supervisor over the compose
// network with the shared secret in /data/wa/.secret (written by the app).
//
//   GET  /a/:id                 status { state, qr (data URL), me, error }
//   POST /a/:id/pair            start pairing (shows a QR); a linked account must log out first
//   POST /a/:id/logout          stop the bridge and forget the session
//   GET  /a/:id/messages        inbound events since the last call
//   POST /a/:id/send|typing|send-media   passed to the bridge
//   GET  /a/:id/chat/:chatId    chat name (groups)
//
// Bridges run in WHATSAPP_MODE=bot: the linked number is the bot. All DMs and
// group messages are queued (the app decides what to answer and what to keep).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const QRCode = require('qrcode');

const DATA = process.env.WA_DATA || '/data/wa';
const BRIDGE = process.env.WA_BRIDGE || '/opt/bridge/bridge.js';
const PORT = Number(process.env.WA_PORT || 4020);
const SECRET_FILE = path.join(DATA, '.secret');
const PAIR_TIMEOUT_MS = 3 * 60 * 1000;
const ID_RE = /^\d{1,10}$/;

const log = (...a) => console.log(new Date().toISOString(), ...a);
const accounts = new Map();   // id -> { state, qr, me, error, run, pair, port, token, restarts }
let nextPort = 5100;

function secret() { try { return fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch (e) { return ''; } }
const dirs = (id) => ({ base: path.join(DATA, id), session: path.join(DATA, id, 'session'), home: path.join(DATA, id, 'home') });
function readMe(id) {
  try {
    const me = JSON.parse(fs.readFileSync(path.join(dirs(id).session, 'creds.json'), 'utf8')).me || {};
    if (!me.id) return null;
    return { id: me.id, phone: String(me.id).split('@')[0].split(':')[0].replace(/\D+/g, ''), name: me.name || null };
  } catch (e) { return null; }
}
function acct(id) {
  if (!accounts.has(id)) accounts.set(id, { state: 'off', qr: null, me: readMe(id), error: null, run: null, pair: null, port: 0, token: '', restarts: 0 });
  return accounts.get(id);
}
function envFor(id, a) {
  const d = dirs(id);
  return {
    PATH: process.env.PATH, HOME: d.home, NODE_ENV: 'production',
    HERMES_HOME: d.home, HERMES_WHATSAPP_BRIDGE_TOKEN: a.token,
    WHATSAPP_MODE: 'bot', WHATSAPP_DM_POLICY: 'pairing', WHATSAPP_GROUP_POLICY: 'open',
    WHATSAPP_REPLY_PREFIX: '', WHATSAPP_SEND_READ_RECEIPTS: 'true'
  };
}

function stopRun(a) { if (a.run) { a.run.removeAllListeners('exit'); try { a.run.kill('SIGTERM'); } catch (e) { /* gone */ } a.run = null; } }
function stopPair(a) { if (a.pair) { clearTimeout(a.pairTimer); const p = a.pair; a.pair = null; try { p.kill('SIGTERM'); } catch (e) { /* gone */ } } }

function startRun(id) {
  const a = acct(id);
  stopRun(a);
  const d = dirs(id);
  fs.mkdirSync(d.home, { recursive: true });
  a.port = a.port || nextPort++;
  a.token = crypto.randomBytes(24).toString('hex');
  a.state = 'starting'; a.error = null; a.qr = null;
  const p = spawn(process.execPath, [BRIDGE, '--port', String(a.port), '--session', d.session], { cwd: path.dirname(BRIDGE), env: envFor(id, a), stdio: ['ignore', 'pipe', 'pipe'] });
  a.run = p;
  const out = (buf) => { if (/logged out/i.test(String(buf))) { a.state = 'logged_out'; a.error = 'WhatsApp mengeluarkan perangkat ini. Tautkan ulang.'; } };
  p.stdout.on('data', out); p.stderr.on('data', out);
  p.on('exit', (code) => {
    if (a.run !== p) return;
    a.run = null;
    if (a.state === 'logged_out' || !readMe(id)) { a.state = 'logged_out'; a.me = null; return; }
    a.state = 'error'; a.error = 'Bridge berhenti (kode ' + code + '), menyambung ulang…';
    const wait = Math.min(60000, 2000 * 2 ** Math.min(a.restarts++, 5));
    setTimeout(() => { if (!a.run && a.state === 'error') startRun(id); }, wait);
  });
  a.me = readMe(id);
}

function startPair(id) {
  const a = acct(id);
  if (readMe(id) && a.state !== 'logged_out') throw Object.assign(new Error('Nomor sudah tertaut. Putuskan dulu untuk menautkan nomor lain.'), { status: 409 });
  stopRun(a); stopPair(a);
  const d = dirs(id);
  fs.rmSync(d.session, { recursive: true, force: true });
  fs.mkdirSync(d.home, { recursive: true });
  a.state = 'pairing'; a.qr = null; a.error = null; a.me = null; a.restarts = 0;
  a.token = crypto.randomBytes(24).toString('hex');
  const p = spawn(process.execPath, [BRIDGE, '--pair-only', '--pair-json', '--session', d.session], { cwd: path.dirname(BRIDGE), env: envFor(id, a), stdio: ['ignore', 'pipe', 'pipe'] });
  a.pair = p;
  a.pairTimer = setTimeout(() => { if (a.pair === p) { stopPair(a); a.state = 'off'; a.qr = null; a.error = 'QR kedaluwarsa. Coba lagi.'; } }, PAIR_TIMEOUT_MS);
  let buf = '';
  p.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let ev; try { ev = JSON.parse(line); } catch (e) { continue; }
      if (ev.event === 'qr' && ev.qr) {
        QRCode.toDataURL(ev.qr, { margin: 1, width: 320 }).then((url) => { if (a.pair === p) { a.qr = url; a.state = 'pairing'; } }).catch(() => {});
      } else if (ev.event === 'connected') {
        a.state = 'linked'; a.qr = null;
      } else if (ev.event === 'error') {
        a.error = ev.error === 'passkey_required' ? 'WhatsApp meminta passkey untuk nomor ini. Matikan passkey di HP, lalu coba lagi.' : 'Gagal menautkan: ' + ev.error;
      }
    }
  });
  p.on('exit', () => {
    if (a.pair !== p) return;
    clearTimeout(a.pairTimer); a.pair = null; a.qr = null;
    if (readMe(id)) { log('account', id, 'linked'); startRun(id); }
    else if (a.state !== 'off') { a.state = 'off'; a.error = a.error || 'Penautan berhenti. Coba lagi.'; }
  });
}

function logout(id) {
  const a = acct(id);
  stopPair(a); stopRun(a);
  fs.rmSync(dirs(id).base, { recursive: true, force: true });
  accounts.delete(id);
}

function status(id) {
  const a = acct(id);
  a.me = a.me || readMe(id);
  return { state: a.state, qr: a.qr, me: a.me, error: a.error };
}

// Calls the account's bridge; resolves { status, body }.
function bridge(id, method, route, body) {
  const a = acct(id);
  if (!a.run || !a.port) return Promise.resolve({ status: 503, body: { error: 'WhatsApp belum tersambung' } });
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: '127.0.0.1', port: a.port, method, path: route, timeout: 70000,
      headers: { Authorization: 'Bearer ' + a.token, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(raw); } catch (e) { j = { raw }; } resolve({ status: res.statusCode, body: j }); });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ status: 502, body: { error: e.message } }));
    if (data) req.write(data);
    req.end();
  });
}

async function refreshState(id) {
  const a = acct(id);
  if (!a.run) return;
  const h = await bridge(id, 'GET', '/health');
  if (h.status === 200 && h.body) {
    if (h.body.status === 'connected') { a.state = 'connected'; a.error = null; a.restarts = 0; }
    else if (a.state !== 'logged_out') a.state = h.body.status === 'disconnected' ? 'reconnecting' : 'starting';
  }
}

const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

const server = http.createServer((req, res) => {
  const want = secret();
  const given = String(req.headers['x-reddie-wa'] || '');
  const h = (v) => crypto.createHash('sha256').update(v).digest();
  if (!want || !crypto.timingSafeEqual(h(want), h(given))) { req.resume(); return send(res, 403, { error: 'forbidden' }); }
  const m = /^\/a\/(\d{1,10})(\/[a-z-]+)?(?:\/([^/]+))?$/.exec(req.url.split('?')[0]);
  if (!m || !ID_RE.test(m[1])) { req.resume(); return send(res, 404, { error: 'not found' }); }
  const id = m[1]; const sub = m[2] || '';
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
  req.on('end', async () => {
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return send(res, 400, { error: 'invalid JSON' }); }
    try {
      if (req.method === 'GET' && !sub) { await refreshState(id); return send(res, 200, status(id)); }
      if (req.method === 'POST' && sub === '/pair') { startPair(id); return send(res, 200, status(id)); }
      if (req.method === 'POST' && sub === '/logout') { logout(id); return send(res, 200, { state: 'off' }); }
      if (req.method === 'GET' && sub === '/messages') { const r = await bridge(id, 'GET', '/messages'); return send(res, r.status, r.body); }
      if (req.method === 'GET' && sub === '/chat' && m[3]) { const r = await bridge(id, 'GET', '/chat/' + encodeURIComponent(decodeURIComponent(m[3]))); return send(res, r.status, r.body); }
      if (req.method === 'POST' && ['/send', '/typing', '/send-media'].includes(sub)) { const r = await bridge(id, 'POST', sub, body); return send(res, r.status, r.body); }
      send(res, 404, { error: 'not found' });
    } catch (e) { send(res, e.status || 500, { error: e.message }); }
  });
});

// Linked accounts come back up with the container.
fs.mkdirSync(DATA, { recursive: true });
for (const id of fs.readdirSync(DATA).filter((n) => ID_RE.test(n))) if (readMe(id)) { log('starting account', id); startRun(id); }
server.listen(PORT, '0.0.0.0', () => log('wa supervisor on', PORT));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const a of accounts.values()) { stopPair(a); stopRun(a); } process.exit(0); });
