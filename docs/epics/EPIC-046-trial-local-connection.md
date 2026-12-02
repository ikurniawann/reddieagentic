# EPIC-046: Local Connection untuk akun trial

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Calon pelanggan yang mencoba trial bisa menghubungkan PC-nya sendiri dan meminta agent
mencari atau membaca file kerja di folder yang mereka izinkan, sama seperti akun tim.

## Keputusan

- Owner membuka Local Connection untuk trial (2026-11-30), mengubah keputusan EPIC-036
  yang semula hanya untuk tim.
- Hanya PC dan folder milik akun itu sendiri; aturannya sama dengan tim: hanya baca,
  kunci per pesan hanya untuk pesan pemilik, isi file ditandai DATA.
- Batas 1 PC per akun trial (`CHAT_TRIAL_MAX_PCS`). PC kedua ditolak saat membuat kode
  maupun saat pairing; untuk mengganti PC, putuskan yang lama.
- Akses tertutup otomatis saat masa trial berakhir (status trial `expired`).
- Hermes trial hanya mendapat server MCP `reddie_local`. Google dan Notion tetap belum
  untuk trial, jadi tool-nya tidak ditawarkan ke agent trial.
- Setelah deploy pertama, Hermes trial perlu restart sekali supaya server MCP termuat.

## Tasks

- [x] `lib/local-bridge.js`: `maxDevices`, `mcpBlock`/`ensureHermesMcp` dengan daftar server
- [x] `server.js`: izin trial aktif, batas PC, blok MCP di profil Hermes trial, rute `/api/local` di blok trial, `localBridge` ke API trial
- [x] Koneksi "PC lokal" siap untuk trial; UI halaman Local, tab "PC saya" di Data Room, peta agent
- [x] Tes di `test/trial-accounts.test.js`

## Automation Log

- 2026-11-30 Tes: 315 lulus. QA PASS, security PASS. Halaman Local trial dicek di Chromium.
