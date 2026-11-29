// The only code that talks to the agents' backend: the Hermes Agent API
// server (EPIC-007, replacing the OpenClaw gateway). The browser never
// reaches Hermes: it calls /api/..., and this module adds the key server-side.
//
// Hermes runs every agent as a profile behind one listener; a profile is
// addressed by the /p/<profile>/ prefix and accepts only its own
// API_SERVER_KEY (~/.hermes/profiles/<profile>/.env).
const DEFAULT_URL = 'http://127.0.0.1:8642';
// Tool-using agents can take minutes — a designed PDF took ~6 (2026-10-29) —
// but never forever. The browser does not wait on this request (it polls).
const TIMEOUT_MS = 15 * 60000;

class GatewayError extends Error {
  constructor(message, { stopped = false, timedOut = false } = {}) {
    super(message);
    this.stopped = stopped;
    this.timedOut = timedOut;
  }
}

// Each conversation is its own Hermes session. With X-Hermes-Session-Id the
// transcript lives in Hermes, so a turn sends only the new message.
const sessionId = (conversationId) => 'hgchat-' + conversationId;

// A Hermes profile made a moment ago (EPIC-030/034) is served before it can
// take a turn: Hermes answers 409 "profile_mismatch" for up to about a minute.
// That refusal comes before the model runs, so retrying costs nothing.
const NOT_READY_RETRY_MS = 3000;
const NOT_READY_MAX_MS = 75000;

function createGateway({ url = DEFAULT_URL, key, timeoutMs = TIMEOUT_MS, notReadyRetryMs = NOT_READY_RETRY_MS, notReadyMaxMs = NOT_READY_MAX_MS } = {}) {
  async function ask({ agentId, conversationId, text, signal }) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const post = () => fetch(`${url}/p/${encodeURIComponent(agentId)}/v1/chat/completions`, {
      method: 'POST',
      signal: combined,
      headers: {
        'Content-Type': 'application/json',
        'X-Hermes-Session-Id': sessionId(conversationId),
        ...(key ? { Authorization: 'Bearer ' + key } : {})
      },
      body: JSON.stringify({ model: agentId, messages: [{ role: 'user', content: text }] })
    });
    let res;
    try {
      const started = Date.now();
      res = await post();
      while (res.status === 409 && Date.now() - started < notReadyMaxMs) {
        const peek = await res.clone().json().catch(() => null);
        const code = peek && peek.error && (peek.error.code || peek.error.message || peek.error);
        if (code !== 'profile_mismatch') break;
        await new Promise((r) => setTimeout(r, notReadyRetryMs));
        if (combined.aborted) throw combined.reason || new Error('aborted');
        res = await post();
      }
    } catch (err) {
      if (signal && signal.aborted) throw new GatewayError('Dihentikan.', { stopped: true });
      if (timeout.aborted) {
        throw new GatewayError(`Agent belum selesai dalam ${Math.round(timeoutMs / 60000)} menit, jadi permintaan dihentikan. Agent mungkin masih menyelesaikannya — tekan Coba lagi beberapa menit lagi.`, { timedOut: true });
      }
      throw new GatewayError('Hermes tidak bisa dihubungi (' + (err.cause?.code || err.cause?.message || err.message) + ').');
    }

    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) {
      const e = data && data.error;
      const detail = typeof e === 'string' ? e : (e && (e.message || e.code)) || '';
      throw new GatewayError('Hermes error ' + res.status + (detail ? ' — ' + detail : ''));
    }
    const choice = data?.choices?.[0];
    // Hermes reports interrupted and failed turns in finish_reason, not the status.
    if (choice?.finish_reason === 'cancelled') throw new GatewayError('Dibatalkan oleh Hermes.');
    if (choice?.finish_reason === 'error') {
      throw new GatewayError('Hermes gagal menjalankan giliran ini' + (choice.message?.content ? ': ' + choice.message.content : '.'));
    }
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new GatewayError('Respons kosong dari Hermes.');
    return content;
  }

  return { ask };
}

module.exports = { createGateway, GatewayError, sessionId, DEFAULT_URL };
