// EPIC-040: the "Akses internet" switch adds or removes the `web` toolset in
// an agent's Hermes profile config; only admins (team) may switch it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const caps = require('../lib/agent-capabilities');

const CONFIG = `model:
  default: deepseek-v4-flash
_config_version: 54
platform_toolsets:
  api_server:
    - file
    - memory
    - skills
known_plugin_toolsets:
  api_server:
    - a2a
`;

function hermesDir() {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'profiles', 'reddie'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'profiles', 'reddie', 'config.yaml'), CONFIG);
  return dir;
}

test('switching web on and off edits only the api_server toolset list', () => {
  const dir = hermesDir();
  const file = path.join(dir, 'profiles', 'reddie', 'config.yaml');
  assert.deepStrictEqual(caps.read(dir, 'reddie'), { web: false });
  assert.deepStrictEqual(caps.set(dir, 'reddie', 'web', true), { web: true });
  assert.match(fs.readFileSync(file, 'utf8'), /    - skills\n    - web\nknown_plugin_toolsets:\n  api_server:\n    - a2a\n/);
  assert.deepStrictEqual(caps.set(dir, 'reddie', 'web', true), { web: true }, 'idempotent');
  assert.deepStrictEqual(caps.set(dir, 'reddie', 'web', false), { web: false });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), CONFIG, 'back to the original text');
  assert.throws(() => caps.set(dir, '../etc', 'web', true), /tidak valid/);
  assert.throws(() => caps.set(dir, 'reddie', 'terminal', true), /tidak dikenal/);
});

test('the console API: admins switch it, members only see it', async () => {
  const dir = hermesDir();
  const gw = await startFakeGateway();
  const srv = await startServer([
    { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' },
    { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1', role: 'member' }
  ], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_DATA: dir });
  try {
    const a = (await srv.login('ilham', 'ilham-password-1')).cookie;
    const b = (await srv.login('irfan', 'irfan-password-1')).cookie;
    const v = await srv.json(a, 'GET', '/api/console-agents/capabilities');
    assert.deepStrictEqual(v.body, { available: true, agents: [{ id: 'main', name: 'Reddie', canEdit: true, web: false }] });
    const on = await srv.json(a, 'PUT', '/api/console-agents/capabilities/main', { web: true });
    assert.strictEqual(on.body.agents[0].web, true);
    assert.deepStrictEqual(caps.read(dir, 'reddie'), { web: true });
    assert.strictEqual((await srv.json(b, 'GET', '/api/console-agents/capabilities')).body.agents[0].canEdit, false);
    assert.strictEqual((await srv.json(b, 'PUT', '/api/console-agents/capabilities/main', { web: false })).status, 403);
    assert.strictEqual((await srv.json(a, 'PUT', '/api/console-agents/capabilities/main', { web: 'ya' })).status, 400);
    assert.strictEqual((await srv.json(a, 'PUT', '/api/console-agents/capabilities/p_tidakada', { web: true })).status, 404);
  } finally { await srv.stop(); await gw.close(); }
});

function withSkills(dir) {
  const root = path.join(dir, 'profiles', 'reddie', 'skills');
  const put = (cat, name, extra = '', scripts = false) => {
    fs.mkdirSync(path.join(root, cat, name), { recursive: true });
    fs.writeFileSync(path.join(root, cat, name, 'SKILL.md'), `---\nname: ${name}\ndescription: "${name} skill"\n${extra}---\n# ${name}\n`);
    if (scripts) fs.mkdirSync(path.join(root, cat, name, 'scripts'));
  };
  put('creative', 'humanizer');
  put('productivity', 'pdf', '', true);
  put('research', 'competitor-news-monitor');
  put('email', 'email-inbox-triage');
  put('custom', 'catatan-tim');
  put('custom', 'skrip-tim', '', true);
  put('autonomous-ai-agents', 'hermes-agent');
  return dir;
}

test('skills: ready ones switch; script, connection and essential ones do not', () => {
  const dir = withSkills(hermesDir());
  const file = path.join(dir, 'profiles', 'reddie', 'config.yaml');
  const by = (l) => Object.fromEntries(l.map((k) => [k.name, [k.status, k.enabled]]));
  assert.deepStrictEqual(by(caps.skills(dir, 'reddie')), {
    'hermes-agent': ['essential', true], 'catatan-tim': ['ready', true], 'skrip-tim': ['terminal', false],
    'humanizer': ['ready', true], 'email-inbox-triage': ['connection', false], 'pdf': ['terminal', false],
    'competitor-news-monitor': ['web', true]
  });
  const after = by(caps.setSkill(dir, 'reddie', 'humanizer', false));
  assert.deepStrictEqual(after.humanizer, ['ready', false]);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /# >>> reddie-skills[^\n]*\nskills:\n  guard_agent_created: true\n  disabled:\n    - email-inbox-triage\n    - humanizer\n    - pdf\n    - skrip-tim\n# <<< reddie-skills <<<\n$/);
  assert.match(text, /^platform_toolsets:\n  api_server:\n    - file/m, 'the rest of the config is untouched');
  assert.deepStrictEqual(by(caps.setSkill(dir, 'reddie', 'humanizer', true)).humanizer, ['ready', true]);
  assert.throws(() => caps.setSkill(dir, 'reddie', 'pdf', true), /butuh terminal/);
  assert.throws(() => caps.setSkill(dir, 'reddie', 'email-inbox-triage', true), /koneksi/);
  assert.throws(() => caps.setSkill(dir, 'reddie', 'hermes-agent', false), /selalu aktif/);
  assert.throws(() => caps.setSkill(dir, 'reddie', 'tidak-ada', true), /tidak ditemukan/);
});

test('skills API: admins switch, members read; terminal skills are off from the start', async () => {
  const dir = withSkills(hermesDir());
  const gw = await startFakeGateway();
  const srv = await startServer([
    { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' },
    { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1', role: 'member' }
  ], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_DATA: dir });
  try {
    assert.match(fs.readFileSync(path.join(dir, 'profiles', 'reddie', 'config.yaml'), 'utf8'), /    - pdf\n    - skrip-tim\n/, 'applied when the server starts');
    const a = (await srv.login('ilham', 'ilham-password-1')).cookie;
    const b = (await srv.login('irfan', 'irfan-password-1')).cookie;
    const g = await srv.json(b, 'GET', '/api/console-agents/capabilities/main/skills');
    assert.strictEqual(g.body.canEdit, false);
    assert.strictEqual(g.body.skills.length, 7);
    assert.strictEqual((await srv.json(b, 'PUT', '/api/console-agents/capabilities/main/skills', { name: 'humanizer', enabled: false })).status, 403);
    const off = await srv.json(a, 'PUT', '/api/console-agents/capabilities/main/skills', { name: 'humanizer', enabled: false });
    assert.strictEqual(off.body.skills.find((k) => k.name === 'humanizer').enabled, false);
    assert.strictEqual((await srv.json(a, 'PUT', '/api/console-agents/capabilities/main/skills', { name: 'pdf', enabled: true })).status, 400);
  } finally { await srv.stop(); await gw.close(); }
});

test('a profile made from the console gets the template skills, terminal ones off', () => {
  const dir = withSkills(hermesDir());
  fs.mkdirSync(path.join(dir, 'profiles', 'marketie', 'skills'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'profiles', 'marketie', 'config.yaml'), CONFIG);
  fs.writeFileSync(path.join(dir, 'profiles', 'reddie', 'skills', '.bundled_manifest'), 'humanizer:abc\n');
  assert.strictEqual(caps.seedSkills(dir, 'marketie', 'reddie'), true);
  assert.strictEqual(caps.seedSkills(dir, 'marketie', 'reddie'), false, 'only into an empty skills folder');
  assert.ok(fs.existsSync(path.join(dir, 'profiles', 'marketie', 'skills', '.bundled_manifest')));
  caps.setSkill(dir, 'marketie', null);
  const on = caps.skills(dir, 'marketie').filter((k) => k.enabled).map((k) => k.name).sort();
  assert.deepStrictEqual(on, ['catatan-tim', 'competitor-news-monitor', 'hermes-agent', 'humanizer']);
});

test('connections: one switch per agent; PC on and the rest off by default', async () => {
  const dir = hermesDir();
  const gw = await startFakeGateway();
  const srv = await startServer([
    { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' },
    { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1', role: 'member' }
  ], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_DATA: dir, CHAT_LOCAL: 'on' });
  try {
    const a = (await srv.login('ilham', 'ilham-password-1')).cookie;
    const b = (await srv.login('irfan', 'irfan-password-1')).cookie;
    const v = (await srv.json(a, 'GET', '/api/console-agents/capabilities/main/connections')).body;
    const by = (l) => Object.fromEntries(l.map((c) => [c.id, [c.ready, c.enabled]]));
    assert.deepStrictEqual(by(v.connections), { local: [true, true], google: [false, false], notion: [true, false], microsoft: [false, false], canva: [false, false], tasks: [false, false] });
    const g = await srv.json(a, 'PUT', '/api/console-agents/capabilities/main/connections', { conn: 'google', enabled: true });
    assert.deepStrictEqual(by(g.body.connections).google, [false, true], 'kept until Google is ready');
    assert.strictEqual((await srv.json(b, 'PUT', '/api/console-agents/capabilities/main/connections', { conn: 'local', enabled: false })).status, 403);
    assert.strictEqual((await srv.json(a, 'PUT', '/api/console-agents/capabilities/main/connections', { conn: 'telepati', enabled: true })).status, 400);
    assert.strictEqual((await srv.json(b, 'GET', '/api/console-agents/capabilities/main/connections')).body.canEdit, false);
  } finally { await srv.stop(); await gw.close(); }
});
