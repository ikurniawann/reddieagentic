// EPIC-047: one owner, two PCs, each given to its own agent. The agent's turn
// key reaches only its own PC.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { tempDir } = require('./helpers');
const { openDb } = require('../lib/db');
const auth = require('../lib/auth');
const { createLocalBridge } = require('../lib/local-bridge');

test('Reddie uses the laptop, Primmie uses the PC', async () => {
  const db = openDb(path.join(tempDir(), 't.db'));
  const u = await auth.createUser(db, { username: 'sari', displayName: 'Sari', password: 'rahasia-panjang-1' });
  const user = { id: u.id, username: 'sari', displayName: 'Sari', role: 'admin' };
  const t = Date.now();
  const add = (name, agents) => Number(db.prepare(`INSERT INTO local_devices (user_id, name, os, token_hash, folders_json, created_at, last_seen, agents_json)
    VALUES (?, ?, 'linux', ?, '[]', ?, ?, ?)`).run(u.id, name, 'h' + name, t, t, agents).lastInsertRowid);
  add('Laptop', JSON.stringify(['main']));
  add('PC Kantor', JSON.stringify(['p_primmie']));
  const lb = createLocalBridge({ db, now: () => t });
  const status = async (key) => {
    const r = await lb.handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'local_status', arguments: { session: key } } });
    return JSON.parse(r.result.content[0].text);
  };

  const reddie = lb.startTurn(user, null, 'main');
  assert.match(reddie.line, /akses ke PC: Laptop\./);
  assert.strictEqual((await status(reddie.key)).pc, 'Laptop');
  const primmie = lb.startTurn(user, null, 'p_primmie');
  assert.match(primmie.line, /akses ke PC: PC Kantor\./);
  assert.strictEqual((await status(primmie.key)).pc, 'PC Kantor');
  assert.strictEqual(lb.startTurn(user, null, 'p_lain'), null, 'an agent with no PC hears nothing');

  const choices = [{ key: 'main', name: 'Reddie' }, { key: 'p_primmie', name: 'Primmie' }];
  const laptop = lb.overview(user).devices.find((d) => d.name === 'Laptop');
  lb.setAgents(user, laptop.id, ['main', 'p_primmie'], choices);
  assert.match(lb.startTurn(user, null, 'p_primmie').line, /akses ke PC: (Laptop, PC Kantor|PC Kantor, Laptop)\./, 'a PC can serve several agents');
  assert.throws(() => lb.setAgents(user, laptop.id, ['p_hilang'], choices), /tidak ditemukan/);

  // The agent is chosen first: the pairing code carries it to the new PC.
  const { code, agents } = lb.newPairCode(user, ['p_primmie'], choices);
  assert.deepStrictEqual(agents, ['p_primmie']);
  const paired = lb.pair({ code, name: 'Mini PC', os: 'linux', folders: [] });
  const mini = lb.overview(user).devices.find((d) => d.id === paired.deviceId);
  assert.deepStrictEqual(mini.agents, ['p_primmie']);
  const any = lb.pair({ code: lb.newPairCode(user).code, name: 'PC Rumah', os: 'linux', folders: [] });
  assert.strictEqual(lb.overview(user).devices.find((d) => d.id === any.deviceId).agents, null, 'no choice: every agent');
  assert.throws(() => lb.newPairCode(user, ['p_hilang'], choices), /tidak ditemukan/);
  lb.close();
});
