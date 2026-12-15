// Musik latar orisinal, disintesis lokal tanpa API: techno funk santai, 106 BPM, E Dorian.
//   node _tools/make-music.mjs [detik]  ->  _assets/music/techno-funk.wav dan .mp3 (-16 LUFS)
// Arah lagu berganti tiap 8 bar (bass, clav, gitar, hook talkbox, arpeggio, napas) supaya tidak membosankan,
// tapi kick tetap lembut dan tempo santai supaya tidak terlalu energik. Deterministik, tanpa sampel luar.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SR = 48000, BPM = 106, BEAT = 60 / BPM, S16 = BEAT / 4, BAR = BEAT * 4, SWING = 0.17 * S16
const SECONDS = +(process.argv[2] ?? 180)
const BARS = Math.ceil(SECONDS / BAR) + 1
const N = Math.ceil((BARS + 2) * BAR * SR)

let seed = 20261102
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
const noise = () => rnd() * 2 - 1
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12)
const bus = () => [new Float32Array(N), new Float32Array(N)]
const stepT = (bar, s) => (bar * 16 + s) * S16 + (s % 2 ? SWING : 0)

const dry = bus(), pump = bus(), echo = bus(), room = bus()
const put = (b, i, l, r) => { if (i >= 0 && i < N) { b[0][i] += l; b[1][i] += r } }
const panGain = (p) => [Math.cos((p + 1) * Math.PI / 4), Math.sin((p + 1) * Math.PI / 4)]
function svf() { let lo = 0, ba = 0; return (x, fc, q) => { const f = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6.5) / SR); lo += f * ba; const hi = x - lo - q * ba; ba += f * hi; return { lo, ba, hi } } }

function kick(t, v) {
  const i0 = Math.round(t * SR), len = Math.round(0.32 * SR); let ph = 0
  for (let i = 0; i < len; i++) {
    const x = i / SR, f = 48 + 70 * Math.exp(-x * 36); ph += 2 * Math.PI * f / SR
    const y = (Math.sin(ph) * Math.exp(-x * 12) + 0.05 * noise() * Math.exp(-x * 600)) * v
    put(dry, i0 + i, y, y)
  }
}
function rim(t, v) {
  const i0 = Math.round(t * SR), len = Math.round(0.14 * SR), f = svf(); let ph = 0
  for (let i = 0; i < len; i++) {
    const x = i / SR; ph += 2 * Math.PI * 1720 / SR
    const y = (f(noise(), 2100, 0.8).ba * 0.8 + Math.sin(ph) * 0.3 * Math.exp(-x * 120)) * Math.exp(-x * 34) * v
    put(dry, i0 + i, y * 0.9, y); put(room, i0 + i, y * 0.45, y * 0.45)
  }
}
function hat(t, v, dec, pan) {
  const i0 = Math.round(t * SR), len = Math.round(dec * 6 * SR), f = svf(), [gl, gr] = panGain(pan)
  for (let i = 0; i < len; i++) { const y = f(noise(), 8800, 0.7).hi * Math.exp(-(i / SR) / dec) * v; put(dry, i0 + i, y * gl, y * gr) }
}
function shaker(t, v, pan) {
  const i0 = Math.round(t * SR), len = Math.round(0.07 * SR), f = svf(), [gl, gr] = panGain(pan)
  for (let i = 0; i < len; i++) { const x = i / SR, y = f(noise(), 6200, 0.9).ba * Math.min(1, x / 0.012) * Math.exp(-x * 44) * v; put(dry, i0 + i, y * gl, y * gr) }
}
function conga(t, freq, v, pan) {
  const i0 = Math.round(t * SR), len = Math.round(0.2 * SR), [gl, gr] = panGain(pan); let ph = 0
  for (let i = 0; i < len; i++) { const x = i / SR; ph += 2 * Math.PI * freq * (1 + 0.32 * Math.exp(-x * 70)) / SR; const y = Math.sin(ph) * Math.exp(-x * 22) * v; put(dry, i0 + i, y * gl, y * gr); put(room, i0 + i, y * gl * 0.3, y * gr * 0.3) }
}
function cowbell(t, v, pan) {
  const i0 = Math.round(t * SR), len = Math.round(0.18 * SR), [gl, gr] = panGain(pan), f = svf(); let a = 0, b = 0
  for (let i = 0; i < len; i++) { const x = i / SR; a = (a + 587 / SR) % 1; b = (b + 845 / SR) % 1; const y = f((a < 0.5 ? 1 : -1) + (b < 0.5 ? 1 : -1), 1300, 0.6).ba * Math.exp(-x * 26) * v; put(dry, i0 + i, y * gl, y * gr); put(echo, i0 + i, y * gl * 0.4, y * gr * 0.4) }
}
function tom(t, freq, v) {
  const i0 = Math.round(t * SR), len = Math.round(0.26 * SR); let ph = 0
  for (let i = 0; i < len; i++) { const x = i / SR; ph += 2 * Math.PI * freq * (1 + 0.5 * Math.exp(-x * 40)) / SR; const y = Math.sin(ph) * Math.exp(-x * 14) * v; put(dry, i0 + i, y, y); put(room, i0 + i, y * 0.2, y * 0.2) }
}
// bass slap: dasar karet dengan transien senar dan sedikit luncuran nada
function bass(t, m, dur, v, slide = 0) {
  const i0 = Math.round(t * SR), len = Math.round((dur + 0.05) * SR), fr = midi(m), f = svf(); let a = 0, b = 0
  for (let i = 0; i < len; i++) {
    const x = i / SR, g = fr * Math.pow(2, (slide * Math.min(1, x / dur)) / 12)
    a = (a + g / SR) % 1; b = (b + g * 1.003 / SR) % 1
    const saw = (2 * a - 1) * 0.5 + (2 * b - 1) * 0.5, sub = Math.sin(2 * Math.PI * a)
    const env = Math.min(1, x / 0.002) * (x < dur ? 1 : Math.max(0, 1 - (x - dur) / 0.05)) * Math.exp(-x * 2.8)
    const y = (f(saw, 200 + 2300 * Math.exp(-x * 24), 0.42).lo * 0.72 + sub * 0.5) * env * v
    put(pump, i0 + i, y, y)
  }
}
// clav: pulsa sempit, wah menutup cepat, sumber rasa funk
function clav(t, m, v, pan) {
  const i0 = Math.round(t * SR), len = Math.round(0.17 * SR), fr = midi(m), f = svf(), [gl, gr] = panGain(pan); let p = rnd()
  for (let i = 0; i < len; i++) {
    const x = i / SR; p = (p + fr / SR) % 1
    const y = f(p < 0.24 ? 1 : -0.3, 900 + 3600 * Math.exp(-x * 34), 0.28).ba * Math.exp(-x * 19) * v
    put(pump, i0 + i, y * gl, y * gr); put(echo, i0 + i, y * gl * 0.18, y * gr * 0.18)
  }
}
// gitar chicken scratch: akor teredam sangat pendek di sela ketukan
function scratch(t, notes, v, pan) {
  const i0 = Math.round(t * SR), len = Math.round(0.075 * SR), [gl, gr] = panGain(pan), f = svf(), osc = notes.map((m) => ({ f: midi(m), p: rnd() }))
  for (let i = 0; i < len; i++) {
    const x = i / SR; let s = noise() * 0.3
    for (const o of osc) { o.p = (o.p + o.f / SR) % 1; s += (2 * o.p - 1) / notes.length }
    const y = f(s, 2300, 0.45).ba * Math.exp(-x * 56) * v
    put(pump, i0 + i, y * gl, y * gr); put(room, i0 + i, y * gl * 0.14, y * gr * 0.14)
  }
}
// electric piano FM untuk stab akor yang hangat
function epiano(t, notes, dur, v, pan) {
  const i0 = Math.round(t * SR), len = Math.round((dur + 0.25) * SR), [gl, gr] = panGain(pan), norm = 1 / Math.sqrt(notes.length), osc = notes.map((m) => ({ f: midi(m), pc: rnd() * 6, pm: 0 }))
  for (let i = 0; i < len; i++) {
    const x = i / SR; let s = 0
    for (const o of osc) { o.pm += 2 * Math.PI * o.f * 14 / SR; o.pc += 2 * Math.PI * o.f / SR; s += Math.sin(o.pc + Math.sin(o.pm) * 0.32 * Math.exp(-x * 18)) }
    const env = Math.min(1, x / 0.004) * (x < dur ? 1 : Math.max(0, 1 - (x - dur) / 0.25)) * Math.exp(-x * 2.4), trem = 1 + 0.12 * Math.sin(2 * Math.PI * 4.6 * (t + x))
    const y = s * norm * env * v
    put(pump, i0 + i, y * gl * trem, y * gr * (2 - trem)); put(echo, i0 + i, y * gl * 0.26, y * gr * 0.26); put(room, i0 + i, y * 0.12, y * 0.12)
  }
}
// lead talkbox: saw lewat dua formant yang bergerak dari vokal oo ke ah
function talk(t, m, dur, v, pan, from = 0) {
  const i0 = Math.round(t * SR), len = Math.round((dur + 0.08) * SR), fr = midi(m), f1 = svf(), f2 = svf(), [gl, gr] = panGain(pan); let a = 0, b = 0
  for (let i = 0; i < len; i++) {
    const x = i / SR, g = fr * Math.pow(2, (from * Math.max(0, 1 - x / 0.07)) / 12) * (1 + 0.006 * Math.sin(2 * Math.PI * 5.2 * x) * Math.min(1, x / 0.2))
    a = (a + g / SR) % 1; b = (b + g * 1.005 / SR) % 1
    const s = (2 * a - 1) + (2 * b - 1), o = Math.min(1, x / Math.max(0.1, dur * 0.8))
    const y = (f1(s, 320 + 500 * o, 0.34).ba * 0.8 + f2(s, 900 + 500 * o, 0.3).ba * 0.5) * Math.min(1, x / 0.012) * (x < dur ? 1 : Math.max(0, 1 - (x - dur) / 0.08)) * v
    put(pump, i0 + i, y * gl, y * gr); put(echo, i0 + i, y * gl * 0.5, y * gr * 0.5); put(room, i0 + i, y * 0.22, y * 0.22)
  }
}
// arpeggio FM kecil, sentuhan techno
function pluck(t, m, v, pan, bright) {
  const i0 = Math.round(t * SR), len = Math.round(0.28 * SR), fr = midi(m), [gl, gr] = panGain(pan); let pc = 0, pm = 0
  for (let i = 0; i < len; i++) {
    const x = i / SR; pm += 2 * Math.PI * fr * 2 / SR; pc += 2 * Math.PI * fr / SR
    const y = Math.sin(pc + Math.sin(pm) * (0.3 + 2 * bright) * Math.exp(-x * 26)) * Math.exp(-x * 16) * v
    put(pump, i0 + i, y * gl, y * gr); put(echo, i0 + i, y * gl * 0.5, y * gr * 0.5)
  }
}
function pad(t, notes, dur, v) {
  const i0 = Math.round(t * SR), len = Math.round(dur * SR), f = [svf(), svf()], osc = notes.flatMap((m) => [{ f: midi(m) * 1.002, p: rnd(), s: 0 }, { f: midi(m) * 0.998, p: rnd(), s: 1 }]), norm = 1 / Math.sqrt(notes.length * 2)
  for (let i = 0; i < len; i++) {
    const x = i / SR, out = [0, 0]
    for (const o of osc) { o.p = (o.p + o.f / SR) % 1; out[o.s] += 2 * o.p - 1 }
    const env = Math.min(1, x / 0.35) * Math.min(1, (dur - x) / 0.4), cut = 600 + 240 * Math.sin(2 * Math.PI * (t + x) / (BAR * 4))
    put(pump, i0 + i, f[0](out[0] * norm, cut, 0.8).lo * env * v, f[1](out[1] * norm, cut, 0.8).lo * env * v)
  }
}
function riser(tEnd, dur, v) {
  const i1 = Math.round(tEnd * SR), len = Math.round(dur * SR), f = svf()
  for (let i = 0; i < len; i++) { const k = i / len, y = f(noise(), 500 + 6000 * k * k, 0.8).ba * k * k * v; put(echo, i1 - len + i, y * 0.5, y * 0.5); put(room, i1 - len + i, y * 0.4, y * 0.4) }
}

// ---------- harmoni dan pola ----------
const E = 28 // E1
const VERSE = [[0, [64, 67, 71, 74, 78]], [0, [64, 67, 71, 74, 78]], [5, [67, 71, 73, 76, 78]], [5, [67, 71, 73, 76, 78]]]  // Em9, A13
const TURN = [[0, [64, 67, 71, 74, 78]], [3, [62, 67, 71, 74, 76]], [5, [67, 71, 73, 76, 78]], [7, [62, 66, 69, 73, 76]]]   // Em9, G6/9, A13, Bm7
const LIFT = [[-4, [60, 64, 67, 71, 74]], [-2, [62, 66, 69, 72, 76]], [7, [62, 66, 69, 73, 76]], [0, [64, 67, 71, 74, 78]]]  // Cmaj9, D9, Bm7, Em9
const BASS_A = [[0, 12, 0.2, 1, 0], [3, 12, 0.08, 0.66, 0], [4, 24, 0.07, 0.9, 0], [6, 12, 0.1, 0.74, 0], [7, 22, 0.08, 0.78, 0], [10, 12, 0.18, 0.92, 0], [13, 19, 0.08, 0.72, 0], [14, 22, 0.1, 0.8, -2]]
const BASS_B = [[0, 12, 0.14, 1, 0], [2, 24, 0.07, 0.82, 0], [3, 22, 0.07, 0.62, 0], [6, 15, 0.09, 0.76, 0], [8, 17, 0.09, 0.8, 0], [10, 19, 0.16, 0.92, 0], [12, 24, 0.07, 0.88, 0], [14, 22, 0.09, 0.74, 0], [15, 19, 0.08, 0.6, 0]]
const BASS_FILL = [[0, 12, 0.14, 1, 0], [3, 15, 0.08, 0.78, 0], [6, 17, 0.08, 0.8, 0], [8, 18, 0.08, 0.84, 0], [10, 19, 0.08, 0.88, 0], [12, 22, 0.08, 0.92, 0], [14, 24, 0.12, 1, 0]]
const CLAV_A = [[2, 0], [3, 1], [6, 2], [9, 1], [11, 3], [14, 2]], CLAV_B = [[1, 0], [4, 2], [7, 1], [10, 3], [12, 2], [15, 1]]
const SCRATCH = [2, 6, 7, 10, 14, 15]
const EP_A = [[0, 0.5, 0.9], [11, 0.26, 0.62]], EP_B = [[3, 0.34, 0.8], [10, 0.3, 0.68]]
const HAT_V = [0.5, 0.18, 0.34, 0.22, 0.5, 0.18, 0.34, 0.26]
const SCALE = [64, 66, 67, 69, 71, 73, 74, 76]
const ARP = [0, 2, 4, 2, 5, 4, 2, 1, 0, 2, 4, 6, 5, 4, 2, 1]
// hook talkbox: panggil dan jawab, 2 bar
const HOOK_A = [[0, 76, 0.3, -2], [3, 74, 0.12, 0], [4, 76, 0.16, 0], [6, 79, 0.42, -3], [12, 78, 0.14, 0], [14, 76, 0.2, 0], [16, 74, 0.18, 0], [19, 71, 0.5, -2]]
const HOOK_B = [[0, 76, 0.3, -2], [3, 79, 0.12, 0], [4, 81, 0.28, -2], [8, 79, 0.14, 0], [10, 78, 0.14, 0], [12, 76, 0.36, 0], [18, 74, 0.14, 0], [20, 71, 0.14, 0], [22, 74, 0.32, -2]]

// arah lagu: masuk pelan, lalu tiap 8 bar ada lapisan yang datang dan pergi, dengan dua napas pendek
const FORM = [['intro', 4], ['a', 8], ['b', 8], ['c', 8], ['breath', 4], ['d', 8], ['e', 8], ['c', 8], ['breath', 4], ['b', 8], ['f', 8], ['a', 8], ['d', 8], ['breath', 4], ['e', 8], ['f', 8]]
const PLAN = []
while (PLAN.length < BARS) for (const [s, n] of FORM) for (let k = 0; k < n; k++) PLAN.push({ s, k, n })
const CUE = []
for (let b = 0; b < BARS; b++) {
  const { s, k, n } = PLAN[b], lifted = s === 'c', prog = lifted ? LIFT : s === 'e' || s === 'f' ? TURN : VERSE, [rootOff, chord] = prog[b % 4]
  const last = b === BARS - 1, endOfSec = k === n - 1
  if (k === 0) CUE.push({ bar: b, section: s })
  if (last) { pad(b * BAR, chord, BAR * 2, 0.2); epiano(b * BAR, chord, 1.2, 0.2, 0); kick(b * BAR, 0.6); bass(b * BAR, E + 12, 0.9, 0.52); talk(b * BAR + BEAT, 76, 1.2, 0.05, 0.1, -3); continue }

  pad(b * BAR, chord, BAR, s === 'intro' ? 0.14 : s === 'breath' ? 0.2 : 0.09)
  const drums = s !== 'breath' && !(s === 'intro' && k < 2)
  for (let q = 0; q < 4; q++) {
    if (drums) kick(b * BAR + q * BEAT, 0.58)
    if (s !== 'intro' && s !== 'breath' && (q === 1 || q === 3)) rim(b * BAR + q * BEAT, 0.22)
  }
  for (let i = 0; i < 16; i++) {
    if (s !== 'intro' || k >= 1) hat(stepT(b, i), HAT_V[i % 8] * (s === 'breath' ? 0.11 : 0.19), i % 4 === 2 ? 0.05 : 0.016, 0.22)
    if (s !== 'breath' && s !== 'intro' && i % 2) shaker(stepT(b, i), 0.05, -0.3)
    const arpOn = lifted || s === 'f' || s === 'breath' || (s === 'intro' && k >= 2)
    if (arpOn) {
      const bright = 0.15 + 0.7 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (b + i / 16) / 16))
      pluck(stepT(b, i), SCALE[ARP[(b * 16 + i) % 16]] + 12 + (lifted ? rootOff : 0), (i % 4 === 0 ? 0.085 : 0.056), Math.sin(2 * Math.PI * (b * 16 + i) / 28) * 0.55, bright)
    }
  }
  if (s !== 'intro' && s !== 'breath') {
    const pat = endOfSec ? BASS_FILL : b % 2 ? BASS_B : BASS_A
    for (const [st, off, d, v, sl] of pat) bass(stepT(b, st), E + rootOff + off, d, 0.46 * v, sl)
    if (s === 'a' || s === 'b' || s === 'd' || s === 'f') for (const [st, i] of (b % 2 ? CLAV_B : CLAV_A)) clav(stepT(b, st), chord[i] + 12, 0.17, st % 2 ? -0.45 : 0.35)
    if (s === 'd' || s === 'e' || s === 'f') for (const st of SCRATCH) scratch(stepT(b, st), chord.slice(1, 4), 0.2, 0.42)
    if (s === 'b' || s === 'c' || s === 'e') for (const [st, d, v] of (b % 2 ? EP_B : EP_A)) epiano(stepT(b, st), chord, d, 0.21 * v, st % 2 ? -0.25 : 0.25)
    if (s === 'b' || s === 'e') for (const st of [3, 9, 15]) conga(stepT(b, st), st === 9 ? 196 : 262, 0.1, st === 9 ? -0.5 : 0.5)
    if (s === 'd' || s === 'f') { cowbell(stepT(b, 6), 0.05, 0.5); if (b % 2) cowbell(stepT(b, 11), 0.04, 0.5) }
    if ((s === 'b' || s === 'f') && k % 2 === 0 && k < n - 2) for (const [st, m, d, sl] of ((k >> 1) % 2 ? HOOK_B : HOOK_A)) talk((b * 16 + st) * S16, m, d, 0.1, -0.12, sl)
    if (endOfSec) { tom(stepT(b, 12), 150, 0.22); tom(stepT(b, 13), 124, 0.22); tom(stepT(b, 14), 98, 0.24); tom(stepT(b, 15), 82, 0.26) }
  } else if (s === 'breath') {
    bass(b * BAR, E + rootOff + 12, 0.5, 0.26)
    epiano(stepT(b, 6), chord, 0.5, 0.15, -0.2)
    if (k === n - 1) talk(stepT(b, 8), 76, 0.8, 0.07, 0, -3)
  }
  if (k === n - 1) riser((b + 1) * BAR, BAR * 1.3, 0.04)
}

// ---------- efek dan master ----------
function feedback(input, l, r, fb, damp) {
  const out = bus(), dl = Math.round(l * SR), dr = Math.round(r * SR); let lpL = 0, lpR = 0
  for (let i = 0; i < N; i++) {
    const a = i >= dl ? out[1][i - dl] : 0, c = i >= dr ? out[0][i - dr] : 0
    lpL += damp * (a - lpL); lpR += damp * (c - lpR)
    out[0][i] = input[0][i] + lpL * fb; out[1][i] = input[1][i] + lpR * fb
  }
  return out
}
function reverb(input) {
  const out = bus(), tank = [[1557, 1617, 1491, 1422], [1277, 1356, 1188, 1116]]
  tank.forEach((times, ch) => {
    const combs = times.map((d) => ({ d: Math.round(d * SR / 44100 * 1.5), buf: new Float32Array(Math.round(d * SR / 44100 * 1.5)), i: 0, lp: 0 }))
    for (let n = 0; n < N; n++) {
      let s = 0
      for (const c of combs) { const y = c.buf[c.i]; c.lp += 0.34 * (y - c.lp); c.buf[c.i] = input[ch][n] + c.lp * 0.72; c.i = (c.i + 1) % c.d; s += y }
      out[ch][n] = s * 0.25
    }
  })
  return out
}
const echoOut = feedback(echo, S16 * 3, S16 * 3, 0.34, 0.4)
const roomOut = reverb(room)
const mix = bus()
const beatN = BEAT * SR
for (let i = 0; i < N; i++) {
  const ph = (i % beatN) / beatN, duck = 1 - 0.24 * Math.exp(-ph * 7)
  for (const c of [0, 1]) mix[c][i] = Math.tanh((dry[c][i] + pump[c][i] * duck + echoOut[c][i] * 0.55 * duck + roomOut[c][i]) * 1.04) * 0.92
}

const n = Math.min(N, Math.round((BARS + 1.6) * BAR * SR))
const wav = Buffer.alloc(44 + n * 4)
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22)
wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 4, 40)
for (let i = 0; i < n; i++) for (const c of [0, 1]) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mix[c][i])) * 32000), 44 + i * 4 + c * 2)
const dir = path.join(ROOT, '_assets', 'music'), raw = path.join(dir, 'techno-funk-raw.wav'), final = path.join(dir, 'techno-funk.wav')
fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(raw, wav)
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af', 'loudnorm=I=-16:LRA=9:TP=-1.5,aresample=48000', '-ar', '48000', final], { encoding: 'utf8' })
if (r.status) { console.error(r.stderr.slice(-600)); process.exit(1) }
spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', final, '-c:a', 'libmp3lame', '-b:a', '192k', path.join(dir, 'techno-funk.mp3')])
fs.rmSync(raw)
fs.writeFileSync(path.join(dir, 'techno-funk.json'), JSON.stringify({ bpm: BPM, beat: BEAT, bar: BAR, bars: BARS, sections: CUE.map((c) => ({ ...c, t: +(c.bar * BAR).toFixed(3) })) }, null, 1))
console.log('musik selesai:', (n / SR).toFixed(1), 's,', BARS, 'bar,', BPM, 'BPM')
