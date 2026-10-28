// EPIC-004: each agent keeps its attachments in its own folder, and the team
// can browse that folder from the web.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startServer, startFakeGateway, tempDir } = require('./helpers');

const ILHAM = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };

let gw, srv, media, a;

test.before(async () => {
  gw = await startFakeGateway(() => ({ status: 200 }));
  media = tempDir();
  srv = await startServer([ILHAM], { CHAT_HERMES_URL: gw.url, CHAT_MEDIA_DIR: media });
  a = (await srv.login('ilham', ILHAM.password)).cookie;
});
test.after(async () => {
  await srv.stop();
  await gw.close();
  fs.rmSync(media, { recursive: true, force: true });
});

const upload = (agent, name, content) =>
  srv.request('/upload', {
    method: 'POST',
    headers: { cookie: a, 'X-Upload-Name': encodeURIComponent(name), 'X-Upload-Agent': agent },
    body: content
  });

// Write straight into a folder, for cases that do not go through /upload.
const place = (dir, name, content) => {
  const file = name.replace(/\.(\w+)$/, '') + '---' + crypto.randomUUID() + path.extname(name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
  return file;
};

test('an upload lands in the uploader\'s folder of the agent it was sent to', async () => {
  const res = await upload('dylan', 'laporan.txt', 'isi laporan');
  assert.strictEqual(res.status, 200);
  const { path: stored } = await res.json();
  assert.strictEqual(path.dirname(stored), path.join(media, 'dylan', 'ilham'), "stored in the uploader's folder of the agent");
  assert.ok(fs.existsSync(stored));
});

test('an upload without a known agent is refused', async () => {
  assert.strictEqual((await upload('', 'x.txt', 'x')).status, 400);
  assert.strictEqual((await upload('../etc', 'x.txt', 'x')).status, 400);
  assert.strictEqual((await upload('mallory', 'x.txt', 'x')).status, 400);
});

test('the listing shows one agent its own files, newest first', async () => {
  await upload('nana', 'budget.csv', 'a,b,c');
  await new Promise((r) => setTimeout(r, 10));
  await upload('nana', 'invoice.csv', 'd,e,f');
  await upload('joel', 'trace.log', 'boom');

  const { status, body } = await srv.json(a, 'GET', '/api/agents/nana/files');
  assert.strictEqual(status, 200);
  assert.strictEqual(body.agentId, 'nana');
  const names = body.files.map((f) => f.originalName);
  assert.deepStrictEqual(names, ['invoice.csv', 'budget.csv'], 'newest first, and only nana\'s');
  assert.ok(body.files[0].size > 0 && body.files[0].modified > 0);
});

// A file the agent wrote itself is just a file in the folder — no import step.
test('a file an agent produces appears in its listing', async () => {
  const file = place(path.join(media, 'dave'), 'ringkasan.md', '# hasil');
  const { body } = await srv.json(a, 'GET', '/api/agents/dave/files');
  assert.ok(body.files.some((f) => f.name === file), 'agent-written file is listed');
});

test('an unknown agent has no listing', async () => {
  assert.strictEqual((await srv.json(a, 'GET', '/api/agents/mallory/files')).status, 404);
});

test('a listed file can be fetched, and only from its own agent folder', async () => {
  const file = place(path.join(media, 'joel'), 'notes.txt', 'rahasia joel');
  const ok = await srv.request('/api/agents/joel/files/' + encodeURIComponent(file), { headers: { cookie: a } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(await ok.text(), 'rahasia joel');

  // The same name under a different agent is not reachable.
  const wrong = await srv.request('/api/agents/nana/files/' + encodeURIComponent(file), { headers: { cookie: a } });
  assert.strictEqual(wrong.status, 404);
});

test('the file route cannot escape the agent folder', async () => {
  place(media, 'legacy.txt', 'old root file');
  for (const bad of ['..%2F..%2Fetc%2Fpasswd', '%2Fetc%2Fpasswd', 'not-an-upload-name.txt']) {
    const res = await srv.request('/api/agents/dave/files/' + bad, { headers: { cookie: a } });
    assert.strictEqual(res.status, 404, bad + ' is refused');
  }
});

test('agent files need a session', async () => {
  assert.strictEqual((await srv.request('/api/agents/dave/files')).status, 401);
});

// Attachments written before the per-agent split still resolve.
test('a legacy root attachment is still accepted on a message', async () => {
  const file = place(media, 'lama.txt', 'file lama');
  const conv = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'dave' })).body.conversation;
  const { status } = await srv.json(a, 'POST', `/api/conversations/${conv.id}/messages`, {
    text: 'cek ini',
    attachments: [{ name: 'lama.txt', size: 9, path: path.join(media, file) }]
  });
  assert.strictEqual(status, 200);
});
