# EPIC-035: Verifikasi email pendaftar reddie.id

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: trial
retries: 0
prd: ../product/PRD.md

## Goal

Setelah mengisi formulir di reddie.id, pendaftar diminta membuka email dan
mengeklik "Verifikasi email". Tautan itu membuka halaman "Buat password";
setelah password tersimpan, pendaftar diarahkan ke halaman login untuk masuk.

## Tasks

- [x] **T-215** `lib/mailer.js`: kirim lewat Resend HTTP API; template email verifikasi (HTML + teks).
- [x] **T-216** Migrasi v22: `verified_at`, `verify_hash` (sha256 token), `verify_expires`, `verify_sent_at` di `trial_accounts`; akun lama dianggap terverifikasi.
- [x] **T-217** `trial-accounts`: token 24 jam sekali pakai, kirim ulang paling cepat 1 menit, `checkToken`, `completeVerification` (verifikasi + password + mulai 7 hari), Google menandai terverifikasi.
- [x] **T-218** Rute `GET /verify` (halaman `public/verify.html`) dan `POST /verify`; `/signup` mengirim email lalu kembali ke `reddie.id/?daftar=cek-email`.
- [x] **T-219** Landing: kartu "Check your email"; login: pesan `?verifikasi=ok|gagal`.
- [x] **T-220** `test/email-verify.test.js` (6 test, server Resend palsu).

## Automation Log

- 2026-11-30 Keputusan owner: Resend; bangun sekarang, kirim nanti (tanpa kunci Resend, daftar tetap langsung masuk console).
- 2026-11-30 Keputusan owner: tautan verifikasi membuka halaman buat password, lalu halaman login; tidak langsung masuk console.
- 2026-11-30 Token tidak disimpan mentah (hanya sha256). Halaman `/verify` menghapus token dari address bar (`history.replaceState`) dan memakai `Referrer-Policy: no-referrer`, supaya token tidak bocor ke Google Fonts atau riwayat. Token dipakai habis sebelum password disimpan, jadi kiriman kedua dari tautan yang sama ditolak (410).
- 2026-11-30 Email gagal terkirim tidak menggagalkan pendaftaran: pengunjung tetap melihat "Check your email" dan bisa daftar ulang untuk tautan baru; kegagalan tercatat di audit.
- 2026-11-30 Ditemukan saat uji: halaman `/verify` menulis minimal 8 karakter, padahal `auth.MIN_PASSWORD` = 10. Diperbaiki ke 10.
- 2026-11-30 Permintaan owner: Setup Wizard sungguhan memakai tampilan wizard dari desain (`#wz`: rail gelap berisi langkah, pratinjau maskot, progress bar), bukan modal sederhana. `trial/live-wizard.js` kini merender ke `#wz`. Langkah "Install di PC" dari desain tidak dipakai karena agent berjalan di Hermes server. Agent dibuat di langkah terakhir ("Aktifkan Agent"), seperti di desain. Uji browser: daftar → password → Nova → aktif → chat, tanpa error JS; tampilan mobile ikut CSS desain. Akun uji `t-cc9e49f7` dinonaktifkan, agent uji dihapus.
- 2026-11-30 Bug dari owner (Chrome Android): tombol wizard tidak terlihat. Penyebab: `--vh` desain memakai `100vh`, yang di browser ponsel dihitung seolah address bar tersembunyi, sehingga baris tombol berada di bawah layar. Perbaikan di `scripts/build-trial-page.js`: `--vh` memakai `100dvh` bila didukung, dan footer wizard memberi ruang `safe-area-inset-bottom`. Uji headless tidak bisa meniru address bar; diperiksa bahwa tombol berada di dalam `innerHeight`. Akun uji `t-4f6efb56` dinonaktifkan.
- 2026-11-30 Keputusan owner: wizard tidak bisa ditutup atau dilewati sebelum login. Setelah langkah password, `/api/trial/password` mengakhiri sesi pendaftaran (cookie dihapus, tidak ada sesi baru) dan wizard membuka `/login?sandi=dibuat&email=…`. Setelah login, wizard terbuka lagi di langkah Identitas Agent. Uji browser: klik di luar dialog tidak menutupnya; tombol Tutup tidak ada di langkah password; sesi lama → 401; login → wizard di langkah agent; tanpa error JS. Akun uji dinonaktifkan.
- 2026-11-30 Keputusan owner: membuat password masuk ke kelompok halaman login, bukan bagian wizard. `/signup` tidak lagi membuat sesi. Selama email mati, pengunjung langsung dibawa ke `/verify?token=…` (halaman "Buat password" yang sama dengan tautan email), lalu ke `/login?sandi=dibuat`. Setelah login, wizard mulai dari Identitas Agent (4 langkah). Langkah password di wizard hanya tersisa untuk akun lama tanpa password atau akun Google. Akun form yang belum pernah membuat password mendapat tautan baru bila mendaftar ulang (tautan lama hangus); akun yang sudah punya password diarahkan ke login. Uji browser (Pixel 7): daftar → Buat password → login → wizard Identitas Agent, tanpa error JS. Akun uji dinonaktifkan.

- 2026-11-30: Akun tim bisa login sebagai `<username>@reddie.id` (`CHAT_TEAM_EMAIL_DOMAIN=reddie.id` di compose). Email seperti itu selalu berarti akun tim: form reddie.id menolaknya (diarahkan ke login) dan Google sign-in menolaknya, jadi tidak ada akun trial yang bisa mengambil alih alamat tim. Akun presentasi `demo` (Reddie Demo, member, bukan trial) dibuat. Login `demo@reddie.id` di production: 200. Akun `admin` lama tidak diubah atas pilihan pengguna. Test: 266 lulus.
- 2026-11-30: Akun tim yang login masih mendarat di `/`, halaman chat HG lama. Kalau console aktif, `/` sekarang mengarah (303) ke `/console` untuk semua akun; halaman lama tetap bisa dibuka di `/hg-chat-ai-agent.html`. Dicek di production dengan `demo@reddie.id` di emulasi Pixel 7: mendarat di `/console#home`, tidak ada error JS. Test: 267 lulus.
- 2026-11-30: Pemilik minta halaman chat HG lama diganti. Kalau console aktif, `/`, `/index.html` dan `/hg-chat-ai-agent.html` semuanya mengarah ke `/console`. File `public/index.html` tidak dihapus, tetapi hanya dipakai kalau console mati. Test: 267 lulus.
- 2026-11-30: Nama "HG Chat" di pesan WhatsApp (kode verifikasi, notifikasi, laporan, tugas rutin) dan tanda pengirim ke agent diganti "Reddie". Test: 267 lulus.
