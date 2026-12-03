// Access per allowed person on Telegram and WhatsApp (EPIC-051). The owner of
// a bot chooses, for each person on the allowed list: which agent answers them
// (private chats only), whether the agent may reach the owner's PC for them,
// whether they get files the agent makes, and a daily message limit.
// No row means the defaults below, which are what allowed people had before.
const WIB_MS = 7 * 3600 * 1000;
const startOfWibDay = (ms) => { const d = new Date(ms + WIB_MS); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - WIB_MS; };
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const DEFAULTS = Object.freeze({ personaId: null, local: false, files: true, dailyLimit: null });
const MAX_LIMIT = 1000;

function createChannelAccess({ db, channel, now = () => Date.now() }) {
  const view = (r) => r ? { personaId: r.persona_id || null, local: !!r.local, files: !!r.files, dailyLimit: r.daily_limit || null } : { ...DEFAULTS };

  function get(userId, who) {
    return view(db.prepare('SELECT * FROM channel_access WHERE user_id = ? AND channel = ? AND who = ?').get(userId, channel, String(who)));
  }

  // Every allowed entry with its access, for the console.
  function forList(userId, list) {
    const rows = new Map(db.prepare('SELECT * FROM channel_access WHERE user_id = ? AND channel = ?').all(userId, channel).map((r) => [r.who, r]));
    return Object.fromEntries(list.map((w) => [w, view(rows.get(String(w)))]));
  }

  // choices: the account's agents (agentChoices); personaId must be one of them.
  function set(userId, who, body, choices) {
    if (!body || typeof body !== 'object') throw httpError(400, 'Data akses tidak valid.');
    const cur = get(userId, who);
    const pick = (k) => (body[k] === undefined ? cur[k] : body[k]);
    const a = { personaId: pick('personaId'), local: pick('local'), files: pick('files'), dailyLimit: pick('dailyLimit') };
    if (a.personaId === '') a.personaId = null;
    if (a.personaId !== null && !(choices || []).some((c) => c.personaId === String(a.personaId))) throw httpError(400, 'Agent tidak ditemukan atau sedang nonaktif.');
    if (typeof a.local !== 'boolean' || typeof a.files !== 'boolean') throw httpError(400, 'Akses PC dan file harus ya atau tidak.');
    if (a.dailyLimit === '' || a.dailyLimit === 0) a.dailyLimit = null;
    if (a.dailyLimit !== null && !(Number.isInteger(a.dailyLimit) && a.dailyLimit > 0 && a.dailyLimit <= MAX_LIMIT)) throw httpError(400, `Batas pesan harus 1 sampai ${MAX_LIMIT}, atau kosong untuk tanpa batas.`);
    db.prepare(`INSERT INTO channel_access (user_id, channel, who, persona_id, local, files, daily_limit, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, channel, who) DO UPDATE SET persona_id = excluded.persona_id, local = excluded.local, files = excluded.files,
                daily_limit = excluded.daily_limit, updated_at = excluded.updated_at`)
      .run(userId, channel, String(who), a.personaId === null ? null : String(a.personaId), a.local ? 1 : 0, a.files ? 1 : 0, a.dailyLimit, now());
    return get(userId, who);
  }

  // Entries no longer on the allowed list lose their access rows.
  function prune(userId, list) {
    const keep = new Set(list.map(String));
    for (const r of db.prepare('SELECT who FROM channel_access WHERE user_id = ? AND channel = ?').all(userId, channel)) {
      if (!keep.has(r.who)) db.prepare('DELETE FROM channel_access WHERE user_id = ? AND channel = ? AND who = ?').run(userId, channel, r.who);
    }
  }

  // Counts one message for `who` today; false (nothing counted) when the limit is reached.
  function take(userId, who, limit) {
    if (!limit) return true;
    const day = startOfWibDay(now());
    const r = db.prepare('SELECT n FROM channel_usage WHERE user_id = ? AND channel = ? AND who = ? AND day = ?').get(userId, channel, String(who), day);
    if (r && r.n >= limit) return false;
    db.prepare(`INSERT INTO channel_usage (user_id, channel, who, day, n) VALUES (?, ?, ?, ?, 1)
                ON CONFLICT(user_id, channel, who, day) DO UPDATE SET n = n + 1`).run(userId, channel, String(who), day);
    db.prepare('DELETE FROM channel_usage WHERE user_id = ? AND channel = ? AND day < ?').run(userId, channel, day - 7 * 86400000);
    return true;
  }

  function usedToday(userId, who) {
    const r = db.prepare('SELECT n FROM channel_usage WHERE user_id = ? AND channel = ? AND who = ? AND day = ?').get(userId, channel, String(who), startOfWibDay(now()));
    return r ? r.n : 0;
  }

  return { get, forList, set, prune, take, usedToday, DEFAULTS };
}

module.exports = { createChannelAccess, DEFAULTS };
