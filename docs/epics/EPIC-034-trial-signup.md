# EPIC-034: Daftar dari reddie.id langsung ke console sungguhan (akun trial)

status: ready-for-qa
environment: dev
phase: 4
priority: P0
area: trial
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-206 – T-214)

## Goal

Calon pelanggan mendaftar di reddie.id (Nama, No HP, Email; atau Google) dan
langsung masuk ke `/console` sungguhan dengan status trial: Setup Wizard membuat
password dan agent pertamanya, lalu ia bisa chat, mengelola agent, dan memakai
Data Room, terpisah dari tim dan dari akun trial lain.

## Tasks

- [x] **T-206** Migrasi v21: `trial_accounts`; kolom `workspace` dan `owner_id` di `console_agents` dan `dataroom_folders`.
- [x] **T-207** `lib/trial-accounts.js`: daftar dari formulir, masuk dengan Google, login dengan email, password pertama, status, batas 7 hari dan 50 pesan per hari (WIB), maks. 3 agent.
- [x] **T-208** Ruang kerja trial: instance API kedua dengan daftar rute yang diizinkan, agent dan folder per pemilik, ringkasan Beranda milik sendiri; akun trial tidak bisa membuka aplikasi tim (`/` → `/console`, API tim → 404).
- [x] **T-209** Container `hermes-trial` (data `data/hermes-trial`, file `data/media-trial`); agent trial punya tool file seperti agent tim, tapi hanya melihat file trial.
- [x] **T-210** `POST /signup` (cek Origin, batas 10 per jam per alamat); email yang sudah terdaftar diarahkan ke login, tidak pernah langsung masuk.
- [x] **T-211** `lib/google-sso.js` + `/auth/google/start|callback|enabled`: siap, aktif setelah `CHAT_GOOGLE_SSO_CLIENT_ID` dan `CHAT_GOOGLE_SSO_CLIENT_SECRET` diisi.
- [x] **T-212** Setup Wizard sungguhan (`trial/live-wizard.js`): password, identitas agent, AI brain, channel, selesai; terbuka sendiri untuk akun trial yang belum punya password atau agent.
- [x] **T-213** Landing reddie.id: formulir mengirim ke `/signup`; tombol "Daftar dengan Google" muncul bila aktif. Halaman login menerima email.
- [x] **T-214** `test/trial-accounts.test.js` (7 test), `test/gateway-retry.test.js`; uji browser dari reddie.id.

## Automation Log

- 2026-11-29 Keputusan owner: akun trial "persis dengan versi non-trial", batas menyusul; Google siap tapi aktif nanti; password dibuat di wizard; 7 hari, 50 pesan/hari.
- 2026-11-29 **Hermes kedua, bukan tool file mati.** Hermes hanya membatasi folder tulis (`HERMES_WRITE_SAFE_ROOT`, per container), tidak ada batas baca per profil. Satu container untuk tim dan trial berarti agent milik orang asing bisa disuruh membaca file tim. Container `hermes-trial` hanya memasang `data/media-trial`. Batas yang tersisa: sesama akun trial berbagi container itu, jadi agent satu akun trial secara teknis bisa membaca file akun trial lain bila tahu path-nya (nama file berisi UUID).
- 2026-11-29 Akun trial tidak memakai profil `reddie` bersama (memori bersama); percakapan wajib dengan agent miliknya sendiri.
- 2026-11-29 Bug ditemukan test: `auth.setPassword` mengakhiri semua sesi, sehingga pengguna terlempar ke login setelah wizard. Rute password pertama dipindah ke `server.js` dan menerbitkan sesi baru.
- 2026-11-29 Bug ditemukan uji browser: pesan pertama ke agent yang baru dibuat dijawab Hermes `409 profile_mismatch` (profil baru butuh puluhan detik). `lib/gateway.js` mengulang otomatis tiap 3 detik sampai 75 detik untuk jawaban itu saja; penolakan terjadi sebelum model dipanggil. Setelah perbaikan: pesan pertama ke agent baru dijawab dalam 3 detik.
- 2026-11-29 Uji browser dari reddie.id: formulir → `/console#home` dengan "Trial · 7 hari lagi" → wizard → agent "Nova UJI" → chat; Multi Agent dan Data Room hanya berisi agent sendiri; Schedule "Segera untuk akun trial"; `/` → `/console`; `/api/agents`, `/api/rooms`, `/api/settings/users` → 404; logout lalu login dengan email → console tanpa wizard. Agent uji dihapus, akun uji `t-f197848d` dinonaktifkan; lead uji "Tes Trial Claude" tetap ada di reddie-api.
- 2026-11-29 Belum: Schedule untuk akun trial; penghapusan otomatis akun trial yang kedaluwarsa; daftar akun trial di aplikasi tim (Discussion masih menampilkan akun trial sebagai anggota).

## Dependencies

- EPIC-025 (landing), EPIC-026 (Hermes container), EPIC-030 (agent console), EPIC-032 (folder).
