# EPIC-045: Schedule untuk akun trial dan peta agent & integrasi

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Calon pelanggan yang mencoba trial bisa memberi agent-nya jadwal kerja, dan halaman
Multi Agent menunjukkan dengan jelas dari mana pesan masuk, agent mana yang menjawab,
dan integrasi apa yang dipakai tiap agent.

## Keputusan

- Jadwal trial memakai modul baru `lib/agent-schedules.js`, bukan `lib/routines.js`
  (yang khusus agent HG tim dan menyimpan hasil ke laporan tim bersama).
- Hasil tiap jadwal masuk ke satu percakapan "Jadwal: <nama>" lewat `channelTurn`.
  Akibatnya Hermes trial, batas pesan harian trial, agent yang sedang istirahat, dan
  pemisahan data per akun berlaku otomatis. Setiap jalan dihitung satu pesan.
- Maksimal 3 jadwal per akun trial (`CHAT_TRIAL_MAX_SCHEDULES`). Jam mengikuti WIB.
  Jadwal yang dibuat setelah jamnya lewat baru jalan besok. Jalan yang terlewat lebih dari
  30 menit (misalnya server mati) dilewati.
- Peta di Multi Agent menggambar keadaan asli akun: Console ke semua agent, Telegram dan
  WhatsApp ke agent yang dipilih bot-nya, dan tiap agent ke Data Room, Internet, PC lokal,
  Google, Notion sesuai saklarnya. Garis abu-abu berarti saklar menyala tapi akun belum
  dihubungkan.
- Tidak digambar orchestrator: di Reddie tiap channel diarahkan ke satu agent, tidak ada
  agent yang membagi tugas ke agent lain. "Jalankan simulasi" hanya animasi contoh dan
  tidak mengirim pesan apa pun.

## Tasks

- [x] Migrasi v30 `agent_schedules`; `lib/agent-schedules.js`; rute `/api/schedules` (trial)
- [x] Halaman Schedule trial: tabel, kuota, contoh siap pakai, Hasil, Jalankan, Hapus
- [x] Home trial menghitung jadwal (checklist "Jadwal pertama dibuat")
- [x] Peta agent & integrasi dengan simulasi, desktop dan mobile
- [x] Tes: `test/agent-schedules.test.js` (jam palsu) dan tes API di `test/trial-accounts.test.js`

## Acceptance Criteria

- Akun trial bisa membuat, menyalakan, mematikan, menjalankan, dan menghapus jadwal untuk agent-nya sendiri.
- Hasil jadwal muncul di Chat dan di tombol Hasil. Akun lain dan tim tidak melihatnya.
- Peta menunjukkan channel dan integrasi sesuai pengaturan akun, dan simulasi berjalan tanpa mengirim pesan.

## Automation Log

- 2026-11-30 Tes: 314 lulus. QA PASS, security PASS. Tampilan dicek di Chromium (Multi Agent tim dan trial, simulasi, mobile 390 px, Schedule trial).
