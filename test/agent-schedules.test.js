// EPIC-045: schedules for a trial account's own agents. The timing is tested
// on the module with a fake clock; the API through the server.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tempDir } = require('./helpers');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const conv = require('../lib/conversations');
const { createAgentSchedules } = require('../lib/agent-schedules');

// 2026-12-01 is a Tuesday. WIB = UTC+7.
const wib = (s) => Date.parse(s + ':00+07:00');

async function setup() {
  const db = openDb(path.join(tempDir(), 't.db'));
  const u = await auth.createUser(db, { username: 't-1', displayName: 'Sari', password: 'rahasia-panjang-1' });
  const user = { id: u.id, username: u.username, displayName: 'Sari', role: 'admin' };
  const turns = [];
  let reply = { role: 'assistant', content: 'Ini ringkasannya.' };
  const api = {
    agentChoices: () => [{ personaId: 'p_kopita', name: 'Kopita' }],
    channelTurn: async (o) => {
      turns.push(o);
      const c = o.conversationId ? conv.get(db, user.id, o.conversationId) : conv.create(db, user.id, 'reddie', Date.now(), o.personaId, o.channel);
      return { conversation: c, reply };
    }
  };
  const clock = { t: wib('2026-12-01T06:00') };
  const s = createAgentSchedules({ db, apiFor: () => api, now: () => clock.t, maxPerUser: 2 });
  return { db, user, s, turns, clock, setReply: (r) => { reply = r; } };
}
const settle = () => new Promise((r) => setImmediate(r));

test('a schedule runs once at its WIB time on its days, into its own conversation', async () => {
  const { db, user, s, turns, clock } = await setup();
  s.create(user, { title: 'Ringkasan pagi', instruction: 'Tiga prioritas hari ini.', time: '07:30', days: '12345', personaId: 'p_kopita' });
  s.tick(); await settle();
  assert.strictEqual(turns.length, 0, 'not before 07:30');
  clock.t = wib('2026-12-01T07:30'); s.tick(); await settle();
  assert.strictEqual(turns.length, 1);
  assert.deepStrictEqual([turns[0].personaId, turns[0].channel, turns[0].allowLocal], ['p_kopita', 'schedule', true]);
  assert.match(turns[0].text, /^\[Tugas terjadwal "Ringkasan pagi" · Senin–Jumat 07:30 WIB/);
  assert.match(turns[0].text, /Tiga prioritas hari ini\.$/);
  clock.t = wib('2026-12-01T07:31'); s.tick(); await settle();
  assert.strictEqual(turns.length, 1, 'once a day');
  const v = s.list(user).schedules[0];
  assert.strictEqual(v.last.status, 'done');
  assert.strictEqual(conv.get(db, user.id, v.conversationId).title, 'Jadwal: Ringkasan pagi');
  assert.strictEqual(v.next, wib('2026-12-02T07:30'));

  clock.t = wib('2026-12-02T07:30'); s.tick(); await settle();
  assert.strictEqual(turns.length, 2);
  assert.strictEqual(turns[1].conversationId, v.conversationId, 'the same conversation every time');
  clock.t = wib('2026-12-05T07:30'); s.tick(); await settle();   // Saturday
  assert.strictEqual(turns.length, 2, 'not on a day it is off');
});

test('made after its time today, it waits for tomorrow; a long-missed run is skipped', async () => {
  const { user, s, turns, clock } = await setup();
  clock.t = wib('2026-12-01T09:00');
  s.create(user, { title: 'A', instruction: 'x', time: '08:00', days: '0123456', personaId: 'p_kopita' });
  s.tick(); await settle();
  assert.strictEqual(turns.length, 0, 'created at 09:00 for 08:00: not today');
  s.create(user, { title: 'B', instruction: 'x', time: '09:30', days: '0123456', personaId: 'p_kopita' });
  clock.t = wib('2026-12-01T10:30'); s.tick(); await settle();
  assert.strictEqual(turns.length, 0, 'an hour late (server down): skipped');
  clock.t = wib('2026-12-02T08:10'); s.tick(); await settle();
  assert.strictEqual(turns.length, 1, 'ten minutes late still runs');
});

test('limits, checks, a failed run and someone else\'s schedule', async () => {
  const { db, user, s, setReply } = await setup();
  assert.throws(() => s.create(user, { title: '', instruction: 'x', time: '08:00', days: '1', personaId: 'p_kopita' }), /nama/);
  assert.throws(() => s.create(user, { title: 'A', instruction: 'x', time: '25:00', days: '1', personaId: 'p_kopita' }), /HH:MM/);
  assert.throws(() => s.create(user, { title: 'A', instruction: 'x', time: '08:00', days: '9', personaId: 'p_kopita' }), /hari/);
  assert.throws(() => s.create(user, { title: 'A', instruction: 'x', time: '08:00', days: '1', personaId: 'p_lain' }), /agent yang aktif/);
  const id = s.create(user, { title: 'A', instruction: 'x', time: '08:00', days: '1', personaId: 'p_kopita' }).schedules[0].id;
  s.create(user, { title: 'B', instruction: 'x', time: '09:00', days: '1', personaId: 'p_kopita' });
  assert.throws(() => s.create(user, { title: 'C', instruction: 'x', time: '10:00', days: '1', personaId: 'p_kopita' }), /maksimal 2 jadwal/);

  setReply({ role: 'error', content: 'Kuota pesan trial hari ini habis.' });
  s.runNow(user, id); await settle(); await settle();
  const last = s.list(user).schedules.find((x) => x.id === id).last;
  assert.deepStrictEqual([last.status, last.error], ['error', 'Kuota pesan trial hari ini habis.']);

  const other = await auth.createUser(db, { username: 't-2', displayName: 'Lain', password: 'rahasia-panjang-2' });
  const them = { id: other.id, username: 't-2', displayName: 'Lain', role: 'admin' };
  assert.strictEqual(s.list(them).schedules.length, 0);
  assert.throws(() => s.update(them, id, { enabled: false }), /tidak ditemukan/);
  assert.throws(() => s.remove(them, id), /tidak ditemukan/);
  assert.strictEqual(s.update(user, id, { enabled: false }).schedules.find((x) => x.id === id).next, null);
});
