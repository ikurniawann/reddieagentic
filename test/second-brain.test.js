// EPIC-055: Second Brain — the graph of agents, SOUL, skills and Data Room notes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir, startServer } = require('./helpers');
const { createSecondBrain, mdRefs, fmList } = require('../lib/second-brain');

function world() {
  const dir = tempDir();
  const put = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
  put('profiles/reddie/SOUL.md', '# Reddie\nNamamu Reddie.');
  put('profiles/reddie/skills/productivity/notes/SKILL.md', '---\nname: notes\nmetadata:\n  hermes:\n    tags: [Notes, Markdown]\n    related_skills: [planner]\n---\nCatat.');
  put('profiles/reddie/skills/productivity/planner-dir/SKILL.md', '---\nname: planner\n---\nRencana.');
  put('profiles/reddie/skills/web/browse/SKILL.md', '---\nname: browse\n---\nWeb.');
  put('profiles/sari-1a2b/SOUL.md', '# Sari');
  put('profiles/sari-1a2b/skills/productivity/notes/SKILL.md', '---\nname: notes\n---\nCatat.');
  put('profiles/other-9z9z/SOUL.md', '# Rahasia orang lain');
  const md = put('media/reddie/ilham/rapat---00000000-0000-0000-0000-000000000001.md',
    '# Rapat\nLihat [[notes]] dan [[Belum Ada]] dan [[browse]] serta [plan](planner.md). #rapat #q3\n```\n[[DiKode]]\n```\n[web](https://x.id/a.md)');
  const agents = [
    { key: 'main', name: 'Reddie', color: null, avatar: null, profile: 'reddie' },
    { key: 'p_aaaa1111', name: 'Sari', color: '#7c3aed', avatar: null, profile: 'sari-1a2b' }
  ];
  const skills = {
    reddie: [{ name: 'notes', category: 'productivity', description: 'Catatan', enabled: true }, { name: 'planner', category: 'productivity', description: 'Rencana', enabled: true }, { name: 'browse', category: 'web', description: 'Web', enabled: false }],
    'sari-1a2b': [{ name: 'notes', category: 'productivity', description: 'Catatan', enabled: true }]
  };
  const files = { reddie: [{ name: 'rapat---00000000-0000-0000-0000-000000000001.md', originalName: 'Rapat Q3.md', path: md }, { name: 'x---00000000-0000-0000-0000-000000000002.pdf', originalName: 'x.pdf', path: md }] };
  return createSecondBrain({
    hermesData: dir,
    agentsFor: () => agents,
    skillsOf: (p) => skills[p] || [],
    filesOf: (p) => files[p] || [],
    fileOf: (p, name) => (files[p] || []).find((f) => f.name === name) || null
  });
}
const byId = (g) => new Map(g.notes.map((n) => [n.id, n]));

test('Markdown links and tags are found; code and web links are not', () => {
  const r = mdRefs('Lihat [[A|alias]] [[B#bagian]] [x](c.md) [w](https://x/d.md) #tag-satu\n```\n[[E]] #f\n```');
  assert.deepStrictEqual(r.links.sort(), ['A', 'B', 'c']);
  assert.deepStrictEqual(r.tags, ['tag-satu']);
  assert.deepStrictEqual(fmList('  tags: [A, "B"]\n', 'tags'), ['A', 'B']);
  const { norm } = require('../lib/second-brain');
  assert.strictEqual(norm('Rencana Q3'), norm('rencana-q3'));
  assert.strictEqual(norm('google_workspace'), norm('Google Workspace'));
});

test('each agent links to its SOUL, its enabled skills and its Markdown files', () => {
  const g = world().graph({});
  const n = byId(g);
  assert.ok(n.get('soul:main').links.includes('agent:main'));
  assert.ok(n.get('soul:p_aaaa1111').links.includes('agent:p_aaaa1111'));
  const notes = n.get('skill:productivity/notes');
  assert.deepStrictEqual(notes.agents.sort(), ['main', 'p_aaaa1111'], 'a shared skill is one node');
  assert.ok(notes.links.includes('cat:productivity'));
  assert.ok(notes.links.includes('skill:productivity/planner-dir'), 'related_skills by name, folder name may differ');
  assert.deepStrictEqual(notes.tags.sort(), ['markdown', 'notes']);
  assert.ok(!n.has('skill:web/browse'), 'a disabled skill stays out by default');
  const file = n.get('file:main/rapat---00000000-0000-0000-0000-000000000001.md');
  assert.strictEqual(file.name, 'Rapat Q3');
  assert.ok(file.links.includes('agent:main'));
  assert.ok(file.links.includes('skill:productivity/notes'), '[[notes]] reaches the skill');
  assert.ok(file.links.includes('skill:productivity/planner-dir'), '[plan](planner.md) too');
  assert.deepStrictEqual(file.tags.sort(), ['q3', 'rapat']);
  assert.deepStrictEqual(g.ghosts, [[file.id, 'Belum Ada'], [file.id, 'browse', 'skill-off']], 'a link to a switched-off skill says so');
  assert.ok(![...n.keys()].some((k) => k.endsWith('.pdf')), 'only Markdown files');
  assert.ok(world().graph({}, { all: true }).notes.some((x) => x.id === 'skill:web/browse'), 'all=1 shows every skill');
});

test('a note is read only when it belongs to the viewer\'s agents', () => {
  const b = world();
  assert.match(b.read({}, 'soul:main').text, /Namamu Reddie/);
  assert.match(b.read({}, 'skill:productivity/notes').text, /Catat\./);
  assert.match(b.read({}, 'file:main/rapat---00000000-0000-0000-0000-000000000001.md').text, /# Rapat/);
  assert.strictEqual(b.read({}, 'soul:p_other'), null, 'not one of the viewer\'s agents');
  assert.strictEqual(b.read({}, 'skill:..%2F..\/SOUL.md'), null);
  assert.strictEqual(b.read({}, 'skill:../secret'), null);
  assert.strictEqual(b.read({}, 'file:main/x---00000000-0000-0000-0000-000000000002.pdf'), null, 'Markdown only');
  assert.strictEqual(b.read({}, 'file:p_aaaa1111/rapat---00000000-0000-0000-0000-000000000001.md'), null, 'the file belongs to another agent');
  assert.throws(() => b.read({}, 'bogus'), (e) => e.status === 400);
});

test('the routes need a login and stay inside the trial allow-list', async () => {
  const srv = await startServer([{ username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' }], { CHAT_AGENTS: 'reddie' });
  try {
    assert.strictEqual((await srv.request('/api/brain')).status, 401);
    const { cookie } = await srv.login('ilham', 'ilham-password-1');
    const r = await srv.json(cookie, 'GET', '/api/brain');
    assert.strictEqual(r.status, 200);
    assert.ok(Array.isArray(r.body.notes));
  } finally { await srv.stop(); }
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'), /\/\^\\\/api\\\/brain\(\\\/\|\$\)\//);
});
