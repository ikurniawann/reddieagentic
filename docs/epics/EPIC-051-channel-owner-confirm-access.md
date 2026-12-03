# EPIC-051: Konfirmasi pemilik dan akses per orang di Telegram dan WhatsApp

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: channels
retries: 0
prd: ../product/PRD.md

## Goal

Tautan atau kode penghubung pemilik yang terbagikan tidak lagi memberi akses penuh. Orang lain masuk
lewat daftar diizinkan, dan pemilik mengatur akses masing-masing orang.

## Temuan (2026-12-03)

- Owner menguji dari akun trial "David Gan" dan membagikan tautan Telegram ke Ilham.
- Tautan itu adalah tautan penghubung pemilik (`t.me/<bot>?start=<kode>`).
- Di produksi, `telegram_bots.owner_tg_id` bot `Jessie189Bot` milik David berisi Telegram
  "Ilham Kurniawan", dan `allowed_json` kosong.
- Akibatnya, siapa pun yang membuka tautan itu menjadi pemilik, termasuk akses ke PC lokal.
- Kode `REDDIE-XXXXXX` di WhatsApp punya celah yang sama.

## Keputusan

- Owner memilih: konfirmasi pemilik di Telegram dan WhatsApp; akses per orang berupa agent, PC
  lokal, file, dan batas pesan per hari; data bot David dibiarkan.
- Tautan atau kode pemilik sekarang hanya membuat permintaan dengan `owner_claim = 1` (migrasi v34).
  - Bot membalas "Satu langkah lagi", lalu kodenya hangus.
  - Akun harus menekan **Ini saya** di console. Console menampilkan nama dan ID/nomor orang itu
    dengan label "Minta jadi pemilik".
  - "Ini saya" selalu meminta konfirmasi bahwa pemilik bisa memakai semua agent dan PC.
- Kartu **Bagikan bot** (`t.me/<bot>` / `wa.me/<nomor>`) adalah tautan untuk orang lain. Orang
  yang membukanya masuk ke "Minta izin".
- Akses per orang ada di tabel `channel_access` (migrasi v34, modul `lib/channel-access.js`).
  - **Agent yang menjawab:** hanya di chat pribadi. Grup tetap memakai agent bot karena satu grup
    berbagi satu percakapan.
  - **Akses PC lokal:** bawaan mati, seperti sebelumnya.
  - **Terima file:** bawaan nyala, seperti sebelumnya. Bila mati, bot hanya memberi tahu jumlah
    file yang dibuat.
  - **Batas pesan per hari:** dihitung per orang di `channel_usage` dan mulai ulang pukul 00.00 WIB.
  - Tanpa baris berarti nilai bawaan, jadi orang yang sudah diizinkan tidak berubah.
  - Orang yang dihapus dari daftar ikut kehilangan barisnya.
- Endpoint: `PUT /api/telegram/access` dan `PUT /api/whatsapp/access` dengan
  `{who, personaId, local, files, dailyLimit}`.
- Batasan: Telegram dan WhatsApp belum bisa menerima file dari pengguna (sudah begitu sebelumnya).
  Akses "file" saat ini hanya mengatur file yang dikirim agent.

## Acceptance Criteria

- [x] Membuka tautan pemilik tidak menjadikan pembukanya pemilik; akun harus mengonfirmasi.
- [x] Kode penghubung hanya berlaku sekali.
- [x] Orang di daftar diizinkan bisa diatur agent, PC, file, dan batas harian dari console.
- [x] Batas harian menolak pesan berikutnya tanpa meneruskannya ke agent.
- [x] Perilaku orang yang sudah diizinkan tidak berubah.

## Automation Log

- 2026-12-03: dibuat.
  - Tes baru: `test/channel-access.test.js` (5), dan di `test/telegram.test.js` (2) untuk tautan
    yang dibagikan dan akses per orang.
  - Tes yang diperbarui: alur kode pemilik Telegram dan WhatsApp kini lewat konfirmasi.
  - Halaman Telegram dicek dengan Playwright memakai data tiruan: label "Minta jadi pemilik",
    konfirmasi "Ini saya", dan dialog Akses tersimpan.
  - Gates: 346 tes lulus, QA PASS, SECURITY PASS.
