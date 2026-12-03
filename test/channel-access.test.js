// EPIC-051: access per allowed person on Telegram and WhatsApp.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tempDir } = require('./helpers');
const { openDb, SCHEMA_VERSION } = require('../lib/db');
const { createChannelAccess, DEFAULTS } = require('../lib/channel-access');

function setup() {
  const db = openDb(path.join(tempDir(), 'a.db'));
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (1, 'u', 'U', 'x', 'admin', 0)").run();
  let t = Date.UTC(2026, 11, 3, 3, 0);   // 10:00 WIB
  const tg = createChannelAccess({ db, channel: 'telegram', now: () => t });
  const wa = createChannelAccess({ db, channel: 'whatsapp', now: () => t });
  return { db, tg, wa, later: (ms) => { t += ms; } };
}
const CHOICES = [{ personaId: null, name: 'Reddie' }, { personaId: 'p_aaaa1111', name: 'Sari' }];

test('the schema has the access tables', () => {
  assert.ok(SCHEMA_VERSION >= 34);
  const { db } = setup();
  for (const t of ['channel_access', 'channel_usage']) assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = ?").get(t), t);
});

test('no row means the defaults; a row keeps only what was set, per channel', () => {
  const { tg, wa } = setup();
  assert.deepStrictEqual(tg.get(1, '555'), DEFAULTS);
  assert.deepStrictEqual(tg.set(1, '555', { personaId: 'p_aaaa1111', local: true }, CHOICES), { personaId: 'p_aaaa1111', local: true, files: true, dailyLimit: null });
  assert.deepStrictEqual(tg.set(1, '555', { dailyLimit: 20 }, CHOICES), { personaId: 'p_aaaa1111', local: true, files: true, dailyLimit: 20 }, 'others kept');
  assert.deepStrictEqual(wa.get(1, '555'), DEFAULTS, 'WhatsApp is separate');
  assert.deepStrictEqual(tg.set(1, '555', { personaId: '', dailyLimit: null }, CHOICES).personaId, null);
});

test('bad values are refused', () => {
  const { tg } = setup();
  for (const body of [{ personaId: 'p_zzzz9999' }, { local: 1 }, { files: 'no' }, { dailyLimit: -1 }, { dailyLimit: 1.5 }, { dailyLimit: 1001 }, null]) {
    assert.throws(() => tg.set(1, '555', body, CHOICES), (e) => e.status === 400, JSON.stringify(body));
  }
});

test('the daily limit counts per person and starts again the next WIB day', () => {
  const { tg, later } = setup();
  assert.strictEqual(tg.take(1, '555', null), true, 'no limit: always');
  assert.strictEqual(tg.usedToday(1, '555'), 0, 'and nothing counted');
  assert.strictEqual(tg.take(1, '555', 2), true);
  assert.strictEqual(tg.take(1, '555', 2), true);
  assert.strictEqual(tg.take(1, '555', 2), false);
  assert.strictEqual(tg.usedToday(1, '555'), 2);
  assert.strictEqual(tg.take(1, '@lain', 2), true, 'someone else has their own count');
  later(14 * 3600 * 1000);   // 00:00 WIB the next day
  assert.strictEqual(tg.take(1, '555', 2), true);
});

test('people taken off the list lose their access', () => {
  const { tg } = setup();
  tg.set(1, '555', { local: true }, CHOICES);
  tg.set(1, '@budi', { files: false }, CHOICES);
  tg.prune(1, ['@budi']);
  assert.deepStrictEqual(tg.forList(1, ['555', '@budi']), { 555: DEFAULTS, '@budi': { ...DEFAULTS, files: false } });
});
