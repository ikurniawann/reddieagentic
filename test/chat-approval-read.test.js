// EPIC-067: the owner answers a command Hermes flagged (once or deny), and a
// conversation knows whether its last answer has been seen.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createGateway } = require('../lib/gateway');
const { startServer, tempDir } = require('./helpers');

const frame = (event, data) => (event ? `event: ${event}\n` : '') + `data: ${JSON.stringify(data)}\n\n`;
const chunk = (delta, finish = null) => frame(null, { id: 'run-7', choices: [{ index: 0, delta, finish_reason: finish }] });

// A Hermes that asks for approval and holds the turn until it is answered.
function holdingHermes({ choices = ['once', 'session', 'deny'] } = {}) {
  const calls = [];
  let held = null;
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ url: req.url, body });
      if (req.url.includes('/approval')) {
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}');
        if (held) { held.end(chunk({ content: body.choice === 'once' ? 'Perintah jalan.' : 'Perintah tidak dijalankan.' }) + chunk({}, 'stop')); held = null; }
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(chunk({ role: 'assistant' }) + frame('approval.request', { run_id: 'run-7', request_id: 'req-1', command: 'rm -rf /tmp/cache', choices }));
      held = res;
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: 'http://127.0.0.1:' + server.address().port, calls, close: () => new Promise((d) => { if (held) held.end(); server.close(d); }) })));
}
const USERS = [{ username: 'ana', displayName: 'Ana', password: 'ana-password-1', role: 'admin' }, { username: 'budi', displayName: 'Budi', password: 'budi-password-1', role: 'member' }];
const client = (srv, cookie) => async (method, path, body) => {
  const r = await fetch(srv.base + path, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: srv.base }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const until = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 40)); } };

test('gateway: onApproval gets the request; answerApproval sends only once or deny', async () => {
  const h = await holdingHermes();
  const g = createGateway({ url: h.url });
  let got = null;
  const out = await g.ask({ agentId: 'reddie', conversationId: 'c', text: 'x', onEvent() {}, onApproval: (r) => { got = r; g.answerApproval(r.agentId, r.runId, 'once', r.requestId); } });
  assert.strictEqual(out, 'Perintah jalan.');
  assert.deepStrictEqual([got.runId, got.requestId, got.command, got.choices.includes('once')], ['run-7', 'req-1', 'rm -rf /tmp/cache', true]);
  const sent = h.calls.find((c) => c.url.includes('/approval'));
  assert.strictEqual(sent.url, '/p/reddie/v1/runs/run-7/approval');
  assert.deepStrictEqual(sent.body, { choice: 'once', request_id: 'req-1' });
  assert.strictEqual(await g.answerApproval('reddie', 'run-7', 'always', 'req-1'), false, 'a wider choice is never sent');
  assert.strictEqual(h.calls.filter((c) => c.url.includes('/approval')).length, 1);
  await h.close();
});

test('console turn: an admin is asked, allows once, and the trace says so', async () => {
  const h = await holdingHermes();
  const srv = await startServer(USERS, { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_URL: h.url });
  try {
    const api = client(srv, (await srv.login('ana', 'ana-password-1')).cookie);
    const other = client(srv, (await srv.login('budi', 'budi-password-1')).cookie);
    const id = (await api('POST', '/api/conversations', { agentId: 'reddie' })).json.conversation.id;
    const sending = api('POST', `/api/conversations/${id}/messages`, { text: 'bersihkan cache' });
    const waiting = await until(async () => { const r = await api('GET', `/api/conversations/${id}/messages`); return r.json.progress && r.json.progress.approval ? r.json : null; });
    assert.strictEqual(waiting.progress.approval.command, 'rm -rf /tmp/cache');
    assert.ok(waiting.progress.approval.waitMs > 0);
    assert.strictEqual(waiting.progress.tools.find((t) => t.tool === 'approval').status, 'waiting');
    assert.strictEqual((await other('POST', `/api/conversations/${id}/approval`, { choice: 'once' })).status, 404, "someone else's conversation");
    assert.strictEqual((await api('POST', `/api/conversations/${id}/approval`, { choice: 'always' })).status, 400);
    assert.strictEqual((await api('POST', `/api/conversations/${id}/approval`, { choice: 'once' })).status, 200);
    assert.strictEqual((await api('POST', `/api/conversations/${id}/approval`, { choice: 'once' })).status, 409, 'answered already');
    await sending;
    const list = await api('GET', `/api/conversations/${id}/messages`);
    const reply = list.json.messages.find((m) => m.role === 'assistant');
    assert.strictEqual(reply.content, 'Perintah jalan.');
    assert.strictEqual(reply.trace.tools.find((t) => t.tool === 'approval').status, 'approved');
    assert.deepStrictEqual(h.calls.find((c) => c.url.includes('/approval')).body, { choice: 'once', request_id: 'req-1' });
  } finally { await srv.stop(); await h.close(); }
});

test('console turn: a member is never asked, and no answer in time is a refusal', async () => {
  const h = await holdingHermes();
  const srv = await startServer(USERS, { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_URL: h.url, CHAT_APPROVAL_WAIT_MS: '300' });
  try {
    const member = client(srv, (await srv.login('budi', 'budi-password-1')).cookie);
    const id = (await member('POST', '/api/conversations', { agentId: 'reddie' })).json.conversation.id;
    await member('POST', `/api/conversations/${id}/messages`, { text: 'bersihkan cache' });
    assert.strictEqual(h.calls.find((c) => c.url.includes('/approval')).body.choice, 'deny');
    const reply = (await member('GET', `/api/conversations/${id}/messages`)).json.messages.find((m) => m.role === 'assistant');
    assert.strictEqual(reply.trace.tools.find((t) => t.tool === 'approval').status, 'denied');

    const admin = client(srv, (await srv.login('ana', 'ana-password-1')).cookie);
    const id2 = (await admin('POST', '/api/conversations', { agentId: 'reddie' })).json.conversation.id;
    await admin('POST', `/api/conversations/${id2}/messages`, { text: 'bersihkan cache' });
    const denies = h.calls.filter((c) => c.url.includes('/approval'));
    assert.strictEqual(denies.length, 2);
    assert.strictEqual(denies[1].body.choice, 'deny', 'nobody answered within the wait');
    const r2 = (await admin('GET', `/api/conversations/${id2}/messages`)).json.messages.find((m) => m.role === 'assistant');
    assert.strictEqual(r2.trace.tools.find((t) => t.tool === 'approval').status, 'denied');
  } finally { await srv.stop(); await h.close(); }
});

test('a conversation is unread after an answer until its owner opens it', async () => {
  const h = await new Promise((r) => { const s = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'Siap.' } }] })); }); }); s.listen(0, '127.0.0.1', () => r({ url: 'http://127.0.0.1:' + s.address().port, close: () => new Promise((d) => s.close(d)) })); });
  const srv = await startServer(USERS, { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_URL: h.url });
  try {
    const api = client(srv, (await srv.login('ana', 'ana-password-1')).cookie);
    const other = client(srv, (await srv.login('budi', 'budi-password-1')).cookie);
    const id = (await api('POST', '/api/conversations', { agentId: 'reddie' })).json.conversation.id;
    const one = async () => (await api('GET', '/api/conversations?agent=reddie')).json.conversations.find((c) => c.id === id);
    assert.strictEqual((await one()).unread, false, 'nothing to read yet');
    await api('POST', `/api/conversations/${id}/messages`, { text: 'halo' });
    assert.strictEqual((await one()).unread, true);
    assert.strictEqual((await other('POST', `/api/conversations/${id}/read`)).status, 404);
    assert.strictEqual((await one()).unread, true, 'someone else cannot mark it');
    assert.strictEqual((await api('POST', `/api/conversations/${id}/read`)).status, 200);
    assert.strictEqual((await one()).unread, false);
  } finally { await srv.stop(); await h.close(); }
});
