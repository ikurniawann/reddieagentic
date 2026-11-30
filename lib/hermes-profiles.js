// Hermes profiles for console agents (EPIC-030). Each agent the Multi Agent
// page adds is a Hermes profile of its own: its own memory, sessions and SOUL.
//
// This module works on Hermes' data folder (mounted into this container) and
// talks to the running gateway over its control socket (gateway.sock, JSON
// lines). It never restarts Hermes: the multiplexed gateway serves a new
// profile hot, and a new SOUL applies to new conversations.
//
// A new profile copies config.yaml and .env from a template profile (the
// console agent's), so it gets the same model, keys and — the part that
// matters — the same restricted toolset. Nothing here widens what an agent
// may do. A deleted profile is moved to profiles/.deleted/, not erased.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');

const NAME_RE = /^[a-z][a-z0-9-]{2,40}$/;
const CONTROL_PROTOCOL = 1;

function createHermesProfiles({ dataDir, template, now = () => Date.now(), socketTimeoutMs = 8000 }) {
  const root = path.resolve(dataDir);
  const profilesDir = path.join(root, 'profiles');
  const dirOf = (name) => {
    if (!NAME_RE.test(String(name))) throw new Error('nama profil tidak valid');
    return path.join(profilesDir, name);
  };

  // One request on the control socket; resolves with its `result` object.
  function control(verb, params) {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(path.join(root, 'gateway.sock'));
      let buf = '';
      const done = (err, val) => { sock.destroy(); err ? reject(err) : resolve(val); };
      sock.setTimeout(socketTimeoutMs, () => done(new Error('Hermes tidak menjawab')));
      sock.on('error', (e) => done(new Error('Hermes tidak bisa dihubungi (' + (e.code || e.message) + ')')));
      sock.on('connect', () => sock.write(JSON.stringify({ verb, id: 1, protocol: CONTROL_PROTOCOL, params }) + '\n'));
      sock.on('data', (d) => {
        buf += d;
        const i = buf.indexOf('\n');
        if (i === -1) { if (buf.length > 65536) done(new Error('jawaban Hermes terlalu besar')); return; }
        let msg;
        try { msg = JSON.parse(buf.slice(0, i)); } catch (e) { return done(new Error('jawaban Hermes tidak terbaca')); }
        if (!msg || msg.ok !== true || !msg.result || typeof msg.result !== 'object') return done(new Error('Hermes menolak perintah ' + verb));
        done(null, msg.result);
      });
    });
  }

  function writeAtomic(file, content, mode) {
    const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, content, { mode });
    fs.renameSync(tmp, file);
  }

  function exists(name) { return fs.existsSync(dirOf(name)); }

  // Builds the folder under a hidden name, then renames it into place, so the
  // gateway never sees a half-written profile.
  async function create(name, { soul, description }) {
    const dir = dirOf(name);
    if (fs.existsSync(dir)) throw new Error('profil sudah ada');
    const src = dirOf(template);
    const tmp = path.join(profilesDir, `.creating-${name}-${crypto.randomBytes(3).toString('hex')}`);
    fs.mkdirSync(tmp, { mode: 0o770 });
    try {
      fs.copyFileSync(path.join(src, 'config.yaml'), path.join(tmp, 'config.yaml'));
      fs.copyFileSync(path.join(src, '.env'), path.join(tmp, '.env'));
      fs.chmodSync(path.join(tmp, '.env'), 0o600);
      fs.writeFileSync(path.join(tmp, 'profile.yaml'), `description: ${JSON.stringify(String(description || '').slice(0, 200))}\ndescription_auto: false\n`);
      fs.writeFileSync(path.join(tmp, 'SOUL.md'), soul);
      fs.renameSync(tmp, dir);
      // EPIC-041: the template's bundled skills, minus those needing a terminal.
      try { const caps = require('./agent-capabilities'); caps.seedSkills(root, name, template); caps.setSkill(root, name, null); } catch (e) { console.warn('skills ' + name + ':', e.message); }
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
    const r = await control('serve-profile', { name });
    // "already served": the gateway's own watcher was first. Anything else is a failure.
    if (r.error && !/already served/.test(r.error)) throw new Error('Hermes belum melayani profil baru: ' + r.error);
    return { name };
  }

  function writeSoul(name, soul) {
    const dir = dirOf(name);
    if (!fs.existsSync(dir)) throw new Error('profil tidak ditemukan');
    writeAtomic(path.join(dir, 'SOUL.md'), soul, 0o664);
  }

  async function remove(name) {
    const dir = dirOf(name);
    if (!fs.existsSync(dir)) return { name, moved: null };
    const r = await control('unserve-profile', { name });
    if (r.error && !/not served|unknown profile/.test(r.error)) throw new Error('Hermes menolak menghentikan profil: ' + r.error);
    const trash = path.join(profilesDir, '.deleted');
    fs.mkdirSync(trash, { recursive: true, mode: 0o770 });
    const ts = new Date(now() + 7 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, '');
    const dest = path.join(trash, `${name}-${ts}`);
    fs.renameSync(dir, dest);
    return { name, moved: dest };
  }

  return { create, writeSoul, remove, exists, control, NAME_RE };
}

module.exports = { createHermesProfiles, NAME_RE };
