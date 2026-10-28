// Per-agent file storage (EPIC-004, EPIC-021).
//
// Layout: <mediaDir>/<agentId>/<person>/<slug>---<uuid>.<ext>
//
// Every agent has its own folder, and inside it one folder per person: what
// they attached in chats with that agent, what they uploaded on the Files page,
// and what the agent made for them. Files written before the per-person split
// sit loose in the agent folder (or at the <mediaDir> root) and stay readable,
// so old attachment paths keep working.
const fs = require('fs');
const path = require('path');

const UPLOAD_NAME_RE = /^[A-Za-z0-9._-]+---[0-9a-f-]{36}\.[a-z0-9]{1,8}$/;
const AGENT_ID_RE = /^[a-z0-9_-]+$/;
const SEG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;   // a person's folder name

// What may be stored. Types lib/api.js does not preview are download-only, so
// html/svg here are never rendered as a page.
const ALLOWED_EXT = new Set([
  'txt', 'md', 'csv', 'tsv', 'json', 'yaml', 'yml', 'xml', 'log', 'ini', 'conf',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'rtf', 'odt', 'ods', 'odp',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'svg',
  'zip', 'html', 'htm'
]);

function agentDir(mediaDir, agentId) {
  if (!AGENT_ID_RE.test(String(agentId || ''))) return null;
  return path.join(path.resolve(mediaDir), agentId);
}

// A person's folder name: the username where it is a safe path segment (dots
// become dashes, so a username can never be ".."), else u<id>.
function userSeg(user) {
  const u = String((user && user.username) || '').toLowerCase().replace(/\./g, '-');
  return SEG_RE.test(u) ? u : 'u' + Number(user && user.id);
}

function userDir(mediaDir, agentId, user) {
  const dir = agentDir(mediaDir, agentId);
  return dir && path.join(dir, userSeg(user));
}

// The set of directories an attachment path is allowed to live in: every
// agent's folder, plus the root for files predating the per-agent split.
function allowedDirs(mediaDir, agents) {
  const root = path.resolve(mediaDir);
  return [root, ...agents.map((a) => path.join(root, a))];
}

function isAllowedPath(mediaDir, agents, p) {
  const file = path.resolve(p);
  if (!UPLOAD_NAME_RE.test(path.basename(file))) return false;
  const dir = path.dirname(file);
  if (allowedDirs(mediaDir, agents).includes(dir)) return true;
  // ...or a person's folder inside an agent's folder
  const root = path.resolve(mediaDir);
  return SEG_RE.test(path.basename(dir)) && agents.some((a) => path.join(root, a) === path.dirname(dir));
}

// The display name is what the file was called, before the uuid.
const displayName = (name) => name.slice(0, name.indexOf('---')) + path.extname(name);

// Regular files only: a symlink dropped into a folder is never listed or served.
function fileStat(p) {
  try { const st = fs.lstatSync(p); return st.isFile() ? st : null; } catch (err) { return null; }
}

// Every file in one agent's folder: loose ones (folder '') and those in each
// person's folder. Newest first; unreadable or oddly-named entries are skipped
// rather than failing the whole listing.
function listAgentFiles(mediaDir, agentId) {
  const dir = agentDir(mediaDir, agentId);
  if (!dir) return [];
  const out = [];
  const scan = (d, folder) => {
    let names;
    try { names = fs.readdirSync(d); } catch (err) { return; }
    for (const name of names) {
      const p = path.join(d, name);
      if (!folder && SEG_RE.test(name)) {
        let st;
        try { st = fs.lstatSync(p); } catch (err) { continue; }
        if (st.isDirectory()) { scan(p, name); continue; }
      }
      if (!UPLOAD_NAME_RE.test(name)) continue;
      const st = fileStat(p);
      if (st) out.push({ name, originalName: displayName(name), size: st.size, modified: st.mtimeMs, folder, path: p });
    }
  };
  scan(dir, '');
  return out.sort((a, b) => b.modified - a.modified);
}

// One stored file of an agent, by its stored name: loose or in a person's folder.
function findAgentFile(mediaDir, agentId, name) {
  const dir = agentDir(mediaDir, agentId);
  if (!dir || !UPLOAD_NAME_RE.test(String(name || ''))) return null;
  if (fileStat(path.join(dir, name))) return { path: path.join(dir, name), folder: '' };
  let subs;
  try { subs = fs.readdirSync(dir); } catch (err) { return null; }
  for (const s of subs) {
    if (SEG_RE.test(s) && fileStat(path.join(dir, s, name))) return { path: path.join(dir, s, name), folder: s };
  }
  return null;
}

module.exports = {
  UPLOAD_NAME_RE, AGENT_ID_RE, SEG_RE, ALLOWED_EXT,
  agentDir, userSeg, userDir, allowedDirs, isAllowedPath, displayName, fileStat, listAgentFiles, findAgentFile
};
