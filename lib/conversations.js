// Conversations and messages (EPIC-002). Every read and write takes the
// owner's user id: a conversation that belongs to someone else behaves
// exactly like one that does not exist.
const crypto = require('crypto');

const MAX_TITLE = 80;
const MAX_IMPORT_MESSAGES = 2000;

function title(text) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > MAX_TITLE ? flat.slice(0, MAX_TITLE - 1) + '…' : flat;
}

function toConversation(row) {
  return row && {
    id: row.id, agentId: row.agent_id, personaId: row.persona_id || null, channel: row.channel || 'web', title: row.title,
    createdAt: row.created_at, updatedAt: row.updated_at, archived: !!row.archived,
    // EPIC-067: an answer (or an error) that arrived after the owner last opened the conversation.
    unread: !!row.last_role && row.last_role !== 'user' && row.last_at > (row.read_at || 0),
    lastMessage: row.last_content === undefined || row.last_content === null ? null
      : { role: row.last_role, content: row.last_content, createdAt: row.last_at }
  };
}

function toMessage(row) {
  return {
    id: row.id, role: row.role, content: row.content,
    attachments: row.attachments_json ? JSON.parse(row.attachments_json) : [],
    ...(row.sender ? { sender: row.sender } : {}),
    ...(row.trace_json ? { trace: JSON.parse(row.trace_json) } : {}),
    ...(row.rating ? { rating: row.rating } : {}),
    ...(row.rating === -1 && row.rating_note ? { ratingNote: row.rating_note } : {}),
    createdAt: row.created_at
  };
}

// personaId: a console agent (EPIC-030) the conversation talks to, or null.
// channel: where the conversation happens ('web', 'telegram').
function create(db, userId, agentId, now = Date.now(), personaId = null, channel = 'web') {
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO conversations (id, user_id, agent_id, created_at, updated_at, persona_id, channel) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, userId, agentId, now, now, personaId, channel);
  return get(db, userId, id);
}

const LIST_SQL = `
  SELECT c.*, m.role AS last_role, m.content AS last_content, m.created_at AS last_at
    FROM conversations c
    LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE conversation_id = c.id)
   WHERE c.user_id = ?`;

function get(db, userId, id) {
  return toConversation(db.prepare(LIST_SQL + ' AND c.id = ?').get(userId, String(id)));
}

// persona: undefined = any; null = conversations without a persona; an id = that persona's.
function list(db, userId, { agentId, includeArchived = false, persona } = {}) {
  let sql = LIST_SQL;
  const args = [userId];
  if (agentId) { sql += ' AND c.agent_id = ?'; args.push(agentId); }
  if (persona === null) sql += ' AND c.persona_id IS NULL';
  else if (persona !== undefined) { sql += ' AND c.persona_id = ?'; args.push(String(persona)); }
  if (!includeArchived) sql += ' AND c.archived = 0';
  return db.prepare(sql + ' ORDER BY c.updated_at DESC, c.created_at DESC').all(...args).map(toConversation);
}

// Only title and archived can change. Returns the updated conversation, or
// null if it is not the user's.
function update(db, userId, id, { title: newTitle, archived } = {}) {
  if (!get(db, userId, id)) return null;
  if (newTitle !== undefined) db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title(newTitle), id);
  if (archived !== undefined) db.prepare('UPDATE conversations SET archived = ? WHERE id = ?').run(archived ? 1 : 0, id);
  return get(db, userId, id);
}

// Deletes the conversation and its messages. Returns false if it is not the user's.
// EPIC-067: the owner has seen the conversation up to now.
function markRead(db, userId, id, now = Date.now()) {
  return db.prepare('UPDATE conversations SET read_at = ? WHERE id = ? AND user_id = ?').run(now, String(id), userId).changes > 0;
}

// EPIC-068: the owner's verdict on one answer of their own conversation.
// rating: 1 (helpful), -1 (not), 0 (take it back). Returns the message, or null
// when it is not an answer in a conversation of this user.
// note (EPIC-069): what was wrong, kept only with a thumbs down.
function rate(db, userId, id, messageId, rating, now = Date.now(), note = null) {
  const row = db.prepare(`SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id
                          WHERE m.id = ? AND c.id = ? AND c.user_id = ? AND m.role = 'assistant'`).get(Number(messageId), String(id), userId);
  if (!row) return null;
  db.prepare('UPDATE messages SET rating = ?, rated_at = ?, rating_note = ? WHERE id = ?').run(rating || null, rating ? now : null, rating === -1 && note ? note : null, row.id);
  return toMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(row.id));
}

function remove(db, userId, id) {
  if (!get(db, userId, id)) return false;
  db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(String(id), userId);
  return true;
}

// The stored attachment with this upload file name, if it is in one of the
// user's messages: { name, size, path } or null. Only these may be served.
function findAttachment(db, userId, fileName) {
  const like = '%' + String(fileName).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  const rows = db.prepare(`SELECT m.attachments_json FROM messages m JOIN conversations c ON c.id = m.conversation_id
                            WHERE c.user_id = ? AND m.attachments_json LIKE ? ESCAPE '\\'`).all(userId, like);
  for (const r of rows) {
    for (const a of JSON.parse(r.attachments_json)) {
      if (a && typeof a.path === 'string' && a.path.split('/').pop() === fileName) return a;
    }
  }
  return null;
}

function messages(db, userId, id) {
  if (!get(db, userId, id)) return null;
  return db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(id).map(toMessage);
}

// Appends a message and bumps the conversation. The first user message names
// an untitled conversation.
// trace (EPIC-064): how the agent got to this reply (seconds, thinking, tools).
function addMessage(db, conversationId, { role, content, attachments, createdAt = Date.now(), sender = null, trace = null }) {
  const att = attachments && attachments.length ? JSON.stringify(attachments) : null;
  const { lastInsertRowid } = db.prepare(
    'INSERT INTO messages (conversation_id, role, content, attachments_json, created_at, sender, trace_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(conversationId, role, String(content), att, createdAt, sender ? String(sender).slice(0, 80) : null, trace ? JSON.stringify(trace) : null);
  db.prepare('UPDATE conversations SET updated_at = MAX(updated_at, ?) WHERE id = ?').run(createdAt, conversationId);
  if (role === 'user') {
    const named = title(content) || title((attachments || []).map((a) => a.name).join(', '));
    db.prepare("UPDATE conversations SET title = ? WHERE id = ? AND title = ''").run(named, conversationId);
  }
  return toMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(lastInsertRowid));
}

function lastMessage(db, conversationId) {
  const row = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1').get(conversationId);
  return row ? toMessage(row) : null;
}

function lastUserMessage(db, conversationId) {
  const row = db.prepare("SELECT * FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1").get(conversationId);
  return row ? toMessage(row) : null;
}

// Imports the old per-browser history ({ agentId: [{role:'u'|'a', text, ts, att}] })
// as one conversation per agent. Re-importing the same history is a no-op.
function importBrowserHistory(db, userId, history, allowedAgents) {
  const result = { imported: 0, skipped: 0, messages: 0 };
  db.exec('BEGIN');
  try {
    for (const [agentId, list] of Object.entries(history || {})) {
      if (!allowedAgents.includes(agentId) || !Array.isArray(list) || !list.length) continue;
      const msgs = list.slice(-MAX_IMPORT_MESSAGES)
        .filter((m) => m && (m.role === 'u' || m.role === 'a') && typeof m.text === 'string');
      if (!msgs.length) continue;
      const key = 'browser:' + agentId + ':' + crypto.createHash('sha256')
        .update(JSON.stringify(msgs.map((m) => [m.role, m.text, m.ts || 0]))).digest('hex');
      if (db.prepare('SELECT 1 FROM conversations WHERE user_id = ? AND import_key = ?').get(userId, key)) {
        result.skipped++;
        continue;
      }
      const first = msgs[0].ts || Date.now();
      const id = crypto.randomUUID();
      db.prepare(`INSERT INTO conversations (id, user_id, agent_id, title, created_at, updated_at, import_key)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, userId, agentId, 'Riwayat lama (browser)', first, first, key);
      for (const m of msgs) {
        const att = Array.isArray(m.att) ? m.att.map((a) => ({ name: String(a.name || ''), size: Number(a.size) || 0 })) : [];
        addMessage(db, id, { role: m.role === 'u' ? 'user' : 'assistant', content: m.text, attachments: att, createdAt: m.ts || first });
      }
      result.imported++;
      result.messages += msgs.length;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return result;
}

module.exports = { create, get, list, update, markRead, rate, remove, findAttachment, messages, addMessage, lastMessage, lastUserMessage, importBrowserHistory };
