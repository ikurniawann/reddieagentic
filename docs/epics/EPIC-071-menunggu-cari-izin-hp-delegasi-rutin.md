# EPIC-071: Menunggu Kamu, cari percakapan, izin dari HP, delegasi rutin

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik melihat semua hal yang menunggunya di satu halaman, menemukan percakapan lama lewat kotak
cari, menjawab izin perintah dari HP, dan menjadwalkan delegasi yang berulang. Owner menyetujui
keempatnya pada 2026-12-08 ("setuju 1 sampai 4").

## Keputusan

- **Menunggu Kamu.** Menu baru dengan angka di sidebar. Isinya: izin perintah yang sedang
  menunggu, usulan tindakan keluar yang belum dikonfirmasi (30 menit terakhir), permintaan
  kemampuan yang boleh disetujui akun itu, bagian delegasi yang gagal dalam 7 hari, jadwal trial
  yang gagal, dan jawaban yang belum dibuka. Izin perintah selalu di urutan pertama. Halaman
  memuat ulang tiap 30 detik. Rute `GET /api/waiting`.
- **Cari percakapan.** Kotak cari di atas sekarang juga mencari isi dan judul percakapan milik
  akun itu sendiri (`GET /api/search?q=`). Minimal 2 huruf, satu hasil per percakapan, maksimal
  12 hasil. Tanda `%` dan `_` dicari apa adanya. Pencarian memakai `LIKE` tanpa indeks teks; pada
  180 pesan produksi ini cukup, dan baru perlu FTS kalau pesan sudah puluhan ribu.
- **Izin perintah dari HP: mati sampai pemilik menyalakannya.** Migrasi v45 menambah
  `owner_notice_prefs.approve_outside` (bawaan 0). Saklarnya ada di lonceng, hanya untuk admin
  atau akun trial, dan Console meminta konfirmasi sebelum menyalakan.
  - Saat menyala, notifikasi izin ke Telegram/WhatsApp pemilik memuat teks perintah (110 huruf
    pertama). Ini pengecualian dari aturan EPIC-068 bahwa notifikasi luar tidak memuat isi.
  - Pemilik membalas `izinkan` atau `tolak` di chat pribadi dengan bot. Balasan dari grup atau
    dari orang lain tidak dianggap jawaban.
  - Aturan EPIC-067 tetap: hanya `once` atau `deny` yang dikirim ke Hermes, hanya admin atau akun
    trial yang boleh mengizinkan, tanpa jawaban dalam 4 menit berarti ditolak.
  - Kalau dua perintah menunggu sekaligus, bot tidak menebak dan meminta pemilik membuka Console.
  - **Yang dilonggarkan:** siapa pun yang memegang HP pemilik dalam keadaan terbuka bisa
    mengizinkan satu perintah. Karena itu bawaannya mati.
- **Delegasi rutin.** Modal "Bagi tugas" punya pilihan Sekarang atau Rutin (hari dan jam WIB).
  Tabel baru `delegation_schedules` (v45), karena `agent_schedules` hanya ada untuk akun trial.
  Saat jamnya tiba server memulai delegasi biasa, jadi semua batas delegasi tetap berlaku.
  Maksimal 5 per akun. Hari yang terlewat lebih dari 2 jam (server mati) dilewati. Jam yang sudah
  lewat saat dibuat mulai berlaku besok. Kegagalan memulai dicatat di `last_error` dan tidak
  diulang tiap menit. Daftarnya ada di kartu Delegasi (Multi Agent, tab Agent Structure) dengan
  saklar Aktif dan tombol hapus.

## Tasks

- [x] Migrasi v45
- [x] `lib/api.js`: `pendingApprovals`, `answerApprovalOutside`, `waiting`, `search`
- [x] `lib/owner-notices.js`: pengaturan `approveOutside`
- [x] `lib/telegram.js`, `lib/whatsapp-bot.js`: balasan `izinkan` / `tolak` dari pemilik
- [x] `lib/delegation-schedules.js`
- [x] `server.js`: rute `/api/waiting`, `/api/search`, `/api/delegation-schedules`
- [x] UI: halaman Menunggu Kamu, hasil percakapan di kotak cari, saklar di lonceng, pilihan Rutin
- [x] Tes `test/waiting-search-phone-approval.test.js`

## Acceptance Criteria

- [x] Izin perintah hanya terlihat oleh pemilik percakapannya dan muncul paling atas.
- [x] Pencarian tidak pernah mengembalikan percakapan akun lain.
- [x] Tanpa saklar, HP tidak menerima teks perintah dan balasan `izinkan` tidak mengizinkan apa pun.
- [x] Dengan saklar, `izinkan` mengirim `once` dan `tolak` mengirim `deny`.
- [x] Delegasi rutin jalan sekali per hari pada harinya, dan berhenti saat dimatikan.

## Automation Log

- 2026-12-08: dibangun. Tes baru memakai Hermes dan Telegram palsu: izin dari Telegram, daftar
  menunggu, pencarian per akun, jadwal delegasi. UI dicek lewat Chromium headless (1440 px dan
  390 px, tanpa overflow, tanpa error JS). Belum terbukti di produksi: balasan lewat Telegram dan
  WhatsApp sungguhan (jalur WhatsApp hanya dicek lewat kode, tanpa tes otomatis), dan delegasi
  rutin dengan Hermes sungguhan.
