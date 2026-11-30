# EPIC-043: Koneksi Google per akun (Gmail, Calendar, Drive, Docs, Sheets)

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Setiap anggota tim menghubungkan akun Google-nya sendiri. Agent yang saklar Google-nya
menyala bisa membaca Gmail, Calendar, Drive, Docs, dan Sheets milik orang yang sedang
chat, serta mengirim email, menyimpan draf, dan membuat acara setelah orang itu setuju.

## Keputusan

- Hanya akun tim dan pemakaian pribadi, tidak untuk akun trial publik (keputusan owner).
  Alasannya, izin Gmail dan Drive termasuk kategori "restricted" di Google, sehingga
  pemakaian publik butuh verifikasi dan audit keamanan.
- **Per akun, bukan satu akun kantor** (berbeda dengan `lib/google.js` milik HG). Token
  refresh disimpan terenkripsi di `user_connections` (kunci `data/google.key`).
- Agent memakai tool MCP `/mcp/google` (rahasia yang sama dengan `/mcp/local`; permintaan
  lewat tunnel ditolak). Setiap panggilan butuh kunci `gk_…` dari giliran pemilik akun,
  dan kunci itu mati saat giliran selesai. Kunci hanya diberikan kalau saklar Google agent
  menyala dan yang chat adalah pemilik akun, bukan pengguna lain lewat bot Telegram atau WhatsApp.
- **Membaca** langsung jalan. **Menulis** (`email_send`, `email_draft`, `event_create`)
  diusulkan lewat `google_propose`, lalu `google_confirm` hanya berlaku di giliran
  **berikutnya** dalam percakapan yang sama, paling lama 30 menit. Isi email atau halaman
  web yang dibaca agent tidak bisa mengonfirmasi atas nama pengguna.
- Izin yang diminta: `gmail.modify`, `calendar`, `drive.readonly`, dan `spreadsheets.readonly`.

## Menyalakan di production (butuh owner)

1. Buka console.cloud.google.com, lalu buat project (mis. "Reddie").
2. Di **APIs & Services → Library**, aktifkan Gmail API, Google Calendar API, Google Drive
   API, dan Google Sheets API.
3. Di **OAuth consent screen**:
   - pilih **Internal** kalau semua pengguna ada di Google Workspace yang sama;
   - kalau tidak, pilih **External**, status **Testing**, lalu tambahkan email tim sebagai
     test user. Pada mode Testing, izin kedaluwarsa setiap 7 hari dan pengguna harus
     menghubungkan ulang.
4. Di **Credentials → Create credentials → OAuth client ID → Web application**, isi
   Authorized redirect URI:
   - `https://agenticreddie.reddie.id/connections/google/callback`
   - `https://agenticreddie.reddie.id/auth/google/callback` (login Google, kalau ingin ikut dipakai)
5. Taruh `CHAT_GOOGLE_CLIENT_ID` dan `CHAT_GOOGLE_CLIENT_SECRET` di `.env` server, lalu
   jalankan `project-up`. Hermes perlu restart sekali supaya MCP `reddie_google` termuat.

## Tasks

- [x] **T-256** Migrasi v27: `user_connections` dan `connection_actions`.
- [x] **T-257** `lib/google-connect.js`: OAuth per akun, kunci per giliran, 10 tool MCP, usul dan konfirmasi.
- [x] **T-258** Route `/api/connections/google`, `/api/connections/google/start`, `/connections/google/callback`, `/mcp/google`; blok MCP Hermes `reddie_google`.
- [x] **T-259** Tab Koneksi: tombol "Hubungkan akun Google saya" atau status akun, dan Putuskan.
- [x] **T-260** `test/google-connect.test.js` (4 test, server Google palsu).
- [ ] **T-261** OAuth Client dari owner, restart Hermes, lalu QA dengan akun Google sungguhan.

## Automation Log

- 2026-11-30 Ditemukan saat test: log audit menolak nama event yang tidak terdaftar, sehingga `google_action` akan menggagalkan setiap aksi yang sudah dikonfirmasi. Sekarang memakai event yang sudah terdaftar (`google_action_done` dan `google_action_failed`), dan pencatatan audit tidak lagi bisa menggagalkan aksinya.
- 2026-11-30 Test: 303 lulus. QA PASS, security PASS.
- 2026-11-30 Owner memilih aplikasi Google mode External Testing dulu. Akibatnya Google hanya mengizinkan test user yang didaftarkan manual (maksimal 100), dan izin putus tiap 7 hari (sudah ditangani: status kedaluwarsa dan tombol Hubungkan ulang).
- 2026-11-30 Google tidak punya API untuk menambah test user, dan email yang belum terdaftar ditolak di halaman Google sendiri tanpa kembali ke Reddie. Karena itu ditambahkan "Minta akses": anggota menulis email Google-nya, admin melihat daftar di tab Koneksi, menyalinnya ke Google Cloud Console → Audience → Test users, lalu menandai sudah ditambahkan. Permintaan bisa dikirim sebelum OAuth client dipasang. Tabel `google_access_requests` (v29). Rute: `POST /api/connections/google/request`, `GET /api/connections/google/requests` (admin), `POST|DELETE /api/connections/google/requests/:userId` (admin).
- 2026-11-30 Tes: 310 lulus. QA PASS, security PASS.
- 2026-11-30 Ditambahkan `scripts/set-google-client.sh`: menanyakan Client ID dan secret (secret tidak tampil) atau membaca file JSON dari Google, menulis dua baris ke `.env` tanpa mengubah baris lain dan izin filenya, lalu deploy ulang. Hermes tidak perlu di-restart karena server MCP `reddie_google` sudah termuat.
