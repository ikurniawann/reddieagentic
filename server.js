// Single local server for Chat Center: serves the static page and the /api/
// the page uses, and talks to the Hermes agents on the users' behalf. One
// port, one origin — the target behind the agents.herrygunawan.com tunnel.
//
// Security model:
//   1. The Hermes API key never ships to the browser. It is read from the
//      environment (HERMES_API_KEY) and used only by lib/gateway.js.
//   2. Every team member logs in with their own account (SQLite, scrypt);
//      the browser holds a random session token in an HttpOnly cookie.
// Env is supplied by systemd via /home/hg/.config/chat-center.env
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { openDb } = require('./lib/db');
const auth = require('./lib/auth');
const audit = require('./lib/audit');
const { createGateway, DEFAULT_URL: DEFAULT_GATEWAY_URL } = require('./lib/gateway');
const { createApi } = require('./lib/api');
const { createWhatsApp } = require('./lib/whatsapp');
const { createWaArchive } = require('./lib/wa-archive');
const { createEvents } = require('./lib/events');
const { createTasks } = require('./lib/tasks');
const { createHub } = require('./lib/hub');
const { createNotifier } = require('./lib/notify');
const { createIntegrations } = require('./lib/integrations');
const { createGoogle } = require('./lib/google');
const { createSettings } = require('./lib/settings');
const { createReports } = require('./lib/reports');
const { createPerformance } = require('./lib/performance');
const { createAutomation } = require('./lib/automation');
const { createRoutines } = require('./lib/routines');
const { createVoice } = require('./lib/voice');
const media = require('./lib/media');
const { createMasking } = require('./lib/masking');
const { createAgentFiles } = require('./lib/agent-files');
const { createConsoleAgents } = require('./lib/console-agents');
const { createHermesProfiles } = require('./lib/hermes-profiles');
const { createDataroomFolders } = require('./lib/dataroom-folders');
const { createTrialAccounts, MAX_AGENTS: TRIAL_MAX_AGENTS } = require('./lib/trial-accounts');
const { createGoogleSso } = require('./lib/google-sso');
const { createMailer, verificationEmail } = require('./lib/mailer');
const { createLocalBridge, ensureHermesMcp } = require('./lib/local-bridge');
const { createSelfImprove } = require('./lib/self-improve');
const { createGoogleConnect } = require('./lib/google-connect');
const { createAppsConnect } = require('./lib/apps-connect');
const { createAgentSchedules } = require('./lib/agent-schedules');
const { createAgentJobs } = require('./lib/agent-jobs');
const { createOwnerNotices } = require('./lib/owner-notices');
const { createOwnerDigest } = require('./lib/owner-digest');
const { createDelegationSchedules } = require('./lib/delegation-schedules');
const { createErpSetup } = require('./lib/erp-setup');
const { createErpProvision } = require('./lib/erp-provision');
const { createErpSso } = require('./lib/erp-sso');
const { createFaceGen } = require('./lib/face-gen');
const { createAgentDelegations } = require('./lib/agent-delegations');
const { createTelegram } = require('./lib/telegram');
const { createWhatsAppBot } = require('./lib/whatsapp-bot');
const trialLib = require('./lib/trial');

// Fail fast on bad config. Production (systemd) must provide the Hermes
// API key; CHAT_DEV=1 is the explicit opt-out for local UI work. See .env.example.
const DEV = process.env.CHAT_DEV === '1';
// Loopback only, which is what production wants: cloudflared reaches it over
// 127.0.0.1 and nothing else should. A dev instance can bind elsewhere -- e.g.
// CHAT_HOST=100.70.249.65 to reach it from another device over Tailscale.
// Prefer naming one interface over 0.0.0.0, which would also expose it to the
// local network. Note that a non-loopback visitor gets no 'Secure' cookie and
// no https redirect (see visitorScheme), so plain http works there.
const HOST = process.env.CHAT_HOST || '127.0.0.1';
const REQUIRED_ENV = ['HERMES_API_KEY'];

function configError(msg) {
  console.error('Chat Center config error: ' + msg);
  process.exit(1);
}

function intEnv(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) configError(`${name} must be an integer between ${min} and ${max}, got "${raw}"`);
  return n;
}

if (!DEV) {
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
  if (missing.length) {
    configError(`missing required env ${missing.join(', ')} — set them in ~/.config/chat-center.env, or run with CHAT_DEV=1 for local development`);
  }
}

const GATEWAY = process.env.CHAT_HERMES_URL || DEFAULT_GATEWAY_URL;
// Hermes profile names the UI may talk to (default: the five team agents).
// Each must have API_SERVER_KEY = HERMES_API_KEY in its profile .env.
const AGENTS = (process.env.CHAT_AGENTS || 'dave,jaden,joel,dylan,nana')
  .split(',').map((s) => s.trim()).filter(Boolean);
if (!AGENTS.every((a) => /^[a-z0-9_-]+$/.test(a))) configError('CHAT_AGENTS must be a comma-separated list of agent ids');
// Console (EPIC-027): the Hermes profile the /console page talks to. Its
// profile is also the template for console agents (EPIC-030).
const CONSOLE_AGENT = process.env.CHAT_CONSOLE_AGENT || 'reddie';
const PORT = intEnv('CHAT_PORT', 8643, 1, 65535);
const ROOT = __dirname;
// Only this directory is reachable over HTTP. Everything else in ROOT (server
// code, docs, .git, .agentic) stays private.
const PUBLIC = path.join(ROOT, 'public');

const HERMES_API_KEY = process.env.HERMES_API_KEY || '';
const COOKIE_NAME = 'hgchat_session';
const COOKIE_MAX_AGE = Math.floor(auth.SESSION_TTL_MS / 1000);

let db;
try {
  db = openDb();
} catch (err) {
  configError('cannot open database (' + (process.env.CHAT_DB_PATH || 'data/chat-center.db') + '): ' + err.message);
}
if (auth.countActiveUsers(db) === 0) {
  const hint = 'no active users — create one with: node scripts/users.js add <username> --admin';
  if (DEV) console.warn('Warning: ' + hint + ' (dev: npm run dev:users -- add <username>)');
  else configError(hint);
}
// 5 failed logins per 15 minutes, counted per client IP and per username.
const loginLimiter = auth.createRateLimiter({ max: 5, windowMs: 15 * 60 * 1000 });
setInterval(() => { auth.purgeExpiredSessions(db); audit.purge(db); }, 60 * 60 * 1000).unref();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon'
};

// Attachments follow OpenClaw's inbound-media convention (where its Telegram
// channel dropped files; kept so older attachment paths stay valid): <slug>---<uuid>.<ext>. The agents read them
// with their normal filesystem tools, so an absolute path is the whole handoff.
// Nothing here is ever served back over HTTP — the directory sits outside ROOT.
const MEDIA_DIR = process.env.CHAT_MEDIA_DIR ||
  path.join(os.homedir(), '.openclaw', 'media', 'inbound');
const MAX_UPLOAD_BYTES = intEnv('CHAT_MAX_UPLOAD_BYTES', 10 * 1024 * 1024, 1, 1024 * 1024 * 1024);
const ALLOWED_EXT = media.ALLOWED_EXT;

// WhatsApp pairing for the "Koneksikan WA" page. It only pairs into a staging
// session; installing it (and restarting Hermes) is scripts/wa-apply.sh, run
// by a person. Pairing ends after the request that started it, so its audit
// entries name the user who started it and carry "web" instead of an IP.
const whatsapp = createWhatsApp({
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});

const gateway = createGateway({ url: GATEWAY, key: HERMES_API_KEY });

// Live updates to open browser tabs (EPIC-012 Chat & Discussion).
const hub = createHub();
// WhatsApp notifications for unread mentions/DMs/agent answers (EPIC-012 stage 3).
const notifier = createNotifier({
  db, hub,
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
notifier.start();

// Schedule (EPIC-009): events, Aurix agendas, and the outbox the bot sends
// (agenda on "Kirim", then reminders). The worker checks the outbox every 30s.
const events = createEvents({
  db, gateway,
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
events.start();

// Group reading + summaries from Hermes' WhatsApp group archive (read only).
const waArchive = createWaArchive({ db, gateway });
// API keys + the v1 API the WhatsApp agent uses to create events (EPIC-013).
const integrations = createIntegrations({
  db, events, waArchive,
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'api', detail })
});

// The office Google account agents use (EPIC-022); its sealing key sits beside the database.
const google = createGoogle({
  db, integrations,
  keyFile: path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'google.key'),
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'api', detail })
});

// Settings (EPIC-014): team accounts, system status, own password.
const settings = createSettings({
  db, whatsapp, gatewayUrl: GATEWAY,
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});

// Reports (EPIC-015): the archive of agent reports + the weekly team report.
const reports = createReports({
  db, gateway,
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
reports.start();

// Voice mode (EPIC-016): LiveKit tokens + transcripts; the engine is deploy/voice.
const voice = createVoice({ db, agents: AGENTS });

// Automation (EPIC-020): scheduled WhatsApp messages; every switch starts off.
const automation = createAutomation({
  db,
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
automation.start();

// Agent configuration (EPIC-023): standing context per agent + routines (scheduled
// agent runs that read the web); each run is a report in Reports. Aurix is
// configurable too, though it is not a chat agent here.
const CONFIG_AGENTS = [...new Set([...AGENTS, process.env.CHAT_WA_SUMMARY_AGENT || 'aurix'])]
  .map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) }));
const routines = createRoutines({
  // Reading several websites takes longer than a chat turn.
  db, gateway: createGateway({ url: GATEWAY, key: HERMES_API_KEY, timeoutMs: 15 * 60000 }), agents: CONFIG_AGENTS,
  // CHAT_AGENT_WEB=off where the agents have no web tools (EPIC-026).
  web: (process.env.CHAT_AGENT_WEB || 'on').toLowerCase() !== 'off',
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
routines.start();

// Files page (EPIC-021): owners and privacy of the files in the agent folders,
// and what an agent makes during a chat turn.
const agentFiles = createAgentFiles({ db, mediaDir: MEDIA_DIR, agents: AGENTS, hermesHome: process.env.CHAT_HERMES_HOME || path.join(os.homedir(), '.hermes') });

// Document masking (EPIC-024): raw uploads of maskable document types are
// written to a staging folder OUTSIDE the media dir and outside ~/.hermes, so
// an agent can never read the unmasked original off disk. Only the masked file
// is moved into the media dir.
//
// DEFAULT OFF, on purpose. This folder IS the live service, so a restart would
// otherwise switch masking on for the whole team before anyone had tried it --
// and a masking failure REFUSES the upload (fail closed), which would look like
// a broken attachment button. Turn it on deliberately with CHAT_MASKING=on in
// ~/.config/chat-center.env once it has been tested on a separate port.
const MASKING_ON = (process.env.CHAT_MASKING || 'off').toLowerCase() === 'on';
const masking = createMasking({
  stagingDir: path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'masking-staging'),
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
// Nothing raw may linger: staged originals older than an hour are swept.
setInterval(() => { try { masking.sweep(); } catch (e) { console.error('masking sweep:', e.message); } }, 15 * 60 * 1000).unref();

// Data Room folders (EPIC-032): team agents, console agents, and folders people make.
const folders = createDataroomFolders({
  db, mediaDir: MEDIA_DIR, agents: AGENTS,
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});

// Local Connection (EPIC-036): agents read files on the chatting user's own PC
// through Reddie Bridge. Team accounts only; off unless CHAT_LOCAL=on.
const LOCAL_ON = (process.env.CHAT_LOCAL || 'off').toLowerCase() === 'on';
// EPIC-046: trial accounts too, while the trial lasts, with at most
// CHAT_TRIAL_MAX_PCS PCs (default 1).
const TRIAL_MAX_PCS = intEnv('CHAT_TRIAL_MAX_PCS', 1, 1, 5);
const localBridge = LOCAL_ON ? createLocalBridge({
  db,
  allowUser: (u) => !trialAccounts.isTrial(u) || !(trialAccounts.status(u) || {}).expired,
  maxDevices: (u) => (trialAccounts.isTrial(u) ? TRIAL_MAX_PCS : Infinity)
}) : null;
// EPIC-043: a team member's own Google account. Uses the Google OAuth client of
// CHAT_GOOGLE_CLIENT_ID/SECRET (or the sign-in one); off without it.
const googleConnect = createGoogleConnect({
  db,
  keyFile: path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'google.key'),
  clientId: process.env.CHAT_GOOGLE_CLIENT_ID || process.env.CHAT_GOOGLE_SSO_CLIENT_ID || '',
  clientSecret: process.env.CHAT_GOOGLE_CLIENT_SECRET || process.env.CHAT_GOOGLE_SSO_CLIENT_SECRET || '',
  publicUrl: (process.env.CHAT_PUBLIC_URL || 'https://agenticreddie.reddie.id').replace(/\/+$/, ''),
  endpoints: process.env.CHAT_GOOGLE_API_BASE ? { auth: process.env.CHAT_GOOGLE_API_BASE + '/o/oauth2/v2/auth', token: process.env.CHAT_GOOGLE_API_BASE + '/token', revoke: process.env.CHAT_GOOGLE_API_BASE + '/revoke', userinfo: process.env.CHAT_GOOGLE_API_BASE + '/userinfo', api: process.env.CHAT_GOOGLE_API_BASE } : {},
  sheetsUrl: process.env.CHAT_GOOGLE_API_BASE || undefined,
  allowUser: (u) => !trialAccounts.isTrial(u),
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
// EPIC-044: services a member connects with their own API token (Notion first).
const appsConnect = createAppsConnect({
  db,
  keyFile: path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'google.key'),
  notionBase: process.env.CHAT_NOTION_API_BASE || undefined,
  allowUser: (u) => !trialAccounts.isTrial(u),
  onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
});
// EPIC-060: an agent asks its owner for capabilities it lacks (/mcp/improve).
const selfImprove = createSelfImprove({ db, onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail }) });
let LOCAL_MCP_SECRET = '';
if (LOCAL_ON) {
  const keyFile = path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'local-mcp.key');
  try { LOCAL_MCP_SECRET = fs.readFileSync(keyFile, 'utf8').trim(); } catch (e) { /* made below */ }
  if (!/^[A-Za-z0-9_-]{40,}$/.test(LOCAL_MCP_SECRET)) {
    LOCAL_MCP_SECRET = require('crypto').randomBytes(32).toString('base64url');
    fs.writeFileSync(keyFile, LOCAL_MCP_SECRET + '\n', { mode: 0o600 });
  }
  if (process.env.CHAT_HERMES_DATA) {
    try {
      const r = ensureHermesMcp({ dataDir: process.env.CHAT_HERMES_DATA, url: process.env.CHAT_LOCAL_MCP_URL || 'http://app:4010/mcp/local', secret: LOCAL_MCP_SECRET });
      if (r.updated.length) console.log('local bridge: MCP ditambahkan ke profil Hermes ' + r.updated.join(', ') + ' (berlaku setelah Hermes restart)');
      if (r.skipped.length) console.warn('local bridge: profil punya mcp_servers sendiri, dilewati: ' + r.skipped.join(', '));
    } catch (e) { console.error('local bridge: gagal menulis config Hermes:', e.message); }
  }
  // EPIC-046: the trial Hermes gets the PC server only (no Google or Notion for trial).
  if (process.env.CHAT_TRIAL_HERMES_DATA) {
    try {
      const r = ensureHermesMcp({ dataDir: process.env.CHAT_TRIAL_HERMES_DATA, url: process.env.CHAT_LOCAL_MCP_URL || 'http://app:4010/mcp/local', secret: LOCAL_MCP_SECRET, servers: ['local', 'improve'] });
      if (r.updated.length) console.log('local bridge: MCP ditambahkan ke profil Hermes trial ' + r.updated.join(', ') + ' (berlaku setelah Hermes trial restart)');
      if (r.skipped.length) console.warn('local bridge: profil trial punya mcp_servers sendiri, dilewati: ' + r.skipped.join(', '));
    } catch (e) { console.error('local bridge: gagal menulis config Hermes trial:', e.message); }
  }
}

// EPIC-041: skills that need a terminal (which agents here do not have) are kept
// off in every Hermes profile, so an agent never reaches for one and fails.
for (const dir of [process.env.CHAT_HERMES_DATA, process.env.CHAT_TRIAL_HERMES_DATA].filter(Boolean)) {
  let names = [];
  try { names = fs.readdirSync(path.join(dir, 'profiles')).filter((n) => /^[a-z][a-z0-9-]{1,40}$/.test(n)); } catch (e) { /* none yet */ }
  const caps = require('./lib/agent-capabilities');
  const { withCurrentRules } = require('./lib/console-agents');
  for (const n of names) {
    if (!fs.existsSync(path.join(dir, 'profiles', n, 'config.yaml'))) continue;   // a leftover folder, not a profile
    // The fixed SOUL rules (identity: AI from WIT.ID) stay current in every profile.
    try {
      const soulFile = path.join(dir, 'profiles', n, 'SOUL.md');
      const next = withCurrentRules(fs.readFileSync(soulFile, 'utf8'));
      if (next) { const st = fs.statSync(soulFile); const tmp = soulFile + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, next, { mode: st.mode & 0o777 }); fs.renameSync(tmp, soulFile); console.log('soul: aturan tetap diperbarui di profil ' + n); }
    } catch (e) { if (e.code !== 'ENOENT') console.warn('soul ' + n + ':', e.message); }
    try {
      if (caps.seedSkills(dir, n, CONSOLE_AGENT)) console.log('skills: skill bawaan disalin ke profil ' + n);
      caps.setSkill(dir, n, null);
    } catch (e) { console.warn('skills ' + n + ':', e.message); }
  }
}

// EPIC-068: notices for the account owner (the bell, and the account's own
// Telegram/WhatsApp bot once those exist, further down).
const ownerNotices = createOwnerNotices({ db, publicUrl: (process.env.CHAT_PUBLIC_URL || '').replace(/\/+$/, ''), maxPerHour: intEnv('CHAT_NOTICES_PER_HOUR', 6, 1, 60) });
// EPIC-070: one notice each morning with yesterday's work, counted from recorded rows.
const ownerDigest = createOwnerDigest({ db, notices: ownerNotices });
const api = createApi({
  db,
  gateway,
  localBridge,
  googleConnect,
  appsConnect,
  selfImprove: LOCAL_MCP_SECRET ? selfImprove : null,
  notices: ownerNotices,
  // EPIC-040: agent capabilities are switched on these Hermes profiles.
  hermesData: process.env.CHAT_HERMES_DATA || null,
  agents: AGENTS,
  mediaDir: MEDIA_DIR,
  agentFiles,
  whatsapp,
  // Group reading + summaries from Hermes' WhatsApp group archive (read only).
  waArchive,
  events,
  // Task Focus (EPIC-010): team tasks and their activity.
  tasks: createTasks({ db }),
  hub,
  notifier,
  integrations,
  settings,
  reports,
  // Performance (EPIC-019): read-only team numbers.
  performance: createPerformance({ db }),
  automation,
  routines,
  google,
  voice,
  // EPIC-030: the agents the console's Multi Agent page adds (personas).
  // Each is a Hermes profile; CHAT_HERMES_DATA is Hermes' data folder mounted
  // here (docker-compose.yml). Without it the page lists agents but cannot add any.
  folders,
  consoleAgents: createConsoleAgents({
    db, folders,
    hermes: process.env.CHAT_HERMES_DATA ? createHermesProfiles({ dataDir: process.env.CHAT_HERMES_DATA, template: CONSOLE_AGENT }) : null,
    onEvent: (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail })
  })
});

// Trial console (EPIC-025): the public demo a visitor opens after the lead form
// on the landing page. The landing page stores the lead; this server only lets
// the visitor in. CHAT_TRIAL_ORIGINS names the sites whose form may start a
// trial; an empty value turns the two routes off.
const TRIAL_ORIGINS = trialLib.parseOrigins(
  process.env.CHAT_TRIAL_ORIGINS === undefined ? 'https://reddie.id,https://www.reddie.id' : process.env.CHAT_TRIAL_ORIGINS
);
const TRIAL_LANDING = process.env.CHAT_TRIAL_LANDING || 'https://reddie.id/#section-contact';
if (!/^https?:\/\/[^\s"'<>]+$/.test(TRIAL_LANDING)) configError('CHAT_TRIAL_LANDING must be an http(s) URL');
// The public trial routes exist only when an origin is configured. The page
// itself is also the logged-in console (below), so it is always prepared.
const TRIAL_PUBLIC = TRIAL_ORIGINS.size > 0;
let trial = null;
try {
  trial = trialLib.createTrial({
    secret: trialLib.loadSecret(path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'trial.key')),
    origins: TRIAL_ORIGINS,
    landingUrl: TRIAL_LANDING,
    pageFile: path.join(__dirname, 'trial', 'console.html')
  });
} catch (err) {
  configError('cannot prepare the trial signing key: ' + err.message);
}
// Console (EPIC-027): the same page for logged-in accounts, with its chat wired
// to one real agent. Off unless that agent is in CHAT_AGENTS.
const CONSOLE_ON = AGENTS.includes(CONSOLE_AGENT);
// One visitor may restart the demo a few times; a script may not hammer it.
const trialLimiter = auth.createRateLimiter({ max: 20, windowMs: 15 * 60 * 1000 });

function redirect(res, location, extraHeaders) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', ...(extraHeaders || {}) });
  res.end();
}

// POST /trial/start — the landing page's form posts the visitor's name here
// once the lead is saved. Anything that did not come from that form, or that
// carries no name, goes back to the form.
function handleTrialStart(req, res) {
  const ip = clientIp(req);
  const key = 'trial:' + ip;
  if (trialLimiter.retryAfter(key)) {
    req.resume();
    res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': String(trialLimiter.retryAfter(key)), 'Cache-Control': 'no-store' });
    res.end('Terlalu banyak percobaan. Coba lagi beberapa menit lagi.');
    return;
  }
  trialLimiter.fail(key);
  if (!trial.originAllowed(req.headers)) { req.resume(); return redirect(res, trial.landingUrl); }
  readBody(req, 2048, (body) => {
    const name = trialLib.cleanName(new URLSearchParams(body).get('name'));
    if (!name) return redirect(res, trial.landingUrl);
    const secure = visitorScheme(req) === 'https';
    audit.record(db, { event: 'trial_start', ip });
    redirect(res, '/trial', {
      'Set-Cookie': `${trial.cookieName}=${trial.sign(name)}; Path=/trial; HttpOnly; SameSite=Lax; Max-Age=${trial.maxAgeSec}` + (secure ? '; Secure' : '')
    });
  });
}

// GET /trial — the demo page. A logged-in team member may open it too, to see
// what visitors see.
function handleTrialPage(req, res, user) {
  req.resume();
  const visitor = trial.verify(getCookie(req, trial.cookieName)) || (user ? { name: user.displayName || user.username } : null);
  if (!visitor) return redirect(res, trial.landingUrl);
  let html;
  try { html = trial.page(visitor.name); } catch (err) {
    console.error('trial page:', err.message);
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Demo sedang tidak tersedia.');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': trialLib.PAGE_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  });
  res.end(html);
}

// GET /console — logged-in accounts only (the caller has checked). The page's
// Console conversation uses /api/conversations with CONSOLE_AGENT.
function handleConsolePage(req, res, user, isTrial = false) {
  req.resume();
  let html;
  try { html = trial.page(user.displayName || user.username, { liveAgentId: CONSOLE_AGENT, maxUpload: MAX_UPLOAD_BYTES, role: isTrial ? 'trial' : user.role, trial: isTrial ? trialAccounts.status(user) : undefined }); } catch (err) {
    console.error('console page:', err.message);
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Console sedang tidak tersedia.');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': trialLib.PAGE_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  });
  res.end(html);
}

// ---------------------------------------------------------------------------
// Trial accounts from reddie.id (EPIC-034). A trial account gets the console
// with its own workspace: its own agents, folders and files, on a separate
// Hermes container that sees trial files only. Off unless CHAT_TRIAL_SIGNUP=on.
const auditEvent = (event, username, detail) => audit.record(db, { event, username, ip: 'web', detail });
// The trial time limit is off until its settings page exists (owner decision,
// 15 Dec 2026): trial accounts keep working past their end date. CHAT_TRIAL_EXPIRY=on restores it.
const TRIAL_EXPIRY = (process.env.CHAT_TRIAL_EXPIRY || 'off').toLowerCase() === 'on';
const trialAccounts = createTrialAccounts({ db, onEvent: auditEvent, teamEmailDomain: process.env.CHAT_TEAM_EMAIL_DOMAIN || '', expiry: TRIAL_EXPIRY });
const TRIAL_SIGNUP = (process.env.CHAT_TRIAL_SIGNUP || 'off').toLowerCase() === 'on';
const PUBLIC_URL = (process.env.CHAT_PUBLIC_URL || 'https://agenticreddie.reddie.id').replace(/\/+$/, '');
// EPIC-035: with Resend set up, a form sign-up gets a verification email and
// no session; the link opens a page that sets the password, then the login.
// Without it, sign-up logs in at once (the EPIC-034 behaviour).
const mailer = createMailer({
  apiKey: process.env.CHAT_RESEND_API_KEY || '',
  from: process.env.CHAT_MAIL_FROM || '',
  url: process.env.CHAT_RESEND_URL || undefined
});
const SIGNUP_SENT = process.env.CHAT_SIGNUP_SENT_URL || 'https://reddie.id/?daftar=cek-email#section-contact';
if (!/^https?:\/\/[^\s"'<>]+$/.test(SIGNUP_SENT)) configError('CHAT_SIGNUP_SENT_URL must be an http(s) URL');
const googleSso = createGoogleSso({
  clientId: process.env.CHAT_GOOGLE_SSO_CLIENT_ID || '',
  clientSecret: process.env.CHAT_GOOGLE_SSO_CLIENT_SECRET || '',
  redirectUri: PUBLIC_URL + '/auth/google/callback'
});
// The only API routes a trial account can reach.
const TRIAL_ALLOW = [
  /^\/api\/conversations(\/|$)/, /^\/api\/files\//, /^\/api\/agents\/[^/]+\/files(\/|$)/,
  /^\/api\/dataroom\/folders(\/|$)/, /^\/api\/console\/summary$/, /^\/api\/office$/, /^\/api\/brain(\/|$)/, /^\/api\/console-agents(\/|$)/, /^\/api\/capability-requests(\/|$)/, /^\/api\/trial\//
];
let trialCtx = null;
if (TRIAL_SIGNUP) {
  const tMedia = process.env.CHAT_TRIAL_MEDIA_DIR || path.join(path.dirname(path.resolve(MEDIA_DIR)), 'media-trial');
  fs.mkdirSync(tMedia, { recursive: true, mode: 0o770 });
  const tFolders = createDataroomFolders({ db, mediaDir: tMedia, agents: [], workspace: 'trial', onEvent: auditEvent });
  const tFiles = createAgentFiles({ db, mediaDir: tMedia, agents: [], hermesHome: process.env.CHAT_HERMES_HOME || path.join(os.homedir(), '.hermes') });
  const tAgents = createConsoleAgents({
    db, workspace: 'trial', perOwnerMax: TRIAL_MAX_AGENTS, folders: tFolders, onEvent: auditEvent,
    hermes: process.env.CHAT_TRIAL_HERMES_DATA ? createHermesProfiles({ dataDir: process.env.CHAT_TRIAL_HERMES_DATA, template: CONSOLE_AGENT }) : null
  });
  trialCtx = {
    mediaDir: tMedia, folders: tFolders, agentFiles: tFiles,
    api: createApi({
      db, gateway: createGateway({ url: process.env.CHAT_TRIAL_HERMES_URL || GATEWAY, key: HERMES_API_KEY }),
      agents: [CONSOLE_AGENT], mediaDir: tMedia, agentFiles: tFiles, folders: tFolders, consoleAgents: tAgents,
      workspace: 'trial', allow: TRIAL_ALLOW, trialAccounts, hermesData: process.env.CHAT_TRIAL_HERMES_DATA || null,
      localBridge,   // EPIC-046: the trial account's own PC
      selfImprove: LOCAL_MCP_SECRET ? selfImprove : null,
      notices: ownerNotices
    })
  };
}
const teamCtx = { mediaDir: MEDIA_DIR, folders, agentFiles };

// Telegram (EPIC-037): each account's own bot, long-polled from here. The
// trial workspace answers through its own Hermes, with its daily cap.
const TELEGRAM_ON = (process.env.CHAT_TELEGRAM || 'on').toLowerCase() !== 'off';
// EPIC-071: the owner's "izinkan" / "tolak" from their linked chat, through the same rules as the console.
const ownerApproval = (u, choice, via) => {
  const a = trialAccounts.isTrial(u) ? (trialCtx ? trialCtx.api : null) : api;
  return a ? a.answerApprovalOutside(u, choice, via) : Promise.resolve('off');
};
const telegram = TELEGRAM_ON ? createTelegram({
  db, ownerApproval,
  keyFile: path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'telegram.key'),
  apiBase: process.env.CHAT_TELEGRAM_API || undefined,
  apiFor: (u) => (trialAccounts.isTrial(u) ? (trialCtx ? trialCtx.api : null) : api)
}) : null;

// WhatsApp (EPIC-039): each account's own dedicated number, linked by QR. The
// wa service (wa/supervisor.js, CHAT_WA_URL) runs the bridges; off without it.
const waBot = process.env.CHAT_WA_URL ? createWhatsAppBot({
  db, ownerApproval,
  url: process.env.CHAT_WA_URL.replace(/\/+$/, ''),
  secretFile: path.join(path.dirname(process.env.CHAT_DB_PATH || path.join(__dirname, 'data', 'chat-center.db')), 'wa', '.secret'),
  maxAccounts: intEnv('CHAT_WA_MAX_ACCOUNTS', 20, 1, 500),
  apiFor: (u) => (trialAccounts.isTrial(u) ? (trialCtx ? trialCtx.api : null) : api)
}) : null;
if (waBot) waBot.key();
// EPIC-045: schedules for a trial account's own agents. Runs through the same
// channelTurn as Telegram/WhatsApp, so the trial Hermes and daily cap apply.
const agentSchedules = trialCtx ? createAgentSchedules({
  db, apiFor: (u) => (trialAccounts.isTrial(u) ? trialCtx.api : null),
  maxPerUser: intEnv('CHAT_TRIAL_MAX_SCHEDULES', 3, 1, 50), onEvent: auditEvent, notices: ownerNotices
}) : null;
// EPIC-063: one-off tasks for an agent ("Berikan tugas"), team and trial alike.
const agentJobs = createAgentJobs({
  db, apiFor: (u) => (trialAccounts.isTrial(u) ? (trialCtx ? trialCtx.api : null) : api),
  maxOpen: intEnv('CHAT_MAX_OPEN_JOBS', 10, 1, 100), onEvent: auditEvent, notices: ownerNotices
});
// EPIC-068: a goal a supervisor agent splits among its direct reports.
const agentDelegations = createAgentDelegations({
  db, jobs: agentJobs, notices: ownerNotices, apiFor: (u) => (trialAccounts.isTrial(u) ? (trialCtx ? trialCtx.api : null) : api),
  maxOpen: intEnv('CHAT_MAX_OPEN_DELEGATIONS', 3, 1, 20), onEvent: auditEvent
});
// EPIC-071: a delegation that repeats on set days.
const delegationSchedules = createDelegationSchedules({ db, delegations: agentDelegations, userOf: agentJobs.userOf, maxPerUser: intEnv('CHAT_MAX_DELEGATION_SCHEDULES', 5, 1, 50), onEvent: auditEvent });
// EPIC-073: the wizard's chat asks the user's own agent once per message; nothing is stored as a conversation.
const erpSetupApi = (user) => (trialAccounts.isTrial(user) ? (trialCtx ? trialCtx.api : null) : api);
const erpSetupAsk = (user) => { const a = erpSetupApi(user); return a && a.askOnce ? a : null; };
const erpSetup = createErpSetup({ db, onEvent: auditEvent, maxTurnsPerHour: intEnv('CHAT_ERP_SETUP_TURNS_PER_HOUR', 30, 1, 500),
  ask: (user, text) => {
    const a = erpSetupAsk(user);
    if (!a) throw Object.assign(new Error('agent tidak tersedia'), { status: 503 });
    return a.askOnce({ user, text, sessionKey: `erpsetup-${user.id}-${Date.now()}` });
  } });
// EPIC-074: the ERP makes the tenant; the console only holds a machine token for it.
const erpProvision = createErpProvision({ db, onEvent: auditEvent, url: process.env.CHAT_ERP_URL || '', token: process.env.CHAT_ERP_PROVISION_TOKEN || '',
  initialPassword: process.env.CHAT_ERP_INITIAL_PASSWORD || '' });
// EPIC-075: the ERP's "Reddie ID" button signs its tenant owner in here.
const erpSso = createErpSso({ db, secret: process.env.CHAT_ERP_SSO_SECRET || '' });
// Photo generation: the dusbam face-generate API, reached only from this server.
const faceGen = createFaceGen({ url: process.env.CHAT_FACEGEN_URL || '', onEvent: auditEvent,
  timeoutMs: intEnv('CHAT_FACEGEN_TIMEOUT_MS', 180000, 10000, 600000) });
// EPIC-076: where the console's "ERP" link lands. Same ERP the wizard provisions on,
// unless CHAT_ERP_URL is an address only this server can reach (a Docker service
// name): then CHAT_ERP_PUBLIC_URL names the one the browser opens.
const ERP_PUBLIC_URL = [process.env.CHAT_ERP_PUBLIC_URL, process.env.CHAT_ERP_URL, 'https://rederp.reddie.id']
  .find((u) => /^https?:\/\//.test(u || '')).replace(/\/+$/, '');
if (telegram) ownerNotices.addSender('telegram', telegram.notifyOwner, (id) => !!(db.prepare('SELECT owner_tg_id AS o FROM telegram_bots WHERE user_id = ?').get(id) || {}).o);
if (waBot) ownerNotices.addSender('whatsapp', waBot.notifyOwner, (id) => !!(db.prepare('SELECT owner_phone AS o FROM wa_bots WHERE user_id = ?').get(id) || {}).o);
// Sign-ups and Google sign-ins per address: enough for a person, not for a script.
const signupLimiter = auth.createRateLimiter({ max: 10, windowMs: 60 * 60 * 1000 });

function signupThrottled(req, res) {
  const key = 'signup:' + clientIp(req);
  if (signupLimiter.retryAfter(key)) {
    req.resume();
    res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Terlalu banyak pendaftaran dari alamat ini. Coba lagi nanti.');
    return true;
  }
  signupLimiter.fail(key);
  return false;
}

function startSession(req, res, user, location) {
  setSessionCookie(req, res, auth.createSession(db, user.id, req.headers['user-agent']));
  redirect(res, location);
}

// GET /auth/erp?ticket=… — EPIC-075: the "Reddie ID" button in Reddie ERP.
// A good ticket signs its linked account in; anything else lands on the login
// page, where the user signs in as usual. A browser already signed in as another
// account keeps that session: otherwise anyone could send a victim their own
// ticket and swap the victim into the sender's account.
function handleErpSso(req, res, reqUrl, current) {
  req.resume();
  const { user, reason } = erpSso.redeem(reqUrl.searchParams.get('ticket'));
  const other = user && current && current.id !== user.id;
  audit.record(db, { event: user && !other ? 'erp_sso_ok' : 'erp_sso_failed', username: user ? user.username : null, ip: clientIp(req),
    detail: other ? `other_session:${current.username}` : reason });
  // A valid ticket from an ERP user with no console account yet: the login page
  // points them to sign-up, which ends in the Setup Wizard.
  if (!user) return redirect(res, !erpSso.available ? '/login' : reason === 'no_linked_account' ? '/login?erp=daftar' : '/login?erp=gagal');
  if (current) return redirect(res, '/console#home');
  startSession(req, res, user, '/console#home');
}

// GET /erp/open — EPIC-076: the console's "ERP" link. An account that made an ERP
// tenant goes there with a one-time ticket and lands signed in; anyone else (no
// session, no tenant, SSO off) just gets the ERP's own front door.
function handleErpOpen(req, res, user) {
  req.resume();
  const t = user ? erpSso.issue(user) : null;
  // A signed-in account with no tenant yet makes one first: the console opens
  // its ERP wizard instead of the ERP's front door (where another account's
  // session in this browser would open instead).
  const setup = user && !t && erpSso.available;
  if (user) audit.record(db, { event: t ? 'erp_open_ticket' : setup ? 'erp_open_setup' : 'erp_open_plain', username: user.username, ip: clientIp(req), detail: t ? 'ok' : setup ? 'no_tenant' : 'off' });
  const to = t ? `${ERP_PUBLIC_URL}/api/auth/sso/reddie-id?ticket=${t}` : setup ? '/console?erp=setup' : ERP_PUBLIC_URL;
  redirect(res, to, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
}

// POST /signup — the reddie.id form (name, phone, email), after the landing
// page has stored the lead. A taken email goes to the login page instead.
// No session is made here: the visitor creates a password on /verify (opened
// from the email, or straight away while email is off), then logs in.
function handleSignup(req, res) {
  if (signupThrottled(req, res)) return;
  if (!trial.originAllowed(req.headers)) { req.resume(); return redirect(res, TRIAL_LANDING); }
  readBody(req, 4096, async (body) => {
    const q = new URLSearchParams(body);
    try {
      const verify = mailer.enabled();
      const r = await trialAccounts.signUpForm({ name: q.get('name'), phone: q.get('phone'), email: q.get('email') }, { verify });
      if (r.exists) return redirect(res, '/login?akun=ada&email=' + encodeURIComponent(r.email));
      if (!verify) return redirect(res, '/verify?token=' + encodeURIComponent(r.verifyToken));
      if (r.verifyToken) {
        const mail = verificationEmail({ name: r.name, link: PUBLIC_URL + '/verify?token=' + encodeURIComponent(r.verifyToken) });
        try { await mailer.send({ to: r.email, ...mail }); } catch (e) {
          console.error('verification mail:', e.message);
          auditEvent('trial_verify_mail_failed', r.user ? r.user.username : null, e.message.slice(0, 200));
        }
      }
      redirect(res, SIGNUP_SENT);
    } catch (e) {
      if (!e.status) console.error('signup:', e.message);
      redirect(res, TRIAL_LANDING);
    }
  });
}

// GET /verify?token= — the link in the verification email: a page that sets
// the password. POST /verify {token, password} uses the link up.
const VERIFY_PAGE = path.join(PUBLIC, 'verify.html');
function handleVerifyPage(req, res, url) {
  req.resume();
  const t = trialAccounts.checkToken(url.searchParams.get('token') || '');
  if (!t) return redirect(res, '/login?verifikasi=gagal');
  fs.readFile(VERIFY_PAGE, 'utf8', (err, html) => {
    if (err) { res.writeHead(500); res.end(); return; }
    const email = JSON.stringify(t.email).replace(/</g, '\\u003c');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end(html.replace('__EMAIL__', () => email));
  });
}
const verifyLimiter = auth.createRateLimiter({ max: 20, windowMs: 15 * 60 * 1000 });
function handleVerifySubmit(req, res) {
  const key = 'verify:' + clientIp(req);
  if (verifyLimiter.retryAfter(key)) { req.resume(); return sendJson(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi nanti.' }); }
  readBody(req, 4096, async (body) => {
    let d = {};
    try { d = JSON.parse(body) || {}; } catch (e) { /* treated as empty */ }
    try {
      const r = await trialAccounts.completeVerification(String(d.token || ''), d.password);
      sendJson(res, 200, { ok: true, email: r.email });
    } catch (e) {
      if (e.status === 410) verifyLimiter.fail(key);
      if (!e.status) console.error('verify:', e.message);
      sendJson(res, e.status || 500, { error: e.status ? e.message : 'Gagal menyimpan password.' });
    }
  });
}

const G_STATE = 'g_state';
function handleGoogleStart(req, res) {
  req.resume();
  if (!googleSso.enabled()) return redirect(res, TRIAL_LANDING);
  if (signupThrottled(req, res)) return;
  const state = crypto.randomBytes(16).toString('hex');
  const secure = visitorScheme(req) === 'https';
  res.setHeader('Set-Cookie', `${G_STATE}=${state}; Path=/auth/google; HttpOnly; SameSite=Lax; Max-Age=600` + (secure ? '; Secure' : ''));
  redirect(res, googleSso.startUrl(state));
}
async function handleGoogleCallback(req, res, url) {
  req.resume();
  const state = url.searchParams.get('state') || '';
  const saved = getCookie(req, G_STATE) || '';
  const fail = (why) => { console.error('google sso:', why); redirect(res, '/login?google=gagal'); };
  if (!googleSso.enabled()) return redirect(res, TRIAL_LANDING);
  if (!state || state.length !== saved.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(saved))) return fail('state tidak cocok');
  const code = url.searchParams.get('code');
  if (!code) return fail(url.searchParams.get('error') || 'tanpa kode');
  try {
    const who = await googleSso.exchange(code);
    const r = await trialAccounts.signInGoogle(who);
    startSession(req, res, r.user, '/console#home');
  } catch (e) { fail(e.message); }
}

// Keep only a basename, and only characters that are safe in a shell argument
// and in a path — the agent will be handed this string.
function sanitizeUploadName(raw) {
  let name = String(raw || 'file');
  // The client percent-encodes the name, because headers cannot carry non-ASCII.
  try { name = decodeURIComponent(name); } catch (e) { /* keep it as sent */ }
  const flat = name.replace(/\\/g, '/');
  const base = flat.slice(flat.lastIndexOf('/') + 1);
  const m = base.match(/\.([A-Za-z0-9]{1,8})$/);
  const ext = m ? m[1].toLowerCase() : '';
  const rawStem = ext ? base.slice(0, base.length - ext.length - 1) : base;
  const stem = rawStem
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 60) || 'file';
  return { stem, ext };
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

/* ── Google, per member (EPIC-043) ── */

function handleGoogleConnect(req, res, user, urlNoQuery, reqUrl) {
  if (urlNoQuery === '/api/connections/google' && req.method === 'GET') { req.resume(); return sendJson(res, 200, googleConnect.status(user)); }
  // Testing mode: a member asks for their Google email to be added as a test
  // user; admins see the list and mark each one added.
  const fail = (e) => sendJson(res, e.status || 500, { error: e.message });
  if (urlNoQuery === '/api/connections/google/request' && req.method === 'POST') {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
    return readBody(req, 1024, (raw) => {
      let body = {};
      try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
      try { sendJson(res, 200, googleConnect.requestAccess(user, body.email)); } catch (e) { fail(e); }
    });
  }
  const rq = /^\/api\/connections\/google\/requests(?:\/(\d{1,10}))?$/.exec(urlNoQuery);
  if (rq) {
    req.resume();
    if (user.role !== 'admin' || trialAccounts.isTrial(user)) return sendJson(res, 403, { error: 'hanya admin' });
    try {
      if (!rq[1] && req.method === 'GET') return sendJson(res, 200, { requests: googleConnect.accessRequests() });
      if (rq[1] && req.method === 'POST') return sendJson(res, 200, { requests: googleConnect.markAccess(user, rq[1], true) });
      if (rq[1] && req.method === 'DELETE') return sendJson(res, 200, { requests: googleConnect.markAccess(user, rq[1], false) });
    } catch (e) { return fail(e); }
    return sendJson(res, 405, { error: 'method not allowed' });
  }
  if (urlNoQuery === '/api/connections/google' && req.method === 'DELETE') {
    req.resume();
    return googleConnect.disconnect(user).then((s) => sendJson(res, 200, s), (e) => sendJson(res, e.status || 500, { error: e.message }));
  }
  if (urlNoQuery === '/api/connections/google/start' && req.method === 'GET') {
    req.resume();
    try { return redirect(res, googleConnect.startUrl(user)); } catch (e) { return redirect(res, '/console?google=' + encodeURIComponent(e.message) + '#multi'); }
  }
  if (urlNoQuery === '/connections/google/callback' && req.method === 'GET') {
    req.resume();
    return googleConnect.callback(user, reqUrl.searchParams)
      .then((r) => redirect(res, '/console?google=ok&email=' + encodeURIComponent(r.email || '') + '#multi'))
      .catch((e) => redirect(res, '/console?google=' + encodeURIComponent(e.message) + '#multi'));
  }
  req.resume();
  sendJson(res, 404, { error: 'not found' });
}

/* ── API-token connections, per member (EPIC-044) ── */

function handleAppsConnect(req, res, user, app) {
  const fail = (e) => sendJson(res, e.status || 500, { error: e.message });
  if (!appsConnect.apps.includes(app)) { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (req.method === 'GET') { req.resume(); return sendJson(res, 200, appsConnect.status(user, app)); }
  if (req.method === 'DELETE') { req.resume(); try { return sendJson(res, 200, appsConnect.disconnect(user, app)); } catch (e) { return fail(e); } }
  if (req.method !== 'PUT') { req.resume(); return sendJson(res, 405, { error: 'method not allowed' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 4096, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    appsConnect.connect(user, app, body.token).then((s) => sendJson(res, 200, s), fail);
  });
}

/* ── Schedules of a member's own agents (EPIC-045) ── */

function handleSchedulesApi(req, res, user, urlNoQuery) {
  if (!agentSchedules) { req.resume(); return sendJson(res, 200, { available: false }); }
  const send = (p) => Promise.resolve().then(p)
    .then((out) => sendJson(res, 200, { available: true, ...out }))
    .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  const m = /^\/api\/schedules\/(\d{1,10})(\/run)?$/.exec(urlNoQuery);
  if (req.method === 'GET' && urlNoQuery === '/api/schedules') { req.resume(); return send(() => agentSchedules.list(user)); }
  if (req.method === 'DELETE' && m && !m[2]) { req.resume(); return send(() => agentSchedules.remove(user, m[1])); }
  if (req.method === 'POST' && m && m[2]) { req.resume(); return send(() => agentSchedules.runNow(user, m[1])); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    if (req.method === 'POST' && urlNoQuery === '/api/schedules') return send(() => agentSchedules.create(user, body));
    if (req.method === 'PATCH' && m && !m[2]) return send(() => agentSchedules.update(user, m[1], body));
    sendJson(res, 404, { error: 'not found' });
  });
}

/* ── One-off tasks for an agent (EPIC-063) ── */

function handleJobsApi(req, res, user, urlNoQuery, reqUrl) {
  const send = (p, code = 200) => Promise.resolve().then(p)
    .then((out) => sendJson(res, code, out))
    .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  const m = /^\/api\/agent-jobs\/(\d{1,10})\/cancel$/.exec(urlNoQuery);
  if (req.method === 'GET' && urlNoQuery === '/api/agent-jobs') {
    req.resume();
    const agent = reqUrl.searchParams.get('agent');
    if (agent !== null && !/^(main|p_[0-9a-f]{8})$/.test(agent)) return sendJson(res, 400, { error: 'agent tidak valid' });
    return send(() => agentJobs.list(user, agent === null ? undefined : agent));
  }
  if (req.method === 'POST' && m) { req.resume(); return send(() => ({ job: agentJobs.cancel(user, m[1]) })); }
  if (req.method !== 'POST' || urlNoQuery !== '/api/agent-jobs') { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    send(() => ({ job: agentJobs.create(user, body) }), 201);
  });
}

/* ── Notifikasi pemilik dan delegasi (EPIC-068) ── */

function handleNoticesApi(req, res, user, urlNoQuery) {
  const send = (p, code = 200) => Promise.resolve().then(p)
    .then((out) => sendJson(res, code, out))
    .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  if (req.method === 'GET' && urlNoQuery === '/api/notices') { req.resume(); return send(() => ownerNotices.list(user)); }
  if (req.method === 'POST' && urlNoQuery === '/api/notices/read') { req.resume(); return send(() => ownerNotices.readAll(user)); }
  if (req.method !== 'PATCH' || urlNoQuery !== '/api/notices/prefs') { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    send(() => ownerNotices.setPrefs(user, body));
  });
}

// EPIC-073: the Reddie ERP setup wizard. Catalog and saved setup, module
// recommendation, the chat with the user's own agent, and saving the result.
function handleErpSetupApi(req, res, user, urlNoQuery) {
  const send = (p, code = 200) => Promise.resolve().then(p)
    .then((out) => sendJson(res, code, out))
    .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  if (req.method === 'GET' && urlNoQuery === '/api/erp-setup') {
    req.resume();
    return send(() => ({ catalog: erpSetup.catalog(), saved: erpSetup.get(user), agent: !!erpSetupAsk(user), erp: erpProvision.status(user) }));
  }
  const post = { '/api/erp-setup/recommend': (b) => erpSetup.recommend(b), '/api/erp-setup/agent': (b) => erpSetup.agentTurn(user, b),
    '/api/erp-setup/provision': (b) => erpProvision.create(user, b) }[urlNoQuery];
  const put = urlNoQuery === '/api/erp-setup' ? (b) => erpSetup.save(user, b) : null;
  const run = req.method === 'POST' ? post : req.method === 'PUT' ? put : null;
  if (!run) { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    send(() => run(body));
  });
}

// Photo generation: GET says whether it is switched on, POST .../generate makes one photo.
function handleFaceGenApi(req, res, user, urlNoQuery) {
  if (req.method === 'GET' && urlNoQuery === '/api/face-gen') { req.resume(); return sendJson(res, 200, { available: faceGen.available }); }
  if (!(req.method === 'POST' && urlNoQuery === '/api/face-gen/generate')) { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    faceGen.generate(user, body)
      .then((out) => sendJson(res, 200, out))
      .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  });
}

// EPIC-071: everything that waits for the user, and a search over their conversations.
function handleWaitingApi(req, res, user, urlNoQuery, reqUrl) {
  req.resume();
  if (req.method !== 'GET') return sendJson(res, 404, { error: 'not found' });
  const a = trialAccounts.isTrial(user) ? (trialCtx ? trialCtx.api : null) : api;
  try {
    if (!a) return sendJson(res, 503, { error: 'agent tidak tersedia' });
    if (urlNoQuery === '/api/search') return sendJson(res, 200, { results: a.search(user, reqUrl.searchParams.get('q') || '') });
    const items = a.waiting(user);
    const week = Date.now() - 7 * 864e5;
    for (const d of agentDelegations.list(user).delegations) {
      if (!d.finishedAt || d.finishedAt < week) continue;
      for (const p of d.parts) if (p.status === 'error') items.push({ kind: 'delegation', at: d.finishedAt, agent: p.agent, delegationId: d.id, title: `Bagian ${p.name} gagal di delegasi "${d.goal.slice(0, 60)}"`, body: p.error || '' });
    }
    if (agentSchedules && trialAccounts.isTrial(user)) {
      for (const s of agentSchedules.list(user).schedules) if (s.enabled && s.last && s.last.status === 'error') items.push({ kind: 'schedule', at: s.last.at, agent: s.personaId || 'main', title: `Jadwal "${s.title}" gagal`, body: s.last.error || '' });
    }
    items.sort((x, y) => (x.kind === 'approval' ? 0 : 1) - (y.kind === 'approval' ? 0 : 1) || y.at - x.at);
    sendJson(res, 200, { items, count: items.length });
  } catch (e) { sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }); }
}

function handleDelegationSchedulesApi(req, res, user, urlNoQuery) {
  const send = (p, code = 200) => Promise.resolve().then(p)
    .then((out) => sendJson(res, code, out))
    .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  const m = /^\/api\/delegation-schedules\/(\d{1,10})$/.exec(urlNoQuery);
  if (req.method === 'GET' && urlNoQuery === '/api/delegation-schedules') { req.resume(); return send(() => delegationSchedules.list(user)); }
  if (req.method === 'DELETE' && m) { req.resume(); return send(() => delegationSchedules.remove(user, m[1])); }
  const post = req.method === 'POST' && urlNoQuery === '/api/delegation-schedules', patch = req.method === 'PATCH' && m;
  if (!post && !patch) { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    if (patch) return send(() => delegationSchedules.update(user, m[1], body));
    send(() => delegationSchedules.create(user, body), 201);
  });
}

function handleDelegationsApi(req, res, user, urlNoQuery) {
  const send = (p, code = 200) => Promise.resolve().then(p)
    .then((out) => sendJson(res, code, out))
    .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  const m = /^\/api\/agent-delegations\/(\d{1,10})$/.exec(urlNoQuery);
  if (req.method === 'GET' && urlNoQuery === '/api/agent-delegations') { req.resume(); return send(() => agentDelegations.list(user)); }
  if (req.method === 'GET' && m) { req.resume(); return send(() => ({ delegation: agentDelegations.get(user, m[1]) })); }
  const retry = /^\/api\/agent-delegations\/(\d{1,10})\/retry$/.exec(urlNoQuery);
  if (req.method !== 'POST' || (urlNoQuery !== '/api/agent-delegations' && !retry)) { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    if (retry) return send(() => ({ delegation: agentDelegations.retry(user, retry[1], body.agent) }));
    send(() => ({ delegation: agentDelegations.create(user, body) }), 201);
  });
}

/* ── Telegram (EPIC-037) ── */

function handleTelegramApi(req, res, user, urlNoQuery, reqUrl) {
  if (!telegram) { req.resume(); return sendJson(res, 200, { available: false }); }
  const send = (p) => Promise.resolve().then(p)
    .then((out) => sendJson(res, 200, { available: true, ...out }))
    .catch((e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  if (req.method === 'GET') {
    req.resume();
    if (urlNoQuery === '/api/telegram') return send(() => telegram.view(user));
    if (urlNoQuery === '/api/telegram/summary') return send(() => telegram.summary(user, reqUrl.searchParams.get('range') || 'today'));
    return sendJson(res, 404, { error: 'not found' });
  }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    const m = /^\/api\/telegram\/requests\/(\d+)$/.exec(urlNoQuery);
    if (urlNoQuery === '/api/telegram/connect' && req.method === 'POST') return send(() => telegram.connect(user, body));
    if (urlNoQuery === '/api/telegram' && req.method === 'PUT') return send(() => telegram.update(user, body));
    if (urlNoQuery === '/api/telegram' && req.method === 'DELETE') return send(() => telegram.disconnect(user));
    if (urlNoQuery === '/api/telegram/link' && req.method === 'POST') return send(() => telegram.linkCode(user));
    if (urlNoQuery === '/api/telegram/owner' && req.method === 'POST') return send(() => telegram.claimOwner(user, body.tgUserId));
    if (urlNoQuery === '/api/telegram/access' && req.method === 'PUT') return send(() => telegram.setAccess(user, body));
    if (urlNoQuery === '/api/telegram/summary' && req.method === 'POST') return send(() => telegram.makeSummary(user, body.range || 'today'));
    if (m && req.method === 'POST') return send(() => telegram.allowRequest(user, m[1], { owner: body.owner === true }));
    if (m && req.method === 'DELETE') return send(() => telegram.dismissRequest(user, m[1]));
    sendJson(res, 404, { error: 'not found' });
  });
}

/* ── WhatsApp (EPIC-039) ── */

function handleWhatsAppApi(req, res, user, urlNoQuery, reqUrl) {
  if (!waBot) { req.resume(); return sendJson(res, 200, { available: false }); }
  const send = (p) => Promise.resolve().then(p)
    .then((out) => sendJson(res, 200, { available: true, ...out }))
    .catch((e) => sendJson(res, e.status && e.status < 600 ? e.status : 500, { error: e.status ? e.message : 'internal error' }));
  if (req.method === 'GET') {
    req.resume();
    if (urlNoQuery === '/api/whatsapp') return send(() => waBot.view(user));
    if (urlNoQuery === '/api/whatsapp/summary') return send(() => waBot.summary(user, reqUrl.searchParams.get('range') || 'today'));
    return sendJson(res, 404, { error: 'not found' });
  }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  readBody(req, 16 * 1024, (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    const m = /^\/api\/whatsapp\/requests\/([^/]{1,120})$/.exec(urlNoQuery);
    let rid = null;
    if (m) { try { rid = decodeURIComponent(m[1]); } catch (e) { return sendJson(res, 400, { error: 'bad id' }); } }
    if (urlNoQuery === '/api/whatsapp/pair' && req.method === 'POST') return send(() => waBot.pair(user, body));
    if (urlNoQuery === '/api/whatsapp' && req.method === 'PUT') return send(() => waBot.update(user, body));
    if (urlNoQuery === '/api/whatsapp' && req.method === 'DELETE') return send(() => waBot.disconnect(user));
    if (urlNoQuery === '/api/whatsapp/link' && req.method === 'POST') return send(() => waBot.linkCode(user));
    if (urlNoQuery === '/api/whatsapp/access' && req.method === 'PUT') return send(() => waBot.setAccess(user, body));
    if (urlNoQuery === '/api/whatsapp/summary' && req.method === 'POST') return send(() => waBot.makeSummary(user, body.range || 'today'));
    if (m && req.method === 'POST') return send(() => waBot.allowRequest(user, rid, { owner: body.owner === true }));
    if (m && req.method === 'DELETE') return send(() => waBot.dismissRequest(user, rid));
    sendJson(res, 404, { error: 'not found' });
  });
}

/* ── Local Connection (EPIC-036) ── */

const BRIDGE_DIR = path.join(__dirname, 'bridge');
const BRIDGE_FILES = { '/local/bridge.js': 'reddie-bridge.js', '/local/install.sh': 'install.sh', '/local/install.ps1': 'install.ps1' };
const pairLimiter = auth.createRateLimiter({ max: 20, windowMs: 15 * 60 * 1000 });
const bearer = (req) => { const m = /^Bearer (\S+)$/.exec(req.headers.authorization || ''); return m ? m[1] : ''; };

// Hermes, with the shared secret, and never through the Cloudflare tunnel
// (every request that came through it carries CF-Connecting-IP).
function handleLocalMcp(req, res, server) {
  const given = String(req.headers['x-reddie-mcp'] || '');
  const digest = (v) => require('crypto').createHash('sha256').update(String(v), 'utf8').digest();
  const ok = !req.headers['cf-connecting-ip'] && !!LOCAL_MCP_SECRET &&
    require('crypto').timingSafeEqual(digest(given), digest(LOCAL_MCP_SECRET));
  if (!ok) { req.resume(); return sendJson(res, 403, { error: 'forbidden' }); }
  if (req.method === 'GET') { req.resume(); res.writeHead(405, { Allow: 'POST' }); return res.end(); }
  if (req.method === 'DELETE') { req.resume(); res.writeHead(200); return res.end(); }
  if (req.method !== 'POST') { req.resume(); res.writeHead(405); return res.end(); }
  readBody(req, 256 * 1024, async (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const batch = Array.isArray(msg);
    const out = (await Promise.all((batch ? msg : [msg]).map((m) => server.handleMcp(m)))).filter(Boolean);
    if (!out.length) { res.writeHead(202); return res.end(); }
    sendJson(res, 200, batch ? out : out[0]);
  });
}

// Reddie Bridge on a PC: installers and script, pairing, long-poll, results.
function handleLocalBridge(req, res, urlNoQuery) {
  if (req.method === 'GET' && BRIDGE_FILES[urlNoQuery]) {
    req.resume();
    return fs.readFile(path.join(BRIDGE_DIR, BRIDGE_FILES[urlNoQuery]), 'utf8', (err, text) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(text.split('__REDDIE_SERVER__').join(PUBLIC_URL));
    });
  }
  if (req.method !== 'POST') { req.resume(); return sendJson(res, 404, { error: 'not found' }); }
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  // A big body is only read for a PC that is paired: check the token first.
  if (urlNoQuery !== '/local/pair' && !localBridge.knownToken(bearer(req))) { req.resume(); return sendJson(res, 401, { error: 'PC ini tidak terdaftar lagi. Pair ulang dari console.' }); }
  const limit = urlNoQuery === '/local/result' ? 30 * 1024 * 1024 : 64 * 1024;
  readBody(req, limit, async (raw) => {
    let body = {};
    try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
    try {
      if (urlNoQuery === '/local/pair') {
        const key = 'ip:' + clientIp(req);
        const wait = pairLimiter.retryAfter(key);
        if (wait) { res.setHeader('Retry-After', String(wait)); return sendJson(res, 429, { error: 'Terlalu banyak percobaan pairing. Coba lagi nanti.' }); }
        try { return sendJson(res, 200, localBridge.pair(body)); } catch (e) { pairLimiter.fail(key); throw e; }
      }
      const token = bearer(req);
      if (urlNoQuery === '/local/poll') {
        let closed = false;
        res.on('close', () => { if (!res.writableEnded) { closed = true; localBridge.cancel(token); } });
        const r = await localBridge.poll(token, body.info);
        if (closed || res.destroyed) { localBridge.cancel(token, r.jobs); return; }
        return sendJson(res, 200, r);
      }
      if (urlNoQuery === '/local/result') return sendJson(res, 200, localBridge.result(token, body));
      sendJson(res, 404, { error: 'not found' });
    } catch (e) { sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }); }
  });
}

// The console's Local Connection page.
// EPIC-047: the owner's active agents a PC can be given to ('main' = the team's main agent).
function localAgentChoices(user) {
  const a = trialAccounts.isTrial(user) ? (trialCtx ? trialCtx.api : null) : api;
  return a ? a.agentChoices(user).map((x) => ({ key: x.personaId || 'main', name: x.name, color: x.color || null })) : [];
}

function handleLocalApi(req, res, user, urlNoQuery, reqUrl) {
  if (!localBridge) { req.resume(); return sendJson(res, 200, { available: false }); }
  const done = (fn) => { try { sendJson(res, 200, fn()); } catch (e) { sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }); } };
  if (urlNoQuery === '/api/local' && req.method === 'GET') { req.resume(); return done(() => ({ available: true, server: PUBLIC_URL, ...localBridge.overview(user), agents: localAgentChoices(user) })); }
  // Data Room "PC saya": browse, search, and fetch a file from the user's own PC.
  if (req.method === 'GET' && (urlNoQuery === '/api/local/browse' || urlNoQuery === '/api/local/search' || urlNoQuery === '/api/local/file')) {
    req.resume();
    const q = (k) => String(reqUrl.searchParams.get(k) || '').slice(0, 1000);
    const fail = (e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' });
    if (urlNoQuery === '/api/local/browse') return localBridge.consoleCall(user, 'list', { path: q('path') }).then((r) => sendJson(res, 200, { pc: r.pc, ...r.data }), fail);
    if (urlNoQuery === '/api/local/search') return localBridge.consoleCall(user, 'search', { query: q('q'), path: q('path') }).then((r) => sendJson(res, 200, { pc: r.pc, ...r.data }), fail);
    return localBridge.consoleCall(user, 'copy', { path: q('path'), maxBytes: MAX_UPLOAD_BYTES }).then((r) => {
      const buf = Buffer.from(String(r.data.b64 || ''), 'base64');
      const name = String(r.data.name || 'file').replace(/[\r\n"\\]/g, '_');
      const ext = (name.match(/\.([A-Za-z0-9]{1,8})$/) || [])[1] || '';
      // Shown inline only for types a browser cannot run (PDF, images); never HTML from our origin.
      const inline = q('download') !== '1' && /^(pdf|png|jpe?g|gif|webp)$/i.test(ext);
      res.writeHead(200, {
        'Content-Type': inline ? ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[ext.toLowerCase()]) : 'application/octet-stream',
        'Content-Length': buf.length,
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(r.data.name || 'file')}`,
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'", 'Cache-Control': 'no-store'
      });
      res.end(buf);
    }, fail);
  }
  if (req.method !== 'GET' && !/^application\/json\b/.test(req.headers['content-type'] || '')) { req.resume(); return sendJson(res, 415, { error: 'JSON only' }); }
  if (urlNoQuery === '/api/local/pair' && req.method === 'POST') {
    return readBody(req, 16 * 1024, (raw) => {
      let body = {};
      try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
      done(() => localBridge.newPairCode(user, body.agents === undefined ? null : body.agents, localAgentChoices(user)));
    });
  }
  const dm = /^\/api\/local\/devices\/(\d+)\/dirs$/.exec(urlNoQuery);
  if (dm && req.method === 'GET') {
    req.resume();
    return localBridge.consoleDirs(user, dm[1], String(reqUrl.searchParams.get('path') || '').slice(0, 400))
      .then((r) => sendJson(res, 200, r), (e) => sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }));
  }
  const m = /^\/api\/local\/devices\/(\d+)(\/folders|\/agents|\/perms)?$/.exec(urlNoQuery);
  if (m && m[2] && req.method === 'PUT') {
    return readBody(req, 16 * 1024, (raw) => {
      let body = {};
      try { body = JSON.parse(raw || '{}') || {}; } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
      if (m[2] === '/perms') return done(() => ({ device: localBridge.setPerms(user, m[1], body.perms) }));
      if (m[2] === '/agents') return done(() => ({ device: localBridge.setAgents(user, m[1], body.agents === undefined ? null : body.agents, localAgentChoices(user)) }));
      done(() => ({ device: localBridge.setFolders(user, m[1], body.folders) }));
    });
  }
  if (m && !m[2] && req.method === 'DELETE') { req.resume(); return done(() => localBridge.revoke(user, m[1])); }
  req.resume();
  sendJson(res, 404, { error: 'not found' });
}

function handleUpload(req, res, user, ctx = teamCtx) {
  const { stem, ext } = sanitizeUploadName(req.headers['x-upload-name']);
  if (!ext || !ALLOWED_EXT.has(ext)) {
    req.resume();
    return sendJson(res, 415, { error: 'Tipe file' + (ext ? ' .' + ext : '') + ' tidak diizinkan' });
  }
  // Each agent keeps its files in its own folder (EPIC-004), one folder per
  // person inside it (EPIC-021).
  const agentId = String(req.headers['x-upload-agent'] || '').trim();
  // EPIC-032: any Data Room folder (team agent, console agent, or custom).
  if (!ctx.folders.has(agentId, user)) {
    req.resume();
    return sendJson(res, 400, { error: 'Folder tujuan lampiran tidak dikenal' });
  }
  const targetDir = media.userDir(ctx.mediaDir, agentId, user);
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_UPLOAD_BYTES) {
    req.resume();
    return sendJson(res, 413, { error: 'File melebihi batas ' + Math.round(MAX_UPLOAD_BYTES / 1048576) + ' MB' });
  }

  fs.mkdir(targetDir, { recursive: true }, (mkErr) => {
    if (mkErr) {
      req.resume();
      return sendJson(res, 500, { error: 'Gagal menyiapkan folder lampiran' });
    }
    const fileName = stem + '---' + crypto.randomUUID() + '.' + ext;
    const dest = path.join(targetDir, fileName);
    // A maskable document is streamed to staging first and only reaches the
    // media dir once masking and its verification gate have both passed.
    const toMask = MASKING_ON && masking.handles(ext);
    let writePath = dest;
    if (toMask) {
      try { writePath = masking.stagePath(ext); } catch (err) {
        req.resume();
        return sendJson(res, 500, { error: 'Gagal menyiapkan folder masking' });
      }
    }
    // 0600 for a staged raw document (nothing but this process may read it);
    // 0640 for anything that lands in the media dir, as before.
    const out = fs.createWriteStream(writePath, { mode: toMask ? 0o600 : 0o640, flags: 'wx' });
    let written = 0;
    let failed = null;

    const fail = (code, msg) => {
      if (failed) return;
      failed = true;
      out.destroy();
      fs.unlink(writePath, () => {});
      if (writePath !== dest) fs.unlink(dest, () => {});
      if (!res.headersSent) sendJson(res, code, { error: msg });
    };

    req.on('data', (chunk) => {
      written += chunk.length;
      // Trust the stream, not the declared length.
      if (written > MAX_UPLOAD_BYTES) {
        req.destroy();
        fail(413, 'File melebihi batas ' + Math.round(MAX_UPLOAD_BYTES / 1048576) + ' MB');
      }
    });
    req.on('error', () => fail(400, 'Upload terputus'));
    out.on('error', (err) => fail(500, 'Gagal menyimpan file: ' + err.message));
    const finish = (size) => {
      try { ctx.agentFiles.record(fileName, { agentId, userId: user.id, source: 'upload' }); } catch (e) { console.error('agent files:', e.message); }
      sendJson(res, 200, { name: fileName, path: dest, size });
    };

    out.on('close', () => {
      if (failed) return;
      if (!toMask) return finish(written);
      // Masking runs before the file exists anywhere an agent can read it.
      masking.maskFile(writePath, dest, ext).then((rep) => {
        fs.unlink(writePath, () => {});                 // the raw original never persists
        try { fs.chmodSync(dest, 0o640); } catch (e) { /* the sidecar wrote it with Python's umask */ }
        try {
          db.prepare(`INSERT INTO doc_masking (name, agent_id, user_id, status, kinds_json, created_at)
                      VALUES (?, ?, ?, 'masked', ?, ?)`)
            .run(fileName, agentId, user.id, JSON.stringify(rep.log || {}), Date.now());
          audit.record(db, { event: 'doc_masked', username: user.username, ip: 'web',
            detail: ext + ' ' + JSON.stringify(rep.log || {}).slice(0, 150) });
        } catch (e) { console.error('masking log:', e.message); }
        let size = written;
        try { size = fs.statSync(dest).size; } catch (e) { /* keep the uploaded size */ }
        finish(size);
      }).catch((err) => {
        // Fail closed: no masked output, no raw file, no attachment.
        fs.unlink(writePath, () => {});
        fs.unlink(dest, () => {});
        try {
          db.prepare(`INSERT INTO doc_masking (name, agent_id, user_id, status, kinds_json, note, created_at)
                      VALUES (?, ?, ?, 'rejected', '{}', ?, ?)`)
            .run(fileName, agentId, user.id, String(err.message).slice(0, 200), Date.now());
          audit.record(db, { event: 'doc_mask_failed', username: user.username, ip: 'web', detail: String(err.message).slice(0, 200) });
        } catch (e) { console.error('masking log:', e.message); }
        console.error('masking gagal:', err.message);
        if (!res.headersSent) {
          sendJson(res, 422, { error: 'Dokumen ditolak — ' + err.message + '. File tidak disimpan.' });
        }
      });
    });
    req.pipe(out);
  });
}

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

// Behind the Cloudflare tunnel every connection comes from cloudflared on
// loopback, so the visitor's details are in Cloudflare's headers. Only trust
// them from loopback, or from CHAT_TRUSTED_PROXIES: in Docker, cloudflared on
// the host reaches the published 127.0.0.1 port through the network's gateway,
// so the compose file names "docker-gateway". Anything else is a direct connection.
const TRUSTED_PROXIES = trustedProxies(process.env.CHAT_TRUSTED_PROXIES || '');
function trustedProxies(spec) {
  const out = new Set(['127.0.0.1', '::1']);
  for (const item of spec.split(',').map((x) => x.trim()).filter(Boolean)) {
    if (item === 'docker-gateway') { const gw = defaultGateway(); if (gw) out.add(gw); else console.error('CHAT_TRUSTED_PROXIES: no default gateway found'); }
    else out.add(item.replace(/^::ffff:/, ''));
  }
  return out;
}
// The IPv4 default gateway from /proc/net/route (Linux), or null.
function defaultGateway() {
  try {
    for (const line of fs.readFileSync('/proc/net/route', 'utf8').split('\n').slice(1)) {
      const f = line.trim().split(/\s+/);
      if (f[1] === '00000000' && /^[0-9A-F]{8}$/i.test(f[2] || '')) return f[2].match(/../g).reverse().map((h) => parseInt(h, 16)).join('.');
    }
  } catch (e) { /* not Linux */ }
  return null;
}
function viaProxy(req) {
  return TRUSTED_PROXIES.has(String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''));
}

function clientIp(req) {
  return (viaProxy(req) && req.headers['cf-connecting-ip']) || req.socket.remoteAddress || '';
}

// The scheme the visitor used ('http' / 'https'), or null for a direct local
// connection with no proxy headers.
function visitorScheme(req) {
  if (!viaProxy(req)) return null;
  try {
    const scheme = JSON.parse(req.headers['cf-visitor'] || '{}').scheme;
    if (scheme === 'http' || scheme === 'https') return scheme;
  } catch (e) { /* fall through */ }
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'http' || proto === 'https' ? proto : null;
}

function setSessionCookie(req, res, token, maxAge = COOKIE_MAX_AGE) {
  const secure = visitorScheme(req) === 'https';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` + (secure ? '; Secure' : '')
  );
}

// Anonymous visitors may load these (the login page shows the logo).
// EPIC-052: preset avatars, for every signed-in account (trial accounts too).
const AVATAR_PRESET_RE = /^\/assets\/avatars\/[a-z0-9-]{1,40}\.webp$/;
function servePreset(res, urlPath) {
  fs.readFile(path.join(PUBLIC, urlPath), (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}
// EPIC-056: the owner's Reddie ERP setup wizard, shown in the console's upgrade
// dialog (an iframe). Its own CSP: the console may frame it, it loads Google
// Fonts and the agent pictures from the owner's site, and it talks to this site only
// (EPIC-073: the catalog, the recommendation and the saved setup).
const ERP_WIZARD = path.join(ROOT, 'trial', 'erp-wizard.html');
const ERP_WIZARD_CSP = ["default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com', "img-src 'self' data: https://irfanarsandi.com", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'"].join('; ');
function serveErpWizard(res) {
  fs.readFile(ERP_WIZARD, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': ERP_WIZARD_CSP,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'private, no-cache' });
    res.end(data);
  });
}
// Console v2 (/v2): the chat-centred console, beside the old /console. One
// file, the same API. The account's name, role and agent id go in a script
// block; "<" is escaped so a name cannot close that block.
const V2_PAGE = path.join(ROOT, 'trial', 'v2.html');
const V2_CSP = ["default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com', "img-src 'self' data:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');
function serveV2(res, user, isTrial = false) {
  fs.readFile(V2_PAGE, 'utf8', (err, html) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    const boot = JSON.stringify({ name: String(user.displayName || user.username || '').slice(0, 80), role: isTrial ? 'trial' : user.role, agentId: CONSOLE_AGENT, maxUpload: MAX_UPLOAD_BYTES }).replace(/</g, '\\u003c');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': V2_CSP,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'private, no-store' });
    res.end(html.replace('/*BOOT*/{}', () => boot));
  });
}
// The login page and its scene: the area pictures per theme, the scene module and three.js (MIT, vendored).
const LOGIN_AREAS = ['hub', 'data', 'plan', 'auto', 'apps', 'multi', 'approval'];
const PUBLIC_PATHS = new Set(['/assets/hg-logo.png', '/assets/login/reddie-logotype.webp', '/assets/login/reddie-character.webp',
  '/login-scene.js', '/vendor/three/three.module.min.js',
  ...['light', 'dark'].flatMap((t) => LOGIN_AREAS.map((id) => `/assets/login/agentic/${t}/${id}.webp`))]);
const HOST_RE = /^[A-Za-z0-9.-]+(:\d{1,5})?$/;

function readBody(req, limit, cb) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; if (body.length > limit) req.destroy(); });
  req.on('end', () => cb(body));
}

function handleLogin(req, res) {
  readBody(req, 10 * 1024, async (body) => {
    let creds = {};
    try { creds = JSON.parse(body) || {}; } catch (e) { /* treated as empty */ }
    // EPIC-034: a trial account logs in with its email.
    const username = trialAccounts.usernameForLogin(String(creds.username || '').trim().toLowerCase().slice(0, 200)).slice(0, 64);
    const ipKey = 'ip:' + clientIp(req);
    const userKey = 'user:' + username;

    const ip = clientIp(req);
    const wait = Math.max(loginLimiter.retryAfter(ipKey), loginLimiter.retryAfter(userKey));
    if (wait) {
      audit.record(db, { event: 'login_throttled', username, ip });
      res.setHeader('Retry-After', String(wait));
      return sendJson(res, 429, { ok: false, error: 'too_many_attempts', retryAfter: wait });
    }

    let user = null;
    try {
      user = await auth.authenticate(db, username, creds.password);
    } catch (err) {
      console.error('login error:', err.message);
      return sendJson(res, 500, { ok: false });
    }
    if (!user) {
      loginLimiter.fail(ipKey);
      loginLimiter.fail(userKey);
      audit.record(db, { event: 'login_failed', username, ip });
      return sendJson(res, 401, { ok: false });
    }
    // Only the username's counter resets: a valid login must not clear an
    // IP's record of guessing other accounts.
    loginLimiter.reset(userKey);
    setSessionCookie(req, res, auth.createSession(db, user.id, req.headers['user-agent']));
    audit.record(db, { event: 'login_ok', username: user.username, ip });
    sendJson(res, 200, { ok: true, user: { username: user.username, displayName: user.displayName } });
  });
}

function handleLogout(req, res, user) {
  req.resume();
  if (user) audit.record(db, { event: 'logout', username: user.username, ip: clientIp(req) });
  auth.deleteSession(db, getCookie(req, COOKIE_NAME));
  setSessionCookie(req, res, '', 0);
  sendJson(res, 200, { ok: true });
}

// Public liveness check for uptime monitors (EPIC-005 T-028): 200 when the
// database answers and Hermes is up, else 503. Reveals nothing else.
async function handleHealth(req, res) {
  req.resume();
  const out = { ok: true, db: 'ok', hermes: 'ok' };
  try { db.prepare('SELECT 1').get(); } catch (e) { out.db = 'error'; out.ok = false; }
  try {
    const r = await fetch(GATEWAY + '/health', { signal: AbortSignal.timeout(3000) });
    if (!r.ok) throw new Error('status ' + r.status);
  } catch (e) { out.hermes = 'unreachable'; out.ok = false; }
  sendJson(res, out.ok ? 200 : 503, out);
}

// One line per request to stdout/journald (EPIC-005 T-029): method, path
// without the query string, status, duration, user and client IP. Never
// headers, cookies, bodies or message content. Passing health checks are
// skipped so an uptime monitor does not flood the journal.
function logRequest(req, res, started) {
  res.on('finish', () => {
    const p = req.url.split('?')[0].slice(0, 200);
    if (p === '/healthz' && res.statusCode === 200) return;
    const ms = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
    console.log(`req ${req.method} ${p} ${res.statusCode} ${ms}ms user=${req.hgUser || '-'} ip=${clientIp(req)}`);
  });
}

// No CORS headers: the page and its API share one origin, and no other site
// should be able to call this server from a browser.
const server = http.createServer((req, res) => {
  logRequest(req, res, process.hrtime.bigint());

  // Public visitors on plain http go to https first. Mixing the two breaks
  // login: a browser that once got the Secure session cookie over https
  // refuses to replace it from an http page, and never sends it over http.
  if (visitorScheme(req) === 'http' && HOST_RE.test(req.headers.host || '')) {
    req.resume();
    res.writeHead(308, { Location: `https://${req.headers.host}${req.url}`, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  const urlNoQuery = req.url.split('?')[0];
  // Prefixed, not resolved against a base: "//x" must stay a path. As a
  // relative URL it is protocol-relative ("//?a" threw and took the server down).
  let reqUrl;
  try { reqUrl = new URL('http://local' + req.url); } catch (e) { req.resume(); res.writeHead(400); res.end(); return; }
  if (urlNoQuery === '/healthz' && req.method === 'GET') { handleHealth(req, res); return; }
  const user = auth.getSessionUser(db, getCookie(req, COOKIE_NAME));
  if (user) req.hgUser = user.username;

  // Public: the login page itself, its credential check, and logout.
  if (urlNoQuery === '/login' && req.method === 'GET') {
    if (user) { res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }); res.end(); return; }
    fs.readFile(path.join(PUBLIC, 'login.html'), (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
    return;
  }
  if (urlNoQuery === '/login' && req.method === 'POST') { handleLogin(req, res); return; }
  if (urlNoQuery === '/logout' && req.method === 'POST') { handleLogout(req, res, user); return; }

  // Public: the trial console (EPIC-025). Off when no origin is configured.
  if (TRIAL_PUBLIC && urlNoQuery === '/trial/start' && req.method === 'POST') { handleTrialStart(req, res); return; }
  if (TRIAL_PUBLIC && urlNoQuery === '/trial' && req.method === 'GET') { handleTrialPage(req, res, user); return; }

  // Public: trial sign-up and Google sign-in (EPIC-034).
  if (TRIAL_SIGNUP && urlNoQuery === '/signup' && req.method === 'POST') { handleSignup(req, res); return; }
  if (TRIAL_SIGNUP && urlNoQuery === '/verify' && req.method === 'GET') { handleVerifyPage(req, res, reqUrl); return; }
  if (TRIAL_SIGNUP && urlNoQuery === '/verify' && req.method === 'POST') { handleVerifySubmit(req, res); return; }
  if (urlNoQuery === '/auth/google/enabled' && req.method === 'GET') {
    req.resume();
    const origin = req.headers.origin;
    const cors = origin && TRIAL_ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors });
    res.end(JSON.stringify({ enabled: TRIAL_SIGNUP && googleSso.enabled(), url: PUBLIC_URL + '/auth/google/start' }));
    return;
  }
  if (urlNoQuery === '/auth/erp' && req.method === 'GET') { handleErpSso(req, res, reqUrl, user); return; }
  if (urlNoQuery === '/erp/open' && req.method === 'GET') { handleErpOpen(req, res, user); return; }
  if (TRIAL_SIGNUP && urlNoQuery === '/auth/google/start' && req.method === 'GET') { handleGoogleStart(req, res); return; }
  if (TRIAL_SIGNUP && urlNoQuery === '/auth/google/callback' && req.method === 'GET') { handleGoogleCallback(req, res, reqUrl); return; }

  // Public, token-checked: Reddie Bridge on a PC, and Hermes' MCP calls (EPIC-036).
  if (localBridge && urlNoQuery === '/mcp/local') { handleLocalMcp(req, res, localBridge); return; }
  if (LOCAL_MCP_SECRET && urlNoQuery === '/mcp/google') { handleLocalMcp(req, res, googleConnect); return; }
  if (LOCAL_MCP_SECRET && urlNoQuery === '/mcp/apps') { handleLocalMcp(req, res, appsConnect); return; }
  if (LOCAL_MCP_SECRET && urlNoQuery === '/mcp/improve') { handleLocalMcp(req, res, selfImprove); return; }
  if (localBridge && urlNoQuery.startsWith('/local/')) { handleLocalBridge(req, res, urlNoQuery); return; }

  // Integrations (EPIC-013): /api/v1/ uses an API key, not a login session.
  if (urlNoQuery.startsWith('/api/v1/')) { api.handleV1(req, res, reqUrl); return; }

  if (!user && !PUBLIC_PATHS.has(urlNoQuery)) {
    // API-ish routes get a JSON 401 so fetch() can report it; page loads get
    // bounced to the login screen.
    if (urlNoQuery.startsWith('/v1/') || urlNoQuery.startsWith('/api/') || urlNoQuery === '/upload') {
      res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Authentication required' }));
      return;
    }
    res.writeHead(302, { Location: '/login', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  // EPIC-034: a trial account lives in /console and its own API, nothing else.
  if (trialAccounts.isTrial(user) && !(urlNoQuery === '/api/profile/password' && req.method === 'POST')) {
    if (!trialCtx) {
      req.resume();
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Akun trial sedang tidak aktif.');
      return;
    }
    if (urlNoQuery === '/console' && req.method === 'GET') { handleConsolePage(req, res, user, true); return; }
    if (urlNoQuery === '/v2' && req.method === 'GET') { req.resume(); serveV2(res, user, true); return; }
    // EPIC-052: the preset avatars of the agent form (static files).
    if (req.method === 'GET' && AVATAR_PRESET_RE.test(urlNoQuery)) { req.resume(); servePreset(res, urlNoQuery); return; }
    if (req.method === 'GET' && urlNoQuery === '/erp-wizard') { req.resume(); serveErpWizard(res); return; }
    if (urlNoQuery === '/upload' && req.method === 'POST') { handleUpload(req, res, user, trialCtx); return; }
    if (urlNoQuery === '/api/me' && req.method === 'GET') {
      req.resume();
      sendJson(res, 200, { username: user.username, displayName: user.displayName, role: 'trial' });
      return;
    }
    // The wizard's first password. Setting it ends every session, this one
    // included: the visitor then logs in with email and the new password, and
    // the wizard carries on at the agent step (owner's decision, EPIC-035).
    if (urlNoQuery === '/api/trial/password' && req.method === 'POST') {
      readBody(req, 1024, async (raw) => {
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
        try {
          await trialAccounts.setFirstPassword(user, body.password);
          setSessionCookie(req, res, '', 0);
          sendJson(res, 200, { ok: true, email: trialAccounts.row(user.id).email, login: true });
        } catch (e) { sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }); }
      });
      return;
    }
    if (urlNoQuery === '/api/telegram' || urlNoQuery.startsWith('/api/telegram/')) { handleTelegramApi(req, res, user, urlNoQuery, reqUrl); return; }
    if (urlNoQuery === '/api/whatsapp' || urlNoQuery.startsWith('/api/whatsapp/')) { handleWhatsAppApi(req, res, user, urlNoQuery, reqUrl); return; }
    if (urlNoQuery === '/api/schedules' || urlNoQuery.startsWith('/api/schedules/')) { handleSchedulesApi(req, res, user, urlNoQuery); return; }
    if (urlNoQuery === '/api/agent-jobs' || urlNoQuery.startsWith('/api/agent-jobs/')) { handleJobsApi(req, res, user, urlNoQuery, reqUrl); return; }
  if (urlNoQuery === '/api/notices' || urlNoQuery.startsWith('/api/notices/')) { handleNoticesApi(req, res, user, urlNoQuery); return; }
  if (urlNoQuery === '/api/waiting' || urlNoQuery === '/api/search') { handleWaitingApi(req, res, user, urlNoQuery, reqUrl); return; }
  if (urlNoQuery === '/api/erp-setup' || urlNoQuery.startsWith('/api/erp-setup/')) { handleErpSetupApi(req, res, user, urlNoQuery); return; }
  if (urlNoQuery === '/api/delegation-schedules' || urlNoQuery.startsWith('/api/delegation-schedules/')) { handleDelegationSchedulesApi(req, res, user, urlNoQuery); return; }
  if (urlNoQuery === '/api/agent-delegations' || urlNoQuery.startsWith('/api/agent-delegations/')) { handleDelegationsApi(req, res, user, urlNoQuery); return; }
    // EPIC-046: Local Connection for trial accounts too (their own PC only).
    if (urlNoQuery === '/api/local' || urlNoQuery.startsWith('/api/local/')) { handleLocalApi(req, res, user, urlNoQuery, reqUrl); return; }
    if (urlNoQuery.startsWith('/api/')) {
      if (!trialCtx.api.handle(req, res, user, reqUrl)) { req.resume(); sendJson(res, 404, { error: 'not found' }); }
      return;
    }
    req.resume();
    redirect(res, '/console');
    return;
  }

  // Server-Sent Events stream (EPIC-012). Ends when the session does.
  if (urlNoQuery === '/api/stream' && req.method === 'GET') {
    const token = getCookie(req, COOKIE_NAME);
    hub.attach(req, res, user, () => !!auth.getSessionUser(db, token));
    return;
  }

  // Own password (EPIC-014): ends the other sessions and re-issues this one.
  if (urlNoQuery === '/api/profile/password' && req.method === 'POST') {
    readBody(req, 4096, async (raw) => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch (e) { return sendJson(res, 400, { error: 'invalid JSON' }); }
      try {
        const { token } = await settings.changeOwnPassword(user, body, req.headers['user-agent']);
        setSessionCookie(req, res, token);
        sendJson(res, 200, { ok: true });
      } catch (e) { sendJson(res, e.status || 500, { error: e.status ? e.message : 'internal error' }); }
    });
    return;
  }

  // A member's own Google account (EPIC-043).
  if (urlNoQuery === '/api/connections/google' || urlNoQuery.startsWith('/api/connections/google/') || urlNoQuery === '/connections/google/callback') { handleGoogleConnect(req, res, user, urlNoQuery, reqUrl); return; }

  // A member's own API-token apps (EPIC-044): /api/connections/notion.
  { const m = /^\/api\/connections\/([a-z]{2,20})$/.exec(urlNoQuery); if (m && m[1] !== 'google') { handleAppsConnect(req, res, user, m[1]); return; } }

  // Telegram page and summary of the console (EPIC-037).
  if (urlNoQuery === '/api/telegram' || urlNoQuery.startsWith('/api/telegram/')) { handleTelegramApi(req, res, user, urlNoQuery, reqUrl); return; }
  // WhatsApp page and summary of the console (EPIC-039).
  if (urlNoQuery === '/api/whatsapp' || urlNoQuery.startsWith('/api/whatsapp/')) { handleWhatsAppApi(req, res, user, urlNoQuery, reqUrl); return; }

  // Local Connection page of the console (EPIC-036). Team accounts only:
  // trial accounts never get past the trial block above.
  if (urlNoQuery === '/api/agent-jobs' || urlNoQuery.startsWith('/api/agent-jobs/')) { handleJobsApi(req, res, user, urlNoQuery, reqUrl); return; }
  if (urlNoQuery === '/api/notices' || urlNoQuery.startsWith('/api/notices/')) { handleNoticesApi(req, res, user, urlNoQuery); return; }
  if (urlNoQuery === '/api/waiting' || urlNoQuery === '/api/search') { handleWaitingApi(req, res, user, urlNoQuery, reqUrl); return; }
  if (urlNoQuery === '/api/erp-setup' || urlNoQuery.startsWith('/api/erp-setup/')) { handleErpSetupApi(req, res, user, urlNoQuery); return; }
  // Photo generation through the dusbam face-generate API. Team accounts only.
  if (urlNoQuery === '/api/face-gen' || urlNoQuery.startsWith('/api/face-gen/')) { handleFaceGenApi(req, res, user, urlNoQuery); return; }
  if (urlNoQuery === '/api/delegation-schedules' || urlNoQuery.startsWith('/api/delegation-schedules/')) { handleDelegationSchedulesApi(req, res, user, urlNoQuery); return; }
  if (urlNoQuery === '/api/agent-delegations' || urlNoQuery.startsWith('/api/agent-delegations/')) { handleDelegationsApi(req, res, user, urlNoQuery); return; }
  if (urlNoQuery === '/api/local' || urlNoQuery.startsWith('/api/local/')) { handleLocalApi(req, res, user, urlNoQuery, reqUrl); return; }

  if (req.method === 'GET' && urlNoQuery === '/erp-wizard') { req.resume(); serveErpWizard(res); return; }

  // Console (EPIC-027). Below the login gate: `user` is set here.
  if (CONSOLE_ON && urlNoQuery === '/console' && req.method === 'GET') { handleConsolePage(req, res, user); return; }
  if (CONSOLE_ON && urlNoQuery === '/v2' && req.method === 'GET') { req.resume(); serveV2(res, user); return; }
  // With the console on, it replaces the old HG chat page for everyone: every
  // address of that page leads to /console (owner's decision, 2026-11-30).
  if (CONSOLE_ON && req.method === 'GET' && (urlNoQuery === '/' || urlNoQuery === '/index.html' || urlNoQuery === '/hg-chat-ai-agent.html')) {
    req.resume(); redirect(res, '/console'); return;
  }

  if (urlNoQuery === '/api/me' && req.method === 'GET') {
    sendJson(res, 200, { username: user.username, displayName: user.displayName, role: user.role });
    return;
  }

  if (urlNoQuery === '/upload' && req.method === 'POST') {
    handleUpload(req, res, user);
    return;
  }

  // There is no gateway proxy: the browser only reaches the routes in
  // lib/api.js, and only lib/gateway.js talks to Hermes.
  if (api.handle(req, res, user, reqUrl)) return;

  // '/hg-chat-ai-agent.html' is the pre-split page name; keep old links working.
  let urlPath = urlNoQuery === '/' || urlNoQuery === '/hg-chat-ai-agent.html' ? '/index.html' : urlNoQuery;
  try { urlPath = decodeURIComponent(urlPath); } catch (e) { res.writeHead(400); res.end(); return; }
  const filePath = path.join(PUBLIC, urlPath);
  if (!filePath.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // Everything here sits behind login: never let Cloudflare or a shared
      // cache keep a copy, but let the browser revalidate.
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(data);
  });
}).listen(PORT, HOST, () => {
  console.log(`Chat Center server running at http://${HOST}:${PORT} (Hermes ${GATEWAY}, agents ${AGENTS.join(', ')}, voice ${voice.enabled ? 'on' : 'off'})`);
  if (DEV) console.log('CHAT_DEV=1: development mode' + (HERMES_API_KEY ? '' : ' (no Hermes key)'));
  if (telegram) telegram.startAll();
  if (waBot) waBot.startAll();
  if (agentSchedules) agentSchedules.start();
  agentJobs.start();
  ownerDigest.start();
  delegationSchedules.start();
  try { agentDelegations.recover(); } catch (e) { console.error('agent delegations:', e.message); }
});

// A pairing bridge runs in its own process group; don't leave it behind.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => { whatsapp.shutdown(); hub.close(); process.exit(0); });
}
