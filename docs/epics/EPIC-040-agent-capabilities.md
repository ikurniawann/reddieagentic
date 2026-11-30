# EPIC-040: Kemampuan agent — Akses internet per agent

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pengguna meminta agent bisa membuka internet seperti Hermes biasa. Contohnya,
jadwal Manchester United sebelumnya dijawab dengan "tidak punya akses internet".
Kemampuan ini dinyalakan per agent dari console.

## Keputusan owner (2026-11-30)

- **Gratis tanpa API key.** Hermes v0.23.5 punya tingkat keyless: pencarian dan
  pembacaan halaman lewat endpoint gratis Exa, Parallel, Firecrawl, dan Keenable,
  tanpa container tambahan. Kalau suatu saat dibutuhkan kuota lebih besar, API key
  bisa ditaruh di `.env` Hermes.
- **Saklar per agent** di halaman Multi Agent ("Akses internet"). Di workspace
  tim hanya admin yang bisa mengubahnya; di akun trial, pemilik agent.

## Desain

- `lib/agent-capabilities.js` menambah atau menghapus `web` dari daftar
  `platform_toolsets.api_server` di `profiles/<profil>/config.yaml`. Hanya blok
  itu yang disentuh, dan file ditulis secara atomik.
- `GET /api/console-agents/capabilities` dan `PUT /api/console-agents/capabilities/:id`
  (`main` untuk agent utama). Akun trial memakai Hermes trial (`CHAT_TRIAL_HERMES_DATA`).
- Hermes membaca config profil setiap giliran, jadi perubahan berlaku tanpa restart.
- Profil agent baru menyalin config template (`reddie`), jadi ikut status internet agent utama.

## Risiko

Halaman web bisa berisi prompt injection. Agent tidak punya terminal, dan file
hanya bisa ditulis di Data Room serta datanya sendiri. Akses PC (Local Connection)
tetap hanya baca. Karena itu saklarnya per agent, dan defaultnya mati.

## Tasks

- [x] **T-246** `lib/agent-capabilities.js` dan route di `lib/api.js` (tim dan trial).
- [x] **T-247** Saklar "Akses internet" di kartu agent Multi Agent.
- [x] **T-248** `test/agent-capabilities.test.js` (2 test).
- [ ] **T-249** QA di production oleh admin.

## Automation Log

- 2026-11-30 Uji di Hermes sementara (salinan profil `reddie`, model sungguhan). Dengan web mati, agent menjawab "nggak punya akses internet". Setelah saklar dinyalakan tanpa restart, pesan berikutnya dijawab dengan jadwal asli (Newcastle vs MU, 2 Desember 2026, 03.15 WIB). Container uji sudah dihapus.
- 2026-11-30 Test suite: lulus semua. QA PASS, security PASS.
- 2026-11-30 Akses internet Reddie dinyalakan (pengguna minta). Saklar bisa dimatikan dan dinyalakan lagi dari Multi Agent oleh admin.
