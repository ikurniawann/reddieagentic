// EPIC-048: the Digital Virtual Office shows the real agents, who is answering
// now, and what they did. Titles only from the viewer's own chats.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tempDir, startServer } = require('./helpers');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const conv = require('../lib/conversations');
const { createOffice } = require('../lib/office');

const user = async (db, name) => { const u = await auth.createUser(db, { username: name, displayName: name, password: 'rahasia-panjang-1' }); return { id: u.id, username: name, displayName: name, role: 'admin' }; };

test('team office: real agents, busy at their desks, the viewer\'s own feed', async () => {
  const db = openDb(path.join(tempDir(), 't.db'));
  const ilham = await user(db, 'ilham'), irfan = await user(db, 'irfan');
  const consoleAgents = { list: () => [{ id: 'p_primmie', name: 'Primmie', role: 'Riset', color: '#7c3aed', enabled: true }, { id: 'p_tidur', name: 'Tidur', role: 'x', color: '#16a34a', enabled: false }] };
  const inflight = new Map();
  const office = createOffice({ db, agents: ['reddie'], consoleAgents, inflight });

  const mine = conv.create(db, ilham.id, 'reddie', Date.now(), null, 'web');
  conv.update(db, ilham.id, mine.id, { title: 'Laporan Q3' });
  conv.addMessage(db, mine.id, { role: 'user', content: 'halo' });
  conv.addMessage(db, mine.id, { role: 'assistant', content: 'ok' });
  const wa = conv.create(db, ilham.id, 'reddie', Date.now(), 'p_primmie', 'whatsapp');
  conv.update(db, ilham.id, wa.id, { title: 'Pak Dedi' });
  conv.addMessage(db, wa.id, { role: 'assistant', content: 'siap' });
  const theirs = conv.create(db, irfan.id, 'reddie', Date.now(), 'p_primmie', 'web');
  conv.update(db, irfan.id, theirs.id, { title: 'Rahasia Irfan' });
  conv.addMessage(db, theirs.id, { role: 'assistant', content: 'x' });

  inflight.set(mine.id, {});
  inflight.set(theirs.id, {});
  const s = office.snapshot(ilham);
  assert.deepStrictEqual(s.agents.map((a) => [a.key, a.name, a.on]), [['main', 'Reddie', true], ['p_primmie', 'Primmie', true], ['p_tidur', 'Tidur', false]]);
  const [reddie, primmie, tidur] = s.agents;
  assert.deepStrictEqual([reddie.busy, reddie.task], [true, 'Menjawab chat: Laporan Q3']);
  assert.deepStrictEqual([primmie.busy, primmie.task], [true, 'Melayani anggota tim'], "another member's chat has no title");
  assert.strictEqual(tidur.busy, false);
  assert.deepStrictEqual([reddie.today, primmie.today], [1, 2], 'team-wide answer counts');
  assert.deepStrictEqual(s.feed.map((f) => [f.agent, f.text]), [['p_primmie', 'Membalas WhatsApp: Pak Dedi'], ['main', 'Menjawab chat: Laporan Q3']]);
  assert.ok(!JSON.stringify(s).includes('Rahasia Irfan'), "never another member's title");

  inflight.clear();
  assert.strictEqual(office.snapshot(ilham).agents[0].busy, false, 'done answering: back to idle');
});

test('trial office: only the account\'s own agents and turns', async () => {
  const db = openDb(path.join(tempDir(), 't.db'));
  const sari = await user(db, 'sari'), lain = await user(db, 'lain');
  const consoleAgents = { list: () => [{ id: 'p_kopita', name: 'Kopita', role: 'CS', color: '#db2777', enabled: true }] };
  const inflight = new Map();
  const office = createOffice({ db, agents: ['reddie'], consoleAgents, inflight, workspace: 'trial' });
  const other = conv.create(db, lain.id, 'reddie', Date.now(), 'p_kopita', 'web');
  conv.addMessage(db, other.id, { role: 'assistant', content: 'x' });
  inflight.set(other.id, {});
  const s = office.snapshot(sari);
  assert.deepStrictEqual(s.agents.map((a) => a.key), ['p_kopita'], 'no team main agent');
  assert.deepStrictEqual([s.agents[0].busy, s.agents[0].today, s.feed.length], [false, 0, 0], "another trial account's turn is invisible");
});

test('GET /api/office answers for a signed-in member', async () => {
  const srv = await startServer([{ username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' }], { CHAT_AGENTS: 'reddie' });
  try {
    const { cookie } = await srv.login('ilham', 'ilham-password-1');
    const r = await srv.json(cookie, 'GET', '/api/office');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.agents[0].key, 'main');
    assert.ok(Array.isArray(r.body.feed));
    const anon = await fetch(srv.base + '/api/office');
    assert.notStrictEqual(anon.status, 200, 'not without a session');
  } finally { await srv.stop(); }
});
