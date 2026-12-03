# EPIC-057: Second Brain desain v2, dan wizard ERP hanya sebagai dialog

status: ready-for-qa
environment: dev
phase: 4
priority: P3
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Second Brain mengikuti desain `graph-view-v2.html` dari owner. Wizard Reddie ERP tampil hanya
sebagai jendela dialog di atas console, tanpa mengganti halaman.

## Keputusan

- Owner meminta kedua perubahan ini pada 2026-12-03.
- **Second Brain v2** (`trial/live-brain.js`):
  - Graph memenuhi seluruh area.
  - Top bar kaca berisi: tombol panel ☰, "Reddie Neural" dengan jumlah note, kolom cari, tombol
    zoom, acak ulang, dan layar penuh.
  - Panel samping menjadi kartu kaca melayang. Panel tertutup saat awal, dibuka lewat ☰ atau
    tombol P, dan ditutup lewat × atau Esc.
  - Panel pembaca menjadi kartu kaca gelap di kanan.
  - Saat panel terbuka, fokus node bergeser supaya node tidak tertutup kartu.
  - Di HP, judul top bar disembunyikan, dan panel serta pembaca muncul dari bawah.
  - Mesin graph, data, dan aturan keamanan Markdown tidak berubah.
- **Wizard ERP sebagai dialog** (`trial/erp-wizard.html`, `trial/live-erp-wizard.js`):
  - Di dalam iframe, wizard menandai `html.rd-embed`, sehingga wallpaper dan latar halamannya
    disembunyikan dan hanya jendelanya yang tampil.
  - Console tetap terlihat di belakang dengan latar gelap dan blur, seperti dialog console lain.

## Acceptance Criteria

- [x] Second Brain tampil sesuai v2, di desktop dan HP.
- [x] Wizard ERP tampil sebagai jendela di atas console; halaman tidak berganti.

## Automation Log

- 2026-12-03: dibuat.
  - Tes: `test/brain-page.test.js` (+2).
  - Playwright di desktop dan HP:
    - Second Brain: buka panel, buka catatan, Esc, tombol P, mode semua skill;
    - wizard: buka dan tutup lewat Exit, ×, dan Esc;
    - tanpa error halaman.
