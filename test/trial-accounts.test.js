// EPIC-034: trial accounts from reddie.id — sign-up, their own workspace on a
// separate Hermes, limits, and Google sign-in.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { openDb } = require('../lib/db');
const { createGoogleSso } = require('../lib/google-sso');
const { createSettings } = require('../lib/settings');

const ADMIN = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };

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

let team, trialGw, hermes, media, srv, admin;
test.before(async () => {
  team = await startFakeGateway();
  trialGw = await startFakeGateway();
  hermes = await fakeHermes();
  media = tempDir();
  srv = await startServer([ADMIN], {
    CHAT_TRIAL_EXPIRY: 'on',   // the time limit is off by default; these tests cover it switched on
    CHAT_HERMES_URL: team.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: path.join(media, 'media'),
    CHAT_TRIAL_SIGNUP: 'on', CHAT_TRIAL_HERMES_URL: trialGw.url, CHAT_TRIAL_HERMES_DATA: hermes.dir,
    CHAT_TRIAL_MEDIA_DIR: path.join(media, 'media-trial'), CHAT_HERMES_DATA: hermes.dir,
    CHAT_TEAM_EMAIL_DOMAIN: 'reddie.id', CHAT_LOCAL: 'on'
  });
  admin = (await srv.login('ilham', ADMIN.password)).cookie;
});
test.after(async () => { await srv.stop(); await team.close(); await trialGw.close(); await hermes.close(); });

let ipN = 0;
async function signup(fields, origin = 'https://reddie.id') {
  const r = await srv.request('/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: origin, 'CF-Connecting-IP': '203.0.113.' + (++ipN) },
    body: new URLSearchParams(fields).toString()
  });
  const sc = r.headers.get('set-cookie');
  return { status: r.status, location: r.headers.get('location'), cookie: sc ? sc.split(';')[0] : null };
}
// EPIC-035: the form leads to the "create password" page; then the login.
const tokenFrom = (location) => new URL(location, 'http://x').searchParams.get('token');
const setPassword = (token, password) => fetch(srv.base + '/verify', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.250' },
  body: JSON.stringify({ token, password })
});
async function signUpAndLogIn(fields, password = 'rahasia-trial-123') {
  const s = await signup(fields);
  assert.strictEqual((await setPassword(tokenFrom(s.location), password)).status, 200);
  const login = await srv.login(fields.email, password);
  assert.strictEqual(login.res.status, 200);
  return { cookie: login.cookie };
}
const BUDI = { name: 'Budi Santoso', phone: '0812 3456 7890', email: 'Budi@Contoh.id' };
const SARI = { name: 'Sari', phone: '+62 811 000 111', email: 'sari@contoh.id' };

test('the reddie.id form makes a trial account: create a password, log in, then the console', async () => {
  const s = await signup(BUDI);
  assert.strictEqual(s.status, 303);
  assert.match(s.location, /^\/verify\?token=[\w-]{40,}$/);
  assert.strictEqual(s.cookie, null, 'no session before the login');
  const page0 = await srv.request(s.location);
  assert.match(await page0.text(), /const email = "budi@contoh\.id";/);
  assert.strictEqual((await srv.login('budi@contoh.id', 'budi-rahasia-123')).res.status, 401, 'no password yet');
  const set = await setPassword(tokenFrom(s.location), 'budi-rahasia-123');
  assert.strictEqual(set.status, 200);
  assert.strictEqual(set.headers.get('set-cookie'), null);
  const login = await srv.login('Budi@Contoh.id', 'budi-rahasia-123');
  assert.strictEqual(login.res.status, 200);
  const page = await srv.request('/console', { headers: { cookie: login.cookie } });
  assert.strictEqual(page.status, 200);
  const boot = (await page.text()).match(/window\.__TRIAL=(\{.*?\})<\/script>/)[1];
  const t = JSON.parse(boot);
  assert.strictEqual(t.name, 'Budi Santoso');
  assert.strictEqual(t.role, 'trial');
  assert.deepStrictEqual([t.trial.daysLeft, t.trial.passwordSet, t.trial.dailyLimit, t.trial.maxAgents], [7, true, 50, 3]);
});

test('a taken email never logs anyone in; bad input and other sites start nothing', async () => {
  // A form account without a password yet gets a new link; once it has one, the login.
  const half = await signup({ ...SARI, email: 'setengah@contoh.id' });
  const half2 = await signup({ ...SARI, email: 'setengah@contoh.id' });
  assert.match(half2.location, /^\/verify\?token=/);
  assert.notStrictEqual(tokenFrom(half2.location), tokenFrom(half.location));
  assert.strictEqual((await setPassword(tokenFrom(half.location), 'x-rahasia-1234')).status, 410, 'the old link is replaced');
  const again = await signup({ ...BUDI, name: 'Orang Lain' });
  assert.strictEqual(again.status, 303);
  assert.strictEqual(again.location, '/login?akun=ada&email=budi%40contoh.id');
  assert.strictEqual(again.cookie, null);
  for (const [f, o] of [[{ ...SARI, email: 'bukan-email' }, 'https://reddie.id'], [{ ...SARI, phone: '12' }, 'https://reddie.id'], [SARI, 'https://evil.example']]) {
    const r = await signup(f, o);
    assert.strictEqual(r.cookie, null, JSON.stringify(f) + o);
    assert.match(r.location, /^https:\/\/reddie\.id/);
  }
});

test('a trial account reaches only the console and its own API', async () => {
  const { cookie } = await signUpAndLogIn({ ...SARI, email: 'sari1@contoh.id' });
  const home = await srv.request('/', { headers: { cookie } });
  assert.strictEqual(home.status, 303);
  assert.strictEqual(home.headers.get('location'), '/console');
  for (const p of ['/api/agents', '/api/rooms', '/api/tasks', '/api/settings/users', '/api/agent-config', '/api/stream', '/api/reports', '/api/wa/groups']) {
    assert.strictEqual((await srv.request(p, { headers: { cookie } })).status, 404, p);
  }
  assert.strictEqual((await srv.json(cookie, 'GET', '/api/me')).body.role, 'trial');
  assert.strictEqual((await srv.json(cookie, 'GET', '/api/trial/status')).body.trial.email, 'sari1@contoh.id');
  // EPIC-052: the agent form's preset avatars load for a trial account too.
  const preset = await srv.request('/assets/avatars/cartoon-1.webp?v=1', { headers: { cookie } });
  assert.strictEqual(preset.status, 200);
  assert.strictEqual(preset.headers.get('content-type'), 'image/webp');
  assert.strictEqual((await srv.request('/assets/avatars/../hg-logo.png', { headers: { cookie } })).status, 303, 'only the avatar files');
  // EPIC-056: the ERP setup wizard opens for a trial account too.
  assert.strictEqual((await srv.request('/erp-wizard', { headers: { cookie } })).status, 200);
});

test('a new trial account is an admin of its own workspace only, never of the team', async () => {
  const { cookie } = await signUpAndLogIn({ ...SARI, email: 'sari-admin@contoh.id' });
  for (const p of ['/api/settings/users', '/api/settings/status', '/api/automations']) {
    assert.strictEqual((await srv.request(p, { headers: { cookie } })).status, 404, 'still outside the trial API: ' + p);
  }
  const db = openDb(srv.dbPath);
  try {
    const row = db.prepare("SELECT u.role FROM users u JOIN trial_accounts t ON t.user_id = u.id WHERE t.email = 'sari-admin@contoh.id'").get();
    assert.strictEqual(row.role, 'admin');
    // Ilham is the team's only admin; the trial admins do not count.
    assert.throws(() => createSettings({ db }).setRole({ username: 'sistem' }, 'ilham', 'member'), /admin terakhir/);
  } finally { db.close(); }
});

test('the old wizard password route refuses once a password exists; the team cannot use it', async () => {
  const { cookie } = await signUpAndLogIn({ ...SARI, email: 'sari2@contoh.id' }, 'sari-rahasia-123');
  assert.strictEqual((await srv.json(cookie, 'GET', '/api/trial/status')).body.trial.passwordSet, true);
  assert.strictEqual((await srv.json(cookie, 'POST', '/api/trial/password', { password: 'sari-lain-1234' })).status, 409);
  assert.strictEqual((await srv.json(admin, 'POST', '/api/trial/password', { password: 'admin-tidak-boleh' })).status, 404, 'not a trial route for the team');
});

test("trial workspaces are apart: each sees its own agents and folders, chats go to the trial Hermes, the team sees none", async () => {
  const a = (await signUpAndLogIn({ ...SARI, email: 'a@contoh.id' })).cookie;
  const b = (await signUpAndLogIn({ ...SARI, email: 'b@contoh.id' })).cookie;
  assert.strictEqual((await srv.json(a, 'POST', '/api/conversations', { agentId: 'reddie' })).status, 400, 'no shared base agent');
  const ag = (await srv.json(a, 'POST', '/api/console-agents', { name: 'Kopita', color: '#0d9488' })).body.agent;
  assert.ok(ag && ag.profile, 'a trial account adds its own agent');
  assert.strictEqual((await srv.json(b, 'GET', '/api/console-agents')).body.agents.length, 0);
  assert.strictEqual((await srv.json(admin, 'GET', '/api/console-agents')).body.agents.length, 0, 'the team does not see trial agents');
  assert.strictEqual((await srv.json(b, 'POST', '/api/conversations', { agentId: 'reddie', personaId: ag.id })).status, 409, "not someone else's agent");
  assert.strictEqual((await srv.json(b, 'PATCH', `/api/console-agents/${ag.id}`, { name: 'X' })).status, 404);

  const c = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'reddie', personaId: ag.id })).body.conversation;
  const before = team.calls.length;
  assert.strictEqual((await srv.json(a, 'POST', `/api/conversations/${c.id}/messages`, { text: 'halo' })).status, 200);
  assert.strictEqual(team.calls.length, before, 'the team Hermes is never called for a trial account');
  assert.strictEqual(trialGw.calls[trialGw.calls.length - 1].path, `/p/${ag.profile}/v1/chat/completions`);

  // Folders and uploads stay in the trial area and with their owner.
  const fa = (await srv.json(a, 'GET', '/api/dataroom/folders')).body.folders;
  assert.deepStrictEqual(fa.map((f) => f.id), [ag.profile]);
  assert.deepStrictEqual((await srv.json(b, 'GET', '/api/dataroom/folders')).body.folders, []);
  const up = async (cookie, folder) => (await fetch(srv.base + '/upload', { method: 'POST', headers: { cookie, 'X-Upload-Name': 'x.txt', 'X-Upload-Agent': folder }, body: 'x' })).status;
  assert.strictEqual(await up(a, ag.profile), 200);
  assert.ok(fs.readdirSync(path.join(media, 'media-trial', ag.profile)).length, 'stored under the trial media folder');
  assert.strictEqual(await up(b, ag.profile), 400, "not into someone else's folder");
  assert.strictEqual(await up(a, 'reddie'), 400, 'not into a team folder');
  assert.ok(!(await srv.json(admin, 'GET', '/api/dataroom/folders')).body.folders.some((f) => f.id === ag.profile));
  // At most three agents.
  for (const n of ['Dua', 'Tiga']) assert.strictEqual((await srv.json(a, 'POST', '/api/console-agents', { name: n, color: '#2563eb' })).status, 201);
  const fourth = await srv.json(a, 'POST', '/api/console-agents', { name: 'Empat', color: '#2563eb' });
  assert.strictEqual(fourth.status, 400);
  assert.match(fourth.body.error, /maksimal 3 agent/);
});

test('the daily cap and the end of the trial stop sending, before anything is stored', async () => {
  const s = await signUpAndLogIn({ ...SARI, email: 'kuota@contoh.id' });
  const ag = (await srv.json(s.cookie, 'POST', '/api/console-agents', { name: 'Kuota', color: '#2563eb' })).body.agent;
  const c = (await srv.json(s.cookie, 'POST', '/api/conversations', { agentId: 'reddie', personaId: ag.id })).body.conversation;
  const db = openDb(srv.dbPath);
  const insert = db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', 'x', ?)");
  for (let i = 0; i < 50; i++) insert.run(c.id, Date.now());
  const capped = await srv.json(s.cookie, 'POST', `/api/conversations/${c.id}/messages`, { text: 'satu lagi' });
  assert.strictEqual(capped.status, 429);
  assert.match(capped.body.error, /50 pesan per hari/);
  db.prepare("DELETE FROM messages WHERE conversation_id = ?").run(c.id);
  db.prepare("UPDATE trial_accounts SET expires_at = ? WHERE email = 'kuota@contoh.id'").run(Date.now() - 1000);
  db.close();
  const ended = await srv.json(s.cookie, 'POST', `/api/conversations/${c.id}/messages`, { text: 'halo' });
  assert.strictEqual(ended.status, 403);
  assert.match(ended.body.error, /trial sudah berakhir/);
  assert.deepStrictEqual((await srv.json(s.cookie, 'GET', `/api/conversations/${c.id}/messages`)).body.messages, []);
});

test('Google sign-in stays off without a client, and checks what Google says', async () => {
  const en = await srv.request('/auth/google/enabled', { headers: { Origin: 'https://reddie.id' } });
  assert.deepStrictEqual((await en.json()).enabled, false);
  assert.strictEqual(en.headers.get('access-control-allow-origin'), 'https://reddie.id');
  const start = await srv.request('/auth/google/start');
  assert.strictEqual(start.status, 303);
  assert.match(start.headers.get('location'), /^https:\/\/reddie\.id/);

  const reply = (tokenInfo) => async (url) => ({
    ok: true,
    json: async () => (String(url).endsWith('/token') ? { id_token: 'x' } : tokenInfo)
  });
  const base = { clientId: 'cid', clientSecret: 'sec', redirectUri: 'https://a/cb' };
  const good = { aud: 'cid', iss: 'https://accounts.google.com', email: 'Budi@Gmail.com', email_verified: 'true', name: 'Budi' };
  assert.deepStrictEqual(await createGoogleSso({ ...base, fetchImpl: reply(good) }).exchange('code'), { email: 'budi@gmail.com', name: 'Budi' });
  await assert.rejects(createGoogleSso({ ...base, fetchImpl: reply({ ...good, aud: 'lain' }) }).exchange('c'), /aplikasi lain/);
  await assert.rejects(createGoogleSso({ ...base, fetchImpl: reply({ ...good, email_verified: 'false' }) }).exchange('c'), /belum terverifikasi/);
  await assert.rejects(createGoogleSso({ ...base, fetchImpl: reply({ ...good, iss: 'evil' }) }).exchange('c'), /penerbit/);
  assert.match(createGoogleSso(base).startUrl('st4te'), /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?.*scope=openid\+email\+profile.*state=st4te/);
});

test('a team account logs in as <username>@reddie.id; the form cannot take that email', async () => {
  const login = await srv.login('ilham@reddie.id', ADMIN.password);
  assert.strictEqual(login.res.status, 200);
  const s = await signup({ name: 'Penyusup', phone: '0812 9999 0000', email: 'ILHAM@reddie.id' });
  assert.strictEqual(s.location, '/login?akun=ada&email=ilham%40reddie.id');
  assert.strictEqual(s.cookie, null);
  // An address on the team domain with no team user is an ordinary trial email.
  const other = await signup({ name: 'Tamu', phone: '0812 9999 0001', email: 'tamu@reddie.id' });
  assert.match(other.location, /^\/verify\?token=/);
  assert.strictEqual((await srv.login('ilham@contoh.id', ADMIN.password)).res.status, 401);
});

test('the console replaces the old HG chat page for the team too', async () => {
  for (const p of ['/', '/index.html', '/hg-chat-ai-agent.html']) {
    const r = await srv.request(p, { headers: { cookie: admin } });
    assert.strictEqual(r.status, 303, p);
    assert.strictEqual(r.headers.get('location'), '/console', p);
  }
  assert.strictEqual((await srv.request('/console', { headers: { cookie: admin } })).status, 200);
});

test('EPIC-045: a trial account schedules its own agent; the run lands in the trial Hermes and in Chat', async () => {
  const s = await signUpAndLogIn({ ...SARI, email: 'jadwal@contoh.id' });
  const other = await signUpAndLogIn({ ...SARI, email: 'jadwal2@contoh.id' });
  const empty = (await srv.json(s.cookie, 'GET', '/api/schedules')).body;
  assert.deepStrictEqual([empty.available, empty.schedules, empty.agents, empty.max], [true, [], [], 3]);
  const ag = (await srv.json(s.cookie, 'POST', '/api/console-agents', { name: 'Jadwalita', color: '#2563eb' })).body.agent;
  assert.strictEqual((await srv.json(s.cookie, 'POST', '/api/schedules', { title: 'X', instruction: 'y', time: '08:00', days: '1', personaId: 'p_bukan' })).status, 400);
  const made = await srv.json(s.cookie, 'POST', '/api/schedules', { title: 'Ringkasan pagi', instruction: 'Tiga prioritas hari ini.', time: '07:30', days: '12345', personaId: ag.id });
  assert.strictEqual(made.status, 200);
  const sc = made.body.schedules[0];
  assert.deepStrictEqual([sc.agentName, sc.schedule, sc.enabled], ['Jadwalita', 'Senin–Jumat 07.30', true]);
  assert.strictEqual((await srv.json(other.cookie, 'GET', '/api/schedules')).body.schedules.length, 0, 'apart per account');
  assert.strictEqual((await srv.json(other.cookie, 'DELETE', `/api/schedules/${sc.id}`)).status, 404);
  assert.strictEqual((await srv.json(admin, 'GET', '/api/schedules')).status, 404, 'not a team route');

  const before = trialGw.calls.length;
  assert.strictEqual((await srv.json(s.cookie, 'POST', `/api/schedules/${sc.id}/run`)).status, 200);
  let v;
  for (let i = 0; i < 50; i++) {
    v = (await srv.json(s.cookie, 'GET', '/api/schedules')).body.schedules[0];
    if (v.last && !v.running) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.strictEqual(v.last.status, 'done');
  assert.strictEqual(trialGw.calls.length, before + 1);
  assert.strictEqual(trialGw.calls[trialGw.calls.length - 1].path, `/p/${ag.profile}/v1/chat/completions`);
  const convs = (await srv.json(s.cookie, 'GET', '/api/conversations')).body.conversations;
  assert.ok(convs.some((c) => c.id === v.conversationId && c.title === 'Jadwal: Ringkasan pagi'), 'shows in Chat');
  const summary = (await srv.json(s.cookie, 'GET', '/api/console/summary')).body;
  assert.deepStrictEqual(summary.routines, { enabled: 1, total: 1 }, 'Home counts it');
  assert.strictEqual((await srv.json(s.cookie, 'PATCH', `/api/schedules/${sc.id}`, { enabled: false })).body.schedules[0].enabled, false);
  assert.strictEqual((await srv.json(s.cookie, 'DELETE', `/api/schedules/${sc.id}`)).body.schedules.length, 0);
});

test('EPIC-046: a trial account connects one PC of its own; its agent gets the PC while the trial lasts', async () => {
  const { ensureHermesMcp } = require('../lib/local-bridge');
  const s = await signUpAndLogIn({ ...SARI, email: 'pc@contoh.id' });
  const v = (await srv.json(s.cookie, 'GET', '/api/local')).body;
  assert.deepStrictEqual([v.available, v.devices, v.maxDevices], [true, [], 1]);
  assert.strictEqual((await srv.json(admin, 'GET', '/api/local')).body.maxDevices, null, 'no limit for the team');
  const pair = async () => {
    const code = (await srv.json(s.cookie, 'POST', '/api/local/pair', {})).body.code;
    return fetch(srv.base + '/local/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Laptop Sari', os: 'mac', folders: ['/Users/sari/Documents'] }) });
  };
  assert.strictEqual((await pair()).status, 200);
  const more = await srv.json(s.cookie, 'POST', '/api/local/pair', {});
  assert.strictEqual(more.status, 403);
  assert.match(more.body.error, /hanya bisa menghubungkan 1 PC/);

  const ag = (await srv.json(s.cookie, 'POST', '/api/console-agents', { name: 'Pcita', color: '#2563eb' })).body.agent;
  const c = (await srv.json(s.cookie, 'POST', '/api/conversations', { agentId: 'reddie', personaId: ag.id })).body.conversation;
  await srv.json(s.cookie, 'POST', `/api/conversations/${c.id}/messages`, { text: 'cari file proposal di laptop saya' });
  const sent = JSON.stringify(trialGw.calls[trialGw.calls.length - 1].body);
  assert.match(sent, /PC lokal: Sari memberi agent ini akses ke PC: /, 'the trial agent is told about its owner PC');
  const conns = (await srv.json(s.cookie, 'GET', `/api/console-agents/capabilities/${ag.id}/connections`)).body.connections;
  assert.deepStrictEqual(conns.find((x) => x.id === 'local').ready, true);

  const db = openDb(srv.dbPath);
  try { db.prepare("UPDATE trial_accounts SET expires_at = 1 WHERE email = 'pc@contoh.id'").run(); } finally { db.close(); }
  assert.strictEqual((await srv.json(s.cookie, 'GET', '/api/local')).status, 403, 'closed once the trial ends');

  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'profiles', 'kopi'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'profiles', 'kopi', 'config.yaml'), 'x: 1\n');
  ensureHermesMcp({ dataDir: dir, url: 'http://app:4010/mcp/local', secret: 's'.repeat(43), servers: ['local'] });
  const cfg = fs.readFileSync(path.join(dir, 'profiles', 'kopi', 'config.yaml'), 'utf8');
  assert.match(cfg, /reddie_local:\n    url: "http:\/\/app:4010\/mcp\/local"/);
  assert.doesNotMatch(cfg, /reddie_google|reddie_apps/, 'trial Hermes gets the PC server only');
});

test('with the time limit off, a trial past its end date still works and keeps its daily cap', () => {
  const { createTrialAccounts } = require('../lib/trial-accounts');
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES ('t-x', 'X', 'x', 'admin', 1)").run();
  const user = db.prepare("SELECT * FROM users WHERE username = 't-x'").get();
  db.prepare("INSERT INTO trial_accounts (user_id, email, phone, source, created_at, expires_at) VALUES (?, 'x@contoh.id', '0812', 'form', 1, 1000)").run(user.id);
  const at = Date.UTC(2026, 11, 15);
  const on = createTrialAccounts({ db, now: () => at });
  const off = createTrialAccounts({ db, now: () => at, expiry: false });
  assert.strictEqual(on.status(user).expired, true);
  assert.throws(() => on.checkSend(user), (e) => e.status === 403 && e.code === 'trial_expired');
  assert.strictEqual(off.status(user).expired, false);
  assert.strictEqual(off.status(user).noExpiry, true);
  assert.strictEqual(off.status(user).expiresAt, 1000, 'the stored end date is kept');
  assert.doesNotThrow(() => off.checkSend(user));
  db.exec('PRAGMA foreign_keys = OFF');   // only the message count matters here, not a real agent
  const c = 'c-uji';
  db.prepare("INSERT INTO conversations (id, user_id, agent_id, title, created_at, updated_at) VALUES (?, ?, 'reddie', 't', ?, ?)").run(c, user.id, at, at);
  const ins = db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', 'x', ?)");
  for (let i = 0; i < 50; i++) ins.run(c, at);
  assert.throws(() => off.checkSend(user), (e) => e.status === 429 && e.code === 'trial_daily_limit');
});
