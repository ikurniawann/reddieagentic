// EPIC-021: the Files page as a team drive — one folder per person inside each
// agent, private files, delete by owner or admin — and files an agent makes in
// a web chat landing in the asker's folder of that agent.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');

const ILHAM = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };
const IRFAN = { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1' };
const CAHYO = { username: 'cahyo', displayName: 'Cahyo', password: 'cahyo-password-1' };

let gw, srv, media, hermes, a, b, c;
let respond = () => ({});

test.before(async () => {
  gw = await startFakeGateway((body) => respond(body));
  media = tempDir();
  hermes = tempDir();
  srv = await startServer([ILHAM, IRFAN, CAHYO], { CHAT_HERMES_URL: gw.url, CHAT_MEDIA_DIR: media, CHAT_HERMES_HOME: hermes });
  a = (await srv.login('ilham', ILHAM.password)).cookie;
  b = (await srv.login('irfan', IRFAN.password)).cookie;
  c = (await srv.login('cahyo', CAHYO.password)).cookie;
});
test.after(async () => {
  await srv.stop();
  await gw.close();
  fs.rmSync(media, { recursive: true, force: true });
  fs.rmSync(hermes, { recursive: true, force: true });
});
test.beforeEach(() => { respond = () => ({}); });

const upload = async (cookie, agent, name, content) => (await srv.request('/upload', {
  method: 'POST', headers: { cookie, 'X-Upload-Name': encodeURIComponent(name), 'X-Upload-Agent': agent }, body: content
})).json();
const list = async (cookie, agent) => (await srv.json(cookie, 'GET', `/api/agents/${agent}/files`)).body.files;
const say = (text) => ({ json: { choices: [{ message: { role: 'assistant', content: text } }] } });
const folderOf = (body) => body.messages[0].content.match(/\[Folder file: (\S+?)\/ /)[1];
const chat = async (cookie, agentId, text) => {
  const conv = (await srv.json(cookie, 'POST', '/api/conversations', { agentId })).body.conversation;
  await srv.json(cookie, 'POST', `/api/conversations/${conv.id}/messages`, { text });
  return (await srv.json(cookie, 'GET', `/api/conversations/${conv.id}/messages`)).body.messages.at(-1);
};

test('the team sees each person\'s folder with owner; delete by owner or admin only', async () => {
  const mine = await upload(b, 'jaden', 'cuti.csv', 'nama,hari');
  await upload(c, 'jaden', 'absen.csv', 'x');
  const seen = await list(c, 'jaden');
  const f = seen.find((x) => x.name === mine.name);
  assert.ok(f, "Cahyo sees Irfan's file");
  assert.deepStrictEqual([f.folder, f.owner.username, f.source, f.private, f.mine, f.canDelete], ['irfan', 'irfan', 'upload', false, false, false]);
  assert.ok((await list(a, 'jaden')).find((x) => x.name === mine.name).canDelete, 'an admin may delete');

  assert.strictEqual((await srv.json(c, 'DELETE', `/api/agents/jaden/files/${mine.name}`)).status, 403, 'not the owner');
  assert.strictEqual((await srv.json(b, 'DELETE', `/api/agents/jaden/files/${mine.name}`)).status, 200);
  assert.ok(!fs.existsSync(mine.path), 'gone from disk');
  assert.strictEqual((await srv.json(b, 'DELETE', `/api/agents/jaden/files/${mine.name}`)).status, 404);
  const other = (await list(a, 'jaden')).find((x) => x.originalName === 'absen.csv');
  assert.strictEqual((await srv.json(a, 'DELETE', `/api/agents/jaden/files/${other.name}`)).status, 200, 'admin deletes anyone\'s');
});

test('a private file is seen, opened and switched only by its owner', async () => {
  const f = await upload(b, 'nana', 'gaji.xlsx', 'PK');
  assert.strictEqual((await srv.json(c, 'PATCH', `/api/agents/nana/files/${f.name}`, { private: true })).status, 403);
  assert.strictEqual((await srv.json(b, 'PATCH', `/api/agents/nana/files/${f.name}`, { private: 'ya' })).status, 400);
  assert.deepStrictEqual((await srv.json(b, 'PATCH', `/api/agents/nana/files/${f.name}`, { private: true })).body, { name: f.name, private: true });
  assert.ok((await list(b, 'nana')).find((x) => x.name === f.name).private);
  for (const who of [a, c]) {
    assert.ok(!(await list(who, 'nana')).some((x) => x.name === f.name), 'hidden from the others, admins too');
    assert.strictEqual((await srv.request(`/api/agents/nana/files/${f.name}`, { headers: { cookie: who } })).status, 404);
    assert.strictEqual((await srv.json(who, 'DELETE', `/api/agents/nana/files/${f.name}`)).status, 404);
  }
  await srv.json(b, 'PATCH', `/api/agents/nana/files/${f.name}`, { private: false });
  assert.ok((await list(c, 'nana')).some((x) => x.name === f.name), 'shared again');
});

test('a file the agent writes into the folder it is told lands with the asker, renamed, on the reply', async () => {
  respond = (body) => {
    const dir = folderOf(body);
    fs.writeFileSync(path.join(dir, 'Rekap Juli.xlsx'), 'PK rekap');
    return say(`Sudah saya buat: ${dir}/Rekap Juli.xlsx dan ringkasannya di bawah.`);
  };
  const out = await chat(c, 'dylan', 'buatkan rekap juli dalam excel');
  assert.match(gw.calls.at(-1).body.messages[0].content, new RegExp(`\\[Folder file: ${media.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/dylan/cahyo/ `), 'told where to save');
  assert.deepStrictEqual(out.attachments.map((x) => x.name), ['Rekap-Juli.xlsx'], 'on the reply, under a safe name');
  const files = await list(b, 'dylan');
  const f = files.find((x) => x.originalName === 'Rekap-Juli.xlsx');
  assert.ok(f, 'stored under a safe name, visible to the team');
  assert.deepStrictEqual([f.folder, f.owner.username, f.source], ['cahyo', 'cahyo', 'agent']);
});

test('a path the reply names elsewhere is copied in only when safe and fresh', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-out-'));
  const old = path.join(tmp, 'lama.pdf');
  fs.writeFileSync(old, '%PDF old');
  fs.utimesSync(old, new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  fs.mkdirSync(path.join(hermes, 'memories'), { recursive: true });
  respond = () => {
    fs.writeFileSync(path.join(tmp, 'laporan.pdf'), '%PDF new');
    fs.writeFileSync(path.join(tmp, 'kunci.json'), '{"key":1}');
    fs.writeFileSync(path.join(hermes, 'memories', 'MEMORY.md'), 'rahasia');
    return say(`Laporan: ${tmp}/laporan.pdf\nJuga ${old}, ${tmp}/kunci.json, ${hermes}/memories/MEMORY.md dan /etc/hostname.txt`);
  };
  const conv = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'joel' })).body.conversation;
  await srv.json(a, 'POST', `/api/conversations/${conv.id}/messages`, { text: 'kirim laporannya' });
  const msgs = (await srv.json(a, 'GET', `/api/conversations/${conv.id}/messages`)).body.messages;
  const last = msgs.at(-1);
  assert.deepStrictEqual(last.attachments.map((x) => x.name), ['laporan.pdf'], 'only the fresh document');
  assert.match(last.content, /📎 laporan\.pdf/, 'the server path is replaced by the name');
  assert.ok(!last.content.includes(`${tmp}/laporan.pdf`));
  assert.ok(last.content.includes(old) && last.content.includes('MEMORY.md'), 'the rest stay plain text');
  assert.ok(fs.existsSync(path.join(tmp, 'laporan.pdf')), 'copied, the original is left alone');
  const got = await srv.request(`/api/files/${path.basename(last.attachments[0].path)}`, { headers: { cookie: a } });
  assert.strictEqual(await got.text(), '%PDF new', 'opens from the chat');
  assert.strictEqual((await srv.request(`/api/files/${path.basename(last.attachments[0].path)}`, { headers: { cookie: b } })).status, 404, 'the chat preview stays the asker\'s');
  assert.ok((await list(b, 'joel')).some((x) => x.originalName === 'laporan.pdf'), 'but the team sees it in the drive');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('an inline image from the agent becomes a file instead of base64 in the chat', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  respond = () => say(`Ini grafiknya:\n![image](data:image/png;base64,${png})\nSelesai.`);
  const conv = (await srv.json(b, 'POST', '/api/conversations', { agentId: 'nana' })).body.conversation;
  await srv.json(b, 'POST', `/api/conversations/${conv.id}/messages`, { text: 'grafik' });
  const last = (await srv.json(b, 'GET', `/api/conversations/${conv.id}/messages`)).body.messages.at(-1);
  assert.doesNotMatch(last.content, /base64/);
  assert.deepStrictEqual(last.attachments.map((x) => x.name), ['gambar.png']);
  assert.strictEqual(path.dirname(last.attachments[0].path), path.join(media, 'nana', 'irfan'));
});

test('a symlink planted in a folder is never listed or served', async () => {
  const dir = path.join(media, 'dave', 'irfan');
  fs.mkdirSync(dir, { recursive: true });
  const name = 'passwd---00000000-0000-4000-8000-000000000000.txt';
  fs.symlinkSync('/etc/passwd', path.join(dir, name));
  assert.ok(!(await list(a, 'dave')).some((x) => x.name === name));
  assert.strictEqual((await srv.request(`/api/agents/dave/files/${name}`, { headers: { cookie: a } })).status, 404);
});
