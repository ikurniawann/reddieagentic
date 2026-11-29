// EPIC-034: a just-made Hermes profile answers 409 profile_mismatch for a while; the gateway waits it out.
const test = require('node:test'); const assert = require('node:assert'); const http = require('node:http');
const { createGateway } = require('../lib/gateway');
test('retries profile_mismatch then answers; other 409 fails at once', async () => {
  let n = 0; const mode = { v: 'mismatch' };
  const srv = http.createServer((req, res) => { req.resume(); req.on('end', () => {
    n++;
    if (mode.v === 'mismatch' && n < 3) { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'profile_mismatch', code: 'profile_mismatch' } })); }
    if (mode.v === 'busy') { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'busy', code: 'busy' } })); }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'siap' } }] }));
  }); }).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const gw = createGateway({ url: 'http://127.0.0.1:' + srv.address().port, notReadyRetryMs: 20, notReadyMaxMs: 2000 });
  assert.strictEqual(await gw.ask({ agentId: 'a', conversationId: '1', text: 'x' }), 'siap');
  assert.strictEqual(n, 3);
  mode.v = 'busy'; n = 0;
  await assert.rejects(gw.ask({ agentId: 'a', conversationId: '1', text: 'x' }), /409 — busy/);
  assert.strictEqual(n, 1);
  srv.close();
});
