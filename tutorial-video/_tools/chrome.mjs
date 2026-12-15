// Lokasi Chrome/Chromium: CHROME_BIN, lalu Chromium Playwright terbaru, lalu Chrome sistem atau Windows.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN
  const pw = path.join(os.homedir(), '.cache', 'ms-playwright')
  if (fs.existsSync(pw)) {
    const dirs = fs.readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +b.split('-')[1] - +a.split('-')[1])
    for (const d of dirs) for (const sub of ['chrome-linux64', 'chrome-linux']) { const f = path.join(pw, d, sub, 'chrome'); if (fs.existsSync(f)) return f }
  }
  for (const f of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe']) if (fs.existsSync(f)) return f
  throw new Error('Chrome/Chromium tidak ditemukan. Set CHROME_BIN.')
}
