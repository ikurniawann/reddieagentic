// "Daftar / masuk dengan Google" for trial accounts (EPIC-034).
//
// Plain OAuth 2.0 authorization-code flow with the scopes openid, email and
// profile. Off until CHAT_GOOGLE_SSO_CLIENT_ID and CHAT_GOOGLE_SSO_CLIENT_SECRET
// are set. This is separate from the office Google account (EPIC-022), which
// grants agents access to Gmail and Drive; this one only learns who signs in.
//
// The ID token is checked by Google's tokeninfo endpoint (audience, issuer,
// verified email), so no JWT signature code lives here.
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

function createGoogleSso({ clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
  const enabled = () => !!(clientId && clientSecret && redirectUri);

  function startUrl(state) {
    const q = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
      scope: 'openid email profile', state, prompt: 'select_account', access_type: 'online'
    });
    return `${AUTH_URL}?${q}`;
  }

  // Code from the callback -> { email, name } of a verified Google account.
  async function exchange(code) {
    const tok = await fetchImpl(TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(10000)
    });
    const t = await tok.json().catch(() => ({}));
    if (!tok.ok || !t.id_token) throw new Error('Google menolak kode login');
    const info = await fetchImpl(`${TOKENINFO_URL}?id_token=${encodeURIComponent(t.id_token)}`, { signal: AbortSignal.timeout(10000) });
    const c = await info.json().catch(() => ({}));
    if (!info.ok) throw new Error('token Google tidak valid');
    if (c.aud !== clientId) throw new Error('token Google untuk aplikasi lain');
    if (!['accounts.google.com', 'https://accounts.google.com'].includes(c.iss)) throw new Error('penerbit token tidak dikenal');
    if (String(c.email_verified) !== 'true' || !c.email) throw new Error('email Google belum terverifikasi');
    return { email: String(c.email).toLowerCase(), name: c.name ? String(c.name) : '' };
  }

  return { enabled, startUrl, exchange };
}

module.exports = { createGoogleSso };
