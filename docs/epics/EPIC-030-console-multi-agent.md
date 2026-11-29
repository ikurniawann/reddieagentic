# EPIC-030: Multi Agent di console, satu agent satu profil Hermes

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-179 – T-187)

## Goal

Halaman Multi Agent di `/console` menampilkan agent sungguhan. Admin bisa
menambah, mengubah, mengistirahatkan, dan menghapus agent; setiap agent adalah
profil Hermes sendiri dengan memori dan riwayat terpisah. Semua pengguna bisa
mengobrol dengan agent mana pun yang aktif.

## User Stories

- **US-CONSOLE-4** — Sebagai admin, saya ingin membuat agent dengan nama, peran,
  dan instruksi sendiri, lalu tim bisa langsung mengobrol dengannya.

## Tasks

- [x] **T-179** Migrasi v18: tabel `console_agents` dan kolom `conversations.persona_id`.
- [x] **T-180** `lib/console-agents.js`: validasi, CRUD, hitungan jawaban, SOUL per agent, `routeFor()` ke profil Hermes agent.
- [x] **T-181** Rute `GET/POST /api/console-agents`, `PATCH/DELETE /api/console-agents/:id` (ubah hanya admin); `POST /api/conversations` menerima `personaId`; `GET /api/conversations?persona=none|<id>`.
- [x] **T-182** Migrasi v19: kolom `console_agents.profile` (unik).
- [x] **T-183** `lib/hermes-profiles.js`: buat profil dari templat (`config.yaml` dan `.env` profil `reddie`), tulis SOUL, layani lewat `serve-profile` di `gateway.sock`; hapus lewat `unserve-profile` lalu pindah ke `profiles/.deleted/`.
- [x] **T-184** Agent yang istirahat atau terhapus menolak pesan baru dengan 409 sebelum apa pun disimpan.
- [x] **T-185** `trial/live-multi.js` dan daftar percakapan di chat console: kartu agent, tambah/atur/hapus, saklar istirahat, Chat; pindah agent dari daftar percakapan.
- [x] **T-186** `hermes-setup.sh` menerapkan aturan tool juga ke profil buatan aplikasi.
- [x] **T-187** `test/console-agents.test.js` (9 test, termasuk soket kontrol tiruan) dan 1 test di `test/trial.test.js`; uji browser lewat domain publik dengan Hermes sungguhan.

## Acceptance Criteria

- Agent baru langsung bisa diajak chat tanpa restart Hermes.
- Agent menjawab dengan nama dan peran yang ditulis admin.
- Memori agent terpisah: agent lain tidak tahu isi percakapannya.
- Akun member melihat daftar agent dan bisa chat, tapi tidak bisa mengubahnya.
- Agent yang istirahat tidak muncul di daftar percakapan dan tidak menerima pesan.

## Automation Log

- 2026-11-29 Versi pertama memakai persona di atas profil `reddie` (pesan sistem), karena saya menduga profil Hermes baru butuh restart gateway. **Owner memilih satu agent satu profil Hermes.** Pengecekan di image v0.23.5 menunjukkan dugaan itu salah: gateway multiplex melayani profil baru tanpa restart, dan menerima `serve-profile`/`unserve-profile` lewat `gateway.sock` (JSON per baris, protokol 1). Versi persona diganti sebelum di-commit; parameter `system` di `lib/gateway.js` dikembalikan.
- 2026-11-29 Uji langsung di server sebelum menulis kode: profil `probe1` disalin dari templat `reddie` → dilayani, menjawab sesuai SOUL; SOUL diubah → sesi baru memakai SOUL baru, sesi lama tetap yang lama; `unserve-profile` lalu pindah folder → `/p/probe1` 404, `/p/reddie` tetap 200. Container Hermes tidak di-restart.
- 2026-11-29 Profil baru menyalin `config.yaml` dan `.env` dari profil templat. Akibatnya model, kunci, dan **toolset terbatas** ikut sama; aplikasi tidak pernah menulis daftar tool sendiri. `hermes-setup.sh` menerapkan aturan tool ke semua profil, termasuk buatan aplikasi.
- 2026-11-29 Aplikasi memakai folder `./data/hermes` yang memang sudah terpasang lewat `./data` (`CHAT_HERMES_DATA=/app/data/hermes`). Artinya aplikasi bisa membaca `.env` Hermes, termasuk kunci DeepSeek; aplikasi sudah dipercaya memegang `HERMES_API_KEY`.
- 2026-11-29 Profil terhapus tidak dihapus permanen: dipindah ke `data/hermes/profiles/.deleted/<nama>-<waktu>`, memorinya ikut. Hermes mengabaikan folder berawalan titik.
- 2026-11-29 Berkas agent tetap masuk folder Data Room milik Reddie, karena percakapan agent console tercatat dengan `agent_id = reddie` dan `persona_id` = agent.
- 2026-11-29 Pilihan model per agent di desain tidak dibangun; kartu menulis "DeepSeek V4 Flash". Diagram orkestrasi diganti kartu "Cara kerja", karena delegasi antar-agent butuh tool delegasi yang sengaja dimatikan.
- 2026-11-29 Deploy: backup `chat-center-20261129-224812.db` (skema v18) ke `/mnt/hdd1/backup/agenticreddie/`; skema v19; hanya container aplikasi yang di-restart.
- 2026-11-29 Uji browser dengan akun admin: tambah "Kopita UJI" → profil `kopita-uji-77f2` jadi dalam 5,9 detik; chat → "Nama saya Kopita UJI, Barista Assistant"; Reddie ditanya kode yang hanya disebut ke Kopita → "Tidak" (memori terpisah); ubah instruksi → SOUL di disk berubah; hapus → folder pindah ke `.deleted`. Hermes tetap berjalan tanpa restart. Tidak ada error di console browser. Percakapan uji diarsipkan.
- 2026-11-29 Sisa uji di tempat sampah server: `.deleted/probe1-…` dan `.deleted/kopita-uji-77f2-…`.

## Dependencies

- EPIC-026 (Hermes container), EPIC-027 (chat console), EPIC-029 (Data Room).
