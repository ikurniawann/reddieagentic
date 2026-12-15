'use strict';
// Console v2 (/v2): the chat-centred console served beside the old /console.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { startServer, startFakeGateway } = require('./helpers');

const PAGE = fs.readFileSync(path.join(__dirname, '..', 'trial', 'v2.html'), 'utf8');
const ADMIN = { username: 'sari', displayName: 'Sari </script><b>W', password: 'sari-password-1', role: 'admin' };
let srv, gw;
test.before(async () => {
  gw = await startFakeGateway(() => ({ json: { choices: [{ message: { role: 'assistant', content: 'Sudah saya baca.' } }] } }));
  srv = await startServer([ADMIN], { CHAT_AGENTS: 'reddie', CHAT_HERMES_URL: gw.url });
});
test.after(async () => { await srv.stop(); await gw.close(); });

test('/v2 needs a login, and the old /console is still there', async () => {
  const anon = await fetch(srv.base + '/v2', { redirect: 'manual' });
  assert.strictEqual(anon.status, 302);
  assert.strictEqual(anon.headers.get('location'), '/login');
  const { cookie } = await srv.login(ADMIN.username, ADMIN.password);
  const old = await fetch(srv.base + '/console', { headers: { cookie } });
  assert.strictEqual(old.status, 200);
  assert.ok((await old.text()).includes('id="pgTitle"'), 'the old console page is unchanged');
});

test('/v2 serves the page with the account in a script block a name cannot close', async () => {
  const { cookie } = await srv.login(ADMIN.username, ADMIN.password);
  const r = await fetch(srv.base + '/v2', { headers: { cookie } });
  assert.strictEqual(r.status, 200);
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(r.headers.get('cache-control'), /no-store/);
  const html = await r.text();
  const boot = html.match(/window\.BOOT=(.*?);<\/script>/);
  assert.ok(boot, 'the boot block is there');
  assert.ok(!boot[1].includes('<'), 'no "<" inside the boot block');
  assert.deepStrictEqual(JSON.parse(boot[1]), { name: ADMIN.displayName, role: 'admin', agentId: 'reddie', maxUpload: 10 * 1024 * 1024 });
});

test('the page: no page zoom, no outside script, and only two answers to a command', () => {
  assert.doesNotMatch(PAGE, /zoom\s*:/);
  assert.doesNotMatch(PAGE, /<script[^>]+src=/);
  assert.doesNotMatch(PAGE, /__REDDIE__/);
  const choices = [...PAGE.matchAll(/data-(?:ap|cmd)="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual([...new Set(choices)].sort(), ['deny', 'once'], 'a command is allowed once or refused, nothing wider');
  for (const label of ['Chat', 'Persetujuan', 'Tim Agent', 'Jadwal', 'File', 'Sambungan']) assert.ok(PAGE.includes(`'${label}'`), label);
});

test('agent Markdown is escaped before any tag is made', () => {
  const from = PAGE.indexOf('const esc='), to = PAGE.indexOf('const S={');
  const ctx = {};
  vm.runInNewContext(PAGE.slice(from, PAGE.indexOf('\n', from)) + '\n' + PAGE.slice(PAGE.indexOf('function md(src){'), to) + '\nthis.md=md;', ctx);
  const out = ctx.md('Halo **tebal** <img src=x onerror=alert(1)>\n\n| A | B |\n|---|---|\n| <b>1</b> | 2 |\n\n- satu\n- dua\n\n[x](javascript:alert(1)) [y](https://reddie.id)');
  assert.ok(!/<img|<b>1/.test(out), out);
  assert.match(out, /<b>tebal<\/b>/);
  assert.match(out, /<table>.*&lt;b&gt;1&lt;\/b&gt;.*<\/table>/);
  assert.match(out, /<ul><li>satu<\/li><li>dua<\/li><\/ul>/);
  assert.match(out, /<a href="https:\/\/reddie\.id" target="_blank" rel="noopener noreferrer">y<\/a>/);
  assert.ok(!out.includes('<a href="javascript'), 'only http(s) links become links');
});

test('attachments go through /upload into the agent folder, and a sent one opens for its owner', async () => {
  const { cookie } = await srv.login(ADMIN.username, ADMIN.password);
  assert.match(PAGE, /fetch\('\/upload',\{method:'POST'/);
  assert.match(PAGE, /'X-Upload-Agent':BOOT\.agentId/);
  const media = require('../lib/media');
  const exts = PAGE.match(/const EXT='([^']+)'/)[1].split(' ');
  for (const e of exts) assert.ok(media.ALLOWED_EXT.has(e), 'the page offers .' + e + ' and the server takes it');
  const up = await fetch(srv.base + '/upload', { method: 'POST', headers: { cookie, 'X-Upload-Name': encodeURIComponent('stok gudang.csv'), 'X-Upload-Agent': 'reddie', 'Content-Type': 'text/csv' }, body: 'bahan,sisa\ngula,12\n' });
  assert.strictEqual(up.status, 200);
  const file = await up.json();
  const bad = await fetch(srv.base + '/upload', { method: 'POST', headers: { cookie, 'X-Upload-Name': 'virus.exe', 'X-Upload-Agent': 'reddie' }, body: 'x' });
  assert.strictEqual(bad.status, 415);
  const url = srv.base + '/api/files/' + encodeURIComponent(file.name) + '?download=1';
  assert.strictEqual((await fetch(url, { headers: { cookie } })).status, 404, 'an upload nobody sent is not served');
  const post = (path, body) => fetch(srv.base + path, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const conv = (await (await post('/api/conversations', { agentId: 'reddie', personaId: null })).json()).conversation;
  const outside = await post('/api/conversations/' + conv.id + '/messages', { text: '', attachments: [{ name: 'passwd', path: '/etc/passwd' }] });
  assert.strictEqual(outside.status, 400, 'only an uploaded file can be attached');
  const sent = await post('/api/conversations/' + conv.id + '/messages', { text: '', attachments: [{ name: 'stok gudang.csv', size: file.size, path: file.path }] });
  assert.strictEqual(sent.status, 200, 'a message can be a file with no text');
  assert.strictEqual((await sent.json()).message.attachments[0].name, 'stok gudang.csv');
  const got = await fetch(url, { headers: { cookie } });
  assert.strictEqual(got.status, 200);
  assert.strictEqual(await got.text(), 'bahan,sisa\ngula,12\n');
  const anon = await fetch(url, { redirect: 'manual' });
  assert.notStrictEqual(anon.status, 200, 'a file needs a login');
});

test('dictation stays in the browser: the page never records or uploads audio', () => {
  assert.match(PAGE, /SpeechRecognition/);
  assert.doesNotMatch(PAGE, /getUserMedia|MediaRecorder|AudioContext/);
  assert.match(PAGE, /\$\('#micBtn'\)\.hidden=!SR/, 'no dictation button where the browser cannot dictate');
});
