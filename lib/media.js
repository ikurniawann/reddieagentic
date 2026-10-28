// Per-agent attachment storage (EPIC-004).
//
// Layout: <mediaDir>/<agentId>/<slug>---<uuid>.<ext>
//
// Files uploaded in a conversation with an agent, and files that agent
// produces, live in that agent's own folder. Files written before this split
// stay readable at the <mediaDir> root, so old attachment paths keep working.
const fs = require('fs');
const path = require('path');

const UPLOAD_NAME_RE = /^[A-Za-z0-9._-]+---[0-9a-f-]{36}\.[a-z0-9]{1,8}$/;
const AGENT_ID_RE = /^[a-z0-9_-]+$/;

function agentDir(mediaDir, agentId) {
  if (!AGENT_ID_RE.test(String(agentId || ''))) return null;
  return path.join(path.resolve(mediaDir), agentId);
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
  return allowedDirs(mediaDir, agents).includes(path.dirname(file));
}

// What the files page shows for one agent. Newest first; unreadable or
// oddly-named entries are skipped rather than failing the whole listing.
function listAgentFiles(mediaDir, agentId) {
  const dir = agentDir(mediaDir, agentId);
  if (!dir) return [];
  let names;
  try { names = fs.readdirSync(dir); } catch (err) { return []; }
  const out = [];
  for (const name of names) {
    if (!UPLOAD_NAME_RE.test(name)) continue;
    let st;
    try { st = fs.statSync(path.join(dir, name)); } catch (err) { continue; }
    if (!st.isFile()) continue;
    out.push({
      name,
      // The display name is what the uploader called it, before the uuid.
      originalName: name.slice(0, name.indexOf('---')) + path.extname(name),
      size: st.size,
      modified: st.mtimeMs
    });
  }
  return out.sort((a, b) => b.modified - a.modified);
}

module.exports = { UPLOAD_NAME_RE, AGENT_ID_RE, agentDir, allowedDirs, isAllowedPath, listAgentFiles };
