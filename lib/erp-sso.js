'use strict';
// Sign-in from Reddie ERP (EPIC-075). The ERP's "Reddie ID" button sends the
// user here with a ticket signed by a secret both servers hold
// (CHAT_ERP_SSO_SECRET here, REDDIE_ID_SSO_SECRET in the ERP). A ticket opens
// only the console account that made the ERP tenant it names, so an ERP user
// with no such account, or an ERP colleague of the owner, gets the login page.
// A ticket never creates an account and works once, within 60 seconds.
//
// The other way round (EPIC-076): the console's ERP button signs the same kind of
// ticket for the tenant its account made, and the ERP signs its owner in. Each
// ticket names its receiver in `aud`, so one side cannot replay the other's.
const crypto = require('node:crypto');

const SKEW_SEC = 30;   // clock difference allowed between the two servers
const TTL_SEC = 60;

function createErpSso({ db, secret = '', now = () => Date.now() }) {
  // Trimmed like the ERP side, so a stray space in .env does not break every ticket.
  const key = String(secret || '').trim();
  const available = key.length >= 32;

  // Returns the console user to sign in, or null with the reason for the audit log.
  function redeem(ticket) {
    if (!available) return { user: null, reason: 'off' };
    const [payload, sig, extra] = String(ticket || '').split('.');
    if (!payload || !sig || extra !== undefined || payload.length > 2000) return { user: null, reason: 'malformed' };
    const want = crypto.createHmac('sha256', key).update(payload).digest();
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return { user: null, reason: 'signature' };
    let c;
    try { c = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (e) { return { user: null, reason: 'malformed' }; }
    const t = Math.floor(now() / 1000);
    if (!c || c.v !== 1 || typeof c.jti !== 'string' || typeof c.company_id !== 'string' || typeof c.email !== 'string') return { user: null, reason: 'malformed' };
    // Tickets from ERP builds before EPIC-076 carry no `aud`.
    if (c.aud !== undefined && c.aud !== 'console') return { user: null, reason: 'audience' };
    if (!(c.exp >= t - SKEW_SEC) || !(c.iat <= t + SKEW_SEC)) return { user: null, reason: 'expired' };

    // Spend the ticket before looking up the account: a replay fails either way.
    db.prepare('DELETE FROM erp_sso_used WHERE expires_at < ?').run(now());
    const spent = db.prepare('INSERT OR IGNORE INTO erp_sso_used (jti, expires_at) VALUES (?, ?)').run(c.jti.slice(0, 64), (c.exp + SKEW_SEC) * 1000);
    if (!spent.changes) return { user: null, reason: 'replayed' };

    const row = db.prepare(`SELECT u.id, u.username, u.disabled FROM erp_setups e JOIN users u ON u.id = e.user_id
                             WHERE e.erp_company_id = ? AND lower(e.erp_email) = ?`).get(c.company_id, c.email.toLowerCase());
    if (!row) return { user: null, reason: 'no_linked_account' };
    if (row.disabled) return { user: null, reason: 'disabled' };
    return { user: { id: row.id, username: row.username }, reason: 'ok' };
  }

  // A ticket for the ERP tenant this console account made, or null when there is none.
  function issue(user) {
    if (!available || !user) return null;
    const row = db.prepare('SELECT erp_company_id, erp_email FROM erp_setups WHERE user_id = ? AND erp_company_id IS NOT NULL').get(user.id);
    if (!row || !row.erp_email) return null;
    const iat = Math.floor(now() / 1000);
    const payload = Buffer.from(JSON.stringify({ v: 1, aud: 'rederp', sub: String(user.id), email: String(row.erp_email).toLowerCase(),
      company_id: row.erp_company_id, iat, exp: iat + TTL_SEC, jti: crypto.randomBytes(16).toString('base64url') })).toString('base64url');
    return `${payload}.${crypto.createHmac('sha256', key).update(payload).digest('base64url')}`;
  }

  return { available, redeem, issue };
}

module.exports = { createErpSso };
