# EPIC-056: Dialog "Upgrade ke Reddie ERP" memakai wizard ERP owner

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Klik **Upgrade ke Reddie ERP** (kartu di sidebar, atau tombol "Lihat Reddie ERP" di halaman ERP)
membuka wizard setup Reddie ERP & OS dari file `wizard.html` milik owner, menggantikan modal lama.

## Keputusan

- Owner mengirim `wizard.html` dan meminta dialog upgrade diganti (2026-12-03).
- Wizard disimpan sebagai `trial/erp-wizard.html`.
  - Isinya file owner apa adanya, ditambah satu blok skrip di akhir (EPIC-056).
  - Di dalam console, "Exit Setup", Esc, dan tombol akhir "Buka Reddie ERP & OS" menutup dialog.
    Tombol akhir juga menampilkan toast "ERP segera hadir", karena ERP belum rilis.
- Wizard dibuka dalam iframe layar penuh dari `/erp-wizard`. Alasannya:
  - kodenya sekitar 1.500 baris dengan nama global sendiri,
  - ia memuat Google Fonts dan gambar agent dari `irfanarsandi.com`, sedangkan CSP console tidak
    mengizinkan keduanya.
- `/erp-wizard` hanya untuk akun yang sudah login, termasuk akun trial, dengan CSP sendiri:
  - `frame-ancestors 'self'`,
  - gambar dari `'self'`, `data:`, dan `irfanarsandi.com`,
  - tanpa `connect-src`, jadi wizard tidak bisa mengirim data ke mana pun.
- CSP console ditambah `frame-src 'self'` supaya bisa membingkai halaman dari situs sendiri.
- Dialog membatalkan `html{zoom:0.8}` milik console, supaya wizard tampil di ukuran desainnya dan
  klik mengenai tempat yang terlihat.
- Tombol × tambahan hanya tampil di layar lebar. Di HP, tombol Exit milik wizard ada di posisi
  yang sama.
- Demo publik `/trial` tetap memakai modal lama, karena wizard butuh login.
- Catatan isi wizard (milik owner, tidak diubah):
  - kode akses `WIT2026` dan lainnya tertulis di kode klien, tapi tidak dipakai karena wizard
    langsung mulai di Step 0;
  - pembayaran masih tiruan tanpa form kartu;
  - token bot Telegram yang diisi di wizard hanya disimpan di memori halaman.

## Acceptance Criteria

- [x] Klik Upgrade ke Reddie ERP membuka wizard di dialog layar penuh, di desktop dan HP.
- [x] Exit Setup, Esc, tombol ×, dan tombol akhir menutup dialog.
- [x] Akun trial bisa membuka wizard; pengguna yang belum login tidak.

## Automation Log

- 2026-12-03: dibuat.
  - Tes: `test/erp-wizard.test.js` (3) dan `test/trial-accounts.test.js`.
  - Playwright di desktop dan HP:
    - buka dari kartu sidebar dan dari halaman ERP;
    - tutup lewat Exit Setup, ×, dan Esc;
    - tanpa pelanggaran CSP.
  - Gates: 358 tes lulus, QA PASS, SECURITY PASS.
