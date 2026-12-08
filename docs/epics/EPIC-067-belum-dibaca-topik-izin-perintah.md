# EPIC-067: Belum dibaca, opsi topik, izin perintah, dan foto terjangkau keyboard

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Empat perbaikan Chat Agent yang owner minta dikerjakan sekaligus pada 2026-12-08.

## Keputusan

- **Belum dibaca.** Migrasi v41 menambah `conversations.read_at`. Percakapan yang sudah ada
  dianggap sudah dibaca. Percakapan "belum dibaca" bila pesan terakhirnya dari agent (jawaban
  atau error) dan lebih baru dari `read_at`. Klien memanggil `POST /api/conversations/:id/read`
  saat jawaban tampil di layar dan tab browser terlihat. Daftar topik menampilkan titik merah;
  daftar chat ponsel menampilkan jumlah percakapan belum dibaca per agent.
- **Opsi topik.** Tombol "⋯" di baris topik membuka ganti judul dan hapus. Keduanya memakai rute
  yang sudah ada (`PATCH` dan `DELETE /api/conversations/:id`). Hapus bersifat permanen dan
  meminta konfirmasi; server menolaknya selama agent masih menjawab.
- **Izin perintah.** Hermes menandai perintah berisiko dan mengirim `approval.request`. Sebelumnya
  semua ditolak otomatis. Sekarang:
  - hanya giliran yang dimulai pemilik dari Console yang ditanya; giliran WhatsApp, Telegram,
    dan jadwal tetap ditolak otomatis;
  - hanya admin, atau akun trial untuk agent miliknya, yang ditanya. Perintah berjalan di
    container Hermes bersama, jadi member tidak boleh meloloskannya;
  - pilihannya "Izinkan sekali" atau "Tolak". Server tidak pernah mengirim `session` atau
    `always`, sesuai batas "tidak ada mode izinkan tanpa bertanya";
  - tanpa jawaban dalam 120 detik (`CHAT_APPROVAL_WAIT_MS`) perintah ditolak;
  - satu permintaan pada satu waktu; permintaan kedua yang datang bersamaan ditolak;
  - setiap jawaban dicatat di audit (`agent_command_allowed`, `agent_command_denied`).
- **Foto agent.** Foto yang berdiri sendiri (bukan di dalam tombol) mendapat `tabindex`, peran
  tautan, dan bisa dibuka dengan Enter atau Spasi.

## Tasks

- [x] Migrasi v41, `markRead`, `unread` di `lib/conversations.js`
- [x] `lib/gateway.js`: `onApproval`, `answerApproval`
- [x] `lib/api.js`: rute `/read` dan `/approval`, batas waktu, audit
- [x] UI di `trial/live-chat.js`, `trial/live-chat-ai.js`, dan halaman sumber
- [x] Tes `test/chat-approval-read.test.js`

## Acceptance Criteria

- [x] Jawaban baru menandai percakapan belum dibaca sampai pemiliknya membukanya.
- [x] Orang lain tidak bisa menandai dibaca atau menjawab izin percakapan itu.
- [x] Admin bisa mengizinkan sekali; member tidak pernah ditanya; tanpa jawaban berarti ditolak.
- [x] Topik bisa diganti judulnya dan dihapus satu per satu.

## Automation Log

- 2026-12-08: dibangun. UI dicek lewat Chromium headless (1440 px dan 390 px) dengan Hermes
  tiruan yang menahan giliran sampai izin dijawab. Belum diuji dengan permintaan izin dari
  Hermes production.
