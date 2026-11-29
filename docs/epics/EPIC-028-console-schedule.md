# EPIC-028: Schedule di console memakai tugas rutin sungguhan

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-168 – T-172)

## Goal

Halaman Schedule & Automation di `/console` menampilkan dan mengelola tugas
rutin yang benar-benar dijalankan server: agent mengerjakan tugas pada
jadwalnya, dan hasilnya tersimpan sebagai laporan.

## User Stories

- **US-CONSOLE-2** — Sebagai admin, saya ingin membuat jadwal untuk agent dari
  console, menjalankannya sekarang, dan membaca hasilnya di tempat yang sama.

## Tasks

- [x] **T-168** `trial/live-schedule.js`: tabel Jadwal dari `GET /api/agent-config`; buat, nyalakan/matikan, jalankan sekarang, hapus (dengan konfirmasi), buka hasil (`GET /api/reports/:id`).
- [x] **T-169** Kolom "Berikutnya" dihitung di browser dengan jam WIB, apa pun zona waktu browser.
- [x] **T-170** `lib/routines.js` opsi `web` (`CHAT_AGENT_WEB=off`): prompt tidak menyuruh membuka website, dan tugas yang mencantumkan website ditolak.
- [x] **T-171** Ikon halaman (data URI); sebelumnya setiap muat halaman meminta `/favicon.ico` dan mendapat 404.
- [x] **T-172** Test: 1 di `test/routines.test.js`, 1 di `test/trial.test.js`; uji browser lewat domain publik.

## Acceptance Criteria

- Jadwal yang dibuat dari console muncul di tabel dan dijalankan server pada jamnya.
- "Jalankan" menghasilkan laporan yang bisa dibuka dari tombol Hasil.
- Bagian "Aturan otomatis" menyatakan belum tersedia, tanpa data contoh.

## Automation Log

- 2026-11-29 Backend yang dipakai: tugas rutin EPIC-023 (`agent_routines`, laporan `kind='routine'`). Tidak ada tabel baru. Kolom "Output" desain (WhatsApp/Telegram/Data Room/PC Lokal) diganti "Terakhir", karena satu-satunya keluaran yang jalan di server ini adalah laporan.
- 2026-11-29 **Ketidakcocokan yang ditemukan:** prompt tugas rutin menyuruh agent "cari di web", padahal tool web dimatikan di container (EPIC-026). Agent akan menulis laporan tentang ketidakmampuannya. Diperbaiki lewat opsi `web` yang default-nya tetap `on`, jadi perilaku deploy HG asli tidak berubah.
- 2026-11-29 Mengubah jadwal hanya untuk admin (aturan EPIC-023). Akun member yang membuka Schedule melihat tabel, tetapi aksi ubah berakhir dengan pesan "hanya admin".
- 2026-11-29 Uji browser: jadwal "UJI SISTEM" dibuat lewat modal, "Berikutnya" tampil "Besok 23.59" (Minggu → Senin untuk Senin–Jumat), dijalankan, selesai dalam 6–10 detik, hasil terbaca, dimatikan ("Berikutnya" menjadi —), dihapus. Laporan uji ikut dihapus. Tidak ada error di console browser.
- 2026-11-29 "Aturan otomatis" (jika-maka) tidak dibangun: semua pemicunya (pesan WA, perintah Telegram, file di PC) belum tersambung.

## Dependencies

- EPIC-023 (tugas rutin), EPIC-026 (Hermes tanpa tool web), EPIC-027 (console live).
