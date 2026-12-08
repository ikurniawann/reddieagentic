// EPIC-025: the trial console a visitor reaches from the landing page's lead form.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer } = require('./helpers');
const { createTrial, loadSecret, parseOrigins, cleanName, TTL_MS, FALLBACK_NAME } = require('../lib/trial');

const LANDING = 'https://reddie.id/#section-contact';
const PAGE = path.join(__dirname, '..', 'trial', 'console.html');
const ADMIN = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };

function make(now) {
  return createTrial({
    secret: Buffer.alloc(32, 7), origins: 'https://reddie.id, https://www.reddie.id/',
    landingUrl: LANDING, pageFile: PAGE, now
  });
}

// --- unit: names, tokens, origins, page ------------------------------------

test('cleanName strips markup and control characters and caps the length', () => {
  assert.strictEqual(cleanName('  Budi   Santoso \n'), 'Budi Santoso');
  assert.strictEqual(cleanName('<script>x</script>'), 'script x /script');
  assert.strictEqual(cleanName(null), '');
  assert.strictEqual(cleanName('a'.repeat(200)).length, 60);
});

test('parseOrigins trims entries and trailing slashes; empty means none', () => {
  assert.deepStrictEqual([...parseOrigins(' https://a.id/ ,https://b.id')], ['https://a.id', 'https://b.id']);
  assert.strictEqual(parseOrigins('').size, 0);
});

test('a signed token verifies and carries the name', () => {
  const t = make();
  assert.deepStrictEqual(t.verify(t.sign('Budi Santoso')), { name: 'Budi Santoso' });
  assert.deepStrictEqual(t.verify(t.sign('')), { name: FALLBACK_NAME });
});

test('a tampered, foreign, malformed or expired token is refused', () => {
  let clock = 1000;
  const t = make(() => clock);
  const token = t.sign('Budi');
  const [payload, mac] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ n: 'Admin', e: clock + TTL_MS })).toString('base64url');
  assert.strictEqual(t.verify(forged + '.' + mac), null, 'payload swapped under the old signature');
  assert.strictEqual(t.verify(payload + '.' + mac.slice(0, -2) + (mac.endsWith('AA') ? 'BB' : 'AA')), null, 'signature changed');
  const other = createTrial({ secret: Buffer.alloc(32, 9), origins: '', landingUrl: LANDING, pageFile: PAGE, now: () => clock });
  assert.strictEqual(t.verify(other.sign('Budi')), null, 'signed with another key');
  for (const bad of [null, undefined, '', 'abc', '.abc', 'a.b.c', 'x'.repeat(700)]) assert.strictEqual(t.verify(bad), null, String(bad).slice(0, 10));
  clock += TTL_MS + 1;
  assert.strictEqual(t.verify(token), null, 'expired');
});

test('only the configured origins may start a trial', () => {
  const t = make();
  assert.strictEqual(t.originAllowed({ origin: 'https://reddie.id' }), true);
  assert.strictEqual(t.originAllowed({ origin: 'https://www.reddie.id' }), true);
  assert.strictEqual(t.originAllowed({ origin: 'https://evil.example' }), false);
  assert.strictEqual(t.originAllowed({ origin: 'https://reddie.id.evil.example' }), false);
  assert.strictEqual(t.originAllowed({ referer: 'https://reddie.id/#section-contact' }), true, 'Referer when Origin is absent');
  assert.strictEqual(t.originAllowed({ origin: 'null', referer: 'https://evil.example/' }), false);
  assert.strictEqual(t.originAllowed({}), false, 'neither header');
  assert.strictEqual(t.originAllowed({ referer: 'not a url' }), false);
});

test('the page carries the visitor name and a name cannot break out of its script block', () => {
  const t = make();
  const html = t.page('Budi Santoso');
  assert.match(html, /<script>window\.__TRIAL=\{"name":"Budi Santoso"\}<\/script>\n<\/head>/);
  const hostile = t.page('</script><img src=x onerror=alert(1)>');
  const boot = hostile.match(/<script>window\.__TRIAL=(.*?)<\/script>\n<\/head>/)[1];
  assert.ok(!boot.includes('<'), 'no "<" inside the boot block');
  assert.strictEqual(JSON.parse(boot).name, '/script img src=x onerror=alert(1)');
});

test('the built page no longer shows the mock-up owner in the places a visitor sees', () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(!html.includes('Irfan Arsandi'));
  assert.ok(!html.includes('Halo Irfan'));
  assert.ok(html.includes('const TRIAL='));
});

test('loadSecret creates a private key file once and reuses it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-key-'));
  const file = path.join(dir, 'trial.key');
  const first = loadSecret(file);
  assert.strictEqual(first.length, 32);
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(loadSecret(file).equals(first));
  fs.rmSync(dir, { recursive: true, force: true });
});

// --- end to end: the real server ---------------------------------------------

let srv;
test.before(async () => { srv = await startServer([ADMIN]); });
test.after(async () => { await srv.stop(); });

function start(name, headers = {}, ip = '198.51.100.1') {
  return srv.request('/trial/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip, ...headers },
    body: new URLSearchParams({ name }).toString()
  });
}

test('without a trial cookie /trial sends the visitor back to the lead form', async () => {
  const r = await srv.request('/trial');
  assert.strictEqual(r.status, 303);
  assert.strictEqual(r.headers.get('location'), LANDING);
});

test('a form post from the landing page opens the demo with the visitor name', async () => {
  const r = await start('Budi Santoso', { Origin: 'https://reddie.id' });
  assert.strictEqual(r.status, 303);
  assert.strictEqual(r.headers.get('location'), '/trial');
  const setCookie = r.headers.get('set-cookie');
  assert.match(setCookie, /^reddie_trial=[^;]+; Path=\/trial; HttpOnly; SameSite=Lax; Max-Age=604800$/);
  const page = await srv.request('/trial', { headers: { cookie: setCookie.split(';')[0] } });
  assert.strictEqual(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.strictEqual(page.headers.get('cache-control'), 'private, no-store');
  assert.match(await page.text(), /window\.__TRIAL=\{"name":"Budi Santoso"\}/);
});

test('a post from another site, or with no name, starts nothing', async () => {
  for (const [name, headers] of [
    ['Budi', { Origin: 'https://evil.example' }],
    ['Budi', {}],
    ['', { Origin: 'https://reddie.id' }],
    ['   ', { Origin: 'https://reddie.id' }]
  ]) {
    const r = await start(name, headers, '198.51.100.2');
    assert.strictEqual(r.status, 303);
    assert.strictEqual(r.headers.get('location'), LANDING);
    assert.strictEqual(r.headers.get('set-cookie'), null);
  }
});

test('a forged cookie does not open the demo', async () => {
  const forged = Buffer.from(JSON.stringify({ n: 'X', e: Date.now() + 60000 })).toString('base64url') + '.AAAA';
  const r = await srv.request('/trial', { headers: { cookie: 'reddie_trial=' + forged } });
  assert.strictEqual(r.status, 303);
});

test('the trial cookie opens nothing else: the app still asks for a login', async () => {
  const r = await start('Budi', { Origin: 'https://reddie.id' }, '198.51.100.3');
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.strictEqual((await srv.request('/api/me', { headers: { cookie } })).status, 401);
  const home = await srv.request('/', { headers: { cookie } });
  assert.strictEqual(home.status, 302);
  assert.strictEqual(home.headers.get('location'), '/login');
});

test('a logged-in team member can preview the demo without the form', async () => {
  const { cookie } = await srv.login('ilham', ADMIN.password);
  const page = await srv.request('/trial', { headers: { cookie } });
  assert.strictEqual(page.status, 200);
  assert.match(await page.text(), /window\.__TRIAL=\{"name":"Ilham"\}/);
});

test('one address cannot start trials without limit', async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await start('Budi', { Origin: 'https://reddie.id' }, '198.51.100.9');
  assert.strictEqual(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) > 0);
});

// --- EPIC-027: the logged-in console ------------------------------------------

test('page() marks the console as live only when given a valid agent id', () => {
  const t = make();
  assert.match(t.page('Budi', { liveAgentId: 'reddie' }), /window\.__TRIAL=\{"name":"Budi","live":true,"agentId":"reddie"\}/);
  assert.ok(!t.page('Budi').includes('"live"'), 'the public page carries no live flag');
  for (const bad of ['', 'Reddie', 'a b', '../x', '"><script>', 'x'.repeat(41)]) {
    assert.throws(() => t.page('Budi', { liveAgentId: bad }), /invalid console agent id/, bad);
  }
});

test('the built page keeps the simulation unless the server says live', () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(html.includes("TRIAL.live=TRIAL.live===true&&typeof TRIAL.agentId==='string';"));
  assert.ok(html.includes("if(TRIAL.live&&curConv==='console'){liveSend(q);return}"));
  assert.ok(html.includes('if(!S.setupDone&&!TRIAL.live)setTimeout(openWizard,350);'));
});

test('the built page swaps the sample schedule for the live one only in live mode', () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(html.includes('PAGES.schedule=()=>TRIAL.live?liveSchedulePage():`'));
  assert.ok(html.includes('AFTER.schedule=()=>{if(TRIAL.live){liveScheduleAfter();return}'));
  assert.ok(html.includes("liveApi('GET','/api/agent-config')"));
});

test('the built page swaps the sample Data Room for the live one only in live mode', () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(html.includes('PAGES.data=()=>{if(TRIAL.live)return liveDataPage();'));
  assert.ok(html.includes('AFTER.data=()=>{if(TRIAL.live){liveDataAfter();return}'));
  assert.ok(html.includes("fetch('/upload'"));
});

test('the built page swaps Multi Agent and the chat list for the live ones only in live mode', () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(html.includes('PAGES.multi=()=>{if(TRIAL.live)return liveMultiPage();'));
  assert.ok(html.includes('function convListHtml(f){if(TRIAL.live)return liveConvList(f);'));
  // EPIC-065: the live side panel lists topics (conversations), with a way to start one.
  assert.ok(html.includes("${TRIAL.live?'Topik':'Percakapan'}"));
  assert.ok(html.includes('data-live-topic-new') && html.includes('data-live-topic="'));
  // EPIC-066: the Chat menu opens on a list of agents; other ways into the chat skip it.
  assert.ok(html.includes('function liveInboxHtml()') && html.includes("LIVE.inbox=g.dataset.go==='chat'&&!g.dataset.prompt&&!!g.closest('#nav,#bnav')&&livePhone()"));
  assert.ok(html.includes('clearTimeout(LIVE.t);LIVE.inbox=false;') && html.includes('id="topicBack"'));
  // On a phone the topic list folds into a header bar and the chat fills the screen above the bottom nav.
  assert.ok(html.includes('function liveTopicBar()') && html.includes('id="topicTog"') && html.includes('.main:has(.chat.lc){height:calc(100dvh / var(--z))'));
  assert.ok(html.includes("liveApi('GET','/api/console-agents?base='"));
});

test('/console is off while its agent is not in CHAT_AGENTS', async () => {
  const { cookie } = await srv.login('ilham', ADMIN.password);
  assert.strictEqual((await srv.request('/console', { headers: { cookie } })).status, 404);
});

test('/console needs a login, then serves the live page for the configured agent', async () => {
  const on = await startServer([ADMIN], { CHAT_AGENTS: 'dave,reddie' });
  try {
    const anon = await on.request('/console');
    assert.strictEqual(anon.status, 302);
    assert.strictEqual(anon.headers.get('location'), '/login');

    // A trial visitor is not a logged-in account.
    const started = await on.request('/trial/start', {
      method: 'POST', headers: { Origin: 'https://reddie.id', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'name=Budi'
    });
    const trialCookie = started.headers.get('set-cookie').split(';')[0];
    assert.strictEqual((await on.request('/console', { headers: { cookie: trialCookie } })).status, 302);

    const { cookie } = await on.login('ilham', ADMIN.password);
    const page = await on.request('/console', { headers: { cookie } });
    assert.strictEqual(page.status, 200);
    assert.strictEqual(page.headers.get('cache-control'), 'private, no-store');
    assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
    assert.match(await page.text(), /window\.__TRIAL=\{"name":"Ilham","live":true,"agentId":"reddie","maxUpload":10485760,"role":"admin"\}/);

    // The page's chat uses the ordinary conversation API with that agent.
    const made = await on.json(cookie, 'POST', '/api/conversations', { agentId: 'reddie' });
    assert.strictEqual(made.status, 201);
    const listed = await on.json(cookie, 'GET', '/api/conversations?agent=reddie');
    assert.strictEqual(listed.body.conversations[0].id, made.body.conversation.id);
    // The public page stays a simulation even for a logged-in preview.
    assert.ok(!(await (await on.request('/trial', { headers: { cookie } })).text()).includes('"live":true'));
  } finally { await on.stop(); }
});

test('with no origin configured both routes are off', async () => {
  const off = await startServer([ADMIN], { CHAT_TRIAL_ORIGINS: '' });
  try {
    for (const [p, opts] of [
      ['/trial', {}],
      ['/trial/start', { method: 'POST', headers: { Origin: 'https://reddie.id', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'name=Budi' }]
    ]) {
      const r = await off.request(p, opts);
      assert.strictEqual(r.status, 302, p);
      assert.strictEqual(r.headers.get('location'), '/login', p);
    }
  } finally { await off.stop(); }
});
