# EPIC-020: Automation — pesan terjadwal ke grup WhatsApp

status: ready-for-qa
environment: dev
phase: 3
priority: P2
area: Fullstack
retries: 0
prd: ../product/PRD.md
stories: US-AUT-1 … US-AUT-2
tasks: T-103 … T-106

## Goal

Menu **Automation** (sebelumnya "Segera hadir") menjadi halaman nyata: hal yang
Chat Center kirim sendiri ke grup WhatsApp, masing-masing dengan saklar, grup
tujuan, dan jam (WIB). Tahap 1 berisi dua otomasi tugas: **Ringkasan tugas
harian** (08.00) dan **Pengingat tenggat H-1** (16.00). Laporan mingguan,
pengingat acara, notifikasi pribadi, dan backup sudah berjalan sendiri dan
ditampilkan sebagai info.

## User Stories

- **US-AUT-1** — Sebagai admin, saya ingin menyalakan pesan tugas otomatis ke grup tim tanpa istilah teknis.
- **US-AUT-2** — Sebagai anggota tim, saya ingin tahu apa saja yang dikirim otomatis dan kapan terakhir berjalan.

## Tasks

- [x] **T-103** Skema v13 `automations` (semua mati), `lib/automation.js`: penjadwal, klaim periode harian, batas telat 3 jam, retry maksimal 3, tidak mengirim jika kosong.
- [x] **T-104** API: `GET /api/automations`, `PATCH /api/automations/:key` (admin), `GET …/preview`, `POST …/test` (admin, hanya ke nomor terverifikasi si admin); audit `automation_changed/sent/failed`.
- [x] **T-105** Halaman Automation: kartu per otomasi (saklar, grup, jam, status terakhir, Pratinjau, Kirim contoh ke saya) + daftar "Sudah berjalan otomatis".
- [x] **T-106** Tes `test/automation.test.js` (10) + penyesuaian `test/ui.test.js`.

## Acceptance Criteria

- Semua saklar mati sejak awal; hanya admin yang mengubah; grup harus dikenal bot.
- Satu otomasi paling banyak sekali per hari WIB, juga setelah server restart.
- Dinyalakan setelah jamnya lewat → mulai besok, tidak langsung kirim. Lewat jam lebih dari 3 jam → dilewati, tidak dikirim.
- Gagal kirim dicoba ulang maksimal 3 kali lalu dicatat di audit_log.
- "Kirim contoh" hanya ke nomor WhatsApp terverifikasi milik admin, tidak pernah ke grup.

## Automation Log

- 2026-10-28 Epic dibuat atas persetujuan pemilik ("lanjut ke automation") setelah Performance (EPIC-019). Keputusan: mulai dari dua otomasi tugas saja; laporan mingguan ke grup dan ringkasan WA 6 jam ditunda (yang kedua sudah ditangani cron Hermes).
- 2026-10-28 T-103…T-106 selesai. Gates PASS (176/176, security 0 warning). Perlu restart `chat-center.service` (skema v13 + rute baru) — oleh pemilik. Setelah itu tidak ada yang terkirim sampai admin menyalakan saklar dan memilih grup. Menunggu QA pemilik.

## Dependencies

- EPIC-008 (grup WhatsApp, bridge), EPIC-010 (tugas), EPIC-012 (nomor WA terverifikasi), EPIC-019.
