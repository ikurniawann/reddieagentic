// Tangkapan layar console agenticreddie untuk video tutorial. Pola CDP diambil dari Motion v2 Reddie OS.
// Prasyarat: instance demo (bukan production) di TUT_BASE, default http://127.0.0.1:8650, dengan akun demo.
//   node _tools/capture.mjs                     semua shot di _tools/shots.json + ukur posisi target -> _tools/rects.js
//   node _tools/capture.mjs nama1 nama2         shot tertentu
//   node _tools/capture.mjs --probe /console    tangkap satu path ke _build/probe/ dan cetak label yang terlihat
// Kredensial: TUT_USER (default demo) dan TUT_PASS atau file data/tutorial-demo/.demo-pass. Tidak pernah dicetak.
// Hasil: _assets/screens/<nama>.jpg (2x viewport). Tanpa dependensi npm; butuh Chromium (Playwright) atau Chrome.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { findChrome } from './chrome.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..'), APP = path.resolve(ROOT, '..')
const OUT = path.join(ROOT, '_assets', 'screens'), PROBE = path.join(ROOT, '_build', 'probe')
const BASE = process.env.TUT_BASE || 'http://127.0.0.1:8650'
if (/agenticreddie\.reddie\.id|:4010\b/.test(BASE)) throw new Error('Jangan tangkap layar dari production. Pakai instance demo.')
// Viewport bawaan 1366x768 (laptop umum) supaya UI tampil besar di video; gambar tetap 3840x2160 dan posisi target
// dikonversi ke koordinat logis 1920x1080 yang dipakai engine.
const PORT = 9400 + Math.floor(Math.random() * 90), W = +(process.env.TUT_VW || 1366), H = Math.round(W * 9 / 16)
const argv = process.argv.slice(2)
const probeIdx = argv.indexOf('--probe')
const USER = process.env.TUT_USER || 'demo'
const PASSF = path.join(APP, 'data', 'tutorial-demo', '.demo-pass')
const PASS = process.env.TUT_PASS || (fs.existsSync(PASSF) ? fs.readFileSync(PASSF, 'utf8').trim() : '')
if (!PASS) throw new Error('Password akun demo tidak ada (TUT_PASS atau ' + PASSF + ')')
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(PROBE, { recursive: true })

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tut-cdp-'))
const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--lang=id-ID', '--no-sandbox',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let target
for (let i = 0; i < 80 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page') } catch {} }
if (!target) throw new Error('Chrome remote debugging tidak siap')
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r))
let seq = 0, inflight = 0, lastNet = Date.now()
const pending = new Map(), netErr = []
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); return }
  if (m.method === 'Network.requestWillBeSent') { inflight++; lastNet = Date.now() }
  if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') { inflight = Math.max(0, inflight - 1); lastNet = Date.now() }
  if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.includes('/api/')) netErr.push(m.params.response.status + ' ' + m.params.response.url.replace(BASE, ''))
}
const send = (method, params = {}) => new Promise((res, rej) => {
  const n = ++seq
  const timer = setTimeout(() => { pending.delete(n); rej(new Error(`CDP timeout: ${method}`)) }, 90000)
  pending.set(n, { res: (v) => { clearTimeout(timer); res(v) }, rej: (e) => { clearTimeout(timer); rej(e) } })
  ws.send(JSON.stringify({ id: n, method, params }))
})
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value }
const size = (w, h, s, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile })
const settle = async (quiet = 700, max = 10000) => { const t0 = Date.now(); await sleep(300); while (Date.now() - t0 < max) { if (inflight <= 1 && Date.now() - lastNet > quiet) return; await sleep(150) } }
const go = async (url) => { await send('Page.navigate', { url }); await settle() }
const finish = (code = 0) => { try { ws.close() } catch {} chrome.kill(); setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }) } catch {} process.exit(code) }, 300) }

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable')
await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Jakarta' })
await size(W, H, 1)
await go(BASE + '/login')
const login = await ev(`fetch('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:${JSON.stringify(USER)},password:${JSON.stringify(PASS)}})}).then(r=>r.status)`)
if (login !== 200) { console.error('login demo gagal: ' + login); finish(1) }

const LABELS = `[...new Set([...document.querySelectorAll('button, a, h1, h2, h3, th, label')].filter(e=>{const r=e.getBoundingClientRect();return r.width>4&&r.height>4&&r.top<innerHeight}).map((e) => (e.innerText || '').trim().replace(/\\s+/g, ' ')).filter((x) => x && x.length < 40))].slice(0, 60).join(' | ')`
const FIND = (txt) => `(() => {
  const want = ${JSON.stringify(txt)}.toLowerCase();
  const seen = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 4 && r.height > 4 && c.visibility !== 'hidden' && c.display !== 'none' && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; };
  const all = [...document.querySelectorAll('body *')].filter((e) => seen(e) && (e.innerText || e.value || e.placeholder || '').trim().toLowerCase().includes(want));
  if (!all.length) return null;
  all.sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return ra.width * ra.height - rb.width * rb.height; });
  const r = all[0].getBoundingClientRect();
  return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
})()`

if (probeIdx !== -1) {
  for (const p of argv.slice(probeIdx + 1)) {
    netErr.length = 0
    await go(BASE + p)
    await sleep(1500)
    const name = p.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root'
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })
    fs.writeFileSync(path.join(PROBE, name + '.jpg'), Buffer.from(shot.data, 'base64'))
    console.log(`${p}  ->  url=${(await ev('location.pathname+location.hash'))}\n   ${await ev(LABELS)}\n   api-gagal: ${[...new Set(netErr)].slice(0, 6).join(', ') || '-'}`)
  }
  finish(0)
} else {
  const SHOTS = JSON.parse(fs.readFileSync(path.join(HERE, 'shots.json'), 'utf8'))
  const RF = path.join(HERE, 'rects.js')
  const RECTS = fs.existsSync(RF) ? JSON.parse(fs.readFileSync(RF, 'utf8').replace(/^window\.RECTS = /, '').replace(/;\s*$/, '')) : {}
  const only = argv.filter((a) => !a.startsWith('--'))
  for (const s of SHOTS.filter((x) => !only.length || only.includes(x.name))) {
    const w = s.w || W, h = s.h || Math.round(w * 9 / 16), sc = s.scale || 3840 / w, k = 1920 / w
    await size(w, h, sc, !!s.mobile)
    netErr.length = 0
    const init = s.init ? await send('Page.addScriptToEvaluateOnNewDocument', { source: s.init }) : null
    await go(BASE + s.path)
    if (init) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: init.identifier })
    if (s.do) { await ev(s.do); await settle() }
    await sleep(s.wait || 900)
    for (const t of s.targets || []) {
      const r = await ev(FIND(t))
      if (r) RECTS[`${s.name}|${t}`] = r.map((v) => Math.round(v * k)); else console.log(`  ! target tidak ketemu: ${s.name} | ${t}`)
    }
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92, captureBeyondViewport: false })
    fs.writeFileSync(path.join(OUT, s.name + '.jpg'), Buffer.from(shot.data, 'base64'))
    console.log(s.name.padEnd(18), s.path, netErr.length ? ' api-gagal: ' + [...new Set(netErr)].slice(0, 4).join(', ') : '')
    fs.writeFileSync(RF, 'window.RECTS = ' + JSON.stringify(RECTS) + ';\n')
  }
  finish(0)
}
