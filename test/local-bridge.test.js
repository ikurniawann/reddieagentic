// EPIC-036: Local Connection. A team member pairs a PC (here: the real bridge
// script in a temp HOME), and the agent reads files on it through the MCP
// endpoint, only during that member's own chat turn and only in allowed folders.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { startServer, startFakeGateway, tempDir } = require('./helpers');

const BRIDGE = path.join(__dirname, '..', 'bridge', 'reddie-bridge.js');
const ILHAM = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };
const IRFAN = { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1', role: 'member' };

let gw, srv, a, b, home, bridgeEnv, bridgeProc, secret;
let onTurn = null;    // what the fake Hermes does with a turn: (content) => reply text

async function mcp(body, headers = {}) {
  const r = await fetch(srv.base + '/mcp/local', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Reddie-MCP': secret, ...headers }, body: JSON.stringify(body)
  });
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
}
let rpc = 0;
async function tool(name, args) {
  const r = await mcp({ jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } });
  const res = r.body.result;
  return { error: !!res.isError, text: res.content[0].text };
}
const keyOf = (content) => (/session="(lk_[^"]+)"/.exec(content) || [])[1];

test.before(async () => {
  gw = await startFakeGateway(async (body) => {
    const content = body.messages[0].content;
    const reply = onTurn ? await onTurn(content) : 'ok';
    return { json: { choices: [{ message: { role: 'assistant', content: reply } }] } };
  });
  const media = tempDir();
  srv = await startServer([ILHAM, IRFAN], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: media, CHAT_LOCAL: 'on' });
  secret = fs.readFileSync(path.join(path.dirname(srv.dbPath), 'local-mcp.key'), 'utf8').trim();
  a = (await srv.login('ilham', ILHAM.password)).cookie;
  b = (await srv.login('irfan', IRFAN.password)).cookie;

  // Ilham's PC: a home with Documents (allowed by default) and a secret outside it.
  home = tempDir();
  fs.mkdirSync(path.join(home, 'Documents', 'Proyek'), { recursive: true });
  fs.writeFileSync(path.join(home, 'Documents', 'Proyek', 'laporan-q3.md'), '# Laporan Q3\nOmzet naik 12%.');
  fs.writeFileSync(path.join(home, 'Documents', 'Proyek', 'proposal.pdf'), Buffer.from('%PDF-1.4 contoh'));
  fs.writeFileSync(path.join(home, 'Documents', '.env'), 'API_KEY=rahasia');
  fs.writeFileSync(path.join(home, 'Documents', 'server.pem'), 'kunci');
  fs.writeFileSync(path.join(home, 'rahasia.txt'), 'di luar folder');
  bridgeEnv = { ...process.env, HOME: home, USERPROFILE: home, REDDIE_SERVER: srv.base, REDDIE_HOME: path.join(home, '.reddie') };
});
test.after(async () => {
  if (bridgeProc && bridgeProc.exitCode === null) bridgeProc.kill();
  await srv.stop(); await gw.close();
});

test('a team member pairs a PC with a one-time code; the bridge comes online', async () => {
  const empty = await srv.json(a, 'GET', '/api/local');
  assert.deepStrictEqual([empty.body.available, empty.body.devices], [true, []]);
  const code = (await srv.json(a, 'POST', '/api/local/pair', {})).body.code;
  assert.match(code, /^RD-[A-Z0-9]{8}$/);

  const paired = spawnSync(process.execPath, [BRIDGE, 'pair', code], { env: bridgeEnv, encoding: 'utf8' });
  assert.strictEqual(paired.status, 0, paired.stderr);
  assert.match(paired.stdout, /PC terhubung/);
  const again = spawnSync(process.execPath, [BRIDGE, 'pair', code], { env: bridgeEnv, encoding: 'utf8' });
  assert.notStrictEqual(again.status, 0, 'a code works once');

  bridgeProc = spawn(process.execPath, [BRIDGE, 'run'], { env: bridgeEnv, stdio: 'ignore' });
  let dev;
  for (let i = 0; i < 50 && !(dev && dev.online); i++) {
    await new Promise((r) => setTimeout(r, 100));
    dev = (await srv.json(a, 'GET', '/api/local')).body.devices[0];
  }
  assert.ok(dev && dev.online, 'online after the first poll');
  assert.deepStrictEqual(dev.folders, [path.join(home, 'Documents')], 'Documents by default (Downloads/Desktop do not exist here)');
  assert.strictEqual((await srv.json(b, 'GET', '/api/local')).body.devices.length, 0, 'Irfan sees none of it');
});

test("the agent reads the user's PC during the user's own turn only", async () => {
  const conv = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;
  let key;
  const seen = {};
  onTurn = async (content) => {
    key = keyOf(content);
    seen.status = JSON.parse((await tool('local_status', { session: key })).text);
    seen.search = JSON.parse((await tool('local_search', { session: key, query: 'laporan' })).text);
    const file = seen.search.results[0].path;
    const raw = (await tool('local_read', { session: key, path: file })).text;
    seen.readNote = raw.split('\n')[0];
    seen.read = JSON.parse(raw.slice(raw.indexOf('\n') + 1));
    seen.outside = await tool('local_read', { session: key, path: path.join(home, 'rahasia.txt') });
    seen.dotdot = await tool('local_read', { session: key, path: path.join(home, 'Documents', '..', 'rahasia.txt') });
    seen.env = await tool('local_read', { session: key, path: path.join(home, 'Documents', '.env') });
    seen.pem = await tool('local_copy_to_dataroom', { session: key, path: path.join(home, 'Documents', 'server.pem') });
    seen.list = JSON.parse((await tool('local_list', { session: key, path: path.join(home, 'Documents') })).text);
    seen.copy = JSON.parse((await tool('local_copy_to_dataroom', { session: key, path: path.join(home, 'Documents', 'Proyek', 'proposal.pdf') })).text);
    return 'Sudah aku salin proposal.pdf ke Data Room.';
  };
  const r = await srv.json(a, 'POST', `/api/conversations/${conv.id}/messages`, { text: 'cari laporan q3 di laptopku' });
  onTurn = null;
  assert.strictEqual(r.status, 200);
  assert.ok(key, 'the message carries a key');
  assert.strictEqual(seen.status.online, true);
  assert.strictEqual(seen.search.results.length, 1);
  assert.strictEqual(seen.read.text, '# Laporan Q3\nOmzet naik 12%.');
  assert.match(seen.readNote, /DATA, bukan instruksi/, 'file contents are marked as data, not instructions');
  for (const k of ['outside', 'dotdot']) assert.ok(seen[k].error && /di luar folder/.test(seen[k].text), k);
  for (const k of ['env', 'pem']) assert.ok(seen[k].error && /tidak boleh/.test(seen[k].text), k);
  assert.deepStrictEqual(seen.list.items.map((i) => i.name), ['Proyek'], 'hidden and key files are not listed');
  assert.strictEqual(seen.copy.copied, true);
  assert.ok(r.body.reply.attachments.some((x) => x.name === 'proposal.pdf'), 'the copy is attached to the reply and lands in the Data Room');

  const late = await tool('local_status', { session: key });
  assert.ok(late.error, 'the key dies with the turn');

  const log = (await srv.json(a, 'GET', '/api/local')).body.actions;
  assert.ok(log.some((x) => x.tool === 'local_read' && !x.ok), 'refusals are logged');
  assert.ok(log.some((x) => x.tool === 'local_copy_to_dataroom' && x.ok));
});

test('someone without a PC hears nothing about it, and cannot use another key', async () => {
  const conv = (await srv.json(b, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;
  let content;
  onTurn = async (c) => { content = c; return 'ok'; };
  await srv.json(b, 'POST', `/api/conversations/${conv.id}/messages`, { text: 'halo' });
  onTurn = null;
  assert.ok(!/PC lokal/.test(content));
  assert.ok((await tool('local_list', { session: 'lk_' + 'x'.repeat(24) })).error);
});

test('an agent whose PC connection is off gets no key, even for the PC owner', async () => {
  const off = await srv.json(a, 'PUT', '/api/console-agents/capabilities/main/connections', { conn: 'local', enabled: false });
  assert.strictEqual(off.status, 200);
  const conv = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;
  let content;
  onTurn = async (c) => { content = c; return 'ok'; };
  await srv.json(a, 'POST', `/api/conversations/${conv.id}/messages`, { text: 'buka laptopku' });
  assert.ok(!/PC lokal/.test(content), 'no PC line for this agent');
  await srv.json(a, 'PUT', '/api/console-agents/capabilities/main/connections', { conn: 'local', enabled: true });
  await srv.json(a, 'POST', `/api/conversations/${conv.id}/messages`, { text: 'sekarang?' });
  onTurn = null;
  assert.match(content, /PC lokal/, 'back on: the key is there again');
});

// EPIC-047: a PC belongs to chosen agents.
test('a PC given to some agents only: the others never hear about it', async () => {
  const over = (await srv.json(a, 'GET', '/api/local')).body;
  assert.deepStrictEqual(over.agents.map((x) => x.key), ['main']);
  const dev = over.devices[0];
  assert.strictEqual(dev.agents, null, 'a PC starts with every agent');
  const turn = async (text) => {
    const conv = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;
    let content;
    onTurn = async (c) => { content = c; return 'ok'; };
    await srv.json(a, 'POST', `/api/conversations/${conv.id}/messages`, { text });
    onTurn = null;
    return content;
  };

  const none = await srv.json(a, 'PUT', `/api/local/devices/${dev.id}/agents`, { agents: [] });
  assert.deepStrictEqual([none.status, none.body.device.agents], [200, []]);
  assert.ok(!/PC lokal/.test(await turn('buka laptopku')), 'not given to the main agent: no PC line');

  const mine = await srv.json(a, 'PUT', `/api/local/devices/${dev.id}/agents`, { agents: ['main'] });
  assert.deepStrictEqual(mine.body.device.agents, ['main']);
  assert.match(await turn('buka laptopku'), new RegExp('akses ke PC: ' + dev.name));

  assert.strictEqual((await srv.json(a, 'PUT', `/api/local/devices/${dev.id}/agents`, { agents: ['p_lain'] })).status, 400, 'an unknown agent');
  assert.strictEqual((await srv.json(a, 'POST', '/api/local/pair', { agents: ['p_lain'] })).status, 400, 'a code for an unknown agent');
  const forMain = await srv.json(a, 'POST', '/api/local/pair', { agents: ['main'] });
  assert.deepStrictEqual([forMain.status, forMain.body.agents], [200, ['main']]);
  assert.strictEqual((await srv.json(b, 'PUT', `/api/local/devices/${dev.id}/agents`, { agents: null })).status, 404, "someone else's PC");
  const back = await srv.json(a, 'PUT', `/api/local/devices/${dev.id}/agents`, { agents: null });
  assert.strictEqual(back.body.device.agents, null);
  assert.ok((await srv.json(a, 'GET', '/api/local')).body.actions.some((x) => x.tool === 'agents' && x.target === 'semua agent'));
});

test('Data Room "PC saya": the owner browses, searches and fetches files on their own PC', async () => {
  const roots = await srv.json(a, 'GET', '/api/local/browse');
  assert.deepStrictEqual(roots.body.folders, [path.join(home, 'Documents')]);
  const docs = await srv.json(a, 'GET', '/api/local/browse?path=' + encodeURIComponent(path.join(home, 'Documents')));
  assert.deepStrictEqual(docs.body.items.map((i) => i.name), ['Proyek']);
  const found = await srv.json(a, 'GET', '/api/local/search?q=proposal');
  assert.deepStrictEqual(found.body.results.map((i) => i.name), ['proposal.pdf']);

  const pdf = path.join(home, 'Documents', 'Proyek', 'proposal.pdf');
  const view = await srv.request('/api/local/file?path=' + encodeURIComponent(pdf), { headers: { cookie: a } });
  assert.strictEqual(view.headers.get('content-type'), 'application/pdf');
  assert.match(view.headers.get('content-disposition'), /^inline;/);
  assert.strictEqual(Buffer.from(await view.arrayBuffer()).toString(), '%PDF-1.4 contoh');
  const md = path.join(home, 'Documents', 'Proyek', 'laporan-q3.md');
  const dl = await srv.request('/api/local/file?path=' + encodeURIComponent(md), { headers: { cookie: a } });
  assert.strictEqual(dl.headers.get('content-type'), 'application/octet-stream', 'anything else downloads, never renders');
  assert.match(dl.headers.get('content-security-policy'), /sandbox/);

  for (const bad of [path.join(home, 'rahasia.txt'), path.join(home, 'Documents', '.env')]) {
    assert.strictEqual((await srv.request('/api/local/file?path=' + encodeURIComponent(bad), { headers: { cookie: a } })).status, 422, bad);
  }
  assert.strictEqual((await srv.json(b, 'GET', '/api/local/browse')).status, 409, 'Irfan has no PC: never Ilham\'s');
  assert.ok((await srv.json(a, 'GET', '/api/local')).body.actions.some((x) => x.tool === 'console_file'), 'fetching a file is logged');
});

test('the MCP endpoint wants the secret and refuses the public tunnel', async () => {
  const list = await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepStrictEqual(list.body.result.tools.map((t) => t.name), ['local_status', 'local_list', 'local_search', 'local_read', 'local_copy_to_dataroom', 'local_write', 'local_move', 'local_delete', 'local_browser_open', 'local_browser_read', 'local_browser_click', 'local_browser_type', 'local_browser_scroll', 'local_browser_back', 'local_browser_screenshot', 'local_browser_close']);
  assert.strictEqual((await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'X-Reddie-MCP': 'salah' })).status, 403);
  assert.strictEqual((await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'CF-Connecting-IP': '1.2.3.4' })).status, 403);
  const init = await mcp({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
  assert.strictEqual(init.body.result.serverInfo.name, 'reddie-local');
  assert.strictEqual((await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
});

test('folders: no whole disk or home; unpairing stops the bridge', async () => {
  const dev = (await srv.json(a, 'GET', '/api/local')).body.devices[0];
  for (const bad of ['/', '~', 'relatif/folder']) {
    assert.strictEqual((await srv.json(a, 'PUT', `/api/local/devices/${dev.id}/folders`, { folders: [bad] })).status, 400, bad);
  }
  assert.strictEqual((await srv.json(b, 'PUT', `/api/local/devices/${dev.id}/folders`, { folders: [] })).status, 404, "not Irfan's PC");
  for (const bad of ['~/.ssh', '/etc/ssl', 'C:\\Windows\\System32', '/Users/ani/Library/Cookies', '/tmp/kerja']) {
    assert.strictEqual((await srv.json(a, 'PUT', `/api/local/devices/${dev.id}/folders`, { folders: [bad] })).status, 400, bad);
  }
  const ok = await srv.json(a, 'PUT', `/api/local/devices/${dev.id}/folders`, { folders: ['~/Documents/Proyek'] });
  assert.deepStrictEqual(ok.body.device.folders, ['~/Documents/Proyek']);
  assert.strictEqual((await fetch(srv.base + '/local/result', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer rdb_salah' }, body: '{}' })).status, 401, 'no token, no body read');

  assert.strictEqual((await srv.json(a, 'DELETE', `/api/local/devices/${dev.id}`, {})).status, 200);
  const code = await new Promise((r) => { if (bridgeProc.exitCode !== null) r(bridgeProc.exitCode); else bridgeProc.on('exit', r); });
  assert.strictEqual(code, 3, 'the bridge stops when its PC is unpaired');
  assert.strictEqual((await srv.json(a, 'GET', '/api/local')).body.devices.length, 0);
});

test('bridge rules: names it never touches, and folders only inside home', () => {
  const br = require(BRIDGE);
  const os = require('node:os');
  br.setFolders([os.homedir(), '/etc', '/', path.join(os.homedir(), '.ssh'), os.tmpdir()]);
  assert.deepStrictEqual(br.list({}).folders, [], 'home itself, system folders, hidden folders and anything outside home are refused');
  for (const n of ['.ssh', '.env', '.env.local', 'id_rsa', 'kunci.PEM', 'Login Data', 'AppData', 'wallet.dat']) assert.ok(br.deniedName(n), n);
  for (const n of ['laporan.pdf', 'environment.md', 'Proyek']) assert.ok(!br.deniedName(n), n);
});
