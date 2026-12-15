// Render satu video tutorial jadi MP4 (30 fps) + SRT, tanpa VO: musik latar dan efek suara saja.
// Pola render diambil dari Motion v2 Reddie OS.
//   node _tools/render.mjs --video onboarding                 render penuh -> out/<judul>.mp4 + out/<judul>.srt
//   node _tools/render.mjs --video onboarding --stills 3,12   PNG pratinjau di detik tertentu -> _build/stills-<video>/
//   node _tools/render.mjs --video onboarding --contact 20    lembar kontak N frame merata
//   node _tools/render.mjs --video onboarding --portrait      versi 9:16, 1080x1920 (bisa digabung opsi lain)
//   node _tools/render.mjs --video onboarding --audio-only    mix ulang audio, gambar dipakai ulang
//   node _tools/render.mjs --video onboarding --music-gain -18dB
// Di REDDIE-SERVER jalankan lewat scripts/render.sh (dibatasi CPU dan memori). Butuh Chromium/Chrome dan ffmpeg.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { findChrome } from './chrome.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BUILD = path.join(ROOT, '_build'), OUTDIR = path.join(ROOT, 'out')
const argv = process.argv.slice(2)
const flag = (n) => { const i = argv.indexOf('--' + n); return i === -1 ? null : argv[i + 1] }
const VIDEO = flag('video') || 'onboarding', PORTRAIT = argv.includes('--portrait')
const vf = path.join(ROOT, 'videos', VIDEO + '.js')
if (!fs.existsSync(vf)) { console.error('video tidak ada: ' + vf); process.exit(1) }
const meta = (() => { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(vf, 'utf8'), ctx); return ctx.window.VIDEO_META || {} })()
const NAME = (meta.title || VIDEO) + (PORTRAIT ? ' (9x16)' : '')
const TAG = '-' + VIDEO + (PORTRAIT ? '-portrait' : '')
const W = PORTRAIT ? 1080 : 1920, H = PORTRAIT ? 1920 : 1080, FPS = 30
const MUSIC = path.join(ROOT, '_assets', 'music', 'techno-funk.mp3')
const MUSIC_GAIN = flag('music-gain') ?? '-17dB'

const PORT = 9700 + Math.floor(Math.random() * 90), ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tut-motion-'))
const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--no-sandbox',
  '--remote-debugging-port=' + PORT, '--user-data-dir=' + ud, '--allow-file-access-from-files', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let wsUrl
for (let i = 0; i < 80 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl } catch {} if (!wsUrl) await sleep(150) }
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r))
let id = 0; const pend = new Map()
const logs = []
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result) } else if (m.method === 'Runtime.exceptionThrown') logs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text) }
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pend.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })) })
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 800)); return r.result.value }
const done = (code = 0) => { try { ws.close() } catch {} chrome.kill(); setTimeout(() => { try { fs.rmSync(ud, { recursive: true, force: true }) } catch {} process.exit(code) }, 300) }

await send('Page.enable'); await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__PORTRAIT=${PORTRAIT};window.__VIDEO=${JSON.stringify(VIDEO)};` })
await send('Page.navigate', { url: pathToFileURL(path.join(HERE, 'motion.html')).href })
for (let i = 0; i < 160; i++) { if (await ev("!!window.__ready && document.readyState==='complete'").catch(() => false)) break; await sleep(250) }
if (logs.length) { console.error('error halaman:', logs.slice(0, 3).join('\n')); done(1) }
await ev('window.__ready')
const TL = await ev('window.TIMELINE')
fs.mkdirSync(BUILD, { recursive: true }); fs.mkdirSync(OUTDIR, { recursive: true })
fs.writeFileSync(path.join(BUILD, `timeline${TAG}.json`), JSON.stringify(TL, null, 1))
console.log(`${VIDEO}: durasi ${TL.total} s, ${Math.round(TL.total * FPS)} frame, ${TL.subs.length} subtitle`)

const srtT = (x) => { const ms = Math.round(x * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}` }
const srt = TL.subs.map((c, i) => `${i + 1}\n${srtT(c.start)} --> ${srtT(c.end)}\n${c.text}\n`).join('\n')
fs.writeFileSync(path.join(BUILD, `subtitles${TAG}.srt`), srt)

const shot = async (fmt = 'jpeg') => Buffer.from((await send('Page.captureScreenshot', { format: fmt, quality: fmt === 'jpeg' ? 95 : undefined, optimizeForSpeed: true })).data, 'base64')

const stills = flag('stills'), contact = flag('contact')
if (stills || contact) {
  const dir = path.join(BUILD, 'stills' + TAG); fs.mkdirSync(dir, { recursive: true })
  const ts = stills ? stills.split(',').map(Number) : Array.from({ length: +contact }, (_, i) => +(((i + 0.5) / +contact) * TL.total).toFixed(2))
  const files = []
  for (const t of ts) { await ev(`renderAt(${t})`); await sleep(100); const f = path.join(dir, `t${t.toFixed(2).padStart(7, '0')}.png`); fs.writeFileSync(f, await shot('png')); files.push(f) }
  console.log('stills:', files.length, '->', path.relative(ROOT, dir))
  if (contact) {
    const cols = PORTRAIT ? 8 : 5, w = PORTRAIT ? 240 : 480, h = PORTRAIT ? 427 : 270, args = ['-y', '-loglevel', 'error']
    files.forEach((f) => args.push('-i', f))
    const fc = files.map((_, i) => `[${i}:v]scale=${w}:${h}[v${i}]`).join(';') + ';' + files.map((_, i) => `[v${i}]`).join('') + `xstack=inputs=${files.length}:layout=` + files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join('|') + ':fill=black[out]'
    const list = path.join(dir, 'graph.txt'); fs.writeFileSync(list, fc)
    const r = spawnSync('ffmpeg', [...args, '-/filter_complex', list, '-map', '[out]', path.join(dir, 'contact.jpg')], { encoding: 'utf8' })
    if (r.status !== 0) console.error(r.stderr.slice(-800)); else console.log(`lembar kontak: ${path.relative(ROOT, dir)}/contact.jpg`)
  }
  done(0)
} else {
  const silent = path.join(BUILD, `video-silent${TAG}.mp4`)
  const audioOnly = argv.includes('--audio-only') && fs.existsSync(silent)
  const t0 = Date.now()
  if (!audioOnly) {
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-threads', '2', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-color_range', 'tv', '-movflags', '+faststart', silent], { stdio: ['pipe', 'inherit', 'inherit'] })
    const N = Math.round(TL.total * FPS)
    for (let f = 0; f < N; f++) {
      await ev(`renderAt(${(f / FPS).toFixed(4)})`)
      const buf = await shot('jpeg')
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
      if (f % 300 === 0) console.log(`frame ${f}/${N}  ${((Date.now() - t0) / 1000).toFixed(0)} s`)
    }
    ff.stdin.end(); await new Promise((r) => ff.on('close', r))
  }
  // efek suara sesuai timeline, dicampur di Node supaya tidak kena batas input ffmpeg
  const SFXD = path.join(ROOT, '_assets', 'sfx'), sfxOut = path.join(BUILD, `sfx${TAG}.wav`)
  const GAIN = { whoosh: 0.5, click: 0.25, shimmer: 0.55, pop: 0.22, stamp: 0.4, jet: 0.14, tick: 0.2 }
  const SR = 48000, nS = Math.ceil(TL.total * SR), mix = new Float32Array(nS)
  const readWav = (f) => { const out = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', f, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1 << 28 }).stdout; return new Float32Array(out.buffer, out.byteOffset, Math.floor(out.length / 4)) }
  const cache = {}
  for (const e of TL.sfx) {
    const f = path.join(SFXD, e.type + '.wav'); if (!fs.existsSync(f)) continue
    const d = cache[e.type] || (cache[e.type] = readWav(f)), g = GAIN[e.type] ?? 0.4, i0 = Math.round(e.t * SR)
    for (let i = 0; i < d.length && i0 + i < nS; i++) mix[i0 + i] += d[i] * g
  }
  const wav = Buffer.alloc(44 + nS * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + nS * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(nS * 2, 40)
  for (let i = 0; i < nS; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mix[i])) * 32000), 44 + i * 2)
  fs.writeFileSync(sfxOut, wav)
  const fc = `[1:a]aformat=channel_layouts=stereo,volume=${MUSIC_GAIN},afade=t=in:d=0.6,afade=t=out:st=${(TL.total - 3).toFixed(2)}:d=2.9,atrim=0:${TL.total}[mu];[2:a]aformat=channel_layouts=stereo[sf];[mu][sf]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.84[aout]`
  const out = path.join(OUTDIR, NAME + '.mp4')
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-stream_loop', '-1', '-i', MUSIC, '-i', sfxOut, '-filter_complex', fc, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', out], { encoding: 'utf8' })
  if (r.status !== 0) { console.error(r.stderr.slice(-1500)); done(1) } else {
    fs.writeFileSync(path.join(OUTDIR, NAME + '.srt'), srt)
    console.log('SELESAI:', path.relative(ROOT, out), `(${((Date.now() - t0) / 60000).toFixed(1)} menit)`)
    done(0)
  }
}
