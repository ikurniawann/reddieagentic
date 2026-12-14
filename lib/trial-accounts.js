// Trial accounts from reddie.id (EPIC-034).
//
// A visitor signs up with name, phone and email (or a verified Google email)
// and lands in /console with a real account. A trial account:
//   - is a users row with a random internal username ("t-1a2b3c4d") and an
//     unusable password until the Setup Wizard sets one; it logs in by email;
//   - has its own workspace: its agents, folders and files only (the team's
//     are never listed to it, and its are never listed to the team);
//   - runs on a separate Hermes container that sees trial files only;
//   - ends after TRIAL_DAYS, and sends at most DAILY_MESSAGES a day (WIB).
//
// An email that already has an account never logs anyone in from the form:
// typing someone's address must not open their account.
const crypto = require('crypto');
const auth = require('./auth');

const TRIAL_DAYS = 7;
const DAILY_MESSAGES = 50;
const MAX_AGENTS = 3;
const VERIFY_TTL_MS = 24 * 3600 * 1000;
const WIB_MS = 7 * 3600 * 1000;
const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;

const httpError = (status, msg, extra) => Object.assign(new Error(msg), { status }, extra || {});

function cleanName(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
function cleanEmail(v) {
  const e = String(v == null ? '' : v).trim().toLowerCase();
  return EMAIL_RE.test(e) && e.length <= 200 ? e : null;
}
function cleanPhone(v) {
  const raw = String(v == null ? '' : v).trim();
  const digits = raw.replace(/[\s().-]/g, '').replace(/^\+/, '');
  return /^\d{8,15}$/.test(digits) ? raw.slice(0, 20) : null;
}

// `expiry: false` switches the time limit off: no trial account ever counts as
// ended, whatever its stored end date. The daily message cap and the agent cap
// stay. The stored end date is kept, so switching it back on restores the limit.
function createTrialAccounts({ db, now = () => Date.now(), onEvent = () => {}, teamEmailDomain = '', expiry = true }) {
  const row = (userId) => db.prepare('SELECT * FROM trial_accounts WHERE user_id = ?').get(Number(userId));
  const byEmail = (email) => db.prepare('SELECT * FROM trial_accounts WHERE email = ?').get(String(email || '').toLowerCase());
  // A team account may log in as <username>@<teamEmailDomain> (e.g.
  // admin@reddie.id for the team user "admin"). Such an email always means the
  // team account: the form refuses it and the login never maps it to a trial.
  const teamDomain = String(teamEmailDomain || '').trim().toLowerCase().replace(/^@/, '');
  function teamUserForEmail(email) {
    if (!teamDomain) return null;
    const s = String(email || '').toLowerCase();
    const at = s.lastIndexOf('@');
    if (at < 1 || s.slice(at + 1) !== teamDomain) return null;
    const u = auth.getUserByUsername(db, s.slice(0, at));
    return u && !row(u.id) ? u : null;
  }

  function isTrial(user) { return !!(user && row(user.id)); }

  // A fresh internal username and an unusable random password.
  async function makeUser(displayName) {
    let username;
    do { username = 't-' + crypto.randomBytes(4).toString('hex'); } while (auth.getUserByUsername(db, username));
    // Admin of their own workspace (owner's decision); isTrial() still keeps them
    // out of everything outside it.
    return auth.createUser(db, { username, displayName: displayName || 'Tamu', password: crypto.randomBytes(24).toString('base64url'), role: 'admin' });
  }

  const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
  // A fresh verification token; its hash is stored, the token is emailed.
  function issueToken(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const t = now();
    db.prepare('UPDATE trial_accounts SET verify_hash = ?, verify_expires = ?, verify_sent_at = ? WHERE user_id = ?').run(hash(token), t + VERIFY_TTL_MS, t, userId);
    return token;
  }

  // From the reddie.id form. Returns { user } for a new account (with
  // verifyToken when `verify` is on), { pending, verifyToken? } for an email
  // still waiting for verification, or { exists: true } for a verified one.
  // No session is made for the last two.
  async function signUpForm({ name, phone, email }, { verify = false } = {}) {
    const n = cleanName(name); const e = cleanEmail(email); const p = cleanPhone(phone);
    if (!n) throw httpError(400, 'Nama belum diisi.');
    if (!p) throw httpError(400, 'Nomor HP belum benar.');
    if (!e) throw httpError(400, 'Alamat email belum benar.');
    // Either way the visitor gets a one-time link to the "create password"
    // page: by email when `verify` is on, else straight away (no email yet).
    if (teamUserForEmail(e)) return { exists: true, email: e };
    const have = byEmail(e);
    if (have && have.verified_at && (have.password_set || verify || have.source !== 'form')) return { exists: true, email: e };
    if (have && !verify) {
      // A form account that never set its password gets a new link (same as before
      // EPIC-035, when signing up again opened the console without a password).
      return { pending: true, email: e, name: n, verifyToken: issueToken(have.user_id) };
    }
    if (have) {
      // Signing up again before verifying sends a new link, at most once a minute.
      const fresh = have.verify_sent_at && now() - have.verify_sent_at < 60000;
      return { pending: true, email: e, name: n, verifyToken: fresh ? null : issueToken(have.user_id) };
    }
    const user = await makeUser(n);
    const t = now();
    db.prepare(`INSERT INTO trial_accounts (user_id, email, phone, source, password_set, created_at, expires_at, verified_at)
                VALUES (?, ?, ?, 'form', 0, ?, ?, ?)`).run(user.id, e, p, t, t + TRIAL_DAYS * 864e5, verify ? null : t);
    onEvent('trial_signup', user.username, verify ? 'form (menunggu verifikasi)' : 'form');
    return { user, email: e, name: n, verifyToken: issueToken(user.id) };
  }

  // From Google: the email is verified by Google, so an existing trial
  // account with it is logged in; otherwise one is made.
  async function signInGoogle({ email, name }) {
    const e = cleanEmail(email);
    if (!e) throw httpError(400, 'Email Google tidak valid.');
    if (teamUserForEmail(e)) throw httpError(403, 'Akun tim masuk dengan email dan password.');
    const have = byEmail(e);
    if (have) {
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(have.user_id);
      if (!u || u.disabled) throw httpError(403, 'Akun ini dinonaktifkan.');
      // Google has verified the address.
      if (!have.verified_at) db.prepare('UPDATE trial_accounts SET verified_at = ?, verify_hash = NULL WHERE user_id = ?').run(now(), have.user_id);
      onEvent('trial_login_google', u.username, null);
      return { user: { id: u.id, username: u.username, displayName: u.display_name, role: u.role }, created: false };
    }
    const user = await makeUser(cleanName(name) || e.split('@')[0]);
    const t = now();
    db.prepare(`INSERT INTO trial_accounts (user_id, email, phone, source, password_set, created_at, expires_at, verified_at)
                VALUES (?, ?, NULL, 'google', 0, ?, ?, ?)`).run(user.id, e, t, t + TRIAL_DAYS * 864e5, t);
    onEvent('trial_signup', user.username, 'google');
    return { user, created: true };
  }

  // The emailed link opens a "create password" page. tokenRow() checks the
  // link without using it up; completeVerification() uses it once: it marks
  // the email verified, sets the password, and starts the 7 days.
  function tokenRow(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const r = db.prepare('SELECT * FROM trial_accounts WHERE verify_hash = ?').get(hash(token));
    if (!r || !r.verify_expires || r.verify_expires < now()) return null;
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(r.user_id);
    if (!u || u.disabled) return null;
    return { r, u };
  }
  function checkToken(token) {
    const x = tokenRow(token);
    return x ? { email: x.r.email, name: x.u.display_name } : null;
  }
  async function completeVerification(token, password) {
    const x = tokenRow(token);
    if (!x) throw httpError(410, 'Tautan verifikasi tidak berlaku lagi.');
    try { auth.validatePassword(String(password || '')); } catch (e) { throw httpError(400, `Password minimal ${auth.MIN_PASSWORD} karakter.`); }
    const t = now();
    // Use the token up first, so a second submit of the same link fails.
    const used = db.prepare('UPDATE trial_accounts SET verify_hash = NULL, verify_expires = NULL WHERE user_id = ? AND verify_hash = ?').run(x.r.user_id, hash(token));
    if (!used.changes) throw httpError(410, 'Tautan verifikasi tidak berlaku lagi.');
    await auth.setPassword(db, x.u.username, String(password));
    db.prepare('UPDATE trial_accounts SET verified_at = COALESCE(verified_at, ?), password_set = 1, expires_at = ? WHERE user_id = ?')
      .run(t, x.r.verified_at ? x.r.expires_at : t + TRIAL_DAYS * 864e5, x.r.user_id);
    onEvent('trial_verified', x.u.username, 'password dibuat');
    return { email: x.r.email };
  }
  function isVerified(user) { const r = row(user.id); return !r || !!r.verified_at; }

  // Login form: an email resolves to the trial account's internal username.
  function usernameForLogin(input) {
    const s = String(input || '').trim().toLowerCase();
    if (!s.includes('@')) return s;
    const team = teamUserForEmail(s);
    if (team) return team.username;
    const r = byEmail(s);
    if (!r) return s;
    const u = db.prepare('SELECT username FROM users WHERE id = ?').get(r.user_id);
    return u ? u.username : s;
  }

  // The wizard's first step: set a password without knowing the random one.
  async function setFirstPassword(user, password) {
    const r = row(user.id);
    if (!r) throw httpError(403, 'Bukan akun trial.');
    if (r.password_set) throw httpError(409, 'Password sudah dibuat. Ganti lewat profil.');
    try { auth.validatePassword(String(password || '')); } catch (e) { throw httpError(400, `Password minimal ${auth.MIN_PASSWORD} karakter.`); }
    await auth.setPassword(db, user.username, String(password));
    db.prepare('UPDATE trial_accounts SET password_set = 1 WHERE user_id = ?').run(user.id);
    onEvent('password_changed', user.username, 'trial: first password');
    return { ok: true };
  }

  const startOfWibDay = (ms) => { const d = new Date(ms + WIB_MS); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - WIB_MS; };
  function sentToday(user) {
    return db.prepare(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
                       WHERE c.user_id = ? AND m.role = 'user' AND m.created_at >= ?`).get(user.id, startOfWibDay(now())).n;
  }

  function status(user) {
    const r = row(user.id);
    if (!r) return null;
    const t = now();
    return {
      email: r.email, source: r.source, passwordSet: !!r.password_set,
      expiresAt: r.expires_at, expired: expiry && t >= r.expires_at, daysLeft: Math.max(0, Math.ceil((r.expires_at - t) / 864e5)), noExpiry: !expiry,
      messagesToday: sentToday(user), dailyLimit: DAILY_MESSAGES, maxAgents: MAX_AGENTS
    };
  }

  // Before a chat turn: throws 403 when the trial ended, 429 at the daily cap.
  function checkSend(user) {
    const s = status(user);
    if (!s) return;
    if (s.expired) throw httpError(403, 'Masa trial sudah berakhir. Upgrade untuk melanjutkan.', { code: 'trial_expired' });
    if (s.messagesToday >= DAILY_MESSAGES) throw httpError(429, `Batas trial ${DAILY_MESSAGES} pesan per hari tercapai. Coba lagi besok.`, { code: 'trial_daily_limit' });
  }

  return { isTrial, signUpForm, signInGoogle, usernameForLogin, setFirstPassword, status, checkSend, row, checkToken, completeVerification, isVerified };
}

module.exports = { createTrialAccounts, cleanEmail, cleanPhone, TRIAL_DAYS, DAILY_MESSAGES, MAX_AGENTS };
