# EPIC-038: Data Room "PC saya" dan tampilan HP ala Google Drive

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pengguna bertanya apakah Data Room bisa memakai storage PC pengguna. Keputusannya
(disetujui pengguna, 2026-11-30): Data Room tetap di server, dan ditambah tab
**PC saya** yang membaca langsung folder yang diizinkan di PC lewat Local
Connection. File tetap tinggal di PC, Bridge tetap hanya membaca, dan file yang
perlu dipakai tim atau saat PC mati disalin ke Data Room.

Alasan tidak memindahkan seluruh Data Room ke PC:
- file hilang dari agent saat PC mati (jadwal, Telegram, anggota tim lain);
- Data Room tidak lagi bisa dipakai bersama tim;
- agent butuh izin tulis ke PC;
- setiap pembacaan file lebih lambat karena lewat Bridge.

Atas permintaan pengguna, tampilan HP halaman Data Room meniru Google Drive.

## Tasks

- [x] **T-236** `localBridge.consoleCall` dan route `GET /api/local/browse|search|file` (hanya PC milik pengguna yang login). File ditampilkan inline hanya untuk PDF dan gambar; tipe lain selalu diunduh, dengan `nosniff` dan CSP `sandbox`. Pengambilan file dicatat sebagai `console_file`.
- [x] **T-237** Tab **PC saya**: lihat folder, naik, cari di semua folder yang diizinkan, Lihat, Unduh, Tanya agent, dan Salin ke Data Room (lewat `/upload`, jadi masking dan batas ukuran berlaku).
- [x] **T-238** Tampilan HP ala Google Drive: kotak cari bulat, chip folder yang bisa digeser, daftar satu baris dengan ikon tipe file, menu ⋮ yang muncul dari bawah, dan tombol Upload melayang. Tab PC saya memakai daftar yang sama di semua ukuran layar.
- [x] **T-239** Test di `test/local-bridge.test.js` (browse, search, file inline/unduh, file terlarang 422, pengguna tanpa PC 409, log).

## Automation Log

- 2026-11-30 Bug yang ditemukan saat cek di browser:
  - setelah menyalin file, halaman kembali ke tab Semua (`ldrLoad` mereset folder yang tidak dikenal);
  - pencarian hanya mencari di folder yang sedang dibuka;
  - tabel di HP memecah nama file per huruf.
  Ketiganya sudah diperbaiki. Dicek dengan Bridge sungguhan di desktop 1440 px dan Pixel 7.
- 2026-11-30 Test: 283 lulus. QA PASS, security PASS.
