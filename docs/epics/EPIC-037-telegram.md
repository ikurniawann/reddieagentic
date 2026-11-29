# EPIC-037: Telegram Integrations & Telegram Summary

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Setiap akun console bisa menghubungkan bot Telegram miliknya sendiri, sehingga
agent bisa diajak chat lewat Telegram. Halaman Telegram Summary menampilkan
angka dan ringkasan AI dari percakapan yang tersimpan.

## Keputusan

- **Agent tetap Hermes.** Koneksi ke Telegram dipegang aplikasi Reddie, bukan
  adaptor Telegram bawaan Hermes. Server melakukan long polling (`getUpdates`)
  untuk bot setiap akun, lalu meneruskan pesan lewat jalur chat yang sama dengan
  web (`api.channelTurn`). Alasannya:
  - percakapan tersimpan di database kita, jadi Summary memakai data asli;
  - daftar pengguna yang diizinkan, batas trial, dan Data Room ikut berlaku;
  - Hermes tidak perlu di-restart setiap ada bot baru.
- **Satu bot per akun**, termasuk akun trial, dengan batas 50 pesan/hari yang ikut
  menghitung pesan Telegram. Satu bot tidak bisa dipakai dua akun.
- **Siapa yang boleh memakai bot**:
  - pemilik akun, setelah membuka tautan `t.me/<bot>?start=<kode>` dari console
    (kode sekali pakai, 10 menit);
  - @username atau ID Telegram yang diizinkan.
  Orang lain mendapat penolakan sopan dan muncul di console sebagai "Minta izin".
  Pesan pengguna lain tercatat atas nama pengirimnya, tapi tidak pernah membuka
  PC pemilik (Local Connection).
- **Grup**: bot hanya menjawab saat disebut, dibalas, atau diberi perintah, dan
  hanya kepada pengguna yang diizinkan.
- **Perintah**: `/baru` (percakapan baru) dan `/bantuan` dijawab langsung. Perintah
  lain diteruskan ke agent. Daftar perintah dikirim ke Telegram lewat `setMyCommands`.
- **Balasan**: Markdown diubah ke HTML Telegram yang aman (di-escape dulu). Kalau
  Telegram menolak HTML, balasan dikirim ulang sebagai teks biasa. Pesan panjang
  dipecah di bawah 4000 karakter. File dari Data Room dikirim sebagai dokumen.
- **Token** dienkripsi AES-256-GCM (`data/telegram.key`) dan tidak pernah dikirim
  ke browser.
- **Summary**: total pesan, perintah, pengguna, rata-rata waktu balas, dan volume
  per jam (WIB) dihitung dari tabel `messages`. Ringkasan AI dibuat saat tombol
  diklik: agent bot merangkum transkrip (maksimal 60 pesan per chat, 24 ribu
  karakter) ke JSON yang divalidasi, lalu disimpan per rentang waktu.

## Tasks

- [x] **T-229** Migrasi v24: `conversations.channel`, `messages.sender`, `telegram_bots`, `telegram_chats`, `telegram_requests`, `telegram_summaries`.
- [x] **T-230** `lib/telegram.js`: connect (getMe), polling, handle pesan, izin, link pemilik, grup, perintah, balasan HTML, dokumen, summary + ringkasan AI.
- [x] **T-231** `lib/api.js`: `channelTurn`, `agentChoices`, `askOnce`; `runTurn` menerima `from` dan `allowLocal`.
- [x] **T-232** Route `/api/telegram*` (tim dan trial). Bot dijalankan ulang saat server start.
- [x] **T-233** Halaman console `#tg` dan `#tgsum` (`trial/live-telegram.js`). Beranda dan wizard menampilkan status Telegram asli.
- [x] **T-234** `test/telegram.test.js` (7 test, Bot API palsu).
- [ ] **T-235** QA dengan bot sungguhan dari @BotFather.

## Automation Log

- 2026-11-30 Pengguna bertanya apakah Telegram masih memakai Hermes. Jawabannya ya: Hermes yang menjawab, aplikasi Reddie yang memegang koneksi bot (lihat Keputusan).
- 2026-11-30 Pengiriman pesan bersifat paling banyak sekali (at-most-once): offset update disimpan sebelum pesan diproses, jadi pesan yang sedang diproses saat server restart tidak diulang.
- 2026-11-30 Test: 280 lulus (7 baru). QA PASS, security PASS. Tampilan dicek di desktop dan Pixel 7 dengan Bot API palsu.
- 2026-11-30 Live di production: backup `chat-center-20261130-060355.db` (v23) dibuat sebelum migrasi v24, lalu app di-deploy. Hermes tidak di-restart. API dicek dengan akun demo: `/api/telegram` mengembalikan agent Reddie dan Primmie, dan token palsu ditolak oleh Telegram sungguhan (jadi `api.telegram.org` bisa dihubungi dari container). Belum diuji dengan bot sungguhan.
- 2026-11-30 QA pertama dengan bot sungguhan (@reddieagentic_bot): pemilik langsung chat ke bot sebelum menghubungkan akun, lalu mendapat pesan "belum diizinkan" yang membingungkan. Perbaikannya: kalau bot belum punya pemilik, pesan bot menjelaskan cara menghubungkan, dan permintaan di console punya tombol **Ini saya** yang menjadikan pengirim itu pemilik (keputusan ada di akun yang login, sama amannya dengan tautan /start). Test: 281 lulus. Sudah di-deploy.
- 2026-11-30 Pemilik memakai **Izinkan** (bukan **Ini saya**), jadi ID Telegramnya masuk daftar diizinkan dan agent menolak membuka PC-nya, sesuai aturan. Ditambahkan `POST /api/telegram/owner` dan tombol **Ini saya** pada ID numerik di "Pengguna diizinkan" selama bot belum punya pemilik; ID itu pindah dari daftar diizinkan menjadi pemilik. Test: 282 lulus. Sudah di-deploy.
- 2026-11-30 QA pemilik di production: setelah **Ini saya**, agent di Telegram berhasil membaca Desktop pemilik lewat Local Connection (dikonfirmasi pengguna).
