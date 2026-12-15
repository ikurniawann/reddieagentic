// Salin path ikon Lucide (lisensi ISC) dari node_modules salinan repo ke _tools/icons.js, supaya motion.html tanpa dependensi.
//   node _tools/make-icons.mjs <folder node_modules>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(process.argv[2], 'lucide-react', 'dist', 'esm', 'icons')
const NAMES = ['check', 'cup-soda', 'shopping-cart', 'chef-hat', 'boxes', 'truck', 'factory', 'landmark', 'users-round', 'wallet', 'qr-code', 'star', 'message-circle', 'bot', 'handshake', 'ticket', 'printer', 'flower-2', 'dumbbell', 'ferris-wheel', 'bed-double', 'shopping-bag', 'cctv', 'rotate-3d', 'chart-no-axes-combined', 'message-square-more', 'id-card', 'cpu', 'power', 'smartphone', 'compass', 'sparkles', 'message-circle-heart', 'messages-square', 'rocket', 'folder-open', 'calendar-clock', 'monitor', 'building-2', 'send', 'mail-check', 'user-plus', 'log-in', 'map']
const out = {}
for (const n of NAMES) {
  const src = fs.readFileSync(path.join(DIR, n + '.mjs'), 'utf8')
  const m = src.match(/const __iconNode = (\[[\s\S]*?\]);\s*\nconst/)
  if (!m) throw new Error('ikon tidak terbaca: ' + n)
  const nodes = new Function('return ' + m[1])()
  out[n] = nodes.map(([tag, a]) => `<${tag} ${Object.entries(a).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('')
}
fs.writeFileSync(path.join(HERE, 'icons.js'), 'window.ICONS = ' + JSON.stringify(out) + ';\n')
console.log('ikon:', Object.keys(out).length)
