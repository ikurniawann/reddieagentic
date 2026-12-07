# EPIC-064: Chat Agent menampilkan cara agent bekerja

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: chat
retries: 0
prd: ../product/PRD.md

## Goal

Chat Agent menampilkan apa yang agent kerjakan selama giliran berjalan dan bagaimana ia sampai
ke jawabannya. Acuan tampilan: komponen AI-03 sampai AI-12 di kokonutui.com, ditulis ulang
dengan HTML, CSS, dan JS biasa.

## Keputusan

- 2026-12-07: owner meminta semua komponen AI-03 sampai AI-12 untuk Chat Agent, dan minta
  dikabari bila ada yang tidak memungkinkan.
- **Sumber data.** Giliran dari Console sekarang memakai stream Hermes (`stream: true`).
  Hermes v0.23.5 mengirim isi pikiran (`delta.reasoning_content`), pemakaian tool
  (`hermes.tool.progress`), dan permintaan izin (`approval.request`). Giliran dari WhatsApp,
  Telegram, dan tugas tetap memakai permintaan biasa.
- **Tidak ada data karangan.** Yang tampil hanya yang dikirim Hermes. Blok "Berpikir" muncul
  hanya bila model agent mengirim isi pikirannya.
- **Izin perintah Hermes ditolak otomatis.** Console belum punya langkah persetujuan untuk
  perintah terminal, jadi `approval.request` dijawab `deny` dan dicatat di daftar tool.
- **Kartu izin** memakai alur yang sudah ada (usul lalu konfirmasi di pesan berikutnya, 30
  menit). Tombol Izinkan dan Tolak mengirim pesan itu; tidak ada jalur persetujuan baru.
- **Pratinjau tool disaring.** Kunci per-giliran aplikasi (`ik_`, `lk_`, `gk_`, `ak_`) dan
  deretan 40 karakter atau lebih diganti "…" sebelum disimpan atau dikirim ke browser.
- **Dikte suara** memakai Web Speech API di browser. Audio tidak dikirim ke server aplikasi;
  browser yang mengirimnya ke layanan pengenal suara milik pembuat browser.
- **Tidak dibangun: AI Plan dan AI Todo.** Hermes hanya mengirim "menyusun N tugas" di
  stream, tanpa isi tugasnya. Menampilkannya butuh membaca sesi Hermes setelah tiap tool.
- **AI Input Selector dan AI State Loading**: halaman dokumennya 404 saat dibaca. Dibangun
  dari namanya: pemilih agent di composer, dan baris status empat tahap.

## Tasks

- [x] `lib/gateway.js`: `ask({ onEvent })` membaca stream SSE; jawaban JSON tetap diterima
- [x] `lib/api.js`: jejak langsung per percakapan (`progress`), disimpan sebagai `trace`
- [x] Migrasi v40 `messages.trace_json`
- [x] `trial/live-chat-ai.js`: loader, berpikir, tool, kartu izin, mode jawab, pemilih agent, dikte
- [x] Tes `test/chat-trace.test.js`

## Acceptance Criteria

- [x] Selama giliran berjalan, chat menampilkan status, detik berjalan, dan tool yang dipakai.
- [x] Jawaban menyimpan jejaknya dan menampilkannya lagi setelah halaman dimuat ulang.
- [x] Kunci per-giliran tidak pernah sampai ke browser.
- [x] Permintaan izin Hermes ditolak, tidak dibiarkan menunggu.
- [x] Giliran WhatsApp, Telegram, dan tugas tidak berubah.

## Automation Log

- 2026-12-07: dibangun. Gate: 395 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek
  lewat Chromium headless (1440 px dan 390 px) dengan Hermes palsu yang streaming: tanpa
  overflow, tanpa error JS. Belum diuji: stream dari Hermes produksi, dikte suara (butuh
  mikrofon), dan apakah model produksi mengirim isi pikiran.
