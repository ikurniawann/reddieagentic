# EPIC-070: Ringkasan pagi untuk pemilik

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Sekali sehari pemilik menerima satu notifikasi: apa yang dikerjakan agent kemarin dan apa yang
menunggu dirinya. Owner menyetujuinya pada 2026-12-08 sebagai lanjutan EPIC-068.

## Keputusan

- **Tanpa model.** Semua angka dihitung dari baris yang sudah dicatat aplikasi: jawaban agent,
  hasil tugas dan jadwal (`agent_runs`), delegasi, permintaan kemampuan yang menunggu, dan
  percakapan yang belum dibuka. Ringkasan tidak memanggil Hermes, jadi tidak memakai kuota dan
  tidak bisa mengarang.
- **Bukan ringkasan chat.** Bot Telegram dan WhatsApp sudah punya ringkasan isi percakapan atas
  permintaan (`makeSummary`). Ringkasan pagi berisi pekerjaan agent, jadi keduanya tidak tumpang
  tindih.
- **Hari kosong tidak mengirim apa-apa.** Tanpa pekerjaan kemarin dan tanpa hal yang menunggu,
  tidak ada notifikasi.
- **Jadwal.** Bawaan menyala pukul 07:00 WIB untuk semua akun aktif. Pemilik bisa mematikan atau
  mengganti jamnya dari lonceng. Migrasi v44 menambah `digest`, `digest_time`, dan `digest_last`
  di `owner_notice_prefs`.
- **Sekali sehari.** `digest_last` ditandai sebelum notifikasi dibuat, jadi kegagalan tidak
  mengirim ulang tiap menit. Mengganti jam setelah ringkasan hari itu keluar berlaku mulai besok.
- **Server terlambat.** Kalau server baru hidup lebih dari empat jam setelah jam yang diatur,
  ringkasan hari itu dilewati dan tidak dikirim sore hari.
- Ringkasan lewat jalur notifikasi yang sama: lonceng, lalu Telegram/WhatsApp pemilik tertaut,
  dan ikut batas enam kiriman per jam.

## Tasks

- [x] Migrasi v44
- [x] `lib/owner-digest.js`: `compute`, `compose`, `tick`
- [x] Pengaturan `digest` dan `digestTime` di `lib/owner-notices.js`
- [x] Pasang di `server.js`
- [x] UI: pilihan ringkasan pagi dan jamnya di lonceng
- [x] Tes di `test/notices-delegation-rating.test.js`

## Acceptance Criteria

- [x] Angka ringkasan hanya dari hari kemarin (WIB) dan hanya milik akun itu.
- [x] Satu ringkasan per hari, pada jam yang diatur; hari kosong tidak mengirim.
- [x] Pemilik bisa mematikan dan mengganti jamnya.

## Automation Log

- 2026-12-08: dibangun. UI dicek lewat Chromium headless (1440 px dan 390 px). Belum terbukti
  di produksi: ringkasan pertama baru keluar pagi berikutnya.
