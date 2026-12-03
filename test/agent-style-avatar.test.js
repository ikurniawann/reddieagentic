// EPIC-050: an agent's communication style goes into its SOUL, and an agent
// can have an uploaded avatar (PNG/JPEG/WebP only, at most 256 KB).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const zlib = require('node:zlib');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { soulFor, STYLES, imageType } = require('../lib/console-agents');

const ADMIN = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };
const MEMBER = { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1' };

// The smallest valid PNG: 1x1, one red pixel.
function png() {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])));
    return Buffer.concat([len, Buffer.from(type), data, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0]))), chunk('IEND', Buffer.alloc(0))]);
}
const dataUrl = (type, buf) => `data:${type};base64,${buf.toString('base64')}`;

async function fakeHermes() {
  const dir = tempDir();
  const tpl = path.join(dir, 'profiles', 'reddie');
  fs.mkdirSync(tpl, { recursive: true });
  fs.writeFileSync(path.join(tpl, 'config.yaml'), 'platform_toolsets:\n  api_server:\n    - file\n    - memory\n');
  fs.writeFileSync(path.join(tpl, '.env'), 'API_SERVER_KEY=uji\n', { mode: 0o600 });
  const server = net.createServer((sock) => {
    let buf = '';
    sock.on('data', (d) => {
      buf += d;
      if (!buf.includes('\n')) return;
      const req = JSON.parse(buf.split('\n')[0]);
      sock.end(JSON.stringify({ ok: true, protocol: 1, id: req.id, result: {} }) + '\n');
    });
  });
  await new Promise((r) => server.listen(path.join(dir, 'gateway.sock'), r));
  return { dir, close: () => new Promise((r) => server.close(r)) };
}

test('a style adds its line to the SOUL; no style keeps the SOUL as before', () => {
  const plain = soulFor({ name: 'Sari', role: 'Finance', persona: 'Ringkas.' });
  assert.doesNotMatch(plain, /Gaya komunikasi/);
  assert.strictEqual(soulFor({ name: 'Sari', role: 'Finance', persona: 'Ringkas.', style: null }), plain);
  for (const [k, line] of Object.entries(STYLES)) {
    const s = soulFor({ name: 'Sari', role: 'Finance', persona: 'Ringkas.', style: k });
    assert.ok(s.includes(line), k);
    assert.ok(s.indexOf(line) < s.indexOf('Ringkas.'), 'the style comes before the own instructions');
    assert.ok(s.includes('Aturan tetap:'));
  }
  assert.match(STYLES.professional, /"Anda"/);
  assert.match(STYLES.casual, /"kamu"/);
  assert.match(STYLES.educative, /contoh/);
});

test('only PNG, JPEG and WebP bytes count as an image', () => {
  assert.strictEqual(imageType(png()), 'image/png');
  assert.strictEqual(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
  assert.strictEqual(imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'image/webp');
  assert.strictEqual(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.strictEqual(imageType(Buffer.from('GIF89a')), null);
});

let gw, hermes, srv, admin, member;
test.before(async () => {
  gw = await startFakeGateway();
  hermes = await fakeHermes();
  srv = await startServer([ADMIN, MEMBER], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'reddie', CHAT_MEDIA_DIR: tempDir(), CHAT_HERMES_DATA: hermes.dir });
  admin = (await srv.login('ilham', ADMIN.password)).cookie;
  member = (await srv.login('irfan', MEMBER.password)).cookie;
});
test.after(async () => { await srv.stop(); await gw.close(); await hermes.close(); });

const soulOf = (profile) => fs.readFileSync(path.join(hermes.dir, 'profiles', profile, 'SOUL.md'), 'utf8');

test('the chosen style is kept, written to the SOUL, and changes it on edit', async () => {
  const made = await srv.json(admin, 'POST', '/api/console-agents', { name: 'Casie', role: 'Support', persona: '', color: '#2563eb', style: 'casual' });
  assert.strictEqual(made.status, 201);
  const a = made.body.agent;
  assert.strictEqual(a.style, 'casual');
  assert.strictEqual(a.avatar, null);
  assert.ok(soulOf(a.profile).includes(STYLES.casual));

  const ed = await srv.json(admin, 'PATCH', '/api/console-agents/' + a.id, { style: 'educative' });
  assert.strictEqual(ed.body.agent.style, 'educative');
  const soul = soulOf(a.profile);
  assert.ok(soul.includes(STYLES.educative));
  assert.ok(!soul.includes(STYLES.casual));

  assert.strictEqual((await srv.json(admin, 'PATCH', '/api/console-agents/' + a.id, { style: 'galak' })).status, 400);
  assert.strictEqual((await srv.json(admin, 'POST', '/api/console-agents', { name: 'X', style: 'galak' })).status, 400);
  // An agent made without a style has none.
  const plain = await srv.json(admin, 'POST', '/api/console-agents', { name: 'Plainie' });
  assert.strictEqual(plain.body.agent.style, null);
  assert.doesNotMatch(soulOf(plain.body.agent.profile), /Gaya komunikasi/);
});

test('an admin uploads, replaces and removes an avatar; others only see it', async () => {
  const a = (await srv.json(admin, 'POST', '/api/console-agents', { name: 'Avie', color: '#16a34a' })).body.agent;
  const url = '/api/console-agents/' + a.id + '/avatar';
  assert.strictEqual((await srv.request(url, { headers: { cookie: admin } })).status, 404);

  assert.strictEqual((await srv.json(member, 'PUT', url, { data: dataUrl('image/png', png()) })).status, 403);
  const up = await srv.json(admin, 'PUT', url, { data: dataUrl('image/png', png()) });
  assert.strictEqual(up.status, 200);
  assert.match(up.body.agent.avatar, new RegExp('^' + url.replace(/\//g, '\\/') + '\\?v=\\d+$'));
  const listed = (await srv.json(member, 'GET', '/api/console-agents')).body.agents.find((x) => x.id === a.id);
  assert.strictEqual(listed.avatar, up.body.agent.avatar);

  const res = await srv.request(url, { headers: { cookie: member } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('content-type'), 'image/png');
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('content-security-policy'), /sandbox/);
  assert.deepStrictEqual(Buffer.from(await res.arrayBuffer()), png());

  // A new picture gets a new URL, so browsers do not show the old one.
  const again = await srv.json(admin, 'PUT', url, { data: dataUrl('image/png', png()) });
  assert.notStrictEqual(again.body.agent.avatar, up.body.agent.avatar);

  const gone = await srv.json(admin, 'DELETE', url);
  assert.strictEqual(gone.body.agent.avatar, null);
  assert.strictEqual((await srv.request(url, { headers: { cookie: admin } })).status, 404);
  assert.strictEqual((await srv.request(url)).status, 401);
});

test('preset avatars are served to signed-in users only', async () => {
  const res = await srv.request('/assets/avatars/cartoon-1.webp', { headers: { cookie: member } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('content-type'), 'image/webp');
  assert.notStrictEqual((await srv.request('/assets/avatars/cartoon-1.webp')).status, 200);
});

test('an SVG, a disguised file, or a picture over 256 KB is refused', async () => {
  const a = (await srv.json(admin, 'POST', '/api/console-agents', { name: 'Safie' })).body.agent;
  const url = '/api/console-agents/' + a.id + '/avatar';
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
  assert.strictEqual((await srv.json(admin, 'PUT', url, { data: dataUrl('image/svg+xml', svg) })).status, 400);
  assert.strictEqual((await srv.json(admin, 'PUT', url, { data: dataUrl('image/png', svg) })).status, 400);
  assert.strictEqual((await srv.json(admin, 'PUT', url, { data: 'https://example.com/a.png' })).status, 400);
  const big = Buffer.concat([png(), Buffer.alloc(257 * 1024)]);
  assert.strictEqual((await srv.json(admin, 'PUT', url, { data: dataUrl('image/png', big) })).status, 400);
  assert.strictEqual((await srv.json(admin, 'PUT', '/api/console-agents/p_00000000/avatar', { data: dataUrl('image/png', png()) })).status, 404);
});
