# EPIC-019: Performance — angka tim dalam satu pandangan

status: ready-for-qa
environment: dev
phase: 3
priority: P2
area: Fullstack
retries: 0
prd: ../product/PRD.md
stories: US-PFM-1 … US-PFM-2
tasks: T-100 … T-102

## Goal

Menu **Performance** (sebelumnya halaman "Segera hadir", EPIC-015) menjadi halaman
nyata: tugas selesai/terlambat per orang per minggu, acara terlaksana vs
dibatalkan, pemakaian agent dan tingkat keberhasilan, aktivitas Chat dan
Discussion. Hanya-baca; semua angka dihitung dari tabel yang sudah ada.

## User Stories

- **US-PFM-1** — Sebagai anggota tim, saya ingin melihat angka kerja tim (tugas, acara, agent, diskusi) per 4/8/12 minggu tanpa membuka tiap menu.
- **US-PFM-2** — Sebagai anggota tim, saya ingin angka itu tidak membuka isi pesan atau chat pribadi orang lain.

## Tasks

- [x] **T-100** `lib/performance.js`: agregasi hanya-baca (minggu Senin–Minggu WIB) untuk tugas, acara, agent, aktivitas, ringkasan WA.
- [x] **T-101** API `GET /api/performance?weeks=4|8|12` (login wajib, semua anggota boleh baca; periode lain → 400).
- [x] **T-102** Halaman Performance: kartu ringkas, batang per minggu (CSS), tabel per orang dan per agent, pilihan periode; Automation tetap "Segera hadir".

## Acceptance Criteria

- Tidak ada tabel atau pencatatan baru; tidak ada penulisan ke database.
- Chat dengan agent dihitung per agent, tidak per orang; DM tidak dihitung; isi pesan tidak pernah dibaca.
- Tugas terlambat = selesai di tanggal WIB setelah tenggat; tugas tanpa tenggat tidak pernah terlambat.
- Database kosong menampilkan nol dan "—", bukan error.

## Automation Log

- 2026-10-28 Epic dibuat atas persetujuan pemilik ("execute"); Performance dikerjakan lebih dulu karena hanya-baca dan tidak mengirim apa pun ke luar. Automation menyusul sebagai epic terpisah (saklar default mati, mode uji "kirim ke saya", pembatas sekali per periode, tercatat di audit_log).
- 2026-10-28 T-100…T-102 selesai. Tes baru `test/performance.test.js` (7) + `test/ui.test.js` disesuaikan; gates PASS (166/166, security 0 warning). Perlu restart `chat-center.service` oleh pemilik agar rute `/api/performance` aktif; sebelum itu halaman menampilkan "Gagal memuat". Menunggu QA pemilik.

## Dependencies

- EPIC-009 (acara), EPIC-010 (tugas), EPIC-012 (diskusi), EPIC-015 (menu sebelumnya "Segera hadir").
