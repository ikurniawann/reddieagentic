// Document masking (EPIC-024): the only code that talks to the Python masking
// sidecar in deploy/masking.
//
// The sidecar is a LONG-LIVED worker, started lazily on the first document
// that needs it, because loading the local NER model costs ~44 seconds. Paying
// that per upload would make every attachment feel broken; paying it at boot
// would delay the server coming up.
//
// Everything here fails CLOSED. If the worker cannot start, times out, dies,
// or the sidecar's own verification gate rejects its output, the upload fails
// and nothing is written into the media directory. A document is never handed
// to an agent "partly masked": the agents read files straight off disk (see
// lib/api.js wireText), so whatever lands in the media dir is what the model
// sees. Raw uploads are therefore written to a staging directory OUTSIDE the
// media dir and outside ~/.hermes, and deleted as soon as masking finishes.
const { spawn } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Document types whose contents are masked. Images and plain text are NOT in
// this list (user's decision 2026-10-29) — a KTP photo uploaded as .jpg still
// goes through untouched, which is a known and accepted gap.
const MASKED_EXT = new Set(['pdf']);
// Prepared for T-139; adding an extension here is all it takes once the
// OOXML/ODF engine lands.
const PLANNED_EXT = new Set(['docx', 'xlsx', 'odt', 'ods']);

const FIRST_TIMEOUT_MS = 300000;   // includes the one-off model load
const TIMEOUT_MS = 120000;
const MAX_LINE = 64 * 1024 * 1024;

class MaskingError extends Error {
  constructor(message, { rejected = false } = {}) {
    super(message);
    this.rejected = rejected;      // true = the sidecar's gate refused the output
  }
}

function createMasking({
  python = path.join(__dirname, '..', 'deploy', 'masking', '.venv', 'bin', 'python'),
  scriptDir = path.join(__dirname, '..', 'deploy', 'masking'),
  stagingDir,
  timeoutMs = TIMEOUT_MS,
  firstTimeoutMs = FIRST_TIMEOUT_MS,
  onEvent = () => {}
} = {}) {
  let child = null;
  let seq = 0;
  let loaded = false;            // has the model been paid for yet?
  const pending = new Map();     // id -> { resolve, reject, timer }

  const installed = () => { try { return fs.statSync(python).isFile(); } catch (e) { return false; } };

  function fail(err) {
    for (const [, p] of pending) { clearTimeout(p.timer); p.reject(err); }
    pending.clear();
  }

  function start() {
    if (child) return child;
    if (!installed()) {
      throw new MaskingError('sidecar masking belum dipasang (bash scripts/install-masking.sh)');
    }
    const c = spawn(python, [path.join(scriptDir, 'maskcv.py')], {
      cwd: scriptDir,                                 // so `import detectors` resolves
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG || 'C.UTF-8' }
    });
    child = c;
    readline.createInterface({ input: c.stdout, crlfDelay: Infinity }).on('line', (line) => {
      let res = null;
      try { res = JSON.parse(line); } catch (e) { return console.error('masking: non-JSON from worker'); }
      const p = pending.get(res.id);
      if (!p) return;
      pending.delete(res.id);
      clearTimeout(p.timer);
      if (res.ok) p.resolve(res);
      else {
        // The worker prefixes its errors with the Python exception name; the
        // message behind it is already a sentence meant for the person.
        const why = String(res.error || 'sidecar gagal').replace(/^[A-Za-z]*(?:Error|Exception):\s*/, '');
        p.reject(new MaskingError(why, { rejected: /masih bisa dibaca|ditolak/.test(why) }));
      }
    });
    // The worker's stderr is where a model-load traceback shows up.
    let errTail = '';
    c.stderr.on('data', (b) => { errTail = (errTail + b.toString()).slice(-2000); });
    c.on('exit', (code, signal) => {
      child = null;
      loaded = false;
      const why = signal ? `signal ${signal}` : `exit ${code}`;
      if (pending.size) onEvent('doc_mask_failed', null, `worker mati (${why})`);
      fail(new MaskingError(`worker masking berhenti (${why})${errTail ? ': ' + errTail.trim().split('\n').pop() : ''}`));
    });
    c.on('error', (err) => { child = null; fail(new MaskingError('worker masking gagal dijalankan: ' + err.message)); });
    return c;
  }

  function call(op, payload) {
    return new Promise((resolve, reject) => {
      let c;
      try { c = start(); } catch (err) { return reject(err); }
      const id = String(++seq);
      const ms = loaded ? timeoutMs : firstTimeoutMs;
      const timer = setTimeout(() => {
        pending.delete(id);
        // A hung worker is killed rather than left holding the next upload.
        try { c.kill('SIGKILL'); } catch (e) { /* already gone */ }
        reject(new MaskingError(`masking tidak selesai dalam ${Math.round(ms / 1000)} detik`));
      }, ms);
      timer.unref();
      pending.set(id, { resolve, reject, timer });
      const line = JSON.stringify({ id, op, ...payload });
      if (line.length > MAX_LINE) {
        pending.delete(id); clearTimeout(timer);
        return reject(new MaskingError('permintaan masking terlalu besar'));
      }
      c.stdin.write(line + '\n');
    }).then((res) => { loaded = true; return res; });
  }

  /** Does an upload of this extension have to be masked before it is stored? */
  const handles = (ext) => MASKED_EXT.has(String(ext || '').toLowerCase());
  /** Known document type we cannot mask yet: refused, never passed through. */
  const planned = (ext) => PLANNED_EXT.has(String(ext || '').toLowerCase());

  /** A staging path for one raw upload, outside the media dir. */
  function stagePath(ext) {
    fs.mkdirSync(stagingDir, { recursive: true, mode: 0o700 });
    return path.join(stagingDir, crypto.randomUUID() + '.' + ext);
  }

  /**
   * Mask `src` into `dst`. Resolves with { log, findings, text } — counts,
   * kinds and tokens only, never the values. Rejects on any failure, and the
   * caller must then delete `dst` and refuse the upload.
   */
  async function maskFile(src, dst, ext) {
    if (!handles(ext)) throw new MaskingError('tipe dokumen ini belum bisa dimasking');
    const res = await call('mask_pdf', { src, dst });
    return { log: res.log || {}, findings: res.findings || [], text: res.text || '' };
  }

  /** Remove staged raw files older than `maxAgeMs`; nothing raw may linger. */
  function sweep(maxAgeMs = 60 * 60 * 1000, now = Date.now()) {
    let removed = 0;
    let names;
    try { names = fs.readdirSync(stagingDir); } catch (e) { return 0; }
    for (const n of names) {
      const p = path.join(stagingDir, n);
      try {
        const st = fs.statSync(p);
        if (st.isFile() && now - st.mtimeMs > maxAgeMs) { fs.unlinkSync(p); removed++; }
      } catch (e) { /* gone already */ }
    }
    return removed;
  }

  function stop() {
    if (!child) return;
    const c = child;
    child = null;
    try { c.stdin.end(); c.kill(); } catch (e) { /* already gone */ }
  }

  return {
    handles, planned, stagePath, maskFile, sweep, stop, installed,
    get running() { return !!child; },
    get warm() { return loaded; },
    MASKED_EXT, PLANNED_EXT
  };
}

module.exports = { createMasking, MaskingError, MASKED_EXT, PLANNED_EXT };
