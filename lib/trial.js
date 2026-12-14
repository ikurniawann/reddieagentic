// Trial console (EPIC-025): the public demo a visitor reaches from the lead
// form on reddie.id. The lead itself (name, phone, email) is stored by the
// landing page's own API; this server only decides who may open the demo.
//
//   POST /trial/start  cross-site form post from the landing page. Accepted
//                      only when the browser says it came from an allowed
//                      origin. Sets a signed cookie and redirects to /trial.
//   GET  /trial        the demo page, with the visitor's name filled in.
//                      Without a valid cookie the visitor goes back to the form.
//
// The demo is a simulation: it talks to no agent and stores nothing here.
const crypto = require('crypto');
const fs = require('fs');

const COOKIE = 'reddie_trial';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_NAME = 60;
const FALLBACK_NAME = 'Tamu';

// The page loads three.js and its fonts from these hosts. Cloudflare adds its
// Web Analytics beacon to pages served through the tunnel; it is allowed so
// visits to the demo are counted, and so the console stays free of CSP errors.
const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdn.jsdelivr.net https://static.cloudflareinsights.com",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' data: blob:",
  // 'self' covers the beacon's own report to /cdn-cgi/rum on this host.
  "connect-src 'self' https://cdn.jsdelivr.net https://cloudflareinsights.com",
  // EPIC-056: the Reddie ERP setup wizard (/erp-wizard) opens in a frame.
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ');

const b64 = (buf) => Buffer.from(buf).toString('base64url');

// A name is shown inside the page, so it carries no markup and no control
// characters, and it has a length a greeting can hold.
function cleanName(raw) {
  return String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME);
}

// The signing key lives beside the database. It is created on first use, so a
// fresh install needs no setup; deleting the file ends every trial session.
function loadSecret(file) {
  try {
    const existing = fs.readFileSync(file);
    if (existing.length >= 32) return existing;
  } catch (e) { /* created below */ }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(file, fresh, { mode: 0o600 });
  return fresh;
}

function parseOrigins(raw) {
  return new Set(String(raw || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean));
}

function createTrial({ secret, origins, landingUrl, pageFile, now = Date.now }) {
  const allowed = origins instanceof Set ? origins : parseOrigins(origins);
  let cached = null; // { mtimeMs, html }

  function mac(payload) {
    return b64(crypto.createHmac('sha256', secret).update(payload).digest());
  }

  function sign(name) {
    const payload = b64(JSON.stringify({ n: cleanName(name) || FALLBACK_NAME, e: now() + TTL_MS }));
    return payload + '.' + mac(payload);
  }

  // Returns { name } for a token this server signed and that has not expired.
  function verify(token) {
    if (typeof token !== 'string' || token.length > 600) return null;
    const dot = token.indexOf('.');
    if (dot < 1) return null;
    const payload = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1));
    const expected = Buffer.from(mac(payload));
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    let data;
    try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (e) { return null; }
    if (!data || typeof data.n !== 'string' || typeof data.e !== 'number' || data.e <= now()) return null;
    return { name: cleanName(data.n) || FALLBACK_NAME };
  }

  // Browsers send Origin on a cross-site form post; Referer covers the few
  // that do not. A request with neither did not come from the landing form.
  function originAllowed(headers) {
    const origin = headers.origin;
    if (origin && origin !== 'null') return allowed.has(origin);
    try { return allowed.has(new URL(headers.referer || '').origin); } catch (e) { return false; }
  }

  // The demo page with the visitor's name placed in a script block ahead of
  // the page's own script. "<" is escaped so a name cannot close that block.
  //
  // `liveAgentId` turns the page into the logged-in console (EPIC-027): its
  // Console conversation then talks to that agent through /api. The caller
  // must have checked the login; without it the page stays a simulation.
  function page(name, { liveAgentId, maxUpload, role, trial } = {}) {
    const st = fs.statSync(pageFile);
    if (!cached || cached.mtimeMs !== st.mtimeMs) {
      cached = { mtimeMs: st.mtimeMs, html: fs.readFileSync(pageFile, 'utf8') };
    }
    const data = { name: cleanName(name) || FALLBACK_NAME };
    if (liveAgentId !== undefined) {
      if (!/^[a-z0-9_-]{1,40}$/.test(String(liveAgentId))) throw new Error('invalid console agent id');
      data.live = true;
      data.agentId = String(liveAgentId);
      // Upload limit the Data Room shows (EPIC-029); the server enforces it.
      if (Number.isInteger(maxUpload) && maxUpload > 0) data.maxUpload = maxUpload;
      // Only shows or hides admin buttons (EPIC-030); the server checks every change.
      if (role === 'admin' || role === 'member' || role === 'trial') data.role = role;
      // EPIC-034: a trial account's status (numbers and flags only).
      if (trial && typeof trial === 'object') {
        data.trial = {
          daysLeft: Number(trial.daysLeft) || 0, expired: !!trial.expired, noExpiry: !!trial.noExpiry, passwordSet: !!trial.passwordSet,
          messagesToday: Number(trial.messagesToday) || 0, dailyLimit: Number(trial.dailyLimit) || 0, maxAgents: Number(trial.maxAgents) || 0
        };
      }
    }
    const boot = JSON.stringify(data).replace(/</g, '\\u003c');
    return cached.html.replace('</head>', () => `<script>window.__TRIAL=${boot}</script>\n</head>`);
  }

  return { sign, verify, originAllowed, page, landingUrl, cookieName: COOKIE, maxAgeSec: Math.floor(TTL_MS / 1000) };
}

module.exports = { createTrial, loadSecret, parseOrigins, cleanName, COOKIE, TTL_MS, PAGE_CSP, FALLBACK_NAME };
