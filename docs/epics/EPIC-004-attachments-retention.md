# EPIC-004: Lampiran per Percakapan + Retensi

status: backlog
environment: dev
phase: 2
priority: P1
area: Backend
retries: 0
prd: ../product/PRD.md
stories: -
tasks: T-024 … T-027

## Goal

Lampiran tercatat milik siapa dan di percakapan mana, bisa dilihat lagi oleh
pemiliknya, dan tidak menumpuk selamanya. Saat ini file masuk ke
`~/.openclaw/media/inbound` tanpa catatan pemilik, tidak bisa diunduh ulang dari
UI, dan tidak pernah dibersihkan.

## User Stories

- **US-ATT-1** — Sebagai anggota tim, saya ingin membuka lagi file yang pernah saya lampirkan di sebuah percakapan.
- **US-ATT-2** — Sebagai admin, saya ingin lampiran lama dibersihkan otomatis, supaya disk tidak penuh.

## Tasks

### Folder per agent

- [x] **T-027** Tiap agent punya folder sendiri (`<media>/<agentId>/`); file yang dilampirkan di chat dengan agent itu dan file yang ia hasilkan tersimpan di sana, dan bisa dilihat/diunduh lewat halaman "File Agent".

### Metadata lampiran

- [ ] **T-024** Tabel `attachments` (id, user_id, conversation_id, original_name, stored_path, size, mime, created_at); `/upload` mewajibkan `conversation_id` milik user.

### Unduh ulang

- [ ] **T-025** `GET /api/attachments/:id` hanya untuk pemilik, dengan `Content-Disposition: attachment` dan `X-Content-Type-Options: nosniff`.

### Retensi

- [ ] **T-026** Job harian menghapus lampiran lebih tua dari `CHAT_ATTACHMENT_RETENTION_DAYS` (default 90) beserta barisnya; pesan tetap menampilkan "lampiran kedaluwarsa".

## Acceptance Criteria

**Epic-level**

- Setiap file di folder media punya baris di DB, dan sebaliknya.
- User lain tidak bisa mengunduh lampiran yang bukan miliknya.

**Per-task**

- **T-024** — upload tanpa `conversation_id` valid → 400.
- **T-025** — user B meminta lampiran user A → 404.
- **T-026** — dry-run menampilkan daftar yang akan dihapus sebelum mode nyata.

## Automation Log

- 2026-10-18 Epic dibuat; temuan: lampiran inbound tanpa pemilik dan tanpa retensi — backlog
- 2026-10-28 **T-027 (baru, selesai)** Folder per agent + halaman "File Agent".
  Permintaan pemilik: tiap agent punya folder sendiri, dan isinya bisa dilihat
  dari `agents.herrygunawan.com`.
  - Keputusan: kepemilikan folder dipakai lebih dulu, **sebelum** tabel
    `attachments` (T-024). Alasan: agent menulis file hasil kerjanya langsung ke
    disk, jadi folder adalah satu-satunya sumber yang pasti sinkron tanpa
    langkah impor. Tabel `attachments` tetap direncanakan untuk kepemilikan
    per-user dan retensi — keduanya saling melengkapi, bukan menggantikan.
  - Layout: `<media>/<agentId>/<slug>---<uuid>.<ext>`; `lib/media.js` jadi satu
    sumber kebenaran untuk path, validasi, dan listing.
  - `/upload` kini wajib header `X-Upload-Agent` berisi agent yang dikenal
    (400 bila tidak) — file masuk ke folder agent itu.
  - API baru: `GET /api/agents/:id/files` (daftar) dan
    `GET /api/agents/:id/files/:name` (buka/unduh, `?download=1`).
  - Validasi lampiran lama (`path.dirname === mediaDir`) diganti
    `media.isAllowedPath`, yang menerima folder agent **dan** root lama —
    lampiran yang dibuat sebelum perubahan ini tetap bisa dibuka.
  - UI: menu "File Agent" di bawah daftar Agents, tab per agent, tabel
    nama/ukuran/waktu + tombol unduh.
  - Proof: `test/agent-files.test.js` (9 test, termasuk penolakan path
    traversal dan isolasi antar folder agent); suite penuh 185 pass;
    `npm run gates` → QA PASS, SECURITY PASS. Diverifikasi di instance dev
    (upload ke dua agent berbeda → masuk folder masing-masing; unduh
    mengembalikan nama & isi asli; agent tanpa file menampilkan state kosong).
  - Catatan: folder `dave/ jaden/ joel/ dylan/ nana/` sudah dibuat di
    `~/.openclaw/media/inbound/`. File lama di root (media Telegram, berformat
    `uuid.jpg`) tidak ikut terdaftar karena tidak cocok pola nama upload.
- 2026-10-29 Diteruskan oleh EPIC-021: di dalam folder agent kini ada subfolder per orang, file buatan agent ikut tersimpan di sana, dan halamannya menjadi Drive.

## Dependencies

- EPIC-002.
