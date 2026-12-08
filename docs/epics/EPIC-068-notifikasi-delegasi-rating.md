# EPIC-068: Notifikasi pemilik, delegasi lewat Agent Structure, dan jempol jawaban

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Tiga fitur yang owner minta dibangun sekaligus pada 2026-12-08: pemilik diberi tahu saat agent
butuh dirinya atau selesai bekerja, bagan Agent Structure bisa dipakai membagi kerja, dan pemilik
bisa menilai tiap jawaban.

## Keputusan

- **Migrasi v42.** `messages.rating` dan `rated_at`, tabel `owner_notices`,
  `owner_notice_prefs`, `agent_delegations`, dan kolom `agent_jobs.delegation_id`.
- **Jempol jawaban.**
  - `POST /api/conversations/:id/messages/:mid/rating` dengan `{rating: 1 | -1 | 0}`. Hanya
    jawaban agent di percakapan milik pengguna itu sendiri; `0` menarik penilaian.
  - Kinerja menampilkan "Jawaban disukai": persen suka dari jawaban yang dinilai pada periode
    itu. Jawaban yang tidak dinilai tidak ikut dihitung. Tanpa penilaian, tile menampilkan "–".
- **Notifikasi pemilik** (`lib/owner-notices.js`).
  - Pemicu: agent menunggu izin perintah, jawaban di Console belum dibuka setelah 2 menit
    (`CHAT_UNREAD_NOTICE_MS`), tugas selesai atau gagal, jadwal gagal, delegasi selesai atau
    gagal. Jadwal yang berhasil tidak memberi notifikasi.
  - Lonceng di Console menampilkan daftar dari `GET /api/notices`. Contoh palsu di lonceng
    dihapus untuk Console yang login.
  - Notifikasi juga dikirim lewat bot Telegram dan WhatsApp milik akun itu ke pemilik yang
    sudah tertaut (`notifyOwner`). Isinya judul, satu baris, dan alamat Console. Isi jawaban
    agent tidak pernah dikirim keluar.
  - Paling banyak 6 kiriman keluar per akun per jam (`CHAT_NOTICES_PER_HOUR`). Lonceng tetap
    mencatat semuanya. Pemilik bisa mematikan kiriman keluar dari lonceng.
  - Notifikasi browser muncul saat tab Console tidak terlihat, setelah pemilik mengizinkannya.
  - Membuka percakapan menandai notifikasi percakapan itu sudah dibaca.
  - Batas tunggu izin perintah naik dari 120 ke 240 detik supaya pemilik yang diberi tahu di HP
    sempat kembali. Angka itu tetap di bawah batas Hermes (300 detik), dan tanpa jawaban tetap
    berarti ditolak.
- **Delegasi** (`lib/agent-delegations.js`).
  - Tombol "Bagi tugas" muncul pada agent yang punya bawahan aktif di Agent Structure. Bawahan
    adalah agent yang "Atasan langsung"-nya sama dengan nama agent itu.
  - Tiga langkah: atasan membagi tujuan (jawaban JSON), tiap bagian berjalan sebagai tugas
    (`agent_jobs`) bawahan, lalu atasan merangkum hasilnya di percakapan "Delegasi: …".
  - Bila jawaban atasan tidak berisi daftar yang bisa dibaca, tiap bawahan menerima tujuan utuh.
  - Hanya orang yang memulai delegasi. Delegasi turun satu tingkat; bawahan tidak membagi lagi.
  - Tidak ada orang di chat selama delegasi berjalan. Perintah yang butuh izin ditolak, dan
    aksi keluar hanya diusulkan, sama seperti tugas biasa.
  - Paling banyak 3 delegasi berjalan per akun (`CHAT_MAX_OPEN_DELEGATIONS`) dan 8 bawahan per
    delegasi. Bagian delegasi ikut batas tugas terbuka dan batas harian akun trial.
  - Satu notifikasi untuk seluruh delegasi; bagiannya tidak memberi notifikasi sendiri.
  - Setelah server dimulai ulang, delegasi yang sedang membagi atau merangkum ditandai gagal;
    yang bagiannya sudah berakhir semua langsung dirangkum.

## Tasks

- [x] Migrasi v42
- [x] `lib/conversations.js` `rate`, rute rating, hitungan di `lib/agent-detail.js`
- [x] `lib/owner-notices.js`, `notifyOwner` di `lib/telegram.js` dan `lib/whatsapp-bot.js`
- [x] Pemicu notifikasi di `lib/api.js`, `lib/agent-jobs.js`, `lib/agent-schedules.js`
- [x] `lib/agent-delegations.js` dan rute `/api/notices`, `/api/agent-delegations` di `server.js`
- [x] UI: jempol di chat, tile Kinerja, lonceng, tombol dan kartu Delegasi
- [x] Tes `test/notices-delegation-rating.test.js`

## Acceptance Criteria

- [x] Hanya jawaban agent di percakapan sendiri yang bisa dinilai; Kinerja menghitungnya.
- [x] Notifikasi hanya terlihat oleh pemiliknya; kiriman keluar berhenti di batas per jam.
- [x] Kiriman keluar tidak memuat isi jawaban agent.
- [x] Delegasi membagi, mengerjakan, dan merangkum; bagian yang gagal dilaporkan gagal.
- [x] Agent tanpa bawahan tidak bisa menerima delegasi.

## Automation Log

- 2026-12-08: dibangun. UI dicek lewat Chromium headless (1440 px dan 390 px) dengan gateway
  tiruan: lonceng, jempol, tile Kinerja, dan satu delegasi berjalan sampai selesai. Belum diuji:
  kiriman ke Telegram/WhatsApp sungguhan, notifikasi browser, dan mutu pembagian tugas oleh
  model Hermes production.
