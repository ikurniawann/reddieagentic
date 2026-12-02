# EPIC-048: Digital Virtual Office dengan agent asli

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Halaman Digital Virtual Office (`/console#office`) menampilkan agent akun itu sendiri
dan pekerjaan yang sungguh mereka lakukan, bukan data contoh.

## Keputusan

- Owner meminta kantor 3D diaktifkan sesuai agent yang ada (2026-12-02).
- `GET /api/office` (modul `lib/office.js`) mengembalikan:
  - `agents`: agent utama tim (`main`) dan agent console; agent nonaktif tampil istirahat.
  - `busy`/`task`: agent sedang menjawab (dari `inflight`). Judul hanya untuk percakapan
    milik penonton; percakapan anggota lain tampil "Melayani anggota tim" tanpa judul.
  - `today`: jumlah jawaban hari ini (tim: seluruh tim tanpa akun trial; trial: miliknya).
  - `feed`: jawaban dan jadwal milik penonton saja.
- Akun trial hanya melihat agent dan percakapannya sendiri (`/api/office` masuk TRIAL_ALLOW).
- Halaman memuat ulang data setiap 5 detik. Agent yang mulai menjawab berjalan ke mejanya
  dengan tugas aslinya; feed hanya berisi kejadian nyata.
- Tombol "Mulai rapat agent" dan baris rapat acak disembunyikan di mode live karena tidak
  nyata. Jalan ke pantry tetap ada sebagai animasi untuk agent yang menganggur, tapi tidak
  masuk feed.
- Demo `/trial` tetap memakai data contoh (objek `OFFICE` di dashboard).

## Acceptance Criteria

- [x] HUD dan meja kantor berisi agent akun itu, dengan warnanya.
- [x] Agent yang sedang menjawab menampilkan tugas aslinya.
- [x] Judul percakapan anggota lain tidak pernah dikirim ke penonton.
- [x] Akun trial tidak melihat giliran akun trial lain.
- [x] Banner "Tampilan contoh" hilang.

## Automation Log

- 2026-12-02: dibuat. `test/office-live.test.js` (tim, trial, API). Halaman dicek di server uji:
  HUD Reddie/Fintie/Primmie, feed dari pesan asli, tanpa error halaman.
