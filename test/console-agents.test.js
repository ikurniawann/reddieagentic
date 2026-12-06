// EPIC-030: console agents — each one a Hermes profile of its own.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { createHermesProfiles } = require('../lib/hermes-profiles');
const { profileName, soulFor } = require('../lib/console-agents');

const ADMIN = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };
const MEMBER = { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1' };
const MARK = { name: 'Marketie', role: 'Social Media Specialist', persona: 'Tulis caption Instagram, maksimal 3 hashtag.', color: '#db2777' };

// A Hermes data folder with a template profile, and a stand-in for the
// gateway's control socket. `answer(req)` returns the `result` object.
async function fakeHermes(answer = () => ({})) {
  const dir = tempDir();
  const tpl = path.join(dir, 'profiles', 'reddie');
  fs.mkdirSync(tpl, { recursive: true });
  fs.writeFileSync(path.join(tpl, 'config.yaml'), 'platform_toolsets:\n  api_server:\n    - file\n    - memory\n');
  fs.writeFileSync(path.join(tpl, '.env'), 'API_SERVER_KEY=uji\n', { mode: 0o600 });
  const calls = [];
  const server = net.createServer((sock) => {
    let buf = '';
    sock.on('data', (d) => {
      buf += d;
      if (!buf.includes('\n')) return;
      const req = JSON.parse(buf.split('\n')[0]);
      calls.push(req);
      sock.end(JSON.stringify({ ok: true, protocol: 1, id: req.id, result: answer(req) }) + '\n');
    });
  });
  await new Promise((r) => server.listen(path.join(dir, 'gateway.sock'), r));
  return { dir, calls, close: () => new Promise((r) => server.close(r)) };
}

// --- unit ---------------------------------------------------------------------

test('profile names are valid Hermes names and stay unique', () => {
  for (const n of ['Marketie', 'Marketie Pro!', '123 Data', 'Ñandú café', '   ']) {
    const p = profileName(n);
    assert.match(p, /^[a-z][a-z0-9-]{2,40}$/, n);
  }
  assert.notStrictEqual(profileName('Sama'), profileName('Sama'));
});

test('the SOUL names the agent and keeps the fixed rules', () => {
  const s = soulFor(MARK);
  assert.match(s, /^# Marketie\n/);
  assert.match(s, /Namamu Marketie, Social Media Specialist/);
  assert.match(s, /maksimal 3 hashtag/);
  assert.match(s, /tidak punya terminal\. Pakai hanya tool yang benar-benar tersedia/);
  assert.match(s, /memakai AI dari WIT\.ID\. Jangan menyebut nama model atau penyedia lain/, 'owner decision: AI from WIT.ID');
});

test('old SOULs get the current fixed rules; name and persona stay', () => {
  const { withCurrentRules } = require('../lib/console-agents');
  const old = '# Primmie\n\nNamamu Primmie, Dev Ops.\n\nGeek dan sangat teknis\n\nAturan tetap:\n- tidak punya terminal atau internet\n';
  const next = withCurrentRules(old);
  assert.ok(next.startsWith('# Primmie\n\nNamamu Primmie, Dev Ops.\n\nGeek dan sangat teknis\n\nAturan tetap:\n'));
  assert.match(next, /AI dari WIT\.ID/);
  assert.ok(!/terminal atau internet/.test(next));
  assert.strictEqual(withCurrentRules(next), null, 'already current');
  assert.strictEqual(withCurrentRules('# Tanpa aturan\n'), null);
});

test('a profile is built from the template, served, and moved aside on delete', async () => {
  const h = await fakeHermes();
  try {
    const hp = createHermesProfiles({ dataDir: h.dir, template: 'reddie' });
    await hp.create('marketie-ab12', { soul: '# M\n', description: 'Uji' });
    const dir = path.join(h.dir, 'profiles', 'marketie-ab12');
    // The template's config, plus the skills block (EPIC-060: Hermes scans skills the agent writes).
    const made = fs.readFileSync(path.join(dir, 'config.yaml'), 'utf8');
    assert.ok(made.startsWith(fs.readFileSync(path.join(h.dir, 'profiles', 'reddie', 'config.yaml'), 'utf8')));
    assert.match(made, /skills:\n  guard_agent_created: true\n/);
    assert.strictEqual(fs.statSync(path.join(dir, '.env')).mode & 0o777, 0o600);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'SOUL.md'), 'utf8'), '# M\n');
    assert.deepStrictEqual(h.calls.map((c) => [c.verb, c.params.name]), [['serve-profile', 'marketie-ab12']]);
    assert.ok(!fs.readdirSync(path.join(h.dir, 'profiles')).some((n) => n.startsWith('.creating-')), 'no half-built folder left');
    await assert.rejects(hp.create('marketie-ab12', { soul: 'x' }), /sudah ada/);
    await assert.rejects(hp.create('../etc', { soul: 'x' }), /tidak valid/);

    hp.writeSoul('marketie-ab12', '# Baru\n');
    assert.strictEqual(fs.readFileSync(path.join(dir, 'SOUL.md'), 'utf8'), '# Baru\n');

    const r = await hp.remove('marketie-ab12');
    assert.ok(!fs.existsSync(dir));
    assert.ok(fs.existsSync(path.join(r.moved, 'SOUL.md')), 'the profile is kept in .deleted');
    assert.strictEqual(h.calls[1].verb, 'unserve-profile');
  } finally { await h.close(); }
});

test('a refusal from Hermes surfaces as an error', async () => {
  const h = await fakeHermes(() => ({ error: 'profile config error' }));
  try {
    const hp = createHermesProfiles({ dataDir: h.dir, template: 'reddie' });
    await assert.rejects(hp.create('gagal-ab12', { soul: 'x' }), /belum melayani profil baru: profile config error/);
  } finally { await h.close(); }
  const gone = createHermesProfiles({ dataDir: tempDir(), template: 'reddie', socketTimeoutMs: 1000 });
  await assert.rejects(gone.control('serve-profile', { name: 'x' }), /tidak bisa dihubungi/);
});

// --- end to end ---------------------------------------------------------------

let gw, hermes, srv, admin, member;
test.before(async () => {
  gw = await startFakeGateway();
  hermes = await fakeHermes();
  srv = await startServer([ADMIN, MEMBER], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'dave,reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_DATA: hermes.dir });
  admin = (await srv.login('ilham', ADMIN.password)).cookie;
  member = (await srv.login('irfan', MEMBER.password)).cookie;
});
test.after(async () => { await srv.stop(); await gw.close(); await hermes.close(); });

const lastCall = () => gw.calls[gw.calls.length - 1];

test('everyone sees the list; only an admin changes it', async () => {
  assert.deepStrictEqual((await srv.json(member, 'GET', '/api/console-agents')).body, { agents: [], baseAnswers: 0 });
  assert.strictEqual((await srv.json(member, 'POST', '/api/console-agents', MARK)).status, 403);
  const made = await srv.json(admin, 'POST', '/api/console-agents', MARK);
  assert.strictEqual(made.status, 201);
  assert.match(made.body.agent.id, /^p_[0-9a-f]{8}$/);
  assert.match(made.body.agent.profile, /^marketie-[0-9a-f]{4}$/);
  assert.ok(fs.existsSync(path.join(hermes.dir, 'profiles', made.body.agent.profile, 'SOUL.md')));
  assert.strictEqual((await srv.json(member, 'PATCH', `/api/console-agents/${made.body.agent.id}`, { enabled: false })).status, 403);
  assert.strictEqual((await srv.json(member, 'DELETE', `/api/console-agents/${made.body.agent.id}`)).status, 403);
  assert.strictEqual((await srv.json(admin, 'DELETE', `/api/console-agents/${made.body.agent.id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(hermes.dir, 'profiles', made.body.agent.profile)));
});

test('fields are checked before anything reaches Hermes', async () => {
  const before = hermes.calls.length;
  const bad = async (body, re) => {
    const r = await srv.json(admin, 'POST', '/api/console-agents', body);
    assert.strictEqual(r.status, 400, JSON.stringify(body));
    assert.match(r.body.error, re);
  };
  await bad({ ...MARK, name: '  ' }, /Nama agent wajib/);
  await bad({ ...MARK, name: 'x'.repeat(41) }, /maksimal 40/);
  await bad({ ...MARK, color: 'red' }, /warna/);
  await bad({ ...MARK, enabled: 'ya' }, /status/);
  await bad({ ...MARK, persona: 'x'.repeat(2001) }, /maksimal 2000/);
  assert.strictEqual(hermes.calls.length, before);
  assert.strictEqual((await srv.json(admin, 'PATCH', '/api/console-agents/p_00000000', { name: 'X' })).status, 404);
});

test("a console agent's conversation goes to its own Hermes profile", async () => {
  const a = (await srv.json(admin, 'POST', '/api/console-agents', MARK)).body.agent;
  const pc = (await srv.json(member, 'POST', '/api/conversations', { agentId: 'reddie', personaId: a.id })).body.conversation;
  assert.strictEqual(pc.personaId, a.id);
  const bc = (await srv.json(member, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;

  assert.strictEqual((await srv.json(member, 'POST', `/api/conversations/${pc.id}/messages`, { text: 'halo' })).status, 200);
  assert.strictEqual(lastCall().path, `/p/${a.profile}/v1/chat/completions`);
  assert.deepStrictEqual(lastCall().body.messages.map((m) => m.role), ['user'], 'the persona lives in the SOUL, not in the request');
  await srv.json(member, 'POST', `/api/conversations/${bc.id}/messages`, { text: 'halo' });
  assert.strictEqual(lastCall().path, '/p/reddie/v1/chat/completions');

  const ids = async (q) => (await srv.json(member, 'GET', '/api/conversations?agent=reddie' + q)).body.conversations.map((c) => c.id);
  assert.deepStrictEqual(await ids('&persona=' + a.id), [pc.id]);
  assert.deepStrictEqual(await ids('&persona=none'), [bc.id]);

  // Editing the instructions rewrites the SOUL.
  await srv.json(admin, 'PATCH', `/api/console-agents/${a.id}`, { persona: 'Selalu pakai emoji kopi.' });
  assert.match(fs.readFileSync(path.join(hermes.dir, 'profiles', a.profile, 'SOUL.md'), 'utf8'), /Selalu pakai emoji kopi/);

  const listed = (await srv.json(member, 'GET', '/api/console-agents?base=reddie')).body;
  assert.strictEqual(listed.agents.find((x) => x.id === a.id).answers, 1);
  assert.strictEqual(listed.baseAnswers, 1);
});

test('a resting or deleted agent takes no new messages, and nothing is stored', async () => {
  const a = (await srv.json(admin, 'POST', '/api/console-agents', { ...MARK, name: 'Fintie' })).body.agent;
  const c = (await srv.json(member, 'POST', '/api/conversations', { agentId: 'reddie', personaId: a.id })).body.conversation;
  await srv.json(admin, 'PATCH', `/api/console-agents/${a.id}`, { enabled: false });
  const calls = gw.calls.length;
  const r = await srv.json(member, 'POST', `/api/conversations/${c.id}/messages`, { text: 'halo' });
  assert.strictEqual(r.status, 409);
  assert.match(r.body.error, /Fintie sedang istirahat/);
  assert.strictEqual((await srv.json(member, 'POST', '/api/conversations', { agentId: 'reddie', personaId: a.id })).status, 409);
  assert.strictEqual(gw.calls.length, calls, 'Hermes was not called');
  assert.deepStrictEqual((await srv.json(member, 'GET', `/api/conversations/${c.id}/messages`)).body.messages, []);

  await srv.json(admin, 'DELETE', `/api/console-agents/${a.id}`);
  const gone = await srv.json(member, 'POST', `/api/conversations/${c.id}/messages`, { text: 'halo' });
  assert.strictEqual(gone.status, 409);
  assert.match(gone.body.error, /sudah dihapus/);
  assert.strictEqual((await srv.json(member, 'GET', `/api/conversations/${c.id}`)).status, 200, 'the conversation stays readable');
});

test('without Hermes data the list works but adding is refused', async () => {
  const off = await startServer([ADMIN], { CHAT_AGENTS: 'dave,reddie' });
  try {
    const { cookie } = await off.login('ilham', ADMIN.password);
    assert.strictEqual((await off.json(cookie, 'GET', '/api/console-agents')).status, 200);
    const r = await off.json(cookie, 'POST', '/api/console-agents', MARK);
    assert.strictEqual(r.status, 503);
  } finally { await off.stop(); }
});
