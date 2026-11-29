# EPIC-027: Console desain baru dengan Chat Agent sungguhan

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-163 – T-167)

## Goal

Akun yang login membuka `/console`, yaitu desain Reddie AI Agent Console, dan
percakapan "Reddie Console" di halaman Chat Agent dijawab agent sungguhan.
Halaman `/trial` publik tetap simulasi.

## User Stories

- **US-CONSOLE-1** — Sebagai pengguna yang login, saya ingin mengobrol dengan
  Reddie dari console desain baru, dan percakapannya tetap ada saat saya kembali.

## Tasks

### Server

- [x] **T-163** Rute `GET /console` di bawah gerbang login; `trial.page(name, { liveAgentId })` menandai halaman sebagai live.
- [x] **T-164** Profil Hermes `reddie` (persona Executive Assistant) di `hermes-setup.sh`; `reddie` ditambahkan ke `CHAT_AGENTS`.

### Halaman

- [x] **T-165** `trial/live-chat.js`: muat percakapan terakhir, kirim, tunggu giliran yang masih berjalan, coba lagi setelah gagal, Reset mengarsipkan lalu memulai percakapan baru.
- [x] **T-166** Di mode live: contoh chat WA/Telegram disembunyikan, batas 5 pesan dan Setup Wizard otomatis dimatikan, chip perintah cepat diganti yang bisa dikerjakan agent.

### Verifikasi

- [x] **T-167** 4 test baru di `test/trial.test.js`; uji browser lewat domain publik.

## Acceptance Criteria

**Epic-level**

- `/console` tanpa login dialihkan ke `/login`; cookie trial tidak membukanya.
- Pesan di Reddie Console dijawab agent dan tetap ada setelah reload.
- `/trial` tidak memanggil API apa pun, juga saat dibuka akun yang login.

## Automation Log

- 2026-11-29 Satu halaman, dua mode. `trial/console.html` yang sama melayani `/trial` dan `/console`; bedanya hanya `window.__TRIAL.live` yang ditulis server setelah memeriksa login. Alternatif yang ditolak: dua salinan halaman, karena desain akan berubah dan dua salinan pasti berbeda.
- 2026-11-29 Chat memakai API percakapan yang sudah ada (`/api/conversations`), jadi kepemilikan percakapan, riwayat, arsip, dan coba-lagi tidak ditulis ulang. Reset mengarsipkan, tidak menghapus.
- 2026-11-29 `POST …/messages` baru menjawab setelah giliran agent selesai. Bila koneksi putus lebih dulu (batas waktu Cloudflare 100 detik), halaman tidak menampilkan error selama server masih melaporkan `pending`; ia menunggu dengan polling 2,5 detik.
- 2026-11-29 Uji browser lewat `https://agenticreddie.reddie.id/console`: Reddie menjawab dalam 6,5 lalu 2,4 detik; setelah reload pesan tetap ada; lebar 390 px tanpa scroll horizontal.
- 2026-11-29 Terbuka: satu respons 404 muncul di console browser selama uji dan tidak terulang saat halaman dimuat ulang sendiri; sumbernya belum ditemukan.
- 2026-11-29 Terbuka: jawaban agent tampil sebagai teks polos, jadi Markdown (tebal, daftar, tabel) terlihat mentah.
- 2026-11-29 Terbuka: agent kadang menutup jawaban dengan kalimat tentang "belum ada file yang saya buat". Itu berasal dari instruksi file yang ditambahkan aplikasi ke setiap giliran (EPIC-021), sementara tool file dimatikan di container (EPIC-026).
- 2026-11-29 Terbuka: Beranda, Multi Agent, Schedule, Data Room, Office, dan halaman Setup di `/console` masih data contoh.

## Dependencies

- EPIC-025 (halaman trial) dan EPIC-026 (Hermes di container).
