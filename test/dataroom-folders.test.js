// EPIC-032: Data Room folders — team agents, console agents (made with the
// agent), and folders people make.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');

const ADMIN = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };
const MEMBER = { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1' };
const OTHER = { username: 'sari', displayName: 'Sari', password: 'sari-password-12' };

async function fakeHermes() {
  const dir = tempDir();
  const tpl = path.join(dir, 'profiles', 'reddie');
  fs.mkdirSync(tpl, { recursive: true });
  fs.writeFileSync(path.join(tpl, 'config.yaml'), 'x: 1\n');
  fs.writeFileSync(path.join(tpl, '.env'), 'K=1\n', { mode: 0o600 });
  const server = net.createServer((sock) => sock.on('data', (d) => {
    const req = JSON.parse(String(d).split('\n')[0]);
    sock.end(JSON.stringify({ ok: true, protocol: 1, id: req.id, result: {} }) + '\n');
  }));
  await new Promise((r) => server.listen(path.join(dir, 'gateway.sock'), r));
  return { dir, close: () => new Promise((r) => server.close(r)) };
}

let gw, hermes, media, srv, admin, member, other;
test.before(async () => {
  gw = await startFakeGateway();
  hermes = await fakeHermes();
  media = tempDir();
  srv = await startServer([ADMIN, MEMBER, OTHER], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'dave,reddie', CHAT_MEDIA_DIR: media, CHAT_HERMES_DATA: hermes.dir });
  admin = (await srv.login('ilham', ADMIN.password)).cookie;
  member = (await srv.login('irfan', MEMBER.password)).cookie;
  other = (await srv.login('sari', OTHER.password)).cookie;
});
test.after(async () => { await srv.stop(); await gw.close(); await hermes.close(); });

const folders = async (c) => (await srv.json(c, 'GET', '/api/dataroom/folders')).body.folders;
async function upload(cookie, folder, name, body = 'isi') {
  const r = await fetch(srv.base + '/upload', { method: 'POST', headers: { cookie, 'X-Upload-Name': name, 'X-Upload-Agent': folder }, body });
  return { status: r.status, body: await r.json() };
}

test('team agent folders are listed and fixed', async () => {
  const list = await folders(member);
  assert.deepStrictEqual(list.map((f) => [f.id, f.kind, f.canEdit]), [['dave', 'team', false], ['reddie', 'team', false]]);
  assert.strictEqual((await srv.json(admin, 'PATCH', '/api/dataroom/folders/dave', { name: 'X' })).status, 403);
  assert.strictEqual((await srv.json(admin, 'DELETE', '/api/dataroom/folders/dave')).status, 403);
  assert.strictEqual((await upload(member, 'tidak-ada', 'a.txt')).status, 400, 'no upload into an unknown folder');
});

test('anyone makes a folder; files go in and out; only an empty folder is deleted', async () => {
  const made = await srv.json(member, 'POST', '/api/dataroom/folders', { name: 'Kontrak Klien' });
  assert.strictEqual(made.status, 201);
  const f = made.body.folder;
  assert.match(f.id, /^f-kontrak-klien-[0-9a-f]{4}$/);
  assert.deepStrictEqual([f.name, f.kind, f.canEdit], ['Kontrak Klien', 'custom', true]);
  assert.ok(fs.existsSync(path.join(media, f.id)));
  assert.strictEqual((await srv.json(other, 'POST', '/api/dataroom/folders', { name: 'kontrak klien' })).status, 409, 'names are unique, any case');
  assert.strictEqual((await srv.json(member, 'POST', '/api/dataroom/folders', { name: '  ' })).status, 400);

  // Someone else sees it but cannot change it; an admin can.
  assert.strictEqual((await folders(other)).find((x) => x.id === f.id).canEdit, false);
  assert.strictEqual((await srv.json(other, 'PATCH', `/api/dataroom/folders/${f.id}`, { name: 'Punya Sari' })).status, 403);
  assert.strictEqual((await srv.json(admin, 'PATCH', `/api/dataroom/folders/${f.id}`, { name: 'Kontrak' })).body.folder.name, 'Kontrak');

  const up = await upload(member, f.id, 'spk.txt');
  assert.strictEqual(up.status, 200);
  const files = (await srv.json(member, 'GET', `/api/agents/${f.id}/files`)).body.files;
  assert.deepStrictEqual(files.map((x) => x.originalName), ['spk.txt']);

  // A file in a custom folder can be handed to an agent in a chat.
  const c = (await srv.json(member, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;
  const sent = await srv.json(member, 'POST', `/api/conversations/${c.id}/messages`, { text: 'baca', attachments: [{ name: 'spk.txt', path: up.body.path }] });
  assert.strictEqual(sent.status, 200);
  assert.match(gw.calls[gw.calls.length - 1].body.messages[0].content, new RegExp(`\\[Lampiran: spk\\.txt -> .*/${f.id}/irfan/`));

  const busy = await srv.json(member, 'DELETE', `/api/dataroom/folders/${f.id}`);
  assert.strictEqual(busy.status, 409);
  assert.match(busy.body.error, /masih berisi 1 file/);
  await srv.json(member, 'DELETE', `/api/agents/${f.id}/files/${files[0].name}`);
  assert.strictEqual((await srv.json(member, 'DELETE', `/api/dataroom/folders/${f.id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(media, f.id)));
  assert.ok(!(await folders(member)).some((x) => x.id === f.id));
});

test('a new console agent gets its own folder; its chat files land there; the folder outlives it only if used', async () => {
  const a = (await srv.json(admin, 'POST', '/api/console-agents', { name: 'Fintie', role: 'Finance', color: '#0d9488' })).body.agent;
  const fo = (await folders(member)).find((x) => x.id === a.profile);
  assert.deepStrictEqual([fo.name, fo.kind, fo.canEdit], ['Fintie', 'agent', false]);
  assert.ok(fs.existsSync(path.join(media, a.profile)), 'made with the agent');

  // The agent is told to save its files in its own folder.
  const c = (await srv.json(member, 'POST', '/api/conversations', { agentId: 'reddie', personaId: a.id })).body.conversation;
  await srv.json(member, 'POST', `/api/conversations/${c.id}/messages`, { text: 'buat laporan' });
  assert.match(gw.calls[gw.calls.length - 1].body.messages[0].content, new RegExp(`\\[Folder file: .*/${a.profile}/irfan/`));

  assert.strictEqual((await upload(member, a.profile, 'invoice.txt')).status, 200);
  await srv.json(admin, 'DELETE', `/api/console-agents/${a.id}`);
  const kept = (await folders(member)).find((x) => x.id === a.profile);
  assert.deepStrictEqual([kept.name, kept.kind], ['Fintie (agent dihapus)', 'custom']);
  assert.strictEqual((await srv.json(member, 'GET', `/api/agents/${a.profile}/files`)).body.files.length, 1, 'files are kept');

  const b = (await srv.json(admin, 'POST', '/api/console-agents', { name: 'Kosong', color: '#2563eb' })).body.agent;
  await srv.json(admin, 'DELETE', `/api/console-agents/${b.id}`);
  assert.ok(!(await folders(member)).some((x) => x.id === b.profile), 'an unused agent folder goes with the agent');
  assert.ok(!fs.existsSync(path.join(media, b.profile)), 'and so does its empty directory');
});
