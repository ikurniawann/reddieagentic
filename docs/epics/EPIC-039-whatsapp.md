# EPIC-039: WhatsApp Integrations & WA Summary

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Setiap akun console menautkan satu nomor WhatsApp khusus sebagai asisten. Pesan
dijawab agent yang sama dengan di console. Halaman WA Summary merangkum semua
chat yang masuk ke nomor itu.

## Keputusan owner (2026-11-30)

1. **QR (perangkat tertaut), nomor khusus bot.** Opsi yang tidak dipilih: Cloud
   API resmi Meta (butuh Meta Business, nomor khusus, biaya per percakapan) dan
   nomor pribadi. Risiko yang diterima: library tidak resmi (Baileys), sehingga
   WhatsApp bisa memblokir nomor yang terlihat seperti bot. Halaman console
   memperingatkan hal ini.
2. **Simpan semua pesan masuk untuk WA Summary, bisa dimatikan.** Saat
   dimatikan, pesan yang sudah tersimpan bisa ikut dihapus.

## Desain

- **Service `wa`** (`wa/Dockerfile`, `wa/supervisor.js`):
  - kode bridge diambil dari image Hermes v0.23.5 (`scripts/whatsapp-bridge`),
    dependensinya (`npm ci`) hanya ada di image ini;
  - satu proses bridge per akun di 127.0.0.1 dengan token sendiri, mode `bot`;
  - semua DM dan grup masuk antrean, app yang memutuskan mana yang dibalas;
  - QR dikirim sebagai data URL PNG (`qrcode`);
  - akun yang sudah tertaut menyala lagi saat container start;
  - app memanggil `http://wa:4020` dengan rahasia di `data/wa/.secret` (dibuat app).
- **App** (`lib/whatsapp-bot.js`):
  - polling `/messages` per akun setiap 1,5 detik, lalu menyimpan setiap pesan
    masuk di `wa_bot_inbox` selama `store_all` menyala;
  - membalas lewat `api.channelTurn`, jadi Hermes yang menjawab, percakapan
    tersimpan dengan channel `whatsapp`, dan batas trial berlaku;
  - **pemilik**: mengirim kode `REDDIE-XXXXXX` dari console ke nomor bot, atau
    mengklik **Ini saya** pada permintaan. Hanya pesan pemilik yang boleh membuka
    PC pemilik (Local Connection);
  - **nomor diizinkan** dibalas atas nama pengirim (nomor 0812… disimpan sebagai 62812…);
  - **pengirim lain** di chat pribadi mendapat satu pemberitahuan per 24 jam dan
    muncul di "Minta izin". Di grup, bot hanya menjawab saat disebut atau dibalas,
    dan hanya untuk orang yang diizinkan;
  - `/baru` dan `/bantuan` dijawab langsung. Markdown diubah ke format WhatsApp.
    File dari Data Room dikirim sebagai dokumen (folder media dipasang
    read-only di service `wa`);
  - batas `CHAT_WA_MAX_ACCOUNTS` (default 20) per server.
- **WA Summary**: pesan masuk, chat aktif, dibalas agent, rata-rata waktu balas,
  volume per jam (WIB), daftar chat (nama grup dari WhatsApp), dan ringkasan AI
  saat tombol diklik (maksimal 80 pesan per chat, 30 ribu karakter), disimpan
  per rentang waktu.
- API baru di `/api/whatsapp*`, karena `/api/wa/*` masih dipakai fitur grup HG lama.

## Tasks

- [x] **T-240** Service `wa`: Dockerfile (bridge Hermes + `npm ci`), `supervisor.js`, lockfile, compose.
- [x] **T-241** Migrasi v25: `wa_bots`, `wa_bot_chats`, `wa_bot_inbox`, `wa_bot_requests`, `wa_bot_summaries`.
- [x] **T-242** `lib/whatsapp-bot.js` dan route `/api/whatsapp*` (tim dan trial).
- [x] **T-243** Halaman console `#wa` (QR, pemilik, nomor diizinkan, minta izin, saklar penyimpanan) dan `#wasum`. Beranda dan wizard menampilkan status WhatsApp asli.
- [x] **T-244** `test/whatsapp-bot.test.js` (8 test, supervisor palsu).
- [ ] **T-245** QA dengan nomor WhatsApp sungguhan.

## Automation Log

- 2026-11-30 Bridge Hermes di image belum punya `node_modules` (Hermes memasangnya saat pertama dipakai). Karena itu dibuat image `wa` terpisah; image app tetap tanpa dependensi.
- 2026-11-30 Uji di container: pairing menghasilkan QR dalam 1 detik (WhatsApp sungguhan, tidak dipindai); supervisor menolak permintaan tanpa rahasia (403). `npm audit` untuk dependensi supervisor dan bridge: 0 kerentanan.
- 2026-11-30 Test: 291 lulus (8 baru). QA PASS, security PASS. Tampilan dicek di desktop dan Pixel 7 dengan supervisor palsu.
- 2026-11-30 Live di production: backup `chat-center-20261130-065450.db` (v24) dibuat sebelum migrasi v25. Image `app` dan `wa` di-build lalu di-deploy (Hermes tidak disentuh). `wa` berjalan, `data/wa/.secret` dibuat oleh app. `/api/whatsapp` dengan akun demo menjawab `available: true`, `linked: false`, dengan agent Reddie dan Primmie.
- 2026-11-30 Test WhatsApp dan Telegram sempat gagal secara acak ("nothing reached the agent"). Penyebabnya jadwal laporan mingguan HG milik server uji yang ikut memanggil gateway palsu, bukan bot. Test sekarang hanya menghitung giliran agent `reddie`. Suite penuh lulus tiga kali berturut-turut (291).
