// EPIC-031: the console's home page summary, and the Markdown renderer for
// agent replies (browser code in trial/live-chat.js, run here in a sandbox).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { startServer, startFakeGateway, tempDir } = require('./helpers');
const { startOfWibDay } = require('../lib/console-summary');

// --- Markdown ---------------------------------------------------------------

function loadMd() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-chat.js'), 'utf8');
  const pick = (name) => {
    const start = src.indexOf(`function ${name}(`);
    let depth = 0;
    for (let i = src.indexOf('{', start); i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
    }
    throw new Error('not found: ' + name);
  };
  const esc = "const esc=s=>String(s??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));";
  const ctx = {};
  vm.runInNewContext(esc + pick('liveMdInline') + pick('liveMd') + ';this.md=liveMd;', ctx);
  return ctx.md;
}
const md = loadMd();

test('Markdown: bold, lists, headings, code, tables', () => {
  const out = md('# Judul\nIni **penting** dan `kode`.\n\n- satu\n- dua\n\n1. a\n2. b\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\nx < y\n```');
  assert.match(out, /<p class="md-h md-h1"><b>Judul<\/b><\/p>/);
  assert.match(out, /<b>penting<\/b>/);
  assert.match(out, /<code>kode<\/code>/);
  assert.match(out, /<ul><li>satu<\/li><li>dua<\/li><\/ul>/);
  assert.match(out, /<ol><li>a<\/li><li>b<\/li><\/ol>/);
  assert.match(out, /<tr><th>A<\/th><th>B<\/th><\/tr><tr><td class="n">1<\/td><td class="n">2<\/td><\/tr>/);
  assert.match(out, /<pre><code>x &lt; y<\/code><\/pre>/);
});

test('Markdown: bullets under a numbered item nest, so the numbering goes on', () => {
  const out = md('Pembuka.\n\n1. Metodologi\n\n- Waterfall\n- Agile\n\n2. Jenis proyek\n\n- Aplikasi\n  - Web\n\n3. Struktur');
  assert.match(out, /<p>Pembuka\.<\/p><ol><li>Metodologi<ul><li>Waterfall<\/li><li>Agile<\/li><\/ul><\/li><li>Jenis proyek<ul><li>Aplikasi<\/li><li>Web<\/li><\/ul><\/li><li>Struktur<\/li><\/ol>/);
  // A list that starts later keeps its number; an indented bullet nests; a wrapped line joins its item.
  assert.match(md('3. tiga\n4. empat'), /<ol start="3"><li>tiga<\/li><li>empat<\/li><\/ol>/);
  assert.match(md('- a\n  - b\n- c'), /<ul><li>a<ul><li>b<\/li><\/ul><\/li><li>c<\/li><\/ul>/);
  assert.match(md('- satu\n  lanjutannya\n\nParagraf'), /<ul><li>satu lanjutannya<\/li><\/ul><p>Paragraf<\/p>/);
  assert.match(md('## Sub'), /class="md-h md-h2"/);
});

test('Markdown: a table without outer pipes or a rule line is still a table', () => {
  const out = md('Data:\n\nNo | Negara | Penduduk\n1 | Indonesia | 287,89\n2 | Filipina | 117,72\nTotal | 405,61\n\nSelesai.');
  assert.match(out, /<p>Data:<\/p><div class="md-tw"><table><tr><th>No<\/th><th>Negara<\/th><th>Penduduk<\/th><\/tr><tr><td class="n">1<\/td><td>Indonesia<\/td><td class="n">287,89<\/td><\/tr>/);
  assert.match(out, /<tr><td colspan="2">Total<\/td><td class="n">405,61<\/td><\/tr><\/table><\/div><p>Selesai\.<\/p>/);
  // One line with pipes is a sentence, not a table; a rule line without outer pipes is dropped.
  assert.match(md('Pilih a | b | c sesuai kebutuhan.'), /<p>Pilih a \| b \| c sesuai kebutuhan\.<\/p>/);
  assert.ok(!md('A | B | C\n--- | --- | ---\n1 | 2 | 3').includes('---'));
});

test('Markdown: nothing from the reply becomes live HTML or a non-http link', () => {
  const out = md('<img src=x onerror=alert(1)> **<script>x</script>**\n[klik](javascript:alert(1)) [ok](https://reddie.id/a?b=1&c=2) <a href="x">a</a>');
  assert.ok(!/<img|<script|<a href="x"/.test(out), out);
  assert.ok(!out.includes('href="javascript'), out);
  assert.match(out, /<a href="https:\/\/reddie.id\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">ok<\/a>/);
  assert.ok(!md('[x](https://a.id" onclick="y)').includes('onclick="'), 'a quote cannot leave the href');
});

test('the WIB day starts at 00:00 WIB', () => {
  assert.strictEqual(startOfWibDay(Date.parse('2026-11-29T23:30:00+07:00')), Date.parse('2026-11-29T00:00:00+07:00'));
  assert.strictEqual(startOfWibDay(Date.parse('2026-11-29T00:10:00+07:00')), Date.parse('2026-11-29T00:00:00+07:00'));
});

// --- summary endpoint ---------------------------------------------------------

const A = { username: 'ilham', displayName: 'Ilham', password: 'ilham-password-1', role: 'admin' };
const B = { username: 'irfan', displayName: 'Irfan', password: 'irfan-password-1' };

test('the summary counts real data and shows the viewer only their own chats and visible files', async () => {
  const gw = await startFakeGateway();
  const media = tempDir();
  const srv = await startServer([A, B], { CHAT_HERMES_URL: gw.url, CHAT_AGENTS: 'dave,reddie', CHAT_MEDIA_DIR: media });
  try {
    const a = (await srv.login('ilham', A.password)).cookie;
    const b = (await srv.login('irfan', B.password)).cookie;
    const empty = (await srv.json(a, 'GET', '/api/console/summary')).body;
    assert.deepStrictEqual(empty.today, { answers: 0, questions: 0 });
    assert.deepStrictEqual(empty.activity, []);

    const ca = (await srv.json(a, 'POST', '/api/conversations', { agentId: 'reddie' })).body.conversation;
    await srv.json(a, 'POST', `/api/conversations/${ca.id}/messages`, { text: 'Rahasia Ilham' });
    const cb = (await srv.json(b, 'POST', '/api/conversations', { agentId: 'dave' })).body.conversation;
    await srv.json(b, 'POST', `/api/conversations/${cb.id}/messages`, { text: 'Rahasia Irfan' });
    // A private upload of Irfan's.
    const up = await fetch(srv.base + '/upload', { method: 'POST', headers: { cookie: b, 'X-Upload-Name': 'gaji.txt', 'X-Upload-Agent': 'dave' }, body: 'x' });
    const stored = (await up.json()).path.split('/').pop();
    await srv.json(b, 'PATCH', `/api/agents/dave/files/${stored}`, { private: true });

    const s = (await srv.json(a, 'GET', '/api/console/summary')).body;
    assert.deepStrictEqual(s.today, { answers: 2, questions: 2 }, 'team-wide counts');
    assert.strictEqual(s.conversations, 1, 'own conversations only');
    assert.strictEqual(s.files.total, 0, "someone else's private file is not counted");
    const titles = s.activity.map((x) => x.title).join(' | ');
    assert.match(titles, /Rahasia Ilham/);
    assert.doesNotMatch(titles, /Rahasia Irfan|gaji/);

    const sb = (await srv.json(b, 'GET', '/api/console/summary')).body;
    assert.strictEqual(sb.files.total, 1);
    assert.match(sb.activity.map((x) => x.title).join(' | '), /gaji\.txt/);
    assert.strictEqual((await srv.request('/api/console/summary')).status, 401);
  } finally { await srv.stop(); await gw.close(); }
});
