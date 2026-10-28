// Automation (EPIC-020): messages Chat Center sends to a WhatsApp group by
// itself, each with a switch, a group and a time of day (WIB).
//
// Safety, because these reach real people: every switch starts OFF; only an
// admin changes one; the group must be one the bot knows; a period (one WIB
// day) is claimed before sending so a restart or a second tick never sends it
// twice; a run more than 3 hours late is skipped, not sent at an odd hour; a
// failed send is retried at most 3 times; nothing is sent when there is
// nothing to say. "Pratinjau" shows the text, "Kirim ke saya" sends a test to
// the admin's own verified number only.
const WIB_MS = 7 * 3600 * 1000;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const GROUP_RE = /^\d[\d-]*@g\.us$/;
const LATE_MS = 3 * 3600 * 1000;
const MAX_TRIES = 3;
const MAX_LINES = 15;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const badRequest = (msg) => httpError(400, msg);
const wibDate = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const fmtDate = (s) => { const d = new Date(s + 'T00:00:00Z'); return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
// WIB minute of the day -> epoch ms of that time on the WIB calendar day of `ms`.
const todayAt = (ms, hhmm) => Date.parse(wibDate(ms) + 'T00:00:00Z') - WIB_MS + minutesOf(hhmm) * 60000;

function lines(rows) {
  const out = rows.slice(0, MAX_LINES).map((t) => `• ${t.title}${t.who ? ` — _${t.who}_` : ''}`);
  if (rows.length > MAX_LINES) out.push(`…dan ${rows.length - MAX_LINES} lainnya`);
  return out.join('\n');
}
const FOOT = '\n\n_Otomatis dari HG Chat_';

// Each spec: how the text is built from the task list (null = nothing to say).
const SPECS = {
  task_digest: {
    title: 'Ringkasan tugas harian',
    desc: 'Tiap pagi ke grup: tugas yang jatuh tempo hari ini dan yang sudah lewat tenggat. Tidak mengirim apa pun kalau tidak ada.',
    defaultTime: '08:00',
    build({ today, open }) {
      const late = open.filter((t) => t.due_date && t.due_date < today);
      const due = open.filter((t) => t.due_date === today);
      if (!late.length && !due.length) return null;
      const parts = [`☀️ *Tugas hari ini* — ${fmtDate(today)}`];
      if (due.length) parts.push(`*Jatuh tempo hari ini (${due.length})*\n${lines(due)}`);
      if (late.length) parts.push(`*Sudah lewat tenggat (${late.length})*\n${lines(late)}`);
      return parts.join('\n\n') + FOOT;
    }
  },
  task_due_h1: {
    title: 'Pengingat tenggat H-1',
    desc: 'Tiap sore ke grup: tugas yang jatuh tempo besok, supaya sempat disiapkan. Tidak mengirim apa pun kalau tidak ada.',
    defaultTime: '16:00',
    build({ today, open }) {
      const tomorrow = addDays(today, 1);
      const due = open.filter((t) => t.due_date === tomorrow);
      if (!due.length) return null;
      return `⏰ *Besok jatuh tempo* — ${fmtDate(tomorrow)}\n${lines(due)}${FOOT}`;
    }
  }
};

function createAutomation({
  db, onEvent = () => {}, now = () => Date.now(), tickMs = 60000, send = null,
  bridgeUrl = process.env.CHAT_WA_BRIDGE_URL || 'http://127.0.0.1:3010'
}) {
  async function bridgeSend(chatId, message) {
    let res;
    try {
      res = await fetch(bridgeUrl + '/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatId, message }), signal: AbortSignal.timeout(20000) });
    } catch (e) { throw new Error('bot WhatsApp tidak bisa dihubungi'); }
    let data = null; try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (res.status === 503) throw new Error('bot WhatsApp sedang tidak tersambung');
    if (!res.ok || !data || data.success === false) throw new Error('gagal mengirim' + (data && data.error ? ': ' + data.error : ` (HTTP ${res.status})`));
  }
  const deliver = send || bridgeSend;

  const groupName = (chatId) => (db.prepare('SELECT name FROM wa_groups WHERE chat_id = ?').get(chatId) || {}).name || null;
  const knownGroup = (chatId) => GROUP_RE.test(String(chatId)) && !!(db.prepare('SELECT 1 FROM wa_groups WHERE chat_id = ?').get(chatId)
    || db.prepare('SELECT 1 FROM wa_messages WHERE chat_id = ? LIMIT 1').get(chatId));

  for (const [key, s] of Object.entries(SPECS)) {
    db.prepare('INSERT OR IGNORE INTO automations (key, run_time, updated_at) VALUES (?, ?, ?)').run(key, s.defaultTime, now());
  }
  const row = (key) => db.prepare('SELECT * FROM automations WHERE key = ?').get(key);
  function requireKey(key) {
    if (!Object.prototype.hasOwnProperty.call(SPECS, key) || !row(key)) throw httpError(404, 'otomasi tidak ditemukan');
    return SPECS[key];
  }

  function context(t = now()) {
    const open = db.prepare(`SELECT t.title, t.due_date, u.display_name AS who FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
                             WHERE t.status != 'done' AND t.due_date IS NOT NULL ORDER BY t.due_date, t.id`).all();
    return { today: wibDate(t), open };
  }
  const build = (key, t) => SPECS[key].build(context(t));

  function view(key) {
    const r = row(key); const s = SPECS[key];
    return {
      key, title: s.title, description: s.desc, enabled: !!r.enabled, time: r.run_time,
      group: r.chat_id ? { id: r.chat_id, name: groupName(r.chat_id) } : null,
      last: r.last_status ? { at: r.last_at, status: r.last_status, error: r.last_error } : null
    };
  }
  const list = () => ({ automations: Object.keys(SPECS).map(view) });

  function update(user, key, body) {
    requireKey(key);
    if (!body || typeof body !== 'object') throw badRequest('data otomasi tidak valid');
    const cur = row(key);
    let enabled = body.enabled === undefined ? !!cur.enabled : body.enabled;
    if (typeof enabled !== 'boolean') throw badRequest('status harus nyala atau mati');
    let chatId = body.chatId === undefined ? cur.chat_id : body.chatId;
    if (chatId === '') chatId = null;
    if (chatId !== null && !knownGroup(chatId)) throw badRequest('grup tidak dikenal');
    const time = body.time === undefined ? cur.run_time : body.time;
    if (!TIME_RE.test(String(time))) throw badRequest('jam harus berformat JJ:MM');
    if (enabled && !chatId) throw badRequest('pilih grup tujuan sebelum menyalakan');
    // Turning it on after today's time has passed must not fire straight away.
    let lastKey = cur.last_key;
    if ((enabled && !cur.enabled) || time !== cur.run_time) {
      if (now() >= todayAt(now(), time)) lastKey = wibDate(now());
      else if (lastKey === wibDate(now())) lastKey = null;
    }
    db.prepare('UPDATE automations SET enabled = ?, chat_id = ?, run_time = ?, last_key = ?, updated_by = ?, updated_at = ? WHERE key = ?')
      .run(enabled ? 1 : 0, chatId, time, lastKey, user.id, now(), key);
    onEvent('automation_changed', user.username, `${key}: ${enabled ? 'nyala' : 'mati'} · ${time}${chatId ? ' → ' + (groupName(chatId) || chatId) : ''}`);
    return view(key);
  }

  function preview(key) {
    requireKey(key);
    return { text: build(key) };
  }

  // A test goes to the admin's own verified number, never to the group.
  async function sendTest(user, key) {
    requireKey(key);
    const p = db.prepare('SELECT wa_number FROM user_profiles WHERE user_id = ?').get(user.id);
    if (!p || !p.wa_number) throw badRequest('belum ada nomor WhatsApp terverifikasi di Profil');
    const text = build(key) || `(Contoh) Saat ini tidak ada tugas yang cocok, jadi otomasi "${SPECS[key].title}" tidak akan mengirim apa pun.${FOOT}`;
    try { await deliver(p.wa_number + '@s.whatsapp.net', '🧪 *Uji coba — hanya dikirim ke Anda*\n\n' + text); }
    catch (e) { throw httpError(502, e.message); }
    return { ok: true };
  }

  function finish(key, period, status, error, at) {
    db.prepare('UPDATE automations SET last_key = ?, last_at = ?, last_status = ?, last_error = ? WHERE key = ?')
      .run(period, at, status, error, key);
  }

  let ticking = null;
  function tick() {
    if (ticking) return ticking;
    ticking = (async () => {
      const t = now();
      const today = wibDate(t);
      for (const key of Object.keys(SPECS)) {
        const r = row(key);
        if (!r.enabled || !r.chat_id || r.last_key === today) continue;
        const due = todayAt(t, r.run_time);
        if (t < due) continue;
        if (t - due > LATE_MS) { finish(key, today, 'skipped', 'terlewat: server tidak berjalan pada jamnya', t); continue; }
        const tries = r.tries_key === today ? r.tries : 0;
        if (tries >= MAX_TRIES) continue;
        db.prepare('UPDATE automations SET tries_key = ?, tries = ? WHERE key = ?').run(today, tries + 1, key);
        try {
          if (!knownGroup(r.chat_id)) throw new Error('grup tidak dikenal lagi');
          const text = build(key, t);
          if (!text) { finish(key, today, 'skipped', null, t); continue; }
          await deliver(r.chat_id, text);
          finish(key, today, 'sent', null, t);
          onEvent('automation_sent', null, `${key} → ${groupName(r.chat_id) || r.chat_id}`);
        } catch (e) {
          const msg = String(e.message || e).slice(0, 200);
          db.prepare('UPDATE automations SET last_at = ?, last_status = ?, last_error = ? WHERE key = ?').run(t, 'error', msg, key);
          if (tries + 1 >= MAX_TRIES) onEvent('automation_failed', null, `${key}: ${msg}`);
        }
      }
    })().catch((err) => console.error('automation tick:', err)).finally(() => { ticking = null; });
    return ticking;
  }
  let timer = null;
  function start() { if (!timer) { timer = setInterval(tick, tickMs); timer.unref(); setTimeout(tick, 5000).unref(); } }
  function stop() { clearInterval(timer); timer = null; }

  return { list, update, preview, sendTest, tick, start, stop, SPECS };
}

module.exports = { createAutomation, SPECS };
