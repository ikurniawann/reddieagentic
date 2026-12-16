'use strict';
// Photo generation through the dusbam face-generate API: the console checks the
// request, calls POST /api/generate, and returns the stored PNG inline.
const test = require('node:test');
const assert = require('node:assert');
const { createFaceGen } = require('../lib/face-gen');
const { startServer } = require('./helpers');

const USER = { id: 7, username: 'sari' };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const OK = { status: 200, json: { status: 'ok', filename: '2026-12-15/20261215_101500_pantai.png', seed: 42, prompt: 'p', elapsed_ms: 8123.4, faces_locked: 1, model: 'flux2-klein' } };

function setup(reply, image = { status: 200, body: PNG }) {
  const calls = [];
  const events = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (url.includes('/api/generated/')) return { status: image.status, arrayBuffer: async () => image.body };
    const r = typeof reply === 'function' ? await reply() : reply;
    if (r instanceof Error) throw r;
    return { status: r.status, json: async () => r.json };
  };
  const gen = createFaceGen({ url: 'http://dusbam.test:8000/', fetchImpl, onEvent: (e, u, d) => events.push([e, u, d]) });
  return { gen, calls, events };
}

test('sends the request to POST /api/generate and returns the PNG inline', async () => {
  const t = setup(OK);
  const out = await t.gen.generate(USER, { background: 'pantai.jpg', faces: ['2026-12-15/face_0001.jpg'], faceGenders: ['female'], outputFormat: '4r_portrait' });
  assert.strictEqual(t.calls[0].url, 'http://dusbam.test:8000/api/generate');
  assert.strictEqual(t.calls[0].method, 'POST');
  assert.deepStrictEqual(t.calls[0].body, {
    background: 'pantai.jpg', faces: ['2026-12-15/face_0001.jpg'], seed: -1, steps: 0, width: 1024,
    prompt: '', face_lock: true, face_genders: ['female'], output_format: '4r_portrait',
  });
  assert.strictEqual(t.calls[1].url, 'http://dusbam.test:8000/api/generated/2026-12-15/20261215_101500_pantai.png');
  assert.strictEqual(out.image, `data:image/png;base64,${PNG.toString('base64')}`);
  assert.strictEqual(out.seed, 42);
  assert.strictEqual(out.facesLocked, 1);
  assert.deepStrictEqual(t.events, [['face_generated', 'sari', '1 wajah, 8123 ms']]);
});

test('rejects bad input before calling the API', async () => {
  const t = setup(OK);
  const bad = [
    { faces: ['a.jpg'] },
    { background: '../etc/passwd.jpg', faces: ['a.jpg'] },
    { background: 'pantai.jpg', faces: [] },
    { background: 'pantai.jpg', faces: ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6.jpg', '7.jpg'] },
    { background: 'pantai.jpg', faces: ['../rahasia.jpg'] },
    { background: 'pantai.jpg', faces: ['a.jpg'], faceGenders: ['robot'] },
    { background: 'pantai.jpg', faces: ['a.jpg'], width: 4000 },
    { background: 'pantai.jpg', faces: ['a.jpg'], steps: 99 },
    { background: 'pantai.jpg', faces: ['a.jpg'], outputFormat: 'a4' },
  ];
  for (const input of bad) await assert.rejects(t.gen.generate(USER, input), (e) => e.status === 400, JSON.stringify(input));
  assert.strictEqual(t.calls.length, 0);
});

test('maps API failures to Indonesian messages', async () => {
  const cases = [
    [{ status: 404, json: { detail: 'background not found' } }, 404],
    [{ status: 400, json: { detail: 'Generator worker URL is not configured. Set it via POST /api/generator/config.' } }, 503],
    [{ status: 400, json: { detail: 'invalid face path' } }, 400],
    [{ status: 502, json: { detail: 'worker error' } }, 502],
    [new Error('ECONNREFUSED'), 502],
  ];
  for (const [reply, status] of cases) {
    const t = setup(reply);
    await assert.rejects(t.gen.generate(USER, { background: 'pantai.jpg', faces: ['a.jpg'] }), (e) => e.status === status && !/worker url/i.test(e.message), String(status));
  }
  const failed = setup({ status: 502, json: {} });
  await assert.rejects(failed.gen.generate(USER, { background: 'pantai.jpg', faces: ['a.jpg'] }));
  assert.deepStrictEqual(failed.events, [['face_gen_failed', 'sari', 'status 502']]);
});

test('reports a missing PNG, and one generation per user at a time', async () => {
  const t = setup(OK, { status: 404, body: Buffer.alloc(0) });
  await assert.rejects(t.gen.generate(USER, { background: 'pantai.jpg', faces: ['a.jpg'] }), (e) => e.status === 502);

  let release;
  const slow = setup(() => new Promise((r) => { release = () => r(OK); }));
  const first = slow.gen.generate(USER, { background: 'pantai.jpg', faces: ['a.jpg'] });
  await assert.rejects(slow.gen.generate(USER, { background: 'pantai.jpg', faces: ['a.jpg'] }), (e) => e.status === 409);
  release();
  await first;
});

test('off without a URL, and the console route needs a login', async () => {
  assert.strictEqual(createFaceGen({ url: '' }).available, false);
  await assert.rejects(createFaceGen({ url: '' }).generate(USER, {}), (e) => e.status === 503);

  const srv = await startServer([{ username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' }]);
  try {
    assert.strictEqual((await srv.request('/api/face-gen')).status, 401);
    const { cookie } = await srv.login('ilham', 'ilham-password-1');
    const r = await srv.request('/api/face-gen', { headers: { cookie } });
    assert.deepStrictEqual(await r.json(), { available: false });
    const g = await srv.request('/api/face-gen/generate', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ background: 'pantai.jpg', faces: ['a.jpg'] }) });
    assert.strictEqual(g.status, 503);
  } finally { await srv.stop(); }
});
