// Second Brain (EPIC-055): a knowledge graph of the viewer's agents. Each
// agent links to its SOUL.md, its skills (Hermes SKILL.md files, enabled ones
// by default), and the Markdown files in its Data Room folder. Skills link to
// their category and to their related_skills; Markdown files link to whatever
// they name with [[...]] or [text](file.md). Content is read only on request,
// one note at a time, and only for what the viewer may see.
const fs = require('fs');
const path = require('path');

const SEG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const MAX_TEXT = 200 * 1024;
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
// "Rencana Q3", "rencana-q3" and "rencana_q3" name the same note.
const norm = (s) => String(s).toLowerCase().replace(/[\s_-]+/g, ' ').trim();

const readText = (file, max = MAX_TEXT) => {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(max);
    const n = fs.readSync(fd, buf, 0, max, 0);
    return buf.toString('utf8', 0, n);
  } finally { fs.closeSync(fd); }
};

// "[a, b]" lists inside a SKILL.md front matter, wherever they sit.
function fmList(fm, key) {
  const m = new RegExp('^\\s*' + key + ':\\s*\\[([^\\]]*)\\]', 'm').exec(fm);
  return m ? m[1].split(',').map((x) => x.trim().replace(/^["'#]|["']$/g, '')).filter(Boolean) : [];
}

// [[Target]], [[Target|alias]], [text](note.md), and #tags of a Markdown text.
function mdRefs(text) {
  const body = String(text).replace(/^---[\s\S]*?\n---\n?/, '').replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  const links = new Set();
  const tags = new Set();
  for (const m of body.matchAll(/!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) links.add(m[1].trim());
  for (const m of body.matchAll(/\[[^\]]*\]\(([^)\s]+?\.md)(?:#[^)]*)?\)/gi)) {
    if (!/^[a-z]+:/i.test(m[1])) { try { links.add(path.basename(decodeURIComponent(m[1])).replace(/\.md$/i, '')); } catch (e) { /* bad escape */ } }
  }
  for (const m of body.matchAll(/(?:^|\s)#([A-Za-zÀ-￿][\w\-/À-￿]*)/g)) tags.add(m[1].toLowerCase());
  return { links: [...links].slice(0, 200), tags: [...tags].slice(0, 50) };
}

// agentsFor(user) -> [{ key, name, color, avatar, profile }] the viewer may see.
// skillsOf(profile) -> [{ name, category, description, enabled }] (lib/agent-capabilities).
// filesOf(profile, user) / fileOf(profile, name, user): the viewer's Data Room files.
function createSecondBrain({ hermesData, agentsFor, skillsOf, filesOf, fileOf }) {
  const profileDir = (profile) => path.join(hermesData, 'profiles', profile);
  const skillFile = (profile, cat, dir) => path.join(profileDir(profile), 'skills', cat, dir, 'SKILL.md');

  // Front matter of SKILL.md files, kept while the file is unchanged.
  const cache = new Map();
  function skillMeta(file) {
    let st;
    try { st = fs.statSync(file); } catch (e) { return null; }
    const hit = cache.get(file);
    if (hit && hit.mtime === st.mtimeMs) return hit.meta;
    let text = '';
    try { text = readText(file, 16 * 1024); } catch (e) { return null; }
    const fm = (/^---\n([\s\S]*?)\n---/.exec(text) || [])[1] || '';
    const name = ((/^name:\s*(.+)$/m.exec(fm) || [])[1] || '').trim().replace(/^["']|["']$/g, '');
    const meta = { name, tags: fmList(fm, 'tags').map((t) => t.toLowerCase()), related: fmList(fm, 'related_skills') };
    cache.set(file, { mtime: st.mtimeMs, meta });
    return meta;
  }

  // The folder of a skill inside a profile, by its catalog name and category.
  function skillDir(profile, cat, name) {
    if (!SEG_RE.test(cat)) return null;
    const root = path.join(profileDir(profile), 'skills', cat);
    if (SEG_RE.test(name) && fs.existsSync(path.join(root, name, 'SKILL.md'))) return name;
    let dirs = [];
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && SEG_RE.test(d.name)); } catch (e) { return null; }
    for (const d of dirs) { const m = skillMeta(path.join(root, d.name, 'SKILL.md')); if (m && m.name === name) return d.name; }
    return null;
  }

  function graph(user, { all = false } = {}) {
    const notes = new Map();
    const note = (id, fields) => {
      if (!notes.has(id)) notes.set(id, { id, links: new Set(), tags: new Set(), agents: new Set(), ...fields });
      return notes.get(id);
    };
    const ghosts = [];
    const byName = new Map();   // lowercase name -> id, for [[links]] and related_skills
    const pendingRelated = [];
    const pendingMd = [];
    const offSkills = new Set();   // skills an agent has but has switched off

    for (const a of agentsFor(user)) {
      const aId = 'agent:' + a.key;
      note(aId, { type: 'agent', name: a.name, color: a.color || null, avatar: a.avatar || null, sub: 'Agent' }).agents.add(a.key);
      byName.set(norm(a.name), aId);

      if (fs.existsSync(path.join(profileDir(a.profile), 'SOUL.md'))) {
        const s = note('soul:' + a.key, { type: 'soul', name: 'SOUL · ' + a.name, sub: 'Kepribadian & instruksi' });
        s.agents.add(a.key); s.links.add(aId);
      }

      for (const k of skillsOf(a.profile) || []) {
        if (!all && !k.enabled) { offSkills.add(norm(k.name)); continue; }
        const dir = skillDir(a.profile, k.category, k.name);
        if (!dir) continue;
        const id = 'skill:' + k.category + '/' + dir;
        const meta = skillMeta(skillFile(a.profile, k.category, dir)) || { tags: [], related: [] };
        const s = note(id, { type: 'skill', name: k.name, sub: k.description || k.category, category: k.category });
        s.agents.add(a.key); s.links.add(aId);
        for (const t of meta.tags) s.tags.add(t);
        byName.set(norm(k.name), id);
        const c = note('cat:' + k.category, { type: 'category', name: k.category, sub: 'Kategori skill' });
        c.agents.add(a.key); s.links.add(c.id);
        for (const r of meta.related) pendingRelated.push([id, r]);
      }

      for (const f of filesOf(a.profile, user) || []) {
        if (!/\.(md|markdown)$/i.test(f.originalName || '')) continue;
        const id = 'file:' + a.key + '/' + f.name;
        const label = String(f.originalName).replace(/\.(md|markdown)$/i, '');
        const n = note(id, { type: 'file', name: label, sub: 'Data Room · ' + a.name });
        n.agents.add(a.key); n.links.add(aId);
        byName.set(norm(label), id);
        let refs = { links: [], tags: [] };
        try { refs = mdRefs(readText(f.path)); } catch (e) { /* unreadable */ }
        for (const t of refs.tags) n.tags.add(t);
        pendingMd.push([id, refs.links]);
      }
    }

    for (const [id, r] of pendingRelated) { const to = byName.get(norm(r)); if (to && to !== id) notes.get(id).links.add(to); }
    for (const [id, targets] of pendingMd) {
      for (const t of targets) {
        const to = byName.get(norm(t));
        if (to && to !== id) notes.get(id).links.add(to);
        else if (!to) ghosts.push(offSkills.has(norm(t)) ? [id, t, 'skill-off'] : [id, t]);
      }
    }
    const list = [...notes.values()].map((n) => ({ ...n, links: [...n.links], tags: [...n.tags], agents: [...n.agents] }));
    return { notes: list, ghosts: ghosts.slice(0, 500), all: !!all };
  }

  // One note's text, if the viewer may see it.
  function read(user, id) {
    const s = String(id || '');
    const mine = agentsFor(user);
    const agent = (key) => mine.find((a) => a.key === key);
    let m;
    if ((m = /^soul:(.+)$/.exec(s))) {
      const a = agent(m[1]);
      if (!a) return null;
      try { return { id: s, name: 'SOUL · ' + a.name, text: readText(path.join(profileDir(a.profile), 'SOUL.md')) }; } catch (e) { return null; }
    }
    if ((m = /^skill:([^/]+)\/([^/]+)$/.exec(s))) {
      if (!SEG_RE.test(m[1]) || !SEG_RE.test(m[2])) return null;
      for (const a of mine) {
        const file = skillFile(a.profile, m[1], m[2]);
        if (fs.existsSync(file)) { const meta = skillMeta(file) || {}; return { id: s, name: meta.name || m[2], text: readText(file) }; }
      }
      return null;
    }
    if ((m = /^file:([^/]+)\/([^/]+)$/.exec(s))) {
      const a = agent(m[1]);
      const f = a && fileOf(a.profile, m[2], user);
      if (!f || !/\.(md|markdown)$/i.test(f.originalName || '')) return null;
      try { return { id: s, name: String(f.originalName).replace(/\.(md|markdown)$/i, ''), text: readText(f.path) }; } catch (e) { return null; }
    }
    if ((m = /^agent:(.+)$/.exec(s))) {
      const a = agent(m[1]);
      return a ? { id: s, name: a.name, text: '' } : null;
    }
    if ((m = /^cat:(.+)$/.exec(s))) return SEG_RE.test(m[1]) ? { id: s, name: m[1], text: '' } : null;
    throw httpError(400, 'id note tidak valid');
  }

  return { graph, read };
}

module.exports = { createSecondBrain, mdRefs, fmList, norm };
