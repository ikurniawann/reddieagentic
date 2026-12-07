// EPIC-064: a console turn is streamed from Hermes, and what the agent did
// (thinking, tools, seconds) is kept with the reply.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createGateway, readStream } = require('../lib/gateway');
const { startServer, tempDir } = require('./helpers');

const sse = (frames) => frames.map((f) => (f.event ? `event: ${f.event}\n` : '') + `data: ${typeof f.data === 'string' ? f.data : JSON.stringify(f.data)}\n\n`).join('');
const chunk = (delta, finish = null) => ({ data: { id: 'cmpl-1', choices: [{ index: 0, delta, finish_reason: finish }] } });

function fakeHermes(handler) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => { raw += d; });
    req.on('end', () => { calls.push({ url: req.url, body: raw ? JSON.parse(raw) : {} }); handler(req, res, calls[calls.length - 1]); });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: 'http://127.0.0.1:' + server.address().port, calls, close: () => new Promise((d) => server.close(d)) })));
}

test('gateway: a streamed turn reports reasoning, tools and returns the text', async () => {
  const h = await fakeHermes((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(sse([
      chunk({ role: 'assistant' }),
      chunk({ reasoning_content: 'Perlu cek ' }), chunk({ reasoning_content: 'kalender.' }),
      { event: 'hermes.tool.progress', data: { tool: 'web_search', label: 'harga beras', toolCallId: 't1', status: 'running' } },
      { event: 'hermes.tool.progress', data: { tool: 'web_search', toolCallId: 't1', status: 'completed' } },
      chunk({ content: 'Halo ' }), chunk({ content: 'dunia' }), chunk({}, 'stop'), { data: '[DONE]' }
    ]));
  });
  const events = [];
  const out = await createGateway({ url: h.url }).ask({ agentId: 'reddie', conversationId: 'c1', text: 'hai', onEvent: (e) => events.push(e) });
  assert.strictEqual(out, 'Halo dunia');
  assert.strictEqual(h.calls[0].body.stream, true);
  assert.strictEqual(events.filter((e) => e.type === 'reasoning').map((e) => e.text).join(''), 'Perlu cek kalender.');
  assert.deepStrictEqual(events.filter((e) => e.type === 'tool').map((e) => [e.id, e.tool, e.status]), [['t1', 'web_search', 'running'], ['t1', 'web_search', 'done']]);
  await h.close();
});

test('gateway: without onEvent nothing is streamed; a JSON answer to stream:true still works', async () => {
  const h = await fakeHermes((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'biasa' } }] })); });
  const g = createGateway({ url: h.url });
  assert.strictEqual(await g.ask({ agentId: 'a', conversationId: 'c', text: 'x' }), 'biasa');
  assert.strictEqual(h.calls[0].body.stream, undefined);
  assert.strictEqual(await g.ask({ agentId: 'a', conversationId: 'c', text: 'x', onEvent() {} }), 'biasa');
  await h.close();
});

test('gateway: a failed or empty stream is an error, and an approval request is refused', async () => {
  let mode = 'error';
  const h = await fakeHermes((req, res) => {
    if (req.url.includes('/approval')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (mode === 'error') return res.end(sse([chunk({ content: 'rusak' }), chunk({}, 'error')]));
    if (mode === 'empty') return res.end(sse([chunk({ role: 'assistant' }), chunk({}, 'stop')]));
    res.end(sse([chunk({ role: 'assistant' }), { event: 'approval.request', data: { run_id: 'run-9', command: 'rm -rf /tmp/x' } }, chunk({ content: 'ok' }), chunk({}, 'stop')]));
  });
  const g = createGateway({ url: h.url });
  await assert.rejects(g.ask({ agentId: 'a', conversationId: 'c', text: 'x', onEvent() {} }), /gagal menjalankan giliran ini: rusak/);
  mode = 'empty';
  await assert.rejects(g.ask({ agentId: 'a', conversationId: 'c', text: 'x', onEvent() {} }), /Respons kosong/);
  mode = 'approval';
  const ev = [];
  assert.strictEqual(await g.ask({ agentId: 'a b', conversationId: 'c', text: 'x', onEvent: (e) => ev.push(e) }), 'ok');
  assert.deepStrictEqual(ev.find((e) => e.type === 'approval'), { type: 'approval', command: 'rm -rf /tmp/x' });
  await new Promise((r) => setTimeout(r, 100));
  const deny = h.calls.find((c) => c.url.includes('/approval'));
  assert.ok(deny, 'the approval was answered');
  assert.strictEqual(deny.url, '/p/a%20b/v1/runs/run-9/approval');
  assert.strictEqual(deny.body.choice, 'deny');
  await h.close();
});

test('readStream: frames split across chunks and CRLF are read', async () => {
  const text = sse([chunk({ content: 'ab' }), chunk({ content: 'cd' }), chunk({}, 'stop')]).replace(/\n/g, '\r\n');
  const parts = [text.slice(0, 17), text.slice(17, 60), text.slice(60)];
  const res = { body: (async function* () { for (const p of parts) yield Buffer.from(p); })() };
  assert.deepStrictEqual(await readStream(res, () => {}, () => {}), { content: 'abcd', finish: 'stop' });
});

test('console turn: the reply keeps its trace; keys in tool previews are hidden', async () => {
  const key = 'ik_' + 'A'.repeat(24);
  const h = await fakeHermes((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(sse([
      chunk({ reasoning_content: 'Cek kemampuan dulu.' }),
      { event: 'hermes.tool.progress', data: { tool: 'improve_capabilities', label: 'session=' + key, toolCallId: 't1', status: 'running' } },
      { event: 'hermes.tool.progress', data: { tool: 'improve_capabilities', toolCallId: 't1', status: 'completed' } },
      chunk({ content: 'Sudah.' }), chunk({}, 'stop')
    ]));
  });
  const srv = await startServer([{ username: 'ana', displayName: 'Ana', password: 'ana-password-1', role: 'admin' }], { CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_URL: h.url });
  try {
    const { cookie } = await srv.login('ana', 'ana-password-1');
    const api = async (method, path, body) => {
      const r = await fetch(srv.base + path, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: srv.base }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    const c = await api('POST', '/api/conversations', { agentId: 'reddie' });
    const id = c.json.conversation.id;
    const sent = await api('POST', `/api/conversations/${id}/messages`, { text: 'halo' });
    assert.ok(sent.status < 300, 'sent: ' + sent.status);
    assert.strictEqual(h.calls[0].body.stream, true);
    const list = await api('GET', `/api/conversations/${id}/messages`);
    const reply = list.json.messages.find((m) => m.role === 'assistant');
    assert.strictEqual(reply.content, 'Sudah.');
    assert.ok(reply.trace.seconds >= 1);
    assert.strictEqual(reply.trace.thinking, 'Cek kemampuan dulu.');
    assert.strictEqual(reply.trace.tools.length, 1);
    assert.strictEqual(reply.trace.tools[0].tool, 'improve_capabilities');
    assert.strictEqual(reply.trace.tools[0].status, 'done');
    assert.strictEqual(list.json.pending, false);
    assert.strictEqual(list.json.progress, undefined);
    assert.ok(!JSON.stringify(list.json).includes(key), 'the per-turn key is not shown');
  } finally { await srv.stop(); await h.close(); }
});
