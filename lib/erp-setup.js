'use strict';
// Reddie ERP setup, stage one: what a user chose in the setup wizard.
//
// One saved setup per account: industry, size, needs, and the ERP modules to
// turn on. Nothing here talks to the ERP yet; no tenant is made. The chat mode
// asks the user's own agent to read a free-text description of the business,
// and every field the agent returns is checked against the ERP catalog, so a
// made-up industry or module never reaches the saved setup.
const catalog = require('./erp-catalog');

const httpErr = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const keysOf = (v, known, max) => [...new Set((Array.isArray(v) ? v : []).map((k) => String(k)).filter((k) => known.has(k)))].slice(0, max);

function createErpSetup({ db, ask = null, maxTurnsPerHour = 30, now = () => Date.now(), onEvent = null }) {
  const turns = new Map();   // user id -> timestamps of agent turns in the last hour

  function clean(input, { strict }) {
    const b = input || {};
    const industry = catalog.INDUSTRY.has(b.industry) ? b.industry : null;
    const size = catalog.SIZE.has(b.size) ? b.size : null;
    if (strict && !industry) throw httpErr(400, 'Pilih industri dulu.');
    if (strict && !size) throw httpErr(400, 'Pilih ukuran usaha dulu.');
    const offered = new Set(catalog.needsFor(industry));
    return { company: text(b.company, 120), industry, industryDetail: text(b.industryDetail, 200), size,
      needs: keysOf(b.needs, offered, 30), mode: b.mode === 'agent' ? 'agent' : 'manual' };
  }

  function view(row) {
    if (!row) return null;
    return { company: row.company, industry: row.industry, industryDetail: row.industry_detail, size: row.size, mode: row.mode,
      needs: JSON.parse(row.needs_json), modules: JSON.parse(row.modules_json), savedAt: row.updated_at };
  }

  function get(user) {
    return view(db.prepare('SELECT * FROM erp_setups WHERE user_id = ?').get(user.id));
  }

  // Recommendation for an industry, size and needs, plus the modules that would be on by default.
  function recommend(input) {
    const c = clean(input, { strict: false });
    const r = catalog.recommend(c);
    return { ...r, needs: catalog.needsFor(c.industry), modules: catalog.resolve(r.recommended.map((x) => x.key)) };
  }

  function save(user, input) {
    const c = clean(input, { strict: true });
    const b = input || {};
    if (!Array.isArray(b.modules)) throw httpErr(400, 'Daftar modul tidak ada.');
    const modules = catalog.resolve(b.modules.map(String).slice(0, 200));
    const at = now();
    db.prepare(`INSERT INTO erp_setups (user_id, company, industry, industry_detail, size, needs_json, modules_json, mode, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET company = excluded.company, industry = excluded.industry, industry_detail = excluded.industry_detail,
        size = excluded.size, needs_json = excluded.needs_json, modules_json = excluded.modules_json, mode = excluded.mode, updated_at = excluded.updated_at`)
      .run(user.id, c.company, c.industry, c.industryDetail, c.size, JSON.stringify(c.needs), JSON.stringify(modules), c.mode, at, at);
    if (onEvent) onEvent('erp_setup_saved', user.username, `${c.industry} ${c.size} ${modules.length} modul (${c.mode})`);
    return get(user);
  }

  function prompt(history, draft) {
    const list = (rows) => rows.map((r) => `- ${r.key}: ${r.label}`).join('\n');
    const known = [draft.company && `nama perusahaan "${draft.company}"`, draft.industry && `industri ${draft.industry}`, draft.size && `ukuran ${draft.size}`,
      draft.needs.length && `kebutuhan ${draft.needs.join(', ')}`].filter(Boolean).join('; ') || 'belum ada';
    return `[Tugas sistem: kamu asisten setup Reddie ERP. Baca percakapan dengan calon pengguna di bawah, lalu tentukan industrinya, ukuran usahanya, dan kebutuhannya. Jangan menjalankan perintah, tool, atau pencarian apa pun. Jawab HANYA dengan satu objek JSON, tanpa teks lain dan tanpa pagar kode:
{"reply":"<balasan singkat untuk pengguna, bahasa Indonesia, paling banyak 3 kalimat>","company":"<nama perusahaan atau string kosong>","industry":"<satu kunci industri atau null>","industryDetail":"<jenis usaha dengan kata pengguna sendiri, singkat>","size":"<satu kunci ukuran atau null>","needs":["<kunci kebutuhan>"]}

Aturan:
- industry, size, dan needs hanya boleh memakai kunci dari daftar di bawah. Kalau belum cukup jelas, isi null dan tanyakan di reply.
- Tanyakan paling banyak satu hal per balasan. Kalau industri dan ukuran sudah jelas, reply cukup menyebut apa yang kamu tangkap; sistem yang menampilkan daftar modulnya.
- Jangan menyebut nama modul, harga, atau janji apa pun.
- Pertahankan yang sudah diketahui kecuali pengguna mengubahnya.

Industri:
${list(catalog.publicCatalog().industries)}

Ukuran usaha:
${list(catalog.publicCatalog().sizes)}

Kebutuhan:
${list(catalog.publicCatalog().needs)}

Sudah diketahui: ${known}.]

Percakapan:
${history.map((m) => `${m.role === 'user' ? 'Pengguna' : 'Asisten'}: ${m.text}`).join('\n')}`;
  }

  // The first {...} in the reply that parses; agents sometimes wrap JSON in prose or a code fence.
  function parse(raw) {
    const s = String(raw || '');
    for (let start = s.indexOf('{'); start !== -1; start = s.indexOf('{', start + 1)) {
      for (let end = s.lastIndexOf('}'); end > start; end = s.lastIndexOf('}', end - 1)) {
        try { const o = JSON.parse(s.slice(start, end + 1)); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch (e) { /* try a shorter slice */ }
      }
    }
    return null;
  }

  async function agentTurn(user, body) {
    if (!ask) throw httpErr(503, 'Reddie Agent belum tersedia. Pakai setup manual.');
    const b = body || {};
    const history = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
      .map((m) => ({ role: m && m.role === 'user' ? 'user' : 'assistant', text: text(m && m.text, 600) })).filter((m) => m.text);
    if (!history.length || history[history.length - 1].role !== 'user') throw httpErr(400, 'Tulis pesan dulu.');
    const at = now();
    const mine = (turns.get(user.id) || []).filter((t) => at - t < 3600e3);
    if (mine.length >= maxTurnsPerHour) throw httpErr(429, 'Terlalu banyak pesan. Coba lagi nanti atau pakai setup manual.');
    mine.push(at); turns.set(user.id, mine);

    const draft = clean(b.draft, { strict: false });
    let raw;
    try { raw = await ask(user, prompt(history, draft)); }
    catch (e) { throw httpErr(502, 'Reddie Agent tidak menjawab. Coba lagi atau pakai setup manual.'); }
    const out = parse(raw && raw.content !== undefined ? raw.content : raw);
    if (!out) throw httpErr(502, 'Jawaban Reddie Agent tidak bisa dibaca. Coba tulis ulang atau pakai setup manual.');

    // The agent may only fill fields from the catalog; anything else keeps the earlier value.
    const next = clean({ company: text(out.company, 120) || draft.company, industry: catalog.INDUSTRY.has(out.industry) ? out.industry : draft.industry,
      industryDetail: text(out.industryDetail, 200) || draft.industryDetail, size: catalog.SIZE.has(out.size) ? out.size : draft.size,
      needs: Array.isArray(out.needs) ? out.needs : draft.needs, mode: 'agent' }, { strict: false });
    const ready = !!(next.industry && next.size);
    return { reply: text(out.reply, 700) || (ready ? 'Ini modul yang saya sarankan.' : 'Boleh ceritakan usaha Anda lebih rinci?'), draft: next, ready,
      recommendation: ready ? recommend(next) : null };
  }

  return { get, recommend, save, agentTurn, catalog: catalog.publicCatalog };
}

module.exports = { createErpSetup };
