// Security audit trail (EPIC-005 T-030): who logged in, who failed, and every
// account change made with scripts/users.js. Never stores passwords, tokens
// or message content.
const KEEP_DAYS = 180;

const EVENTS = new Set([
  'login_ok', 'login_failed', 'login_throttled', 'logout',
  'user_added', 'user_disabled', 'user_enabled', 'password_reset', 'sessions_revoked', 'role_changed', 'password_changed',
  'wa_group_hidden', 'wa_group_purged',
  'wa_pair_started', 'wa_pair_scanned', 'wa_pair_cancelled', 'wa_pair_failed',
  'wa_number_changed', 'wa_apply_failed',
  'event_sent', 'event_cancelled',
  'profile_wa_verified', 'profile_wa_removed',
  'api_key_created', 'api_key_revoked', 'api_event_created', 'api_denied',
  'report_sent', 'report_deleted',
  'file_deleted',
  'doc_masked', 'doc_mask_failed',
  'automation_changed', 'automation_sent', 'automation_failed',
  'agent_config_changed', 'routine_created', 'routine_changed', 'routine_deleted', 'routine_ran', 'routine_failed',
  'google_client_set', 'google_connected', 'google_disconnected', 'google_expired',
  'google_action_proposed', 'google_action_done', 'google_action_failed',
  // EPIC-044: a member set or removed an API-token connection (Notion, ...).
  'connection_set', 'connection_removed',
  // EPIC-043: Google access requests while the Google app is in Testing mode.
  'google_access_requested', 'google_access_added', 'google_access_removed',
  // EPIC-045: schedules for a member's own console agents.
  'schedule_created', 'schedule_deleted',
  // EPIC-025: a landing-page visitor opened the trial console. No name here:
  // the lead is the landing page's record.
  'trial_start',
  // EPIC-030: console agents (each a Hermes profile) added, changed or removed by an admin.
  'console_agent_created', 'console_agent_changed', 'console_agent_deleted',
  // EPIC-032: Data Room folders.
  'folder_created', 'folder_changed', 'folder_deleted',
  // EPIC-034: trial accounts from reddie.id (form or Google).
  'trial_signup', 'trial_login_google',
  // EPIC-035: email verification of a trial account.
  'trial_verified', 'trial_verify_mail_failed',
  // EPIC-060: an agent asked for a capability; a person approved or turned it down.
  'capability_requested', 'capability_approved', 'capability_rejected',
  // EPIC-062: a procedure (SOP) written for an agent, or taken away.
  'agent_sop_saved', 'agent_sop_removed',
  // EPIC-063: a one-off task for an agent; what an agent may propose.
  'agent_job_created', 'agent_action_rule_changed',
  // EPIC-066 and EPIC-071: a goal handed to a supervising agent, once or on set days.
  'agent_delegation_created', 'agent_delegation_retried', 'delegation_schedule_created',
  // EPIC-073: a Reddie ERP setup saved from the wizard.
  'erp_setup_saved', 'erp_tenant_created', 'erp_tenant_failed', 'erp_sso_ok', 'erp_sso_failed', 'erp_open_ticket', 'erp_open_plain', 'erp_open_setup'
]);

function record(db, { event, username = null, ip = null, detail = null, at = Date.now() }) {
  if (!EVENTS.has(event)) throw new Error('unknown audit event: ' + event);
  db.prepare('INSERT INTO audit_log (at, event, username, ip, detail) VALUES (?, ?, ?, ?, ?)')
    .run(at, event, username === null ? null : String(username).slice(0, 64), ip, detail === null ? null : String(detail).slice(0, 200));
}

function recent(db, limit = 50) {
  return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
}

function purge(db, keepDays = KEEP_DAYS, now = Date.now()) {
  return db.prepare('DELETE FROM audit_log WHERE at < ?').run(now - keepDays * 24 * 60 * 60 * 1000).changes;
}

module.exports = { record, recent, purge, EVENTS, KEEP_DAYS };
