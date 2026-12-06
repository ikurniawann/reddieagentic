// Agent capabilities (EPIC-040): what a console agent's Hermes profile may do,
// switched per agent from the Multi Agent page. Today one switch: "web"
// (search and read web pages), which adds or removes the `web` toolset in the
// profile's platform_toolsets.api_server list. Hermes reads the profile config
// each turn, so no restart is needed. Web search uses Hermes' keyless free tier
// (Exa/Parallel/Firecrawl/Keenable public endpoints) unless a key is set.
//
// Only this block is touched:
//   platform_toolsets:
//     api_server:
//       - file
//       ...
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CAPS = { web: 'web' };   // capability -> Hermes toolset
const NAME_RE = /^[a-z][a-z0-9-]{1,40}$/;

function configPath(dataDir, profile) {
  if (!NAME_RE.test(String(profile))) throw new Error('nama profil tidak valid');
  return path.join(dataDir, 'profiles', profile, 'config.yaml');
}

// The api_server toolset list: { start, end, items } (line indexes), or null.
function findList(lines) {
  const pt = lines.findIndex((l) => /^platform_toolsets:\s*$/.test(l));
  if (pt < 0) return null;
  let i = pt + 1;
  while (i < lines.length && /^\s/.test(lines[i]) && !/^  api_server:\s*$/.test(lines[i])) i++;
  if (i >= lines.length || !/^  api_server:\s*$/.test(lines[i])) return null;
  const start = i + 1;
  let end = start;
  const items = [];
  while (end < lines.length && /^    - \S/.test(lines[end])) { items.push(lines[end].replace(/^    - /, '').trim()); end++; }
  return { start, end, items };
}

function read(dataDir, profile) {
  let text;
  try { text = fs.readFileSync(configPath(dataDir, profile), 'utf8'); } catch (e) { return null; }
  const list = findList(text.split('\n'));
  if (!list) return null;
  const out = {};
  for (const [cap, toolset] of Object.entries(CAPS)) out[cap] = list.items.includes(toolset);
  return out;
}

function set(dataDir, profile, cap, on) {
  const toolset = CAPS[cap];
  if (!toolset) throw new Error('kemampuan tidak dikenal');
  const file = configPath(dataDir, profile);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const list = findList(lines);
  if (!list) throw new Error('config profil tidak dikenali');
  const has = list.items.includes(toolset);
  if (has === !!on) return read(dataDir, profile);
  if (on) lines.splice(list.end, 0, '    - ' + toolset);
  else lines.splice(list.start + list.items.indexOf(toolset), 1);
  const st = fs.statSync(file);
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, lines.join('\n'), { mode: st.mode & 0o777 });
  try { fs.chownSync(tmp, st.uid, st.gid); } catch (e) { /* not root: keeps ours */ }
  fs.renameSync(tmp, file);
  return read(dataDir, profile);
}

/* ── skills (EPIC-041) ──
   The profile's skills live in profiles/<p>/skills/<category>/<name>/SKILL.md.
   A skill that ships scripts or needs credential files runs code, which needs
   the terminal toolset these agents do not have: it is listed as such and kept
   disabled. The rest can be switched; disabled ones go into skills.disabled,
   in a block of the profile config this app owns (between markers). */
const SK_START = '# >>> reddie-skills (EPIC-041, dikelola aplikasi Reddie) >>>';
const SK_END = '# <<< reddie-skills <<<';
const ESSENTIAL = new Set(['hermes-agent']);
// Checked against what these agents have (file, memory, session_search,
// skills, todo, optional web, Local Connection): instruction-only skills that
// work as they are, skills that need web access, and skills that need a
// connection Reddie does not offer yet. Anything else (and any skill whose
// files say it runs scripts or needs credentials) needs a terminal.
const READY = new Set(['humanizer', 'songwriting-and-ai-music', 'baoyu-infographic', 'claude-design', 'architecture-diagram',
  'popular-web-designs', 'p5js', 'document-to-action-items', 'meeting-action-items', 'weekly-review-planning', 'local-pc-file-access']);
const NEEDS_WEB = new Set(['competitor-news-monitor', 'product-price-monitor', 'grounded-citations', 'blocked-page-recovery']);
const NEEDS_CONNECTION = new Map([['email-inbox-triage', 'google']]);
const BUILTIN_TERMINAL = new Set(['apple-notes', 'apple-reminders', 'findmy', 'imessage', 'claude-code', 'codex', 'computer-use', 'ascii-video',
  'manim-video', 'sdlc-review', 'himalaya', 'youtube-content', 'obsidian', 'google-workspace', 'maps', 'microsoft-office', 'pdf',
  'teams-meeting-pipeline', 'arxiv', 'xurl', 'codebase-inspection', 'dogfood', 'github', 'requesting-code-review', 'simplify-code',
  'spike', 'systematic-debugging', 'test-driven-development']);

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  const out = {};
  if (!m) return out;
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

function skillCatalog(dataDir, profile) {
  const root = path.join(path.dirname(configPath(dataDir, profile)), 'skills');
  const out = [];
  let cats = [];
  try { cats = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')); } catch (e) { return out; }
  // EPIC-060: Hermes lists the skills it ships in .bundled_manifest ("name:hash"
  // lines). Any other skill in the folder was written by the agent itself.
  let bundled = null;
  try { bundled = new Set(fs.readFileSync(path.join(root, '.bundled_manifest'), 'utf8').split('\n').map((l) => l.split(':')[0].trim()).filter(Boolean)); } catch (e) { /* none */ }
  for (const c of cats) {
    let names = [];
    try { names = fs.readdirSync(path.join(root, c.name), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')); } catch (e) { continue; }
    for (const n of names) {
      const dir = path.join(root, c.name, n.name);
      let text;
      try { text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'); } catch (e) { continue; }
      const fm = frontmatter(text);
      const name = fm.name || n.name;
      const runsCode = fs.existsSync(path.join(dir, 'scripts')) || /^required_credential_files:/m.test(text) ||
        /^required_environment_variables:/m.test(text) || /requires_toolsets:.*terminal/.test(text) || /^platforms: \[macos\]/m.test(text);
      // status: ready | web | connection | terminal | essential
      const status = ESSENTIAL.has(name) ? 'essential' : READY.has(name) ? 'ready' : NEEDS_WEB.has(name) ? 'web'
        : NEEDS_CONNECTION.has(name) ? 'connection' : BUILTIN_TERMINAL.has(name) || runsCode ? 'terminal' : 'ready';
      out.push({
        name, category: c.name, description: (fm.description || '').slice(0, 200), status,
        // EPIC-062: a procedure written in the console (lib/agent-sop.js) is neither.
        origin: c.name === 'reddie-sop' ? 'sop' : bundled && !bundled.has(n.name) && !bundled.has(name) ? 'agent' : 'bundled',
        connection: NEEDS_CONNECTION.get(name) || null,
        needsTerminal: status === 'terminal' || status === 'connection',
        essential: status === 'essential'
      });
    }
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

function readDisabled(text) {
  const a = text.indexOf(SK_START);
  const b = text.indexOf(SK_END);
  if (a === -1 || b < a) return null;
  return text.slice(a, b).split('\n').filter((l) => /^    - /.test(l)).map((l) => l.replace(/^    - /, '').trim());
}

// Skills with their switch state. User choices = what is disabled minus the
// skills that need a terminal (those are always off).
function skills(dataDir, profile) {
  const file = configPath(dataDir, profile);
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
  const disabled = new Set(readDisabled(text) || []);
  return skillCatalog(dataDir, profile).map((k) => ({ ...k, enabled: k.essential || (!k.needsTerminal && !disabled.has(k.name)) }));
}

function writeSkillsBlock(file, disabledList) {
  const text = fs.readFileSync(file, 'utf8');
  // EPIC-060: every skill an agent writes itself goes through Hermes' safety scan.
  const block = [SK_START, 'skills:', '  guard_agent_created: true', '  disabled:', ...disabledList.map((n) => '    - ' + n), SK_END].join('\n');
  const a = text.indexOf(SK_START);
  const b = text.indexOf(SK_END);
  let next;
  if (a !== -1 && b > a) next = text.slice(0, a) + block + text.slice(b + SK_END.length);
  else if (/^skills:/m.test(text)) throw new Error('config profil sudah punya bagian skills sendiri');
  else next = text.replace(/\n*$/, '\n\n') + block + '\n';
  if (next === text) return;
  const st = fs.statSync(file);
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, next, { mode: st.mode & 0o777 });
  try { fs.chownSync(tmp, st.uid, st.gid); } catch (e) { /* not root */ }
  fs.renameSync(tmp, file);
}

// Switch one skill (or apply only the terminal rule when name is null).
function setSkill(dataDir, profile, name, on) {
  const file = configPath(dataDir, profile);
  const cat = skillCatalog(dataDir, profile);
  const known = new Map(cat.map((k) => [k.name, k]));
  if (name !== null) {
    const k = known.get(name);
    if (!k) throw Object.assign(new Error('skill tidak ditemukan'), { status: 404 });
    if (k.essential) throw Object.assign(new Error('skill ini selalu aktif'), { status: 400 });
    if (k.needsTerminal && on) throw Object.assign(new Error(k.status === 'connection' ? 'skill ini butuh koneksi yang belum tersedia' : 'skill ini menjalankan skrip dan butuh terminal, yang belum didukung'), { status: 400 });
  }
  const text = fs.readFileSync(file, 'utf8');
  const disabled = new Set((readDisabled(text) || []).filter((n) => known.has(n)));
  for (const k of cat) if (k.needsTerminal && !k.essential) disabled.add(k.name);
  if (name !== null) { if (on) disabled.delete(name); else disabled.add(name); }
  writeSkillsBlock(file, [...disabled].sort());
  return skills(dataDir, profile);
}

// A profile made from the console never got Hermes' bundled skills (Hermes
// seeds them only for profiles its own CLI creates). Copies the template
// profile's skills, with their sync manifest so Hermes keeps updating them,
// into a profile whose skills folder has none. Returns true when it copied.
function seedSkills(dataDir, profile, template) {
  if (profile === template) return false;
  const dst = path.join(path.dirname(configPath(dataDir, profile)), 'skills');
  const src = path.join(path.dirname(configPath(dataDir, template)), 'skills');
  let have = [];
  try { have = fs.readdirSync(dst, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')); } catch (e) { /* none */ }
  if (have.length) return false;
  let entries;
  try { entries = fs.readdirSync(src, { withFileTypes: true }); } catch (e) { return false; }
  fs.mkdirSync(dst, { recursive: true });
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith('.')) fs.cpSync(path.join(src, e.name), path.join(dst, e.name), { recursive: true, errorOnExist: false });
    else if (e.name === '.bundled_manifest') fs.copyFileSync(path.join(src, e.name), path.join(dst, e.name));
  }
  return true;
}

// EPIC-060: a skill the agent wrote itself, taken away from the console. It is
// moved next to the skills folder (skills-removed/), never deleted, so a person
// can put it back by hand.
function removeSkill(dataDir, profile, name) {
  const k = skillCatalog(dataDir, profile).find((x) => x.name === name);
  if (!k) throw Object.assign(new Error('skill tidak ditemukan'), { status: 404 });
  if (k.origin !== 'agent') throw Object.assign(new Error('skill bawaan tidak bisa dihapus; matikan saja'), { status: 400 });
  const base = path.dirname(configPath(dataDir, profile));
  const root = path.join(base, 'skills');
  const dir = fs.readdirSync(path.join(root, k.category), { withFileTypes: true })
    .map((d) => path.join(root, k.category, d.name))
    .find((d) => { try { return (frontmatter(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8')).name || path.basename(d)) === name; } catch (e) { return false; } });
  if (!dir) throw Object.assign(new Error('skill tidak ditemukan'), { status: 404 });
  const dest = path.join(base, 'skills-removed', `${path.basename(dir)}-${Date.now()}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(dir, dest);
  return skills(dataDir, profile);
}

module.exports = { read, set, CAPS, findList, skills, setSkill, skillCatalog, seedSkills, removeSkill };
