'use strict';
// Console v2 (/v2): the chat-centred console served beside the old /console.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { startServer } = require('./helpers');

const PAGE = fs.readFileSync(path.join(__dirname, '..', 'trial', 'v2.html'), 'utf8');
const ADMIN = { username: 'sari', displayName: 'Sari </script><b>W', password: 'sari-password-1', role: 'admin' };
let srv;
test.before(async () => { srv = await startServer([ADMIN], { CHAT_AGENTS: 'reddie' }); });
test.after(async () => { await srv.stop(); });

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
  assert.deepStrictEqual(JSON.parse(boot[1]), { name: ADMIN.displayName, role: 'admin', agentId: 'reddie' });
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
