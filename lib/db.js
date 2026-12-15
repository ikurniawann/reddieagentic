// SQLite storage (node:sqlite, built into Node >= 22.5 — no dependency).
// Schema changes are numbered migrations tracked in PRAGMA user_version:
// append to MIGRATIONS, never edit an entry that has shipped.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'chat-center.db');

const MIGRATIONS = [
  // 1 — EPIC-001: per-person accounts and revocable sessions.
  `CREATE TABLE users (
     id            INTEGER PRIMARY KEY,
     username      TEXT NOT NULL UNIQUE,
     display_name  TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
     disabled      INTEGER NOT NULL DEFAULT 0,
     created_at    INTEGER NOT NULL
   );
   CREATE TABLE sessions (
     token_hash  TEXT PRIMARY KEY,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at  INTEGER NOT NULL,
     expires_at  INTEGER NOT NULL,
     last_seen   INTEGER NOT NULL,
     user_agent  TEXT
   );
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE INDEX sessions_expires ON sessions(expires_at);`,

  // 2 — EPIC-002: server-side conversations. One conversation = one user + one
  // agent + one agent-backend session (Hermes since EPIC-007). import_key makes the browser-history import
  // idempotent per user.
  `CREATE TABLE conversations (
     id          TEXT PRIMARY KEY,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     agent_id    TEXT NOT NULL,
     title       TEXT NOT NULL DEFAULT '',
     created_at  INTEGER NOT NULL,
     updated_at  INTEGER NOT NULL,
     archived    INTEGER NOT NULL DEFAULT 0,
     import_key  TEXT,
     UNIQUE (user_id, import_key)
   );
   CREATE INDEX conversations_user ON conversations(user_id, updated_at);
   CREATE TABLE messages (
     id               INTEGER PRIMARY KEY AUTOINCREMENT,
     conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
     role             TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'error')),
     content          TEXT NOT NULL,
     attachments_json TEXT,
     created_at       INTEGER NOT NULL
   );
   CREATE INDEX messages_conversation ON messages(conversation_id, id);`,

  // 3 — EPIC-005: security audit trail (logins, account changes). No foreign
  // key on purpose: failed logins name users that may not exist.
  `CREATE TABLE audit_log (
     id        INTEGER PRIMARY KEY AUTOINCREMENT,
     at        INTEGER NOT NULL,
     event     TEXT NOT NULL,
     username  TEXT,
     ip        TEXT,
     detail    TEXT
   );
   CREATE INDEX audit_log_at ON audit_log(at);`,

  // 4 — EPIC-008: WhatsApp group messages indexed from Hermes' archive (read
  // only; the JSONL file stays Hermes'), group names from the bridge, and
  // on-demand summaries.
  `CREATE TABLE wa_messages (
     id             INTEGER PRIMARY KEY AUTOINCREMENT,
     chat_id        TEXT NOT NULL,
     ts             INTEGER NOT NULL,
     sender_id      TEXT,
     sender_number  TEXT,
     sender_name    TEXT,
     body           TEXT NOT NULL DEFAULT '',
     has_media      INTEGER NOT NULL DEFAULT 0,
     media_type     TEXT,
     from_me        INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX wa_messages_chat ON wa_messages(chat_id, ts);
   -- Re-reading the archive (rotated or rewritten file) must not duplicate.
   CREATE UNIQUE INDEX wa_messages_dedup ON wa_messages(chat_id, ts, sender_id, body);
   CREATE TABLE wa_groups (
     chat_id       TEXT PRIMARY KEY,
     name          TEXT,
     participants  INTEGER,
     checked_at    INTEGER
   );
   CREATE TABLE wa_archive_state (
     path      TEXT PRIMARY KEY,
     ino       INTEGER,
     offset    INTEGER NOT NULL,
     head      TEXT,               -- sha1 of the first head_len bytes: a rotated
     head_len  INTEGER             -- file can reuse the inode, not its contents
   );
   CREATE TABLE wa_summaries (
     id             INTEGER PRIMARY KEY AUTOINCREMENT,
     chat_id        TEXT NOT NULL,
     from_ts        INTEGER NOT NULL,
     to_ts          INTEGER NOT NULL,
     agent_id       TEXT NOT NULL,
     user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
     status         TEXT NOT NULL CHECK (status IN ('running', 'done', 'error')),
     message_count  INTEGER NOT NULL DEFAULT 0,
     content        TEXT,
     error          TEXT,
     created_at     INTEGER NOT NULL,
     finished_at    INTEGER
   );
   CREATE INDEX wa_summaries_chat ON wa_summaries(chat_id, created_at);`,

  // v5 — EPIC-009 Schedule: team events/meetings, the agenda Aurix writes,
  // and the outbox of WhatsApp messages (agenda sends + reminders) the bot
  // delivers. Nothing enters the outbox until a person presses "Kirim".
  `CREATE TABLE events (
     id             INTEGER PRIMARY KEY AUTOINCREMENT,
     title          TEXT NOT NULL,
     starts_at      INTEGER NOT NULL,
     duration_min   INTEGER NOT NULL DEFAULT 60,
     location       TEXT,
     attendees      TEXT,
     notes          TEXT,
     agenda         TEXT,
     agenda_status  TEXT NOT NULL DEFAULT 'none' CHECK (agenda_status IN ('none', 'running', 'done', 'error')),
     agenda_error   TEXT,
     agenda_runs    INTEGER NOT NULL DEFAULT 0,
     agenda_at      INTEGER,
     groups         TEXT NOT NULL DEFAULT '[]',   -- JSON array of WhatsApp group ids
     reminders      TEXT NOT NULL DEFAULT '[]',   -- JSON array of reminder keys (d1, d0, m60, …)
     created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
     sent_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at     INTEGER NOT NULL,
     updated_at     INTEGER NOT NULL,
     sent_at        INTEGER,
     cancelled_at   INTEGER
   );
   CREATE INDEX events_start ON events(starts_at);
   CREATE TABLE event_messages (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     event_id    INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     chat_id     TEXT NOT NULL,
     kind        TEXT NOT NULL CHECK (kind IN ('agenda', 'reminder', 'cancel')),
     reminder    TEXT,
     body        TEXT,                 -- fixed when queued (agenda / cancel); reminders are written at send time
     due_at      INTEGER NOT NULL,
     status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'error', 'skipped')),
     attempts    INTEGER NOT NULL DEFAULT 0,
     error       TEXT,
     sent_at     INTEGER,
     created_at  INTEGER NOT NULL
   );
   CREATE INDEX event_messages_due ON event_messages(status, due_at);
   CREATE INDEX event_messages_event ON event_messages(event_id);`,

  // v6 — EPIC-010 Task Focus: team tasks, visible to the whole team, and their
  // activity (comments + a readable history of every change).
  `CREATE TABLE tasks (
     id           INTEGER PRIMARY KEY AUTOINCREMENT,
     title        TEXT NOT NULL,
     notes        TEXT,
     assignee_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
     due_date     TEXT,                 -- YYYY-MM-DD (WIB), optional
     priority     TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
     status       TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
     created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     done_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at   INTEGER NOT NULL,
     updated_at   INTEGER NOT NULL,
     done_at      INTEGER
   );
   CREATE INDEX tasks_assignee ON tasks(assignee_id, status);
   CREATE INDEX tasks_status ON tasks(status, due_date);
   CREATE TABLE task_activity (
     id        INTEGER PRIMARY KEY AUTOINCREMENT,
     task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     kind      TEXT NOT NULL CHECK (kind IN ('created', 'changed', 'comment')),
     body      TEXT NOT NULL,
     at        INTEGER NOT NULL
   );
   CREATE INDEX task_activity_task ON task_activity(task_id, at);`,

  // v7 — EPIC-012 Chat & Discussion: team channels (open to everyone) and
  // direct messages (only their two members), threads, mentions, and how far
  // each person has read each room.
  `CREATE TABLE rooms (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     kind        TEXT NOT NULL CHECK (kind IN ('channel', 'dm')),
     name        TEXT,                 -- channel: unique slug; dm: NULL
     topic       TEXT,
     dm_key      TEXT UNIQUE,          -- dm: "<lowId>:<highId>"
     created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at  INTEGER NOT NULL
   );
   CREATE UNIQUE INDEX rooms_channel_name ON rooms(name) WHERE kind = 'channel';
   CREATE TABLE room_members (           -- dm only: channels are open to all
     room_id  INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
     user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     PRIMARY KEY (room_id, user_id)
   );
   CREATE TABLE room_messages (
     id                INTEGER PRIMARY KEY AUTOINCREMENT,
     room_id           INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
     user_id           INTEGER REFERENCES users(id) ON DELETE SET NULL,
     parent_id         INTEGER REFERENCES room_messages(id) ON DELETE CASCADE,
     body              TEXT NOT NULL DEFAULT '',
     attachments_json  TEXT,
     created_at        INTEGER NOT NULL,
     edited_at         INTEGER,
     deleted_at        INTEGER
   );
   CREATE INDEX room_messages_room ON room_messages(room_id, parent_id, id);
   CREATE INDEX room_messages_parent ON room_messages(parent_id, id);
   CREATE TABLE room_mentions (
     message_id  INTEGER NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     PRIMARY KEY (message_id, user_id)
   );
   CREATE INDEX room_mentions_user ON room_mentions(user_id, message_id);
   CREATE TABLE room_reads (
     room_id       INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
     user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     last_read_id  INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (room_id, user_id)
   );
   INSERT INTO rooms (kind, name, topic, created_at)
     VALUES ('channel', 'umum', 'Obrolan umum tim', CAST(strftime('%s', 'now') AS INTEGER) * 1000);`,

  // v8 — EPIC-012 stage 2: agents answer in discussions (@dave), and Aurix
  // can post a summary. Such a message has no user_id but an agent_id.
  `ALTER TABLE room_messages ADD COLUMN agent_id TEXT;`,

  // v9 — EPIC-012 stage 3: a verified WhatsApp number per person and their
  // notification settings, and the queue of WhatsApp notifications (mention,
  // DM, agent answer) the bot sends when a message stays unread.
  `CREATE TABLE user_profiles (
     user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     wa_number         TEXT,             -- digits with country code, verified
     wa_verified_at    INTEGER,
     wa_pending        TEXT,             -- number waiting for its code
     wa_code_hash      TEXT,
     wa_code_expires   INTEGER,
     wa_code_tries     INTEGER NOT NULL DEFAULT 0,
     wa_codes_sent     TEXT NOT NULL DEFAULT '[]',   -- send times, for the hourly limit
     notify_wa         INTEGER NOT NULL DEFAULT 1,
     notify_delay_min  INTEGER NOT NULL DEFAULT 5,
     quiet_start       TEXT NOT NULL DEFAULT '21:00',
     quiet_end         TEXT NOT NULL DEFAULT '07:00'
   );
   CREATE TABLE notify_queue (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind        TEXT NOT NULL CHECK (kind IN ('mention', 'dm', 'agent')),
     room_id     INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
     message_id  INTEGER NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE,
     created_at  INTEGER NOT NULL,
     due_at      INTEGER NOT NULL,
     status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'read', 'skipped', 'error')),
     attempts    INTEGER NOT NULL DEFAULT 0,
     sent_at     INTEGER,
     error       TEXT
   );
   CREATE INDEX notify_queue_due ON notify_queue(status, due_at);
   CREATE INDEX notify_queue_user ON notify_queue(user_id, sent_at);`,

  // v10 — EPIC-013: API keys for integrations (the WhatsApp agent creating
  // events), and where an event came from / whether it sends itself once
  // Aurix has written the agenda ("langsung dibuatkan").
  `CREATE TABLE api_keys (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     name          TEXT NOT NULL,
     prefix        TEXT NOT NULL,          -- first characters, to recognise a key
     key_hash      TEXT NOT NULL UNIQUE,   -- sha256 of the whole key; the key itself is never stored
     scopes        TEXT NOT NULL,          -- JSON array, e.g. ["events:write","events:read"]
     created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at    INTEGER NOT NULL,
     last_used_at  INTEGER,
     revoked_at    INTEGER
   );
   ALTER TABLE events ADD COLUMN source TEXT;              -- NULL = web; 'whatsapp' = via the WhatsApp agent
   ALTER TABLE events ADD COLUMN auto_send_by INTEGER REFERENCES users(id) ON DELETE SET NULL;`,

  // v11 — EPIC-015 Reports: every report an agent produced, in one archive,
  // with who has read it. Imported sources carry a source_key so a re-import
  // is a no-op.
  `CREATE TABLE reports (
     id           INTEGER PRIMARY KEY AUTOINCREMENT,
     kind         TEXT NOT NULL CHECK (kind IN ('wa_summary', 'wa_digest', 'discussion', 'weekly')),
     title        TEXT NOT NULL,
     subtitle     TEXT,
     period_from  INTEGER,
     period_to    INTEGER,
     agent_id     TEXT,
     body         TEXT NOT NULL DEFAULT '',
     status       TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('running', 'done', 'error')),
     error        TEXT,
     source_key   TEXT UNIQUE,
     created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at   INTEGER NOT NULL,
     sent_to      TEXT NOT NULL DEFAULT '[]'
   );
   CREATE INDEX reports_created ON reports(created_at);
   CREATE TABLE report_reads (
     report_id  INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
     user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     read_at    INTEGER NOT NULL,
     PRIMARY KEY (report_id, user_id)
   );`,

  // v12 — a WhatsApp group the bot left can be taken off the lists (it comes
  // back by itself when a newer message arrives), and its archived messages
  // can be deleted; purged_before keeps a re-read archive file from bringing
  // the deleted messages back.
  `ALTER TABLE wa_groups ADD COLUMN hidden_at INTEGER;
   ALTER TABLE wa_groups ADD COLUMN hidden_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
   ALTER TABLE wa_groups ADD COLUMN purged_before INTEGER;`,

  // v13 — EPIC-020 Automation: scheduled WhatsApp messages. Every switch
  // starts off. last_key is the WIB day already handled (claims a period so a
  // restart cannot send it twice); tries_key/tries cap retries per day.
  `CREATE TABLE automations (
     key          TEXT PRIMARY KEY,
     enabled      INTEGER NOT NULL DEFAULT 0,
     chat_id      TEXT,
     run_time     TEXT NOT NULL,
     last_key     TEXT,
     last_at      INTEGER,
     last_status  TEXT CHECK (last_status IN ('sent', 'skipped', 'error')),
     last_error   TEXT,
     tries_key    TEXT,
     tries        INTEGER NOT NULL DEFAULT 0,
     updated_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     updated_at   INTEGER NOT NULL
   );`,

  // v14 — EPIC-021 Files: who a stored file belongs to, where it came from
  // (an upload, or made by the agent in a chat), and whether its owner made it
  // private. The folders on disk stay the listing; this only adds to it.
  `CREATE TABLE agent_files (
     name             TEXT PRIMARY KEY,
     agent_id         TEXT NOT NULL,
     user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
     source           TEXT NOT NULL CHECK (source IN ('upload', 'agent')),
     conversation_id  TEXT,
     private          INTEGER NOT NULL DEFAULT 0,
     created_at       INTEGER NOT NULL
   );
   CREATE INDEX agent_files_agent ON agent_files(agent_id);`,

  // v15 — EPIC-023 Agent configuration: a standing context per agent and its
  // routines (scheduled agent runs that pull from the web). A run's result is
  // a report of the new kind 'routine', so the reports table is rebuilt to
  // widen its CHECK (SQLite cannot alter one). Foreign keys are off for this
  // step, or dropping the old table would empty report_reads.
  { foreignKeysOff: true, sql: `CREATE TABLE reports_new (
     id           INTEGER PRIMARY KEY AUTOINCREMENT,
     kind         TEXT NOT NULL CHECK (kind IN ('wa_summary', 'wa_digest', 'discussion', 'weekly', 'routine')),
     title        TEXT NOT NULL,
     subtitle     TEXT,
     period_from  INTEGER,
     period_to    INTEGER,
     agent_id     TEXT,
     body         TEXT NOT NULL DEFAULT '',
     status       TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('running', 'done', 'error')),
     error        TEXT,
     source_key   TEXT UNIQUE,
     created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at   INTEGER NOT NULL,
     sent_to      TEXT NOT NULL DEFAULT '[]'
   );
   INSERT INTO reports_new SELECT id, kind, title, subtitle, period_from, period_to, agent_id, body, status, error, source_key, created_by, created_at, sent_to FROM reports;
   DROP TABLE reports;
   ALTER TABLE reports_new RENAME TO reports;
   CREATE INDEX reports_created ON reports(created_at);
   CREATE TABLE agent_settings (
     agent_id    TEXT PRIMARY KEY,
     context     TEXT NOT NULL DEFAULT '',
     updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
     updated_at  INTEGER NOT NULL
   );
   CREATE TABLE agent_routines (
     id           INTEGER PRIMARY KEY AUTOINCREMENT,
     agent_id     TEXT NOT NULL,
     title        TEXT NOT NULL,
     instruction  TEXT NOT NULL,
     sources      TEXT NOT NULL DEFAULT '[]',
     run_time     TEXT NOT NULL,
     days         TEXT NOT NULL DEFAULT '0123456',
     chat_id      TEXT,
     enabled      INTEGER NOT NULL DEFAULT 0,
     running      INTEGER NOT NULL DEFAULT 0,
     last_key     TEXT,
     last_at      INTEGER,
     last_status  TEXT CHECK (last_status IN ('done', 'skipped', 'error')),
     last_error   TEXT,
     last_report  INTEGER REFERENCES reports(id) ON DELETE SET NULL,
     tries_key    TEXT,
     tries        INTEGER NOT NULL DEFAULT 0,
     created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at   INTEGER NOT NULL,
     updated_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     updated_at   INTEGER NOT NULL
   );
   CREATE INDEX agent_routines_agent ON agent_routines(agent_id);` },

  // v16 — EPIC-022 Google account: the one office account agents use. The
  // client secret and refresh token are sealed (AES-256-GCM; the key is a file
  // beside the database). google_actions: writes an agent proposed, run only
  // after the asker confirms in the same chat within 30 minutes.
  `CREATE TABLE google_account (
     id             INTEGER PRIMARY KEY CHECK (id = 1),
     client_id      TEXT,
     client_secret  TEXT,
     refresh_token  TEXT,
     email          TEXT,
     name           TEXT,
     scopes         TEXT,
     status         TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('none', 'connected', 'expired')),
     last_error     TEXT,
     connected_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
     connected_at   INTEGER,
     updated_at     INTEGER NOT NULL
   );
   CREATE TABLE google_actions (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     action      TEXT NOT NULL,
     params      TEXT NOT NULL,
     summary     TEXT NOT NULL,
     user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
     via         TEXT NOT NULL,
     session     TEXT NOT NULL,
     status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'error', 'cancelled', 'expired')),
     result      TEXT,
     error       TEXT,
     created_at  INTEGER NOT NULL,
     expires_at  INTEGER NOT NULL,
     done_at     INTEGER
   );
   CREATE INDEX google_actions_created ON google_actions(created_at);`,

  // v17 — document masking (EPIC-024). What was masked in each uploaded
  // document: the KINDS and their COUNTS only. The values are never stored,
  // and there is no token->value map: the user's decision is that the map is
  // thrown away as soon as masking finishes, so a masked document can never
  // be un-masked from here.
  `CREATE TABLE doc_masking (
     name        TEXT PRIMARY KEY,                -- stored file name in the media dir
     agent_id    TEXT NOT NULL,
     user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
     status      TEXT NOT NULL CHECK (status IN ('masked', 'rejected')),
     kinds_json  TEXT NOT NULL,                   -- {"NIK":1,"HP":2} — counts, no values
     note        TEXT,                            -- why it was rejected, no values
     created_at  INTEGER NOT NULL
   );
   CREATE INDEX doc_masking_created ON doc_masking(created_at);`,

  // v18 — console agents (EPIC-030). An agent the console's Multi Agent page
  // adds is a persona (name, role, instructions, colour) run on the console's
  // Hermes profile, not a Hermes profile of its own: the web app never edits
  // Hermes configuration. A conversation records which persona it talks to.
  `CREATE TABLE console_agents (
     id          TEXT PRIMARY KEY,                -- 'p_' + 8 hex
     name        TEXT NOT NULL,
     role        TEXT NOT NULL DEFAULT '',
     persona     TEXT NOT NULL DEFAULT '',
     color       TEXT NOT NULL,
     enabled     INTEGER NOT NULL DEFAULT 1,
     created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at  INTEGER NOT NULL,
     updated_at  INTEGER NOT NULL
   );
   ALTER TABLE conversations ADD COLUMN persona_id TEXT;
   CREATE INDEX conversations_persona ON conversations(persona_id);`,

  // v19 — a console agent is its own Hermes profile (owner's decision,
  // 2026-11-29). Rows from v18 have none and are refused by the API.
  `ALTER TABLE console_agents ADD COLUMN profile TEXT;
   CREATE UNIQUE INDEX console_agents_profile ON console_agents(profile);`,

  // v20 — Data Room folders made by people (EPIC-032). Agent folders are not
  // stored here: they follow CHAT_AGENTS and console_agents. A folder is a
  // directory <mediaDir>/<id>/ like an agent's; a deleted console agent's
  // folder that still holds files is kept as a row here.
  `CREATE TABLE dataroom_folders (
     id          TEXT PRIMARY KEY,                -- directory name, e.g. 'f-kontrak-1a2b'
     name        TEXT NOT NULL,
     created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
     created_at  INTEGER NOT NULL,
     updated_at  INTEGER NOT NULL
   );`,

  // v21 — trial accounts from reddie.id (EPIC-034). A trial account is an
  // ordinary user row plus this record; its agents and folders belong to the
  // 'trial' workspace and to it alone. The team workspace never lists them.
  `CREATE TABLE trial_accounts (
     user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     email         TEXT NOT NULL UNIQUE,              -- lowercase; login name
     phone         TEXT,
     source        TEXT NOT NULL CHECK (source IN ('form', 'google')),
     password_set  INTEGER NOT NULL DEFAULT 0,        -- 0 until the wizard sets one
     created_at    INTEGER NOT NULL,
     expires_at    INTEGER NOT NULL
   );
   ALTER TABLE console_agents ADD COLUMN workspace TEXT NOT NULL DEFAULT 'team';
   ALTER TABLE console_agents ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
   ALTER TABLE dataroom_folders ADD COLUMN workspace TEXT NOT NULL DEFAULT 'team';
   ALTER TABLE dataroom_folders ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
   CREATE INDEX console_agents_owner ON console_agents(workspace, owner_id);
   CREATE INDEX dataroom_folders_owner ON dataroom_folders(workspace, owner_id);`,

  // v22 — email verification for trial sign-ups (EPIC-035). Only the hash of
  // the emailed token is stored. Accounts from before count as verified.
  `ALTER TABLE trial_accounts ADD COLUMN verified_at INTEGER;
   ALTER TABLE trial_accounts ADD COLUMN verify_hash TEXT;
   ALTER TABLE trial_accounts ADD COLUMN verify_expires INTEGER;
   ALTER TABLE trial_accounts ADD COLUMN verify_sent_at INTEGER;
   UPDATE trial_accounts SET verified_at = created_at;
   CREATE INDEX trial_accounts_verify ON trial_accounts(verify_hash);`,

  // v23 — Local Connection (EPIC-036). A PC belongs to one user; the agent
  // reaches it only during that user's own chat turn, read-only, inside the
  // folders the user allows. Only hashes of pairing codes and device tokens.
  `CREATE TABLE local_devices (
     id            INTEGER PRIMARY KEY,
     user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name          TEXT NOT NULL,
     os            TEXT NOT NULL,
     token_hash    TEXT NOT NULL UNIQUE,
     folders_json  TEXT NOT NULL DEFAULT '[]',          -- allowed folders, as the PC names them
     info_json     TEXT,                                 -- last heartbeat: cpu, ram, disk, version
     created_at    INTEGER NOT NULL,
     last_seen     INTEGER,
     revoked_at    INTEGER
   );
   CREATE INDEX local_devices_user ON local_devices(user_id);
   CREATE TABLE local_pair_codes (
     code_hash     TEXT PRIMARY KEY,
     user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at    INTEGER NOT NULL,
     used_at       INTEGER
   );
   CREATE TABLE local_actions (
     id            INTEGER PRIMARY KEY,
     user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     device_id     INTEGER REFERENCES local_devices(id) ON DELETE SET NULL,
     tool          TEXT NOT NULL,
     target        TEXT,
     ok            INTEGER NOT NULL,
     detail        TEXT,
     created_at    INTEGER NOT NULL
   );
   CREATE INDEX local_actions_user ON local_actions(user_id, created_at);`,

  // v24 — Telegram (EPIC-037). Each account connects its own bot; every
  // Telegram chat the bot answers is a conversation of that account with
  // channel 'telegram'. messages.sender names who wrote in a group.
  `ALTER TABLE conversations ADD COLUMN channel TEXT NOT NULL DEFAULT 'web';
   ALTER TABLE messages ADD COLUMN sender TEXT;
   CREATE TABLE telegram_bots (
     user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     bot_id         INTEGER NOT NULL UNIQUE,
     username       TEXT NOT NULL,
     name           TEXT,
     token_sealed   TEXT NOT NULL,                     -- AES-256-GCM, key in data/telegram.key
     persona_id     TEXT,                              -- console agent that answers; NULL = main agent
     owner_tg_id    INTEGER,                           -- the account owner's own Telegram user
     link_hash      TEXT,                              -- sha256 of the /start code that links it
     link_expires   INTEGER,
     allowed_json   TEXT NOT NULL DEFAULT '[]',        -- '@username' or numeric ids
     commands_json  TEXT NOT NULL DEFAULT '[]',
     reads_groups   INTEGER NOT NULL DEFAULT 0,        -- privacy mode off at BotFather
     update_offset  INTEGER NOT NULL DEFAULT 0,
     status         TEXT NOT NULL DEFAULT 'on',
     last_error     TEXT,
     last_ok        INTEGER,
     created_at     INTEGER NOT NULL
   );
   CREATE TABLE telegram_chats (
     id              INTEGER PRIMARY KEY,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     tg_chat_id      INTEGER NOT NULL,
     type            TEXT NOT NULL,
     title           TEXT,
     conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
     created_at      INTEGER NOT NULL,
     UNIQUE (user_id, tg_chat_id)
   );
   CREATE TABLE telegram_requests (
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     tg_user_id  INTEGER NOT NULL,
     username    TEXT,
     name        TEXT,
     created_at  INTEGER NOT NULL,
     PRIMARY KEY (user_id, tg_user_id)
   );
   CREATE TABLE telegram_summaries (
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     range       TEXT NOT NULL,
     created_at  INTEGER NOT NULL,
     json        TEXT NOT NULL,
     PRIMARY KEY (user_id, range)
   );
   CREATE INDEX conversations_channel ON conversations(user_id, channel);`,

  // v25 — WhatsApp (EPIC-039). Each account links one dedicated WhatsApp
  // number (linked device, run by the wa service). Chats the bot answers are
  // conversations with channel 'whatsapp'; wa_bot_inbox keeps every inbound
  // message for WA Summary while store_all is on.
  `CREATE TABLE wa_bots (
     user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     phone          TEXT,                              -- the bot number once linked
     name           TEXT,
     persona_id     TEXT,                              -- console agent that answers; NULL = main agent
     owner_phone    TEXT,                              -- the account owner's own WhatsApp
     link_hash      TEXT,
     link_expires   INTEGER,
     allowed_json   TEXT NOT NULL DEFAULT '[]',        -- phone numbers (digits)
     store_all      INTEGER NOT NULL DEFAULT 1,
     status         TEXT NOT NULL DEFAULT 'pairing',   -- pairing | on | off
     last_error     TEXT,
     last_ok        INTEGER,
     created_at     INTEGER NOT NULL
   );
   CREATE TABLE wa_bot_chats (
     id              INTEGER PRIMARY KEY,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     chat_id         TEXT NOT NULL,
     is_group        INTEGER NOT NULL DEFAULT 0,
     title           TEXT,
     conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
     created_at      INTEGER NOT NULL,
     UNIQUE (user_id, chat_id)
   );
   CREATE TABLE wa_bot_inbox (
     id           INTEGER PRIMARY KEY,
     user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     chat_id      TEXT NOT NULL,
     sender_id    TEXT,
     sender_name  TEXT,
     body         TEXT NOT NULL,
     media_type   TEXT,
     created_at   INTEGER NOT NULL
   );
   CREATE INDEX wa_bot_inbox_user ON wa_bot_inbox(user_id, created_at);
   CREATE TABLE wa_bot_requests (
     user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     sender_id    TEXT NOT NULL,
     phone        TEXT,
     name         TEXT,
     created_at   INTEGER NOT NULL,
     replied_at   INTEGER,
     PRIMARY KEY (user_id, sender_id)
   );
   CREATE TABLE wa_bot_summaries (
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     range       TEXT NOT NULL,
     created_at  INTEGER NOT NULL,
     json        TEXT NOT NULL,
     PRIMARY KEY (user_id, range)
   );`,

  // v26 — which connections an agent may use (EPIC-042): one switch per agent
  // and connection. agent = 'main' (the workspace's main agent) or a console
  // agent id. A missing row means the connection's default.
  `CREATE TABLE agent_connections (
     workspace  TEXT NOT NULL,
     agent      TEXT NOT NULL,
     conn       TEXT NOT NULL,
     enabled    INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (workspace, agent, conn)
   );`,

  // v27 — a user's own Google account (EPIC-043). Each team member connects
  // their own; the agent reaches it only during that member's turn. Writes
  // (send mail, draft, create an event) are proposed first and run only after
  // the member agrees in a later message of the same conversation.
  `CREATE TABLE user_connections (
     user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     provider      TEXT NOT NULL,
     email         TEXT,
     scopes        TEXT,
     token_sealed  TEXT NOT NULL,                      -- refresh token, AES-256-GCM
     status        TEXT NOT NULL DEFAULT 'connected',  -- connected | expired
     last_error    TEXT,
     created_at    INTEGER NOT NULL,
     updated_at    INTEGER NOT NULL,
     PRIMARY KEY (user_id, provider)
   );
   CREATE TABLE connection_actions (
     id              TEXT PRIMARY KEY,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     provider        TEXT NOT NULL,
     conversation_id TEXT,
     proposed_turn   TEXT NOT NULL,                    -- sha256 of the turn key that proposed it
     kind            TEXT NOT NULL,
     payload_json    TEXT NOT NULL,
     summary         TEXT NOT NULL,
     status          TEXT NOT NULL DEFAULT 'pending',  -- pending | done | cancelled | failed
     result          TEXT,
     created_at      INTEGER NOT NULL,
     expires_at      INTEGER NOT NULL
   );
   CREATE INDEX connection_actions_user ON connection_actions(user_id, created_at);`,

  // v28 — trial accounts are admins of their own workspace (owner's decision,
  // 2026-11-30). Only the recorded role changes: what a trial account may
  // reach is still decided by trial_accounts (isTrial), not by role.
  `UPDATE users SET role = 'admin' WHERE id IN (SELECT user_id FROM trial_accounts);`,

  // v29 — Google access requests (EPIC-043). While the Google app is in
  // Testing mode, Google lets in only the test users an admin adds by hand in
  // Google Cloud Console (no API for it). A member leaves their Google email
  // here; an admin copies the list there and marks each one added.
  `CREATE TABLE google_access_requests (
     user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     email       TEXT NOT NULL,
     status      TEXT NOT NULL DEFAULT 'pending',   -- pending | added | connected
     handled_by  TEXT,
     created_at  INTEGER NOT NULL,
     updated_at  INTEGER NOT NULL
   );`,

  // v30 — schedules for a member's own console agents (EPIC-045), first for
  // trial accounts. The answer lands in the schedule's own conversation.
  `CREATE TABLE agent_schedules (
     id              INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     persona_id      TEXT,                              -- NULL = the team's main agent
     title           TEXT NOT NULL,
     instruction     TEXT NOT NULL,
     run_time        TEXT NOT NULL,                     -- HH:MM, WIB
     days            TEXT NOT NULL,                     -- '0123456', 0 = Sunday
     enabled         INTEGER NOT NULL DEFAULT 1,
     conversation_id TEXT,
     last_key        TEXT,                              -- WIB date of the last run (or skip)
     last_run_at     INTEGER,
     last_status     TEXT,                              -- done | error
     last_error      TEXT,
     created_at      INTEGER NOT NULL,
     updated_at      INTEGER NOT NULL
   );
   CREATE INDEX agent_schedules_user ON agent_schedules(user_id);`,

  // v31 — a PC belongs to chosen agents (EPIC-047). NULL means every agent of
  // the owner may use it (what existing PCs keep); a JSON list of agent keys
  // ('main' or a console agent id) limits it, and [] means none.
  `ALTER TABLE local_devices ADD COLUMN agents_json TEXT;`,

  // v32 — the agents are chosen before pairing (EPIC-047): the code carries
  // them to the new PC. Same meaning as local_devices.agents_json.
  `ALTER TABLE local_pair_codes ADD COLUMN agents_json TEXT;`,

  // v33 — an agent's communication style and its own avatar (EPIC-050).
  // style: 'professional' | 'casual' | 'educative', NULL for agents made
  // before (their SOUL keeps no style line). avatar: the uploaded image
  // (PNG/JPEG/WebP, at most 256 KB), avatar_type its MIME type.
  `ALTER TABLE console_agents ADD COLUMN style TEXT;
   ALTER TABLE console_agents ADD COLUMN avatar BLOB;
   ALTER TABLE console_agents ADD COLUMN avatar_type TEXT;`,

  // v34 — access per allowed person on Telegram and WhatsApp (EPIC-051).
  // who: the allowed-list entry (Telegram id or @username, WhatsApp phone).
  // No row means the defaults: the bot's own agent, no PC, files on, no limit.
  // owner_claim marks a request made with the owner's link code: it becomes
  // the owner only after the account confirms "Ini saya" in the console.
  `CREATE TABLE channel_access (
     user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     channel      TEXT NOT NULL,
     who          TEXT NOT NULL,
     persona_id   TEXT,
     local        INTEGER NOT NULL DEFAULT 0,
     files        INTEGER NOT NULL DEFAULT 1,
     daily_limit  INTEGER,
     updated_at   INTEGER NOT NULL,
     PRIMARY KEY (user_id, channel, who)
   );
   CREATE TABLE channel_usage (
     user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     channel  TEXT NOT NULL,
     who      TEXT NOT NULL,
     day      INTEGER NOT NULL,
     n        INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, channel, who, day)
   );
   ALTER TABLE telegram_requests ADD COLUMN owner_claim INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE wa_bot_requests ADD COLUMN owner_claim INTEGER NOT NULL DEFAULT 0;`,

  // v35 — what agents may change on a PC besides reading (EPIC-058):
  // {"edit":bool,"move":bool,"delete":bool}. NULL means read-only, which is
  // what every PC paired before keeps.
  `ALTER TABLE local_devices ADD COLUMN perms_json TEXT;`,
  // v36 — capabilities an agent asks its owner for (EPIC-060). `option` is a
  // known switch (web, conn:<id>, skill:<name>, pc:<device>:<perm>) or 'new'
  // for something Reddie cannot do yet; only a person approves it.
  `CREATE TABLE capability_requests (
     id TEXT PRIMARY KEY,
     workspace TEXT NOT NULL,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     agent TEXT NOT NULL,
     conversation_id TEXT,
     option TEXT NOT NULL,
     title TEXT NOT NULL,
     asked TEXT,
     reason TEXT,
     via TEXT,
     status TEXT NOT NULL DEFAULT 'pending',
     decided_by TEXT,
     note TEXT,
     created_at INTEGER NOT NULL,
     decided_at INTEGER
   );
   CREATE INDEX capability_requests_user ON capability_requests(workspace, user_id, status);`,

  // v37 — EPIC-061 the page of one agent. agent_schedules keeps only the last
  // run, so every run of a schedule is also written here: the agent's
  // performance and activity log are counted from these rows. No foreign key
  // on schedule_id: the history outlives a deleted schedule. An agent also
  // gets two free-text facts for its overview (who it reports to, department).
  `CREATE TABLE agent_runs (
     id              INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     persona_id      TEXT,                              -- NULL = the team's main agent
     schedule_id     INTEGER,
     title           TEXT NOT NULL,
     status          TEXT NOT NULL CHECK (status IN ('done', 'error')),
     error           TEXT,
     conversation_id TEXT,
     started_at      INTEGER NOT NULL,
     finished_at     INTEGER NOT NULL
   );
   CREATE INDEX agent_runs_agent ON agent_runs(user_id, persona_id, started_at);
   ALTER TABLE console_agents ADD COLUMN supervisor TEXT;
   ALTER TABLE console_agents ADD COLUMN department TEXT;`,

  // v38 — EPIC-062 Cara Kerja: the owner's working rules for one agent, one per
  // line. They are written into the agent's SOUL above the fixed rules.
  `ALTER TABLE console_agents ADD COLUMN rules TEXT;`,

  // v39 — EPIC-063. agent_jobs: one task a person gives an agent, run once, now
  // or at a set time (schedules repeat; these do not). agent_action_rules: what
  // an agent may not even propose (sending mail, writing to Notion, ...). No row
  // means the default: the agent proposes and a person confirms in chat.
  `CREATE TABLE agent_jobs (
     id              INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     persona_id      TEXT,                              -- NULL = the team's main agent
     title           TEXT NOT NULL,
     instruction     TEXT NOT NULL,
     due_at          INTEGER,                           -- NULL = as soon as possible
     status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'error', 'cancelled')),
     result          TEXT,
     error           TEXT,
     conversation_id TEXT,
     created_at      INTEGER NOT NULL,
     started_at      INTEGER,
     finished_at     INTEGER
   );
   CREATE INDEX agent_jobs_user ON agent_jobs(user_id, persona_id, created_at);
   CREATE INDEX agent_jobs_due ON agent_jobs(status, due_at);
   CREATE TABLE agent_action_rules (
     workspace  TEXT NOT NULL,
     agent      TEXT NOT NULL,
     action     TEXT NOT NULL,
     mode       TEXT NOT NULL CHECK (mode IN ('ask', 'deny')),
     updated_by TEXT,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (workspace, agent, action)
   );`,
  // 40 — EPIC-064: how the agent got to a reply (seconds, thinking, tools used),
  // shown under the message in Chat Agent.
  `ALTER TABLE messages ADD COLUMN trace_json TEXT;`,

  // v41 — EPIC-067: when the owner last opened a conversation, for the unread
  // mark. Conversations that exist today start as read.
  `ALTER TABLE conversations ADD COLUMN read_at INTEGER;
   UPDATE conversations SET read_at = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE read_at IS NULL;`,

  // v42 — EPIC-068: the owner's thumbs up/down on an answer (1, -1, NULL),
  // notices for the owner (the bell, and the account's own Telegram/WhatsApp
  // bot), and a goal a supervisor agent splits among its direct reports.
  `ALTER TABLE messages ADD COLUMN rating INTEGER;
   ALTER TABLE messages ADD COLUMN rated_at INTEGER;
   CREATE TABLE owner_notices (
     id              INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind            TEXT NOT NULL,
     title           TEXT NOT NULL,
     body            TEXT,
     agent           TEXT,
     conversation_id TEXT,
     created_at      INTEGER NOT NULL,
     read_at         INTEGER,
     sent_at         INTEGER
   );
   CREATE INDEX idx_owner_notices_user ON owner_notices(user_id, id DESC);
   CREATE TABLE owner_notice_prefs (
     user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     outside INTEGER NOT NULL DEFAULT 1
   );
   CREATE TABLE agent_delegations (
     id              INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     persona_id      TEXT,
     goal            TEXT NOT NULL,
     status          TEXT NOT NULL CHECK (status IN ('planning', 'working', 'summarizing', 'done', 'error')),
     plan_json       TEXT,
     result          TEXT,
     error           TEXT,
     conversation_id TEXT,
     created_at      INTEGER NOT NULL,
     finished_at     INTEGER
   );
   CREATE INDEX idx_agent_delegations_user ON agent_delegations(user_id, id DESC);
   ALTER TABLE agent_jobs ADD COLUMN delegation_id INTEGER;`,

  // v43 — EPIC-069: what the owner found wrong with an answer they thumbed down.
  `ALTER TABLE messages ADD COLUMN rating_note TEXT;`,

  // v44 — EPIC-070: the morning digest: on or off, its time (WIB), and the
  // last day it went out.
  `ALTER TABLE owner_notice_prefs ADD COLUMN digest INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE owner_notice_prefs ADD COLUMN digest_time TEXT NOT NULL DEFAULT '07:00';
   ALTER TABLE owner_notice_prefs ADD COLUMN digest_last TEXT;`,

  // v45 — EPIC-071: the owner may answer a command request from their linked
  // Telegram/WhatsApp (off until they switch it on), and a delegation that
  // repeats on set days.
  `ALTER TABLE owner_notice_prefs ADD COLUMN approve_outside INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE delegation_schedules (
     id                 INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     persona_id         TEXT,
     goal               TEXT NOT NULL,
     run_time           TEXT NOT NULL,
     days               TEXT NOT NULL,
     enabled            INTEGER NOT NULL DEFAULT 1,
     last_key           TEXT,
     last_delegation_id INTEGER,
     last_error         TEXT,
     created_at         INTEGER NOT NULL
   );
   CREATE INDEX idx_delegation_schedules_user ON delegation_schedules(user_id);`,
  // v46: EPIC-073, what a user chose in the Reddie ERP setup wizard. One saved
  // setup per account; the ERP tenant itself is made in a later stage.
  `
    CREATE TABLE erp_setups (
      user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      company         TEXT NOT NULL DEFAULT '',
      industry        TEXT NOT NULL,
      industry_detail TEXT NOT NULL DEFAULT '',
      size            TEXT NOT NULL,
      needs_json      TEXT NOT NULL DEFAULT '[]',
      modules_json    TEXT NOT NULL DEFAULT '[]',
      mode            TEXT NOT NULL DEFAULT 'manual',
      created_at      INTEGER NOT NULL,
      updated_at      INTEGER NOT NULL
    );`,
  // v47: EPIC-074, the ERP tenant made from a saved setup (one per account). The
  // ERP emails the password link itself; no ERP credential is stored here.
  `
    ALTER TABLE erp_setups ADD COLUMN erp_company_id   TEXT;
    ALTER TABLE erp_setups ADD COLUMN erp_email        TEXT;
    ALTER TABLE erp_setups ADD COLUMN erp_status       TEXT;
    ALTER TABLE erp_setups ADD COLUMN erp_pending_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE erp_setups ADD COLUMN erp_login_url    TEXT;
    ALTER TABLE erp_setups ADD COLUMN erp_created_at   INTEGER;`,
  // v48: EPIC-075, sign-in tickets from Reddie ERP already used. A ticket lives
  // 60 seconds; its id is kept until then so it cannot be replayed.
  `
    CREATE TABLE erp_sso_used (
      jti        TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );`
];

function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current > MIGRATIONS.length) {
    throw new Error(`database schema v${current} is newer than this code (v${MIGRATIONS.length})`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    const m = typeof MIGRATIONS[v] === 'string' ? { sql: MIGRATIONS[v] } : MIGRATIONS[v];
    // PRAGMA foreign_keys is a no-op inside a transaction, so it is set around it.
    if (m.foreignKeysOff) db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      if (m.foreignKeysOff && db.prepare('PRAGMA foreign_key_check').all().length) throw new Error(`migration v${v + 1} broke a foreign key`);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    } finally {
      if (m.foreignKeysOff) db.exec('PRAGMA foreign_keys = ON');
    }
  }
}

function openDb(dbPath = process.env.CHAT_DB_PATH || DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') fs.chmodSync(dbPath, 0o600); // holds password hashes
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

module.exports = { openDb, DEFAULT_DB_PATH, SCHEMA_VERSION: MIGRATIONS.length };
