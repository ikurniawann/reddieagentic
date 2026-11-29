// Data Room folders (EPIC-032). Three kinds, one storage layout
// (<mediaDir>/<id>/<person>/<file>, see lib/media.js):
//
//   team    — the agents in CHAT_AGENTS. Fixed.
//   agent   — one per console agent (EPIC-030), id = its Hermes profile.
//             Made with the agent, named after it. The agent's files land here.
//   custom  — made by people. Anyone signed in creates one; the creator or an
//             admin renames it, and deletes it once it is empty.
//
// ids() is the list every file check uses (upload, attachments, file routes),
// so a folder outside it can never be read or written through the app.
const fs = require('fs');
const crypto = require('crypto');
const media = require('./media');

const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const badRequest = (msg) => httpError(400, msg);

function cleanName(v) {
  if (typeof v !== 'string') throw badRequest('nama folder harus berupa teks');
  const s = v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!s) throw badRequest('nama folder wajib diisi');
  if (s.length > 40) throw badRequest('nama folder maksimal 40 karakter');
  return s;
}

// workspace: 'team' (everyone signed in shares the folders) or 'trial' (each
// trial account has its own folders; `user` decides which, everywhere).
function createDataroomFolders({ db, mediaDir, agents, workspace = 'team', onEvent = () => {}, now = () => Date.now() }) {
  const trial = workspace === 'trial';
  const cap = (id) => id.charAt(0).toUpperCase() + id.slice(1);
  const scope = (user) => (trial ? ' AND owner_id = ' + (user ? Number(user.id) : -1) : '');
  const consoleRows = (user) => db.prepare(`SELECT profile, name FROM console_agents WHERE profile IS NOT NULL AND workspace = ?${scope(user)} ORDER BY created_at`).all(workspace);
  const customRows = (user) => db.prepare(`SELECT * FROM dataroom_folders WHERE workspace = ?${scope(user)} ORDER BY created_at, id`).all(workspace);
  const row = (id) => db.prepare('SELECT * FROM dataroom_folders WHERE id = ? AND workspace = ?').get(String(id), workspace);
  const fileCount = (id) => { try { return media.listAgentFiles(mediaDir, id).length; } catch (e) { return 0; } };

  function ids(user) {
    return [...agents, ...consoleRows(user).map((r) => r.profile), ...customRows(user).map((r) => r.id)];
  }
  function has(id, user) { return ids(user).includes(String(id)); }

  function list(user) {
    const mayEdit = (r) => !!user && ((!trial && user.role === 'admin') || r.created_by === user.id);
    return [
      ...agents.map((id) => ({ id, name: cap(id), kind: 'team', canEdit: false })),
      ...consoleRows(user).map((r) => ({ id: r.profile, name: r.name, kind: 'agent', canEdit: false })),
      ...customRows(user).map((r) => ({ id: r.id, name: r.name, kind: 'custom', canEdit: mayEdit(r) }))
    ];
  }

  function ensureDir(id) {
    const dir = media.agentDir(mediaDir, id);
    if (!dir) throw badRequest('nama folder tidak valid');
    fs.mkdirSync(dir, { recursive: true, mode: 0o770 });
    return dir;
  }

  function create(user, body) {
    const name = cleanName((body || {}).name);
    if (customRows(user).length >= (trial ? 20 : 100)) throw badRequest(`maksimal ${trial ? 20 : 100} folder`);
    if (list(user).some((f) => f.name.toLowerCase() === name.toLowerCase())) throw httpError(409, 'folder dengan nama itu sudah ada');
    const slug = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'folder';
    let id;
    do { id = `f-${slug}-${crypto.randomBytes(2).toString('hex')}`; } while (row(id) || agents.includes(id));
    ensureDir(id);
    const t = now();
    db.prepare('INSERT INTO dataroom_folders (id, name, created_by, created_at, updated_at, workspace, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, name, user.id, t, t, workspace, user.id);
    onEvent('folder_created', user.username, `${id} ${name}`);
    return list(user).find((f) => f.id === id);
  }

  function editable(user, id) {
    const r = row(id);
    if (!r || (trial && r.owner_id !== user.id)) throw httpError(has(id, user) ? 403 : 404, has(id, user) ? 'folder agent tidak bisa diubah di sini' : 'folder tidak ditemukan');
    if ((trial || user.role !== 'admin') && r.created_by !== user.id) throw httpError(403, 'hanya pembuat folder atau admin');
    return r;
  }

  function rename(user, id, body) {
    const r = editable(user, id);
    const name = cleanName((body || {}).name);
    if (list(user).some((f) => f.id !== r.id && f.name.toLowerCase() === name.toLowerCase())) throw httpError(409, 'folder dengan nama itu sudah ada');
    db.prepare('UPDATE dataroom_folders SET name = ?, updated_at = ? WHERE id = ?').run(name, now(), r.id);
    onEvent('folder_changed', user.username, `${r.id} ${r.name} → ${name}`);
    return list(user).find((f) => f.id === r.id);
  }

  // Only an empty folder goes: files are never deleted along with a folder.
  function remove(user, id) {
    const r = editable(user, id);
    const n = fileCount(r.id);
    if (n) throw httpError(409, `folder masih berisi ${n} file; pindahkan atau hapus dulu`);
    const dir = media.agentDir(mediaDir, r.id);
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    db.prepare('DELETE FROM dataroom_folders WHERE id = ?').run(r.id);
    onEvent('folder_deleted', user.username, `${r.id} ${r.name}`);
    return { ok: true };
  }

  // A console agent is being deleted: its folder stays if it holds files.
  function keepAgentFolder(profile, agentName, ownerId) {
    if (row(profile)) return false;
    if (!fileCount(profile)) {
      // Unused: the empty directory goes with the agent.
      const dir = media.agentDir(mediaDir, profile);
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
      return false;
    }
    const t = now();
    db.prepare('INSERT INTO dataroom_folders (id, name, created_by, created_at, updated_at, workspace, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(profile, `${agentName} (agent dihapus)`.slice(0, 40), ownerId || null, t, t, workspace, ownerId || null);
    return true;
  }

  return { ids, has, list, ensureDir, create, rename, remove, keepAgentFolder };
}

module.exports = { createDataroomFolders };
