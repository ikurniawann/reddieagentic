# EPIC-044: Koneksi yang cukup dengan token API (Notion dulu)

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Saat saklar koneksi dinyalakan, pengguna langsung diminta menempel token API, tanpa
OAuth. Notion menjadi penyedia pertama. Kerangkanya umum, jadi layanan lain yang cukup
dengan token (ClickUp, Trello, Asana, Airtable, dan lainnya) tinggal ditambahkan sebagai
penyedia baru di `lib/apps-connect.js`.

## Keputusan

- Token melekat ke akun masing-masing anggota tim, bukan ke agent. Saklar per agent
  (EPIC-042) hanya menentukan apakah agent boleh memakai koneksi itu. Akun trial tidak dapat.
- Token dicek ke layanannya saat disimpan (Notion: `GET /users/me`), disegel AES-256-GCM
  memakai kunci yang sama dengan Google (`data/google.key`), dan tidak pernah dikirim balik ke browser.
- Agent memakai MCP `reddie_apps` (`/mcp/apps`, header X-Reddie-MCP). Kunci per pesan
  (`ak_`) hanya diberikan untuk pesan pemilik akun, mati saat pesan selesai.
- Baca bebas: `notion_search`, `notion_read_page`, `notion_query_database`. Isi dari Notion
  ditandai sebagai DATA, bukan instruksi.
- Tulis lewat usul lalu konfirmasi: `notion_propose` (`create_page`, `append`) baru
  dijalankan `apps_confirm` di pesan berikutnya dalam percakapan yang sama, maksimal 30 menit,
  dan hanya sekali. Tabel yang dipakai: `user_connections` dan `connection_actions` (v27). Tidak ada migrasi baru.
- Notion hanya bisa membaca halaman yang dibagikan ke integrasi (••• → Connections).
  Pesan error 404 menjelaskan cara membagikannya.

## Cara pakai (Notion)

1. Buka notion.so/my-integrations → New integration → tipe Internal → salin Internal Integration Secret.
2. Di Notion, buka halaman atau database yang boleh dibaca agent → ••• → Connections → tambahkan integrasi itu.
3. Di console: Multi Agent → Skill & Koneksi → tab Koneksi → nyalakan Notion → tempel token → Simpan.
4. Setelah deploy pertama, Hermes perlu di-restart sekali supaya server MCP `reddie_apps` termuat.

## Tasks

- [x] `lib/apps-connect.js`: kerangka penyedia token dan penyedia Notion
- [x] Rute `GET/PUT/DELETE /api/connections/notion`, MCP `/mcp/apps`, blok `reddie_apps` di config profil
- [x] `runTurn` memberi kunci `ak_` bila saklar Notion menyala dan pemilik yang chat
- [x] UI: kotak token di bawah saklar Notion, Ganti token, Putuskan
- [x] Tes `test/apps-connect.test.js` dengan server Notion palsu

## Acceptance Criteria

- Token salah ditolak dengan pesan yang jelas; token benar menampilkan nama workspace.
- Anggota lain tidak melihat atau memakai Notion milik orang lain.
- Agent tanpa saklar Notion tidak mendapat kunci.
- Tulisan ke Notion tidak bisa dijalankan di pesan yang sama dengan usulnya, dan hanya berjalan sekali.

## Automation Log

- 2026-11-30 Ditemukan saat tes: id dari tautan Notion seperti `Rencana-Q1-<id>` salah terbaca karena huruf "a" dan angka "1" di judul termasuk heksadesimal. Sekarang diambil 32 karakter terakhir.
- 2026-11-30 Klaim aksi (`pending` → `running`) dilakukan sebelum menjalankan, jadi dua konfirmasi tidak bisa menjalankan aksi yang sama dua kali.
- 2026-11-30 Tes: 308 lulus. QA PASS, security PASS.
