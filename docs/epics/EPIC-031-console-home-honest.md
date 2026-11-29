# EPIC-031: Beranda sungguhan dan tanpa data karangan di console

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-188 – T-194)

## Goal

Pengguna sungguhan di `/console` tidak lagi melihat angka atau aktivitas
karangan dari desain. Beranda menampilkan data nyata, jawaban agent tampil rapi
(Markdown), dan halaman yang belum tersambung mengatakannya terus terang.

## Tasks

- [x] **T-188** `lib/console-summary.js` + `GET /api/console/summary`: jawaban dan pertanyaan hari ini (WIB, seluruh tim, hitungan saja), percakapan aktif milik pengguna, jadwal, file yang boleh dilihat, agent tambahan, aktivitas terbaru (chat milik sendiri, jadwal tim, file yang boleh dilihat).
- [x] **T-189** Beranda (`trial/live-home.js`): status agent dari `/healthz`, 4 angka, aktivitas, status setup 6 langkah, perintah cepat.
- [x] **T-190** Perender Markdown aman (`liveMd` di `trial/live-chat.js`) untuk jawaban agent dan hasil jadwal: judul, tebal, miring, kode, blok kode, daftar, tabel, tautan http(s) saja.
- [x] **T-191** WhatsApp, WA Summary, Telegram, Telegram Summary, dan Local Connection menampilkan "Belum tersedia di akun ini" tanpa data contoh.
- [x] **T-192** Digital Virtual Office diberi label "Tampilan contoh".
- [x] **T-193** Lonceng menampilkan aktivitas nyata; menu pengguna berisi "Buka aplikasi tim" dan "Keluar"; status agent di sidebar "Online · Server".
- [x] **T-194** `test/console-home.test.js` (4 test, termasuk upaya XSS lewat Markdown dan batas privasi ringkasan); uji browser.

## Acceptance Criteria

- Tidak ada angka, nama, atau aktivitas dari data contoh desain di Beranda, lonceng, dan halaman WA/Telegram/Local.
- Ringkasan tidak memperlihatkan judul percakapan orang lain atau file privat orang lain.
- Markdown dari agent tidak bisa menyisipkan HTML atau tautan selain http(s).

## Automation Log

- 2026-11-29 Angka "hari ini" memakai seluruh tim karena hanya hitungan; judul percakapan hanya milik pengguna sendiri. Ditolak: menampilkan aktivitas chat seluruh tim, karena judul percakapan adalah isi pesan pertama dan bisa privat.
- 2026-11-29 Markdown diubah menjadi HTML setelah seluruh teks di-escape; hanya pola yang dikenali yang menjadi tag. Tautan hanya `http(s)`, dibuka di tab baru dengan `noopener noreferrer`. Test memeriksa `<img onerror>`, `<script>`, `javascript:`, dan kutip yang mencoba keluar dari `href`.
- 2026-11-29 Console sebelumnya tidak punya tombol keluar sama sekali; kini ada di menu pengguna.
- 2026-11-29 Uji browser dengan akun admin: tidak ada data karangan di Beranda; angka dan setup mengikuti data (termasuk agent "Primmie" yang dibuat `ilham` sendiri, profil `primmie-1908`, toolset `file, memory, session_search, skills, todo`, sama dengan templat); lima halaman belum tersambung menampilkan "Belum tersedia"; Office berlabel; jawaban agent tampil dengan tebal, daftar, dan tabel; lebar 390 px tanpa scroll horizontal; 0 error di console browser.
- 2026-11-29 File sisa uji EPIC-030 (`caption-kopi-susu.txt`, milik admin) dihapus lewat API.

## Dependencies

- EPIC-027 sampai EPIC-030.
