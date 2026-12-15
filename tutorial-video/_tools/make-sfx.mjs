// Efek suara tambahan, disintesis lokal: pop untuk stiker, stamp untuk cap di tiket, tick untuk token, jet untuk Reddie.
//   node _tools/make-sfx.mjs  ->  _assets/sfx/{pop,stamp,tick,jet}.wav
// whoosh, click, dan shimmer disalin dari proyek Mixist.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SR = 48000
let seed = 11
const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1 }
const save = (name, d, fn) => {
  const n = Math.round(d * SR), b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / SR))) * 30000), 44 + i * 2)
  fs.writeFileSync(path.join(ROOT, '_assets', 'sfx', name + '.wav'), b)
}
let ph = 0
save('pop', 0.14, (x) => { ph += 2 * Math.PI * (420 + 1100 * (1 - Math.exp(-x * 40))) / SR; return Math.sin(ph) * Math.min(1, x / 0.002) * Math.exp(-x * 34) * 0.8 })
ph = 0
let lp = 0
save('stamp', 0.26, (x) => { ph += 2 * Math.PI * (70 + 120 * Math.exp(-x * 60)) / SR; lp += 0.25 * (noise() - lp); return Math.sin(ph) * Math.exp(-x * 20) * 0.9 + lp * Math.exp(-x * 70) * 0.8 })
ph = 0
save('tick', 0.06, (x) => { ph += 2 * Math.PI * 1500 / SR; return Math.sin(ph) * Math.exp(-x * 90) * 0.6 })
lp = 0
save('jet', 1.1, (x) => { const k = x / 1.1; lp += (0.03 + 0.25 * Math.sin(Math.PI * k)) * (noise() - lp); return lp * Math.sin(Math.PI * k) * 0.9 })
console.log('sfx selesai')
