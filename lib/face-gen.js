'use strict';
// Photo generation through the dusbam face-generate API (FastAPI, port 8000).
//
// The console sends a background name and one to six face crops to the API's
// POST /api/generate, which forwards them to its GPU worker and stores the PNG.
// The console then fetches that PNG and hands it back in the same response, so
// the browser never talks to the dusbam server. That server has no login of its
// own: keep it on a private network that only this server reaches.
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const BACKGROUND = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,150}\.(jpe?g|png|webp)$/i;
const FACE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*){0,3}\.(jpe?g|png)$/i;
const GENDERS = new Set(['auto', 'male', 'female']);
const FORMATS = new Set(['4r', '4r_portrait', '4r_landscape', 'original']);
const MAX_IMAGE = 20 * 1024 * 1024;

const int = (v, def, min, max) => {
  const n = v == null || v === '' ? def : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
};

function request(input) {
  const b = input || {};
  const background = text(b.background, 160);
  if (!BACKGROUND.test(background)) throw httpErr(400, 'Pilih background yang valid.');
  const faces = Array.isArray(b.faces) ? b.faces.map((f) => text(f, 200)) : [];
  if (faces.length < 1 || faces.length > 6) throw httpErr(400, 'Pilih 1 sampai 6 wajah.');
  if (faces.some((f) => !FACE.test(f))) throw httpErr(400, 'Path wajah tidak valid.');
  const genders = Array.isArray(b.faceGenders) ? b.faceGenders.map((g) => text(g, 10).toLowerCase()) : [];
  if (genders.length > faces.length || genders.some((g) => !GENDERS.has(g))) throw httpErr(400, 'Jenis kelamin wajah harus auto, male, atau female.');
  const format = text(b.outputFormat, 20) || '4r';
  if (!FORMATS.has(format)) throw httpErr(400, 'Format hasil tidak dikenal.');
  const seed = int(b.seed, -1, -1, 2 ** 31 - 1);
  const steps = int(b.steps, 0, 0, 50);
  const width = int(b.width, 1024, 512, 1280);
  if (seed === null) throw httpErr(400, 'Seed harus bilangan bulat, -1 untuk acak.');
  if (steps === null) throw httpErr(400, 'Steps harus 0 sampai 50.');
  if (width === null) throw httpErr(400, 'Lebar harus 512 sampai 1280 piksel.');
  return {
    background, faces, seed, steps, width,
    prompt: text(b.prompt, 1000),
    face_lock: b.faceLock !== false,
    face_genders: genders,
    output_format: format,
  };
}

function createFaceGen({ url = '', fetchImpl = globalThis.fetch, timeoutMs = 180000, onEvent = null }) {
  const base = String(url || '').replace(/\/+$/, '');
  const available = /^https?:\/\//.test(base) && typeof fetchImpl === 'function';
  const busy = new Set(); // user ids with a generation in flight
  const note = (event, user, detail) => { try { if (onEvent) onEvent(event, user.username, detail); } catch (e) { /* audit is best effort */ } };

  async function generate(user, input) {
    if (!available) throw httpErr(503, 'Generate foto belum diaktifkan di server ini.');
    const body = request(input);
    if (busy.has(user.id)) throw httpErr(409, 'Foto sebelumnya masih dibuat. Tunggu sebentar.');
    busy.add(user.id);
    try {
      let res, out;
      try {
        res = await fetchImpl(`${base}/api/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        out = await res.json().catch(() => null);
      } catch (e) {
        throw httpErr(502, 'Server generate foto tidak menjawab. Coba lagi beberapa saat lagi.');
      }
      const detail = text(out && out.detail, 200);
      if (res.status === 404) throw httpErr(404, 'Background atau wajah tidak ditemukan di server generate.');
      if (res.status === 400 && /worker url/i.test(detail)) throw httpErr(503, 'GPU generator belum tersambung. Hubungi admin.');
      if (res.status === 400 || res.status === 422) throw httpErr(400, detail || 'Data ditolak server generate.');
      if (res.status !== 200 || !out || !out.filename) {
        note('face_gen_failed', user, `status ${res.status}`);
        throw httpErr(502, 'GPU generator gagal membuat foto. Coba lagi.');
      }
      const image = await fetchPng(out.filename);
      note('face_generated', user, `${body.faces.length} wajah, ${out.elapsed_ms | 0} ms`);
      return {
        filename: out.filename,
        image,
        seed: out.seed,
        prompt: out.prompt,
        elapsedMs: out.elapsed_ms,
        facesLocked: out.faces_locked,
        model: out.model,
      };
    } finally { busy.delete(user.id); }
  }

  // The PNG the API just stored, as a data URL the console page can show and download.
  async function fetchPng(filename) {
    const rel = String(filename).split('/').map(encodeURIComponent).join('/');
    try {
      const res = await fetchImpl(`${base}/api/generated/${rel}`, { signal: AbortSignal.timeout(30000) });
      const buf = res.status === 200 ? Buffer.from(await res.arrayBuffer()) : null;
      if (buf && buf.length && buf.length <= MAX_IMAGE) return `data:image/png;base64,${buf.toString('base64')}`;
    } catch (e) { /* reported below */ }
    throw httpErr(502, 'Foto sudah dibuat, tapi gagal diambil dari server generate.');
  }

  return { available, generate };
}

module.exports = { createFaceGen };
