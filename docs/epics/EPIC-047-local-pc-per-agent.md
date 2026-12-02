# EPIC-047: PC lokal per agent

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik akun memilih agent mana yang boleh membuka tiap PC. Contoh: Reddie membuka
laptop, Primmie membuka PC kantor. Agent yang tidak diberi PC tidak tahu PC itu ada.

## Keputusan

- Owner meminta Local Connection per agent, bukan global (2026-12-01).
- Kolom baru `local_devices.agents_json` (migrasi v31). `NULL` berarti semua agent,
  termasuk agent yang dibuat nanti. PC yang sudah terhubung tetap `NULL`, jadi
  perilakunya tidak berubah sampai pemilik memilih agent.
- Daftar berisi kunci agent: `main` untuk agent utama tim, atau id agent console.
  `[]` berarti tidak ada agent; pemilik tetap bisa membuka PC itu dari Data Room.
- Satu PC boleh untuk beberapa agent. Kalau satu agent punya beberapa PC, tool memakai
  PC online yang paling baru terlihat, sama seperti sebelumnya.
- Saklar koneksi "PC lokal" per agent (EPIC-042) tetap berlaku. Agent memakai PC hanya
  kalau saklarnya menyala **dan** PC itu diberikan kepadanya.
- Hanya agent aktif milik pemilik yang bisa dipilih; server memeriksa ulang daftarnya.

## Tasks

### T-1 Bridge memilih PC menurut agent
- `startTurn(user, turn, agent)` hanya menghitung PC yang diberikan ke agent itu, dan
  baris untuk agent menyebut nama PC-nya.
- `local_status` dan tool lain hanya melihat PC agent pemegang kunci.
- `setAgents()` dan `PUT /api/local/devices/:id/agents`.

### T-2 Halaman Local Connection
- Tiap PC punya pilihan "Agent yang boleh memakai PC ini": Semua agent, atau agent
  tertentu. Perubahan tercatat di Aktivitas.

### T-2b Pilih agent dulu, baru hubungkan PC
- Owner minta alurnya dibalik (2026-12-02): pilih agent, lalu buat kode pairing.
- Migrasi v32 menambah `local_pair_codes.agents_json`; `pair()` menyalinnya ke PC baru.
- Tombol "Buat kode" nonaktif sampai agent dipilih (atau "Semua agent").

### T-3 Peta agent
- Garis ke "PC lokal" hanya untuk agent yang punya PC; "PC belum terhubung" kalau
  belum ada PC.

## Acceptance Criteria

- [x] PC yang diberikan hanya ke Reddie tidak muncul di pesan untuk Primmie, dan sebaliknya.
- [x] Agent tanpa PC tidak mendapat kunci `lk_`.
- [x] Agent tidak dikenal atau PC milik orang lain ditolak (400 / 404).
- [x] PC lama tetap bisa dipakai semua agent tanpa perubahan.

## Automation Log

- 2026-12-01: dibuat. Test `test/local-per-agent.test.js` (dua PC, dua agent) dan
  test API di `test/local-bridge.test.js`.
- 2026-12-02: alur pilih agent dulu (v32). Test pairing dengan agent di kedua file test;
  alur UI dicoba di server uji (tombol kode nonaktif sebelum memilih, kode menyimpan ["main"]).
