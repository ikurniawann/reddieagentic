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
  // onEvent (EPIC-064): when given, the turn is streamed and onEvent receives
  // what Hermes reports while it works: { type: 'reasoning'|'content', text },
  // { type: 'tool', id, tool, label, status }, { type: 'approval', ... }.
  // The return value is the same final text either way. A backend that answers
  // with plain JSON despite stream:true is read as before.
  // onApproval (EPIC-067): called with { runId, requestId, command, choices } when Hermes
  // wants a person to allow a command. Without it the request is refused at once.
  async function ask({ agentId, conversationId, text, signal, onEvent = null, onApproval = null }) {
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
      body: JSON.stringify({ model: agentId, messages: [{ role: 'user', content: text }], ...(onEvent ? { stream: true } : {}) })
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

    if (onEvent && res.ok && /text\/event-stream/i.test(res.headers.get('content-type') || '')) {
      let out;
      try {
        out = await readStream(res, onEvent, (req) => {
          if (!onApproval) return denyApproval(agentId, req.runId);
          try { onApproval({ ...req, agentId }); } catch (e) { console.error('hermes approval:', e.message); denyApproval(agentId, req.runId); }
        });
      } catch (err) {
        if (signal && signal.aborted) throw new GatewayError('Dihentikan.', { stopped: true });
        if (timeout.aborted) {
          throw new GatewayError(`Agent belum selesai dalam ${Math.round(timeoutMs / 60000)} menit, jadi permintaan dihentikan. Agent mungkin masih menyelesaikannya — tekan Coba lagi beberapa menit lagi.`, { timedOut: true });
        }
        throw new GatewayError('Sambungan ke Hermes terputus (' + (err.cause?.code || err.message) + ').');
      }
      if (out.finish === 'cancelled') throw new GatewayError('Dibatalkan oleh Hermes.');
      if (out.finish === 'error') throw new GatewayError('Hermes gagal menjalankan giliran ini' + (out.content ? ': ' + out.content : '.'));
      if (!out.content.trim()) throw new GatewayError('Respons kosong dari Hermes.');
      return out.content;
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

  // The answer to one approval request: 'once' lets that single command run,
  // 'deny' refuses it. Nothing wider (session, always) is ever sent.
  async function answerApproval(agentId, runId, choice, requestId) {
    if (!runId || (choice !== 'once' && choice !== 'deny')) return false;
    try {
      const r = await fetch(`${url}/p/${encodeURIComponent(agentId)}/v1/runs/${encodeURIComponent(runId)}/approval`, {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify(requestId ? { choice, request_id: requestId } : choice === 'deny' ? { choice, all: true } : { choice })
      });
      return r.ok;
    } catch (e) { console.error('hermes approval answer:', e.message); return false; }
  }

  // A command Hermes wants a person to approve, when nobody can be asked
  // (channel turns, members): it is refused, never left waiting.
  async function denyApproval(agentId, runId) {
    if (!runId) return;
    try {
      await fetch(`${url}/p/${encodeURIComponent(agentId)}/v1/runs/${encodeURIComponent(runId)}/approval`, {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify({ choice: 'deny', all: true })
      });
    } catch (e) { console.error('hermes approval deny:', e.message); }
  }

  return { ask, answerApproval };
}

// Reads a Chat Completions SSE stream to its end. Returns { content, finish }.
async function readStream(res, onEvent, deny) {
  const emit = (ev) => { try { onEvent(ev); } catch (e) { /* a listener never breaks the turn */ } };
  const dec = new TextDecoder();
  let buf = '', content = '', finish = null, runId = null;
  const frame = (raw) => {
    let event = 'message'; const data = [];
    for (const l of raw.split('\n')) {
      if (l.startsWith('event:')) event = l.slice(6).trim();
      else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, ''));
    }
    const text = data.join('\n');
    if (!text || text === '[DONE]') return;
    let j; try { j = JSON.parse(text); } catch (e) { return; }
    if (event === 'hermes.tool.progress') {
      emit({ type: 'tool', id: String(j.toolCallId || ''), tool: String(j.tool || ''), label: j.label == null ? '' : String(j.label), status: j.status === 'completed' ? 'done' : 'running' });
    } else if (event === 'approval.request') {
      emit({ type: 'approval', command: String(j.command || j.description || '') });
      deny({ runId: j.run_id || runId, requestId: typeof j.request_id === 'string' ? j.request_id : null, command: String(j.command || j.description || ''), choices: Array.isArray(j.choices) ? j.choices.map(String) : [] });
    } else if (event === 'message') {
      if (j.id && !runId) runId = j.id;
      const ch = j.choices && j.choices[0];
      if (!ch) return;
      const d = ch.delta || {};
      if (typeof d.reasoning_content === 'string' && d.reasoning_content) emit({ type: 'reasoning', text: d.reasoning_content });
      if (typeof d.content === 'string' && d.content) { content += d.content; emit({ type: 'content', text: d.content }); }
      if (ch.finish_reason) finish = ch.finish_reason;
    }
  };
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) { frame(buf.slice(0, i)); buf = buf.slice(i + 2); }
  }
  if (buf.trim()) frame(buf);
  return { content, finish };
}

module.exports = { createGateway, GatewayError, sessionId, readStream, DEFAULT_URL };
