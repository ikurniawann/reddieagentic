// Notifikasi untuk pemilik akun (EPIC-068).
//
// An agent that finishes a task, fails a schedule, or waits for the owner's
// answer used to say so only on the page where it happened. A notice is one
// row per such moment: the bell in the console lists them, and the account's
// own Telegram / WhatsApp bot repeats it to the linked owner when they are not
// looking.
//
// Outside messages carry a title and one short line, never the agent's full
// answer: the phone's lock screen is not the place for it. At most
// `maxPerHour` go out per account per hour; the bell keeps every notice.
const KINDS = ['approval', 'answer', 'job', 'schedule', 'delegation', 'digest'];
const HOUR_MS = 3600 * 1000;
const KEEP = 200;
const one = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function createOwnerNotices({ db, now = () => Date.now(), publicUrl = '', maxPerHour = 6, log = console }) {
  const senders = [];           // { name, send(userId, text) -> Promise<boolean>, linked(userId) -> boolean }
  const timers = new Set();
  const view = (r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, agent: r.agent, conversationId: r.conversation_id, at: r.created_at, read: !!r.read_at });
  const outsideOn = (userId) => {
    const p = db.prepare('SELECT outside FROM owner_notice_prefs WHERE user_id = ?').get(userId);
    return p ? !!p.outside : true;
  };

  const prefsOf = (userId) => {
    const p = db.prepare('SELECT digest, digest_time, approve_outside FROM owner_notice_prefs WHERE user_id = ?').get(userId);
    return { digest: p ? !!p.digest : true, digestTime: p ? p.digest_time : '07:00', approveOutside: p ? !!p.approve_outside : false };
  };

  function addSender(name, send, linked) { senders.push({ name, send, linked }); }

  async function deliver(userId, id, title, body) {
    if (!senders.length || !outsideOn(userId)) return;
    const sent = db.prepare('SELECT COUNT(*) AS n FROM owner_notices WHERE user_id = ? AND sent_at > ?').get(userId, now() - HOUR_MS).n;
    if (sent >= maxPerHour) return;
    // Claimed before sending, so two notices racing past the cap cannot both go out.
    db.prepare('UPDATE owner_notices SET sent_at = ? WHERE id = ?').run(now(), id);
    const text = [title, body, publicUrl].filter(Boolean).join('\n');
    const results = await Promise.all(senders.map((s) => s.send(userId, text).catch(() => false)));
    if (!results.some(Boolean)) db.prepare('UPDATE owner_notices SET sent_at = NULL WHERE id = ?').run(id);
  }

  // Returns the notice id. outside: false keeps it to the bell.
  function push(userId, { kind, title, body = '', agent = null, conversationId = null, outside = true }) {
    if (!KINDS.includes(kind)) throw new Error('jenis notifikasi tidak dikenal: ' + kind);
    const t = one(title, 140), b = one(body, 240) || null;
    if (!t) return null;
    const id = Number(db.prepare('INSERT INTO owner_notices (user_id, kind, title, body, agent, conversation_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, kind, t, b, agent ? String(agent).slice(0, 40) : null, conversationId ? String(conversationId) : null, now()).lastInsertRowid);
    // Old notices go once an account has more than KEEP of them.
    db.prepare('DELETE FROM owner_notices WHERE user_id = ? AND id <= (SELECT id FROM owner_notices WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)').run(userId, userId, KEEP);
    if (outside) deliver(userId, id, t, b).catch((e) => log.error('owner notices:', e.message));
    return id;
  }

  // A notice that only matters if something is still true after a while (an
  // answer nobody opened). stillWanted() is asked when the time comes.
  function later(delayMs, userId, notice, stillWanted) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      try { if (stillWanted()) push(userId, notice); } catch (e) { log.error('owner notices:', e.message); }
    }, delayMs);
    if (timer.unref) timer.unref();
    timers.add(timer);
  }

  function list(user, { limit = 30 } = {}) {
    const rows = db.prepare('SELECT * FROM owner_notices WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(user.id, Math.min(100, Math.max(1, Number(limit) || 30)));
    const unread = db.prepare('SELECT COUNT(*) AS n FROM owner_notices WHERE user_id = ? AND read_at IS NULL').get(user.id).n;
    return { notices: rows.map(view), unread, outside: outsideOn(user.id), ...prefsOf(user.id), channels: senders.filter((s) => { try { return s.linked(user.id); } catch (e) { return false; } }).map((s) => s.name) };
  }
  function readAll(user) {
    db.prepare('UPDATE owner_notices SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now(), user.id);
    return list(user);
  }
  // The owner opened that conversation: what pointed at it is seen.
  function readConversation(userId, conversationId) {
    db.prepare('UPDATE owner_notices SET read_at = ? WHERE user_id = ? AND conversation_id = ? AND read_at IS NULL').run(now(), userId, String(conversationId));
  }
  function setPrefs(user, body) {
    const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
    if (!body || typeof body !== 'object') throw bad('pengaturan tidak valid');
    const has = (k) => body[k] !== undefined;
    if (!has('outside') && !has('digest') && !has('digestTime') && !has('approveOutside')) throw bad('tidak ada pengaturan yang diubah');
    if (has('approveOutside') && typeof body.approveOutside !== 'boolean') throw bad('approveOutside harus true atau false');
    if (has('outside') && typeof body.outside !== 'boolean') throw bad('outside harus true atau false');
    if (has('digest') && typeof body.digest !== 'boolean') throw bad('digest harus true atau false');
    if (has('digestTime') && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.digestTime))) throw bad('jam ringkasan harus berbentuk JJ:MM');
    db.prepare('INSERT INTO owner_notice_prefs (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING').run(user.id);
    if (has('outside')) db.prepare('UPDATE owner_notice_prefs SET outside = ? WHERE user_id = ?').run(body.outside ? 1 : 0, user.id);
    if (has('approveOutside')) db.prepare('UPDATE owner_notice_prefs SET approve_outside = ? WHERE user_id = ?').run(body.approveOutside ? 1 : 0, user.id);
    if (has('digest')) db.prepare('UPDATE owner_notice_prefs SET digest = ? WHERE user_id = ?').run(body.digest ? 1 : 0, user.id);
    // A new time may still come today: today's mark is kept, so it starts tomorrow and never sends twice in a day.
    if (has('digestTime')) db.prepare('UPDATE owner_notice_prefs SET digest_time = ? WHERE user_id = ?').run(String(body.digestTime), user.id);
    return list(user);
  }
  function stop() { for (const t of timers) clearTimeout(t); timers.clear(); }

  // EPIC-071: has this owner switched on answering command requests from their phone, and is a channel linked?
  const approveOutside = (userId) => prefsOf(userId).approveOutside && outsideOn(userId) && senders.some((s) => { try { return s.linked(userId); } catch (e) { return false; } });

  return { push, later, list, readAll, readConversation, setPrefs, addSender, approveOutside, stop, KINDS };
}

module.exports = { createOwnerNotices };
