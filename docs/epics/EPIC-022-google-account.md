# EPIC-022: Akun Google kantor untuk semua agent

status: ready-for-qa
environment: dev
phase: 3
priority: P1
area: Fullstack
retries: 0
prd: ../product/PRD.md
stories: US-GGL-1 … US-GGL-3
tasks: T-128 … T-133

## Goal

Semua agent — termasuk Aurix di WhatsApp — bisa memakai **satu akun Google kantor**
(Gmail, Google Calendar, Google Drive). Akun dihubungkan dari web (Konfigurasi
Agent → Akun Google kantor), tanpa terminal. Membaca bebas; menulis (kirim email,
buat/ubah/batalkan acara, unggah atau buang file) selalu diusulkan dulu dan baru
dijalankan setelah peminta menjawab "ya" di chat yang sama.

Keputusan pemilik (2026-10-29): akun campuran (Workspace & Gmail biasa ada),
**satu akun bersama kantor**, **baca bebas, tulis dengan konfirmasi**.

## User Stories

- **US-GGL-1** — Sebagai admin, saya ingin menghubungkan akun Google kantor dari web supaya semua agent bisa memakainya.
- **US-GGL-2** — Sebagai anggota tim, saya ingin meminta agent (web atau WhatsApp) membaca email, jadwal, dan file Drive kantor.
- **US-GGL-3** — Sebagai anggota tim, saya ingin agent mengirim email atau mengubah kalender/Drive hanya setelah saya menyetujuinya.

## Tasks

- [x] **T-128** Skema v16 `google_account` (satu baris; client secret & refresh token disegel AES-256-GCM, kunci di `data/google.key` mode 600) dan `google_actions`.
- [x] **T-129** `lib/google.js`: unggah JSON OAuth client (harus *Web application* + redirect URI kita), alur OAuth dengan state + PKCE, refresh token, status kedaluwarsa (`invalid_grant`), putuskan (revoke + batalkan aksi menunggu).
- [x] **T-130** API v1 (API key, izin baru `google:read` / `google:write`): `gmail-search`, `gmail-read`, `calendar-list`, `drive-search`, `drive-read`; `actions` (usul) → `actions/:id/confirm|cancel`. Aksi: `email_send`, `email_draft`, `event_create`, `event_update`, `event_delete`, `file_upload` (≤10 MB, opsional konversi ke format Google), `file_trash` (ke Sampah). Peminta dari sesi Hermes, bukan dari model: WhatsApp = nomor terverifikasi (di grup: baru saja menulis), web = pemilik percakapan `hgchat-<id>`, diskusi = penulis pesan, tugas rutin = hanya baca. Konfirmasi hanya oleh orang yang sama di sesi yang sama, ≤30 menit, sekali; isi aksi dihapus setelah selesai.
- [x] **T-131** Web: kartu "Akun Google kantor" di Konfigurasi Agent (langkah Console, alamat redirect + Salin, unggah JSON, Hubungkan / Hubungkan ulang / Putuskan, peringatan izin kurang & kedaluwarsa, aktivitas tulis terakhir). Rute `/api/google`, `/api/google/client`, `/api/google/connect` (302 ke Google), `/api/google/callback`, `/api/google/disconnect`.
- [x] **T-132** Skill Hermes `hg-google` (`deploy/hermes/skills/hg-google`) + `scripts/install-google-skill.sh` (pemilik: cek key, simpan `~/.config/chat-center-google.key`, pasang ke profil default dan semua profil).
- [x] **T-133** Tes `test/google.test.js` (7, dengan server Google palsu).

## Panduan pemilik — sekali saja

1. Buka https://console.cloud.google.com dengan **akun Google kantor** yang akan dipakai. Buat project baru, mis. "HG Chat Agents".
2. **APIs & Services → Library**: aktifkan *Gmail API*, *Google Calendar API*, *Google Drive API*.
3. **OAuth consent screen**:
   - akun **Google Workspace** (domain kantor) → *Internal*. Selesai, koneksi awet.
   - akun **@gmail.com** → *External*, status *Testing*, tambahkan akun itu di *Test users*. Catatan: Google memutus koneksi aplikasi *Testing* tiap 7 hari; Chat Center menandainya "kedaluwarsa" dan admin cukup klik **Hubungkan ulang**.
4. **Credentials → Create credentials → OAuth client ID** → *Web application*. Di *Authorized redirect URIs* isi: `https://agents.herrygunawan.com/api/google/callback`. Simpan, lalu **Download JSON**.
5. Di agents.herrygunawan.com → **Konfigurasi Agent** → kartu *Akun Google kantor*: **Unggah file JSON client**, lalu **Hubungkan akun Google**, masuk dengan akun kantor, centang semua izin.
6. **Settings → Integrasi API → Buat API key** dengan izin Google (baca + tulis), lalu di server: `bash scripts/install-google-skill.sh` dan tempel key-nya.

## Acceptance Criteria

- Client secret dan refresh token tidak pernah tersimpan polos; kunci segel terpisah dari database.
- Hanya admin yang mengunggah client, menghubungkan, atau memutus; semua user login melihat status.
- Tanpa peminta yang dikenali → 403; tugas rutin tidak bisa menulis.
- Aksi tulis tidak berjalan tanpa `confirm` dari peminta yang sama di sesi yang sama dalam 30 menit; dobel confirm ditolak.
- Akses dicabut/kedaluwarsa → status "kedaluwarsa", agent mendapat pesan yang jelas, audit `google_expired`.

## Automation Log

- 2026-10-29 Epic dibuat (rencana disetujui pemilik: "lanjutkan yang integrasi google account"). Riset: skill bawaan Hermes `google-workspace` hanya satu token per profil dan dipasang lewat terminal → dibuat jalur sendiri lewat Chat Center supaya semua profil memakai satu akun dan konfirmasi ditegakkan server. Diverifikasi di kode Hermes: `api_server` mengisi `HERMES_SESSION_CHAT_ID` dengan `X-Hermes-Session-Id` (= `hgchat-<conversation>`), sehingga peminta web bisa dikenali.
- 2026-10-29 T-128…T-133 selesai. Gates PASS (211/211, security 0 warning). Diverifikasi langsung di Hermes: perintah terminal agent dari chat web melihat `HERMES_SESSION_PLATFORM=api_server`, `HERMES_SESSION_CHAT_ID=hgchat-<conversation>`. Screenshot instance uji: kartu belum disiapkan (langkah Console + alamat redirect), sudah unggah client (Hubungkan), HP; `/api/google/connect` → 302 ke accounts.google.com dengan client_id, PKCE, offline. Belum bisa diuji: login Google sungguhan (butuh OAuth client dari pemilik).
- 2026-10-29 Temuan saat uji: permintaan berpola `//?…` dari pengguna yang login membuat server crash (`new URL('//?…', base)` menganggapnya alamat protokol-relatif → TypeError di luar try). Diperbaiki: URL request kini `new URL('http://local' + req.url)` dengan 400 bila tidak valid; tes regresi di `test/ops.test.js`.
- 2026-10-29 Pemilik tidak mendapat file JSON (Google hanya menampilkan secret baru sekali) dan menempelkan client secret di chat agent — tidak dipakai oleh agent. Ditambahkan: isian manual Client ID + Client secret (kolom password) di kartu Akun Google untuk admin; validasi format; redirect URI tidak bisa dicek saat diisi manual (Google sendiri melaporkan mismatch). Saran ke pemilik: ganti secret yang sempat ditempel di chat.
- 2026-10-29 Akun Google kantor terhubung oleh pemilik (herry, 14.11 WIB): coreaurix@gmail.com, izin Gmail/Calendar/Drive lengkap; aplikasi External/Testing (coreaurix ditambahkan sebagai test user setelah "Access blocked"). Belum: API key `google:*` + `scripts/install-google-skill.sh` (skill belum terpasang di profil mana pun), uji agent sungguhan dari web dan WA.
- 2026-10-29 Skill terpasang oleh pemilik (`install-google-skill.sh`, key "Koneksi Google"): profil default + aurix, dave, dylan, jaden, joel, nana. Uji agent sungguhan (Dave, sesi tugas rutin = hanya baca, 24 dtk): calendar-list 200 (0 acara), gmail-search 200 (10 belum dibaca), drive-search 200 (0 file). Key "Google" (`cc_Msj0KdK…`) sempat ditempel di chat — perlu dicabut pemilik. Belum diuji: dari WhatsApp, dan alur tulis (usul → "ya" → confirm) dengan akun sungguhan.
- 2026-10-29 Laporan pemilik: Cahyo bertanya ke Aurix lewat WA, Aurix menawarkan app password/Himalaya/OAuth. Penyebab (state.db): permintaan pertama memakai hg-google dengan benar dan ditolak `requester_not_verified` (nomor Cahyo belum diverifikasi; baru Ilham), permintaan kedua Aurix mencari jalan lain. Perbaikan: SKILL.md 1.1.0 melarang skill/cara lain (google-workspace, himalaya, app password, OAuth, token) dan menyuruh mengulang perintah lalu menyampaikan alasan yang sama; pesan penolakan memuat langkah verifikasi; `install-google-skill.sh` dapat dijalankan ulang memakai key tersimpan untuk memperbarui skill.
