// EPIC-022 Google account: setup from the web, sealed tokens, who may ask,
// reads, and writes only after the asker confirms in the same chat.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { openDb } = require('../lib/db');
const { createIntegrations } = require('../lib/integrations');
const { createGoogle, bodyText } = require('../lib/google');
const { tempDir, startServer } = require('./helpers');

const PUBLIC = 'https://agents.example.test';
const REDIRECT = PUBLIC + '/api/google/callback';
const CLIENT = { web: { client_id: '1234567890-abcdef.apps.googleusercontent.com', client_secret: 'GOCSPX-test-secret-value', redirect_uris: [REDIRECT] } };
const PHONE = '6281234567890';
const GROUP = '120363000000000009@g.us';

// A stand-in for Google's OAuth and REST endpoints.
function fakeGoogle() {
  const calls = [];
  const st = { refresh: 'ok', events: [] };
  const srv = http.createServer((req, res) => {
    let body = [];
    req.on('data', (c) => body.push(c));
    req.on('end', () => {
      body = Buffer.concat(body);
      const url = new URL(req.url, 'http://x');
      calls.push({ method: req.method, path: url.pathname, query: url.searchParams, body: body.toString('utf8'), headers: req.headers });
      const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const form = new URLSearchParams(body.toString('utf8'));
      if (url.pathname === '/token') {
        if (form.get('grant_type') === 'authorization_code') return json(200, { access_token: 'at-1', refresh_token: 'rt-secret-123', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/drive' });
        if (st.refresh === 'revoked') return json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
        return json(200, { access_token: 'at-2', expires_in: 3600 });
      }
      if (url.pathname === '/revoke') return json(200, {});
      if (url.pathname === '/userinfo') return json(200, { email: 'kantor@hg.test', name: 'Kantor HG' });
      if (url.pathname === '/gmail/v1/users/me/messages' && req.method === 'GET') return json(200, { messages: [{ id: 'msg00001', threadId: 't1' }] });
      if (url.pathname === '/gmail/v1/users/me/messages/msg00001') {
        if (url.searchParams.get('format') === 'full') {
          return json(200, { id: 'msg00001', threadId: 't1', payload: { headers: [{ name: 'From', value: 'Klien <k@x.test>' }, { name: 'Subject', value: 'Penawaran' }], mimeType: 'multipart/mixed', parts: [{ mimeType: 'text/plain', body: { data: Buffer.from('Halo tim,\nmohon dicek.').toString('base64url') } }, { filename: 'harga.pdf', mimeType: 'application/pdf', body: {} }] } });
        }
        return json(200, { id: 'msg00001', snippet: 'mohon dicek', labelIds: ['UNREAD'], payload: { headers: [{ name: 'From', value: 'Klien <k@x.test>' }, { name: 'To', value: 'kantor@hg.test' }, { name: 'Subject', value: 'Penawaran' }, { name: 'Date', value: 'Thu, 29 Oct 2026' }] } });
      }
      if (url.pathname === '/gmail/v1/users/me/messages/send') return json(200, { id: 'sent0001' });
      if (url.pathname === '/calendar/v3/calendars/primary/events' && req.method === 'POST') { st.events.push(JSON.parse(body)); return json(200, { id: 'ev000001', htmlLink: 'https://cal/ev', summary: 'x' }); }
      if (url.pathname === '/calendar/v3/calendars/primary/events') return json(200, { items: [{ id: 'ev000001', summary: 'Rapat', start: { dateTime: '2026-10-30T10:00:00+07:00' }, end: { dateTime: '2026-10-30T11:00:00+07:00' } }] });
      if (url.pathname === '/calendar/v3/calendars/primary/events/ev000001') return json(200, { id: 'ev000001', summary: 'Rapat', start: { dateTime: '2026-10-30T10:00:00+07:00' }, attendees: [{ email: 'a@x.test' }] });
      if (url.pathname === '/drive/v3/files/doc000001/export') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('Isi dokumen SOP'); }
      if (url.pathname === '/drive/v3/files/doc000001') return json(200, { id: 'doc000001', name: 'SOP Gudang', mimeType: 'application/vnd.google-apps.document', webViewLink: 'https://drive/doc' });
      if (url.pathname === '/upload/drive/v3/files') return json(200, { id: 'up000001', name: 'rekap.csv', webViewLink: 'https://drive/up' });
      json(404, { error: { message: 'not found ' + url.pathname } });
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${srv.address().port}`;
    resolve({ calls, st, close: () => srv.close(), endpoints: { auth: base + '/auth', token: base + '/token', revoke: base + '/revoke', userinfo: base + '/userinfo', api: base } });
  }));
}

async function setup() {
  const fg = await fakeGoogle();
  const dir = tempDir();
  const db = openDb(path.join(dir, 'g.db'));
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (1, 'herry', 'Herry', 'x', 'admin', 0, 0)").run();
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (2, 'irfan', 'Irfan', 'x', 'member', 0, 0)").run();
  db.prepare('INSERT INTO user_profiles (user_id, wa_number) VALUES (2, ?)').run(PHONE);
  db.prepare("INSERT INTO conversations (id, user_id, agent_id, created_at, updated_at) VALUES ('conv-irfan-1', 2, 'dave', 0, 0)").run();
  db.prepare("INSERT INTO agent_routines (id, agent_id, title, instruction, run_time, created_at, updated_at) VALUES (7, 'jaden', 't', 'i', '07:00', 0, 0)").run();
  const events = [];
  const onEvent = (e, u, d) => events.push([e, u, d]);
  const clock = { t: Date.parse('2026-10-29T10:00:00+07:00') };
  const integrations = createIntegrations({ db, events: null, onEvent, sessionDir: dir, now: () => clock.t });
  const keyFile = path.join(dir, 'google.key');
  const google = createGoogle({ db, integrations, keyFile, onEvent, publicUrl: PUBLIC, endpoints: fg.endpoints, now: () => clock.t });
  const admin = { id: 1, username: 'herry', role: 'admin' };
  const { key } = integrations.createKey(admin, { name: 'agents', scopes: ['google:read', 'google:write'] });
  const req = { headers: { authorization: 'Bearer ' + key } };
  const web = { platform: 'api_server', chatId: 'hgchat-conv-irfan-1' };
  async function connect() {
    google.setClient(admin, { json: JSON.stringify(CLIENT) });
    const state = new URL(google.connectUrl(admin)).searchParams.get('state');
    return google.callback(admin, new URL(`${REDIRECT}?code=c0de&state=${state}`));
  }
  return { fg, db, google, integrations, admin, req, web, clock, events, keyFile, connect };
}
const rejects = (p, status, code) => assert.rejects(p, (e) => e.status === status && (!code || e.code === code), `${status} ${code || ''}`);

test('setup: only a Web-application client with our redirect URI; secrets are sealed', async () => {
  const s = await setup();
  try {
    const bad = (j, re) => assert.throws(() => s.google.setClient(s.admin, { json: j }), (e) => e.status === 400 && re.test(e.message));
    bad('bukan json', /JSON/);
    bad(JSON.stringify({ installed: CLIENT.web }), /Web application/);
    bad(JSON.stringify({ web: { ...CLIENT.web, redirect_uris: ['https://lain.test/cb'] } }), /api\/google\/callback/);
    assert.throws(() => s.google.setClient(s.admin, { clientId: CLIENT.web.client_id, clientSecret: '' }), (e) => e.status === 400 && /Client ID dan Client secret/.test(e.message));
    assert.throws(() => s.google.setClient(s.admin, { clientId: 'bukan-id', clientSecret: 'GOCSPX-abcdefghij' }), (e) => e.status === 400 && /Client ID tidak dikenali/.test(e.message));
    assert.throws(() => s.google.setClient(s.admin, { clientId: CLIENT.web.client_id, clientSecret: 'ada spasi di sini' }), (e) => e.status === 400 && /secret tidak dikenali/.test(e.message));
    const typed = s.google.setClient(s.admin, { clientId: ' ' + CLIENT.web.client_id + ' ', clientSecret: CLIENT.web.client_secret });
    assert.strictEqual(typed.configured, true, 'typed in by the admin, without a JSON file');
    const st = s.google.setClient(s.admin, { json: JSON.stringify(CLIENT) });
    assert.deepStrictEqual([st.configured, st.redirectUri, st.account], [true, REDIRECT, null]);
    const row = s.db.prepare('SELECT client_secret FROM google_account').get();
    assert.match(row.client_secret, /^v1:/);
    assert.doesNotMatch(row.client_secret, /GOCSPX/);
    assert.strictEqual(fs.statSync(s.keyFile).mode & 0o777, 0o600);
  } finally { s.fg.close(); }
});

test('connect: state + PKCE, refresh token sealed, wrong state refused', async () => {
  const s = await setup();
  try {
    s.google.setClient(s.admin, { json: CLIENT });
    const u = new URL(s.google.connectUrl(s.admin));
    assert.strictEqual(u.searchParams.get('access_type'), 'offline');
    assert.strictEqual(u.searchParams.get('code_challenge_method'), 'S256');
    assert.match(u.searchParams.get('scope'), /gmail\.modify .*calendar .*drive/);
    await rejects(s.google.callback(s.admin, new URL(`${REDIRECT}?code=x&state=nope`)), 400);
    await rejects(s.google.callback({ id: 2 }, new URL(`${REDIRECT}?code=x&state=${u.searchParams.get('state')}`)), 400);
    const st = await s.connect();
    assert.deepStrictEqual([st.account.status, st.account.email, st.account.connectedBy, st.account.missingScopes], ['connected', 'kantor@hg.test', 'Herry', []]);
    const tokenCall = s.fg.calls.filter((c) => c.path === '/token').at(-1);
    assert.match(tokenCall.body, /code_verifier=/);
    const row = s.db.prepare('SELECT refresh_token FROM google_account').get();
    assert.doesNotMatch(row.refresh_token, /rt-secret/);
    assert.ok(s.events.some(([e]) => e === 'google_connected'));
  } finally { s.fg.close(); }
});

test('who may ask: verified WhatsApp member who just wrote, a web chat owner, a routine (read only)', async () => {
  const s = await setup();
  try {
    await s.connect();
    const ask = (requester) => s.google.read(s.req, 'calendar-list', { requester });
    await rejects(ask({ platform: 'whatsapp', chatId: GROUP, waId: '6289999999999@s.whatsapp.net' }), 403, 'requester_not_verified');
    await rejects(ask({ platform: 'whatsapp', chatId: GROUP, waId: PHONE + '@s.whatsapp.net' }), 403, 'requester_not_in_chat');
    s.db.prepare('INSERT INTO wa_messages (chat_id, ts, sender_id, sender_number, sender_name, body) VALUES (?, ?, ?, ?, ?, ?)').run(GROUP, s.clock.t - 60000, PHONE + '@s.whatsapp.net', PHONE, 'Irfan', 'cek kalender');
    assert.strictEqual((await ask({ platform: 'whatsapp', chatId: GROUP, waId: PHONE + '@s.whatsapp.net' })).events.length, 1);
    assert.strictEqual((await ask(s.web)).events[0].title, 'Rapat');
    assert.ok(await ask({ platform: 'api_server', chatId: 'hgchat-routine-7-123' }));
    await rejects(ask({ platform: 'api_server', chatId: 'hgchat-routine-99-1' }), 403, 'requester_unknown');
    await rejects(ask({ platform: 'api_server', chatId: 'hgchat-nope' }), 403, 'requester_unknown');
    await rejects(ask({ platform: 'telegram', chatId: '1' }), 403, 'requester_unknown');
    const { key } = s.integrations.createKey(s.admin, { name: 'events only', scopes: ['events:read'] });
    await rejects(s.google.read({ headers: { authorization: 'Bearer ' + key } }, 'calendar-list', { requester: s.web }), 403, 'missing_scope');
    await rejects(s.google.propose(s.req, { requester: { platform: 'api_server', chatId: 'hgchat-routine-7-1' }, action: 'email_send', params: {} }), 403, 'read_only');
  } finally { s.fg.close(); }
});

test('reads: Gmail search and message body, Drive document as text', async () => {
  const s = await setup();
  try {
    await s.connect();
    const r = await s.google.read(s.req, 'gmail-search', { requester: s.web, q: 'is:unread' });
    assert.deepStrictEqual(r.messages[0], { id: 'msg00001', threadId: 't1', from: 'Klien <k@x.test>', to: 'kantor@hg.test', subject: 'Penawaran', date: 'Thu, 29 Oct 2026', snippet: 'mohon dicek', unread: true });
    const listCall = s.fg.calls.find((c) => c.path === '/gmail/v1/users/me/messages/msg00001');
    assert.deepStrictEqual(listCall.query.getAll('metadataHeaders'), ['From', 'To', 'Subject', 'Date']);
    const m = await s.google.read(s.req, 'gmail-read', { requester: s.web, id: 'msg00001' });
    assert.deepStrictEqual([m.message.body, m.message.attachments], ['Halo tim,\nmohon dicek.', ['harga.pdf']]);
    await rejects(s.google.read(s.req, 'gmail-read', { requester: s.web, id: '../x' }), 400);
    const d = await s.google.read(s.req, 'drive-read', { requester: s.web, id: 'doc000001' });
    assert.deepStrictEqual([d.file.name, d.content], ['SOP Gudang', 'Isi dokumen SOP']);
    assert.strictEqual(bodyText({ mimeType: 'text/html', body: { data: Buffer.from('<p>A&amp;B</p><script>x</script>').toString('base64url') } }).text, 'A&B');
  } finally { s.fg.close(); }
});

test('writes: proposed, then confirmed only by the asker in the same chat, once, within 30 minutes', async () => {
  const s = await setup();
  try {
    await s.connect();
    await rejects(s.google.propose(s.req, { requester: s.web, action: 'email_send', params: { to: 'bukan-email', subject: 'x', body: 'y' } }), 400);
    await rejects(s.google.propose(s.req, { requester: s.web, action: 'hapus_semua', params: {} }), 400, 'unknown_action');
    const p = await s.google.propose(s.req, { requester: s.web, action: 'email_send', params: { to: 'klien@x.test', subject: 'Penawaran harga — revisi', body: 'Terlampir revisi.' } });
    assert.match(p.reply, /Kepada: klien@x\.test/);
    assert.ok(!s.fg.calls.some((c) => c.path.endsWith('/send')), 'nothing sent on propose');
    s.db.prepare("INSERT INTO conversations (id, user_id, agent_id, created_at, updated_at) VALUES ('conv-herry', 1, 'dave', 0, 0)").run();
    await rejects(s.google.confirm(s.req, p.actionId, { requester: { platform: 'api_server', chatId: 'hgchat-conv-herry' } }), 403, 'not_yours');
    const done = await s.google.confirm(s.req, p.actionId, { requester: s.web });
    assert.match(done.reply, /^✅ Email terkirim ke klien@x\.test/);
    const raw = Buffer.from(JSON.parse(s.fg.calls.find((c) => c.path.endsWith('/send')).body).raw, 'base64url').toString('utf8');
    assert.match(raw, /^To: klien@x\.test/m);
    assert.match(raw, /^Subject: =\?UTF-8\?B\?/m);
    await rejects(s.google.confirm(s.req, p.actionId, { requester: s.web }), 409, 'not_pending');
    assert.strictEqual(s.db.prepare('SELECT params FROM google_actions WHERE id = ?').get(p.actionId).params, '{}', 'content not kept after running');

    const ev = await s.google.propose(s.req, { requester: s.web, action: 'event_create', params: { title: 'Rapat vendor', start: '2026-10-30 10:00', end: '2026-10-30 11:00', attendees: 'a@x.test' } });
    assert.match(ev.summary, /Undangan dikirim ke: a@x\.test/);
    await rejects(s.google.propose(s.req, { requester: s.web, action: 'event_create', params: { title: 'x', start: '2026-10-30 11:00', end: '2026-10-30 10:00' } }), 400);
    s.clock.t += 31 * 60000;
    await rejects(s.google.confirm(s.req, ev.actionId, { requester: s.web }), 409, 'expired');

    const del = await s.google.propose(s.req, { requester: s.web, action: 'event_delete', params: { eventId: 'ev000001' } });
    assert.match(del.summary, /Batalkan acara "Rapat"/);
    assert.strictEqual((await s.google.cancel(s.req, del.actionId, { requester: s.web })).ok, true);
    const up = await s.google.propose(s.req, { requester: s.web, action: 'file_upload', params: { name: 'rekap.csv', mimeType: 'text/csv', contentBase64: Buffer.from('a,b\n1,2').toString('base64'), convert: true } });
    await s.google.confirm(s.req, up.actionId, { requester: s.web });
    const upCall = s.fg.calls.find((c) => c.path === '/upload/drive/v3/files');
    assert.match(upCall.body, /"mimeType":"application\/vnd\.google-apps\.spreadsheet"/);
    assert.deepStrictEqual(s.google.status().actions.map((a) => a.status), ['done', 'cancelled', 'expired', 'done']);
  } finally { s.fg.close(); }
});

test('a revoked grant marks the account expired; disconnect revokes and cancels pending writes', async () => {
  const s = await setup();
  try {
    await s.connect();
    const p = await s.google.propose(s.req, { requester: s.web, action: 'email_draft', params: { subject: 's', body: 'b' } });
    s.clock.t += 2 * 3600000;              // access token is stale; refresh is refused
    s.fg.st.refresh = 'revoked';
    await rejects(s.google.read(s.req, 'calendar-list', { requester: s.web }), 409, 'google_expired');
    assert.strictEqual(s.google.status().account.status, 'expired');
    assert.ok(s.events.some(([e]) => e === 'google_expired'));
    await s.google.disconnect(s.admin);
    assert.ok(s.fg.calls.some((c) => c.path === '/revoke'));
    assert.strictEqual(s.google.status().account, null);
    assert.strictEqual(s.db.prepare('SELECT status FROM google_actions WHERE id = ?').get(p.actionId).status, 'cancelled');
    await rejects(s.google.read(s.req, 'calendar-list', { requester: s.web }), 409, 'google_not_connected');
  } finally { s.fg.close(); }
});

test('Google API routes: members see status, admins set up, connect redirects to Google, v1 needs a key', async () => {
  const srv = await startServer([{ username: 'bos', password: 'bos-password-123', role: 'admin' }, { username: 'cahyo', password: 'cahyo-password-1' }], { CHAT_PUBLIC_URL: PUBLIC });
  try {
    const admin = (await srv.login('bos', 'bos-password-123')).cookie;
    const member = (await srv.login('cahyo', 'cahyo-password-1')).cookie;
    const st = await srv.json(member, 'GET', '/api/google');
    assert.deepStrictEqual([st.status, st.body.configured, st.body.redirectUri], [200, false, REDIRECT]);
    assert.strictEqual((await srv.json(member, 'PUT', '/api/google/client', { json: CLIENT })).status, 403);
    assert.strictEqual((await srv.json(admin, 'PUT', '/api/google/client', { json: CLIENT })).status, 200);
    const go = await srv.request('/api/google/connect', { headers: { cookie: admin } });
    assert.strictEqual(go.status, 302);
    assert.match(go.headers.get('location'), /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?client_id=1234567890/);
    const back = await srv.request('/api/google/callback?state=bad&code=x', { headers: { cookie: admin } });
    assert.strictEqual(back.status, 302);
    assert.match(back.headers.get('location'), /^\/\?google=.+#agent-config$/);
    assert.strictEqual((await srv.request('/api/v1/google/calendar-list', { method: 'POST' })).status, 401);
  } finally { await srv.stop(); }
});
