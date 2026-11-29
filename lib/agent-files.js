// The Files page (EPIC-021): one folder per agent, one folder per person inside
// it, and the files an agent makes during a web chat turn.
//
// The folders on disk are the listing. A small table (agent_files) adds what
// the disk cannot say: who a file belongs to, where it came from, and whether
// its owner made it private. Everyone signed in sees the team's files; a
// private file only its owner.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const media = require('./media');

const MAX_AGENT_FILE = 50 * 1024 * 1024;
const MAX_INLINE_IMAGE = 8 * 1024 * 1024;
// Copied in from outside the person's folder only when the agent names the
// path in its reply, the file was written during the turn, and it is one of
// these document types (never config-like files).
const OUTSIDE_EXT = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'csv', 'tsv', 'txt', 'md',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'zip', 'html', 'htm']);
// Never taken from under these folders of Hermes' home, whatever the name.
const SKIP_SEGS = new Set(['memories', 'sessions', 'logs', 'cron', 'backups', 'cache', 'auth', 'pairing', 'plugins', 'hooks',
  'platforms', 'runtime', 'hermes-agent', 'kanban', 'whatsapp', 'skills', 'bin', 'installs']);
// An absolute path the reply mentions (Hermes' API hint tells agents to state
// the plain path; a MEDIA: tag is accepted too). No spaces in names.
const PATH_RE = /(?:MEDIA:\s*)?[`"']?((?:~\/|\/)[^\s`"'<>|()[\]{}]*?\.([A-Za-z0-9]{1,8}))(?=[\s`"'<>|()[\]{},;:!?*]|\.(?:\s|$)|$)[`"']?/g;
// Hermes turns MEDIA: image tags into inline data URLs; they become files here.
const DATA_IMG_RE = /!\[[^\]]*\]\(data:image\/(png|jpe?g|gif|webp|bmp);base64,([A-Za-z0-9+/=\s]+)\)/g;

// "Laporan Q3 (final).xlsx" -> "Laporan-Q3-final---<uuid>.xlsx"; null when the type is not allowed.
function storedName(original, allowed = media.ALLOWED_EXT) {
  const base = path.basename(String(original || 'file'));
  const m = base.match(/\.([A-Za-z0-9]{1,8})$/);
  const ext = m ? m[1].toLowerCase() : '';
  if (!allowed.has(ext)) return null;
  const stem = base.slice(0, base.length - ext.length - 1).normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'file';
  return stem + '---' + crypto.randomUUID() + '.' + ext;
}

function within(root, p) { return p === root || p.startsWith(root + path.sep); }

function createAgentFiles({ db, mediaDir, agents, hermesHome = path.join(os.homedir(), '.hermes'), tmpDir = os.tmpdir() }) {
  const users = () => db.prepare('SELECT id, username, display_name, role FROM users').all();
  const pub = (u) => u && { id: u.id, username: u.username, displayName: u.display_name };

  function record(name, { agentId, userId, source, conversationId = null, at = Date.now() }) {
    db.prepare(`INSERT INTO agent_files (name, agent_id, user_id, source, conversation_id, private, created_at)
                VALUES (?, ?, ?, ?, ?, 0, ?) ON CONFLICT(name) DO NOTHING`)
      .run(name, agentId, userId || null, source, conversationId, at);
  }

  // Every file of one agent with its owner. Owner: the table, else the person's
  // folder it sits in, else (files from before) the chat message that carried it.
  function resolve(agentId) {
    const all = users();
    const byId = new Map(all.map((u) => [u.id, u]));
    const bySeg = new Map(all.map((u) => [media.userSeg(u), u]));
    const metas = new Map(db.prepare('SELECT * FROM agent_files WHERE agent_id = ?').all(agentId).map((r) => [r.name, r]));
    let legacy = null;
    const legacyOwner = (name) => {
      if (!legacy) {
        legacy = new Map();
        const rows = db.prepare(`SELECT c.user_id, m.attachments_json FROM messages m JOIN conversations c ON c.id = m.conversation_id
                                 WHERE m.attachments_json IS NOT NULL`).all();
        for (const r of rows) {
          try { for (const a of JSON.parse(r.attachments_json)) legacy.set(path.basename(String(a.path || '')), r.user_id); } catch (e) { /* skip */ }
        }
      }
      return legacy.get(name);
    };
    return media.listAgentFiles(mediaDir, agentId).map((f) => {
      const m = metas.get(f.name);
      const owner = (m && byId.get(m.user_id)) || (f.folder && bySeg.get(f.folder)) || byId.get(legacyOwner(f.name)) || null;
      return { ...f, owner, source: m ? m.source : null, private: !!(m && m.private), conversationId: m ? m.conversation_id : null };
    });
  }

  const visible = (f, viewer) => !f.private || (f.owner && f.owner.id === viewer.id);

  function list(agentId, viewer) {
    return resolve(agentId).filter((f) => visible(f, viewer)).map((f) => ({
      // path: what a chat message names as an attachment (EPIC-029 "Tanya agent").
      name: f.name, originalName: f.originalName, size: f.size, modified: f.modified, folder: f.folder, path: f.path,
      owner: pub(f.owner), source: f.source, private: f.private,
      mine: !!(f.owner && f.owner.id === viewer.id),
      canDelete: viewer.role === 'admin' || !!(f.owner && f.owner.id === viewer.id)
    }));
  }

  // One file, if this viewer may see it.
  function find(agentId, name, viewer) {
    if (!media.findAgentFile(mediaDir, agentId, name)) return null;
    const f = resolve(agentId).find((x) => x.name === name);
    return f && visible(f, viewer) ? f : null;
  }

  // Owner or admin. Returns the removed file, null when unseen, or throws 403.
  function remove(agentId, name, viewer) {
    const f = find(agentId, name, viewer);
    if (!f) return null;
    if (!(viewer.role === 'admin' || (f.owner && f.owner.id === viewer.id))) {
      throw Object.assign(new Error('hanya pemilik file atau admin yang bisa menghapus'), { status: 403 });
    }
    fs.unlinkSync(f.path);
    db.prepare('DELETE FROM agent_files WHERE name = ?').run(name);
    return f;
  }

  // Only the owner decides whether the team sees a file.
  function setPrivate(agentId, name, viewer, on) {
    const f = find(agentId, name, viewer);
    if (!f) return null;
    if (!f.owner || f.owner.id !== viewer.id) throw Object.assign(new Error('hanya pemilik file yang bisa mengubah aksesnya'), { status: 403 });
    record(name, { agentId, userId: f.owner.id, source: f.source || 'upload', conversationId: f.conversationId });
    db.prepare('UPDATE agent_files SET private = ? WHERE name = ?').run(on ? 1 : 0, name);
    return { ...f, private: !!on };
  }

  /* ── files an agent makes during a chat turn ── */

  // Before the turn: the person's folder (made if missing) and what is in it.
  function startTurn(agentId, user) {
    const dir = media.userDir(mediaDir, agentId, user);
    fs.mkdirSync(dir, { recursive: true });
    const before = new Map();
    for (const n of safeList(dir)) { const st = media.fileStat(path.join(dir, n)); if (st) before.set(n, st.mtimeMs); }
    return { agentId, user, dir, before, startedAt: Date.now() };
  }

  // The line the agent reads with every message: where its files go.
  const folderHint = (turn) => `[Folder file: ${turn.dir}/ — simpan setiap file yang kamu buat untuk ${turn.user.displayName || turn.user.username} di folder ini (nama jelas tanpa spasi), lalu sebutkan nama filenya]`;

  // After the reply: new or changed files in the person's folder, files the
  // reply names elsewhere (written during the turn), and inline images all end
  // up in the folder as stored names. Paths in the text become the file name.
  function finishTurn(turn, reply, conversationId) {
    const { dir, agentId, user, before, startedAt } = turn;
    const got = new Map();   // stored path -> display name
    let text = String(reply || '');

    text = text.replace(DATA_IMG_RE, (all, ext, b64) => {
      const buf = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
      if (!buf.length || buf.length > MAX_INLINE_IMAGE) return all;
      const name = storedName('gambar.' + (ext === 'jpeg' ? 'jpg' : ext));
      fs.writeFileSync(path.join(dir, name), buf, { mode: 0o640, flag: 'wx' });
      got.set(path.join(dir, name), media.displayName(name));
      return '';
    });

    // The person's folder: anything new, or changed since the turn started.
    const renamed = new Map();   // old path -> stored path
    for (const n of safeList(dir)) {
      if (n.startsWith('.')) continue;
      const p = path.join(dir, n);
      const st = media.fileStat(p);
      if (!st || st.size > MAX_AGENT_FILE) continue;
      if (before.has(n) && before.get(n) === st.mtimeMs) continue;
      if (st.mtimeMs < startedAt - 2000 && before.has(n)) continue;
      if (got.has(p)) continue;
      let to = p;
      if (!media.UPLOAD_NAME_RE.test(n)) {
        const name = storedName(n);
        if (!name) continue;
        to = path.join(dir, name);
        fs.renameSync(p, to);
        renamed.set(p, to);
      }
      got.set(to, media.displayName(path.basename(to)));
    }

    // Paths the reply names.
    const roots = sourceRoots(agentId);
    text = text.replace(PATH_RE, (all, raw, ext) => {
      const abs = path.resolve(raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(2)) : raw);
      if (renamed.has(abs)) return '📎 ' + media.displayName(path.basename(renamed.get(abs)));
      if (got.has(abs)) return '📎 ' + got.get(abs);
      const stored = takeOutside(abs, ext.toLowerCase(), roots, dir, startedAt, agentId);
      if (!stored) return all;
      got.set(stored, media.displayName(path.basename(stored)));
      return '📎 ' + got.get(stored);
    });

    const attachments = [];
    for (const [p, name] of got) {
      const st = media.fileStat(p);
      if (!st) continue;
      record(path.basename(p), { agentId, userId: user.id, source: 'agent', conversationId });
      attachments.push({ name, size: st.size, path: p });
    }
    return { text: text.replace(/\n{3,}/g, '\n\n').trim(), attachments };
  }

  function sourceRoots(agentId) {
    const out = [];
    for (const r of [tmpDir, path.join(hermesHome, 'profiles', agentId, 'home'), hermesHome, media.agentDir(mediaDir, agentId)]) {
      try { out.push(fs.realpathSync(r)); } catch (e) { /* missing */ }
    }
    return out;
  }

  // A file the reply names outside the person's folder: copied in (moved, when
  // it is loose in the agent's own folder) if it is safe to hand out.
  function takeOutside(abs, ext, roots, dir, startedAt, turnAgent) {
    if (!OUTSIDE_EXT.has(ext)) return null;
    let real;
    try { real = fs.realpathSync(abs); } catch (e) { return null; }
    const root = roots.find((r) => within(r, real));
    if (!root || within(dir, real)) return null;
    const rel = path.relative(root, real).split(path.sep);
    if (rel.slice(0, -1).some((s) => s.startsWith('.') || SKIP_SEGS.has(s)) || rel[rel.length - 1].startsWith('.')) return null;
    const st = media.fileStat(real);
    if (!st || st.size > MAX_AGENT_FILE || st.mtimeMs < startedAt - 2000) return null;
    const name = storedName(path.basename(real), OUTSIDE_EXT);
    if (!name) return null;
    const to = path.join(dir, name);
    let own = null;
    try { own = fs.realpathSync(media.agentDir(mediaDir, turnAgent)); } catch (e) { /* none yet */ }
    if (own && path.dirname(real) === own) fs.renameSync(real, to);   // loose in this agent's folder: move it in
    else { fs.copyFileSync(real, to, fs.constants.COPYFILE_EXCL); fs.chmodSync(to, 0o640); }
    return to;
  }

  return { record, list, find, remove, setPrivate, startTurn, folderHint, finishTurn };
}

function safeList(dir) { try { return fs.readdirSync(dir); } catch (e) { return []; } }

module.exports = { createAgentFiles, storedName, PATH_RE, OUTSIDE_EXT };
