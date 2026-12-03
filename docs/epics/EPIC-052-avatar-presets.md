# EPIC-052: Preset avatar agent berkategori

status: ready-for-qa
environment: dev
phase: 4
priority: P3
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Di form tambah/atur agent, pengguna bisa memilih avatar siap pakai, dikelompokkan dalam tiga
kategori, selain mengunggah foto sendiri.

## Keputusan

- Owner memberi 5 gambar dan meminta tiga kategori: doodle, bukan doodle, dan robot Reddie
  (2026-12-03).
- Kategori dan isinya:
  - **Robot Reddie:** maskot dalam 8 warna aura. Memilih satu ikut mengganti warna aura.
  - **Doodle:** 4 gambar, `public/assets/avatars/doodle-1..4.webp`.
  - **Realistis** (awalnya "Bukan doodle", diganti atas permintaan owner): 1 gambar, `public/assets/avatars/realistis-1.webp`. Foto yang diunggah
    sendiri juga masuk kategori ini.
- Gambar dipotong persegi di bagian wajah dan diperkecil ke 256 px WebP (11–16 KB), ukuran yang
  sama dengan hasil upload.
- Memilih preset mengunggah gambar itu lewat `PUT /api/console-agents/:id/avatar` yang sudah ada,
  jadi preset tampil di semua tempat avatar tampil. Tidak ada migrasi.
- Preset disajikan dari `/assets/avatars/` dan hanya untuk pengguna yang sudah login.

## Acceptance Criteria

- [x] Form agent menampilkan tab Robot Reddie, Doodle, dan Bukan doodle, plus tombol Upload.
- [x] Preset yang dipilih tersimpan sebagai avatar agent dan tampil di Multi Agent dan Chat.

## Automation Log

- 2026-12-03: dibuat.
  - Tes: `test/tutorial-forge.test.js` (preset), `test/agent-style-avatar.test.js` (preset hanya
    untuk yang sudah login).
  - Playwright: memilih Doodle dan Bukan doodle tersimpan dengan ukuran file sama dengan presetnya.
  - Gates: 348 tes lulus, QA PASS, SECURITY PASS.
- 2026-12-03: perbaikan setelah rilis.
  - Gambar preset rusak untuk akun trial, karena server mengalihkan setiap path non-API milik akun
    trial ke `/console`. Sekarang `/assets/avatars/*.webp` disajikan untuk semua akun yang sudah login.
  - Kategori "Bukan doodle" diganti nama menjadi "Realistis".
  - Tes baru di `test/trial-accounts.test.js`. 348 tes lulus.
- 2026-12-03: kategori diganti sesuai owner menjadi Robot, Realistis, Doodle, Cartoon.
  - Cartoon berisi 5 gambar (`cartoon-1..5.webp`, termasuk 3 gambar yang dulu di tab Doodle).
  - Realistis berisi `realistis-1` dan `realistis-2` (wanita bergaun merah, dulu `doodle-2`).
  - Doodle belum punya gambar, jadi tabnya tidak tampil sampai ada file.
  - Agent yang sudah memakai preset lama tidak berubah, karena gambarnya tersimpan sebagai avatar agent.
  - 348 tes lulus.
- 2026-12-03: Realistis ditambah 2 gambar pria (`realistis-3`, `realistis-4`), jadi berisi 4 gambar.
  Doodle masih menunggu gambar.
- 2026-12-03: Doodle diisi 2 gambar (`doodle-1`, `doodle-2`, wanita dan pria berkacamata gaya 3D lembut).
  Keempat tab (Robot, Realistis, Doodle, Cartoon) kini tampil.
- 2026-12-03: owner melihat gambar Doodle yang salah. Penyebabnya, nama `doodle-1/2.webp` dulu dipakai
  gambar lain, dan browser menyimpan preset selama 1 hari. URL preset kini memakai versi
  (`?v=FORGE_PRESET_VER`); naikkan versinya setiap kali file preset diganti. Urutan Doodle:
  pria lalu wanita.
