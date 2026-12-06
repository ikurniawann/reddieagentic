// Cara Kerja (EPIC-062): a procedure the owner writes in the console becomes a
// Hermes skill of that agent, so the agent really follows it.
//
//   profiles/<p>/skills/reddie-sop/<name>/SKILL.md   what Hermes reads
//   profiles/<p>/skills/reddie-sop/<name>/sop.json   what the console edits
//
// sop.json is the source: SKILL.md is always written from it. An agent can
// rewrite its own skills (skill_manage), so list() says when SKILL.md no
// longer matches (`drift`) and saving the SOP again puts it back. A removed
// SOP moves to skills-removed/, like a removed agent-made skill.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CATEGORY = 'reddie-sop';
const NAME_RE = /^sop-[a-z0-9][a-z0-9-]{0,47}$/;
const MAX_SOPS = 30;
const MAX_STEPS = 15;
const MAX_NOTES = 10;
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const badRequest = (msg) => httpError(400, msg);

// One line of plain text: no control characters, no line breaks, nothing that
// could close the frontmatter or start a Markdown heading of its own.
function line(v, max, label, { required = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw badRequest(`${label} harus berupa teks`);
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[-#>*\s]+/, '');
  if (required && !s) throw badRequest(`${label} wajib diisi`);
  if (s.length > max) throw badRequest(`${label} maksimal ${max} karakter`);
  return s;
}

function fields(body) {
  if (!body || typeof body !== 'object') throw badRequest('data SOP tidak valid');
  const title = line(body.title, 80, 'Judul SOP', { required: true });
  const purpose = line(body.purpose, 240, 'Tujuan');
  if (!Array.isArray(body.steps) || !body.steps.length) throw badRequest('SOP butuh minimal satu langkah');
  if (body.steps.length > MAX_STEPS) throw badRequest(`maksimal ${MAX_STEPS} langkah`);
  const steps = body.steps.map((s, i) => {
    if (!s || typeof s !== 'object') throw badRequest(`langkah ${i + 1} tidak valid`);
    return { title: line(s.title, 80, `Judul langkah ${i + 1}`, { required: true }), detail: line(s.detail, 400, `Keterangan langkah ${i + 1}`) };
  });
  const rawNotes = body.notes === undefined ? [] : body.notes;
  if (!Array.isArray(rawNotes)) throw badRequest('ketentuan harus berupa daftar');
  const notes = rawNotes.map((n, i) => line(n, 200, `Ketentuan ${i + 1}`)).filter(Boolean);
  if (notes.length > MAX_NOTES) throw badRequest(`maksimal ${MAX_NOTES} ketentuan`);
  return { title, purpose, steps, notes };
}

function slug(title) {
  const s = String(title).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return 'sop-' + (s || 'tanpa-judul');
}

// What the agent reads. The description is what Hermes shows in its skill
// list, so it says when to use the procedure.
function skillText(s) {
  const desc = `SOP dari pemilik akun: ${s.title}.${s.purpose ? ' ' + s.purpose : ''} Ikuti setiap kali tugas ini diminta.`.slice(0, 380);
  return [
    '---', `name: ${s.name}`, `description: ${JSON.stringify(desc)}`, '---', '',
    `# SOP: ${s.title}`, '',
    s.purpose ? `Tujuan: ${s.purpose}\n` : '',
    'Ini prosedur kerja yang ditulis pemilik akun. Kerjakan langkahnya berurutan. Kalau sebuah langkah butuh kemampuan yang belum kamu punya, katakan langkah mana dan ajukan kemampuannya; jangan melompati langkah diam-diam.', '',
    '## Langkah', '',
    ...s.steps.map((st, i) => `${i + 1}. **${st.title}**${st.detail ? ' — ' + st.detail : ''}`), '',
    ...(s.notes.length ? ['## Ketentuan', '', ...s.notes.map((n) => `- ${n}`), ''] : [])
  ].join('\n');
}

const rootOf = (dataDir, profile) => path.join(dataDir, 'profiles', profile, 'skills', CATEGORY);
function writeAtomic(file, content) {
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o664 });
  fs.renameSync(tmp, file);
}
function readOne(root, name) {
  if (!NAME_RE.test(name)) return null;
  let s;
  try { s = JSON.parse(fs.readFileSync(path.join(root, name, 'sop.json'), 'utf8')); } catch (e) { return null; }
  if (!s || s.name !== name || !Array.isArray(s.steps)) return null;
  let onDisk = null;
  try { onDisk = fs.readFileSync(path.join(root, name, 'SKILL.md'), 'utf8'); } catch (e) { /* gone */ }
  return { name, title: String(s.title || name), purpose: String(s.purpose || ''), steps: s.steps, notes: Array.isArray(s.notes) ? s.notes : [],
    updatedAt: s.updatedAt || null, updatedBy: s.updatedBy || null, drift: onDisk !== skillText(s) };
}

function list(dataDir, profile) {
  const root = rootOf(dataDir, profile);
  let names = [];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { return []; }
  return names.map((n) => readOne(root, n)).filter(Boolean).sort((a, b) => a.title.localeCompare(b.title));
}

// name = null makes a new SOP; a name rewrites that one (its name never changes,
// so the agent's memory of it and the on/off switch stay valid).
function save(dataDir, profile, body, { name = null, by = null, now = Date.now() } = {}) {
  if (!fs.existsSync(path.join(dataDir, 'profiles', profile, 'config.yaml'))) throw httpError(404, 'agent tidak ditemukan');
  const f = fields(body);
  const root = rootOf(dataDir, profile);
  if (name) {
    if (!readOne(root, name)) throw httpError(404, 'SOP tidak ditemukan');
  } else {
    if (list(dataDir, profile).length >= MAX_SOPS) throw badRequest(`maksimal ${MAX_SOPS} SOP per agent`);
    const base = slug(f.title);
    name = base;
    for (let i = 2; fs.existsSync(path.join(root, name)); i++) name = `${base.slice(0, 44)}-${i}`;
  }
  const s = { name, ...f, updatedAt: now, updatedBy: by };
  fs.mkdirSync(path.join(root, name), { recursive: true });
  writeAtomic(path.join(root, name, 'sop.json'), JSON.stringify(s, null, 2) + '\n');
  writeAtomic(path.join(root, name, 'SKILL.md'), skillText(s));
  return readOne(root, name);
}

function remove(dataDir, profile, name) {
  const root = rootOf(dataDir, profile);
  if (!readOne(root, name)) throw httpError(404, 'SOP tidak ditemukan');
  const dest = path.join(dataDir, 'profiles', profile, 'skills-removed', `${name}-${Date.now()}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(path.join(root, name), dest);
}

module.exports = { list, save, remove, skillText, CATEGORY, NAME_RE, MAX_STEPS };
