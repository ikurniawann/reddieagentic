// The visitor's IP behind a proxy. Cloudflare's header counts only from a
// trusted proxy: loopback, or CHAT_TRUSTED_PROXIES (in Docker, the network
// gateway that cloudflared on the host comes through).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { startServer } = require('./helpers');
const U = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };

// A failed login from `from`, claiming to be 203.0.113.9; returns the IP the audit log recorded.
function failedLogin(srv, from) {
  const u = new URL(srv.base + '/login');
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: u.port, path: '/login', method: 'POST', localAddress: from,
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', 'CF-Visitor': '{"scheme":"https"}' } }, (res) => {
      res.resume();
      res.on('end', () => {
        const db = new DatabaseSync(srv.dbPath, { readOnly: true });
        const row = db.prepare("SELECT ip FROM audit_log WHERE event = 'login_failed' ORDER BY id DESC LIMIT 1").get();
        db.close();
        resolve(row && row.ip);
      });
    });
    req.on('error', reject);
    req.end(JSON.stringify({ username: 'nobody', password: 'salah-salah-1' }));
  });
}

test('a direct connection cannot claim another IP', async () => {
  const srv = await startServer([U], {});
  try { assert.strictEqual(await failedLogin(srv, '127.0.0.2'), '127.0.0.2'); } finally { await srv.stop(); }
});

test('from a trusted proxy, the visitor IP is Cloudflare\'s header', async () => {
  const srv = await startServer([U], { CHAT_TRUSTED_PROXIES: '127.0.0.2' });
  try {
    assert.strictEqual(await failedLogin(srv, '127.0.0.2'), '203.0.113.9');
    assert.strictEqual(await failedLogin(srv, '127.0.0.3'), '127.0.0.3', 'only the listed address');
  } finally { await srv.stop(); }
});
