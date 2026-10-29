# EPIC-021: File Agent seperti Google Drive + file buatan agent tersimpan per orang

status: ready-for-qa
environment: dev
phase: 3
priority: P1
area: Fullstack
retries: 0
prd: ../product/PRD.md
stories: US-FIL-1 … US-FIL-3
tasks: T-117 … T-121

## Goal

Halaman **File Agent** (`/#files`) dirapikan dan dibuat seperti Google Drive. Setiap
file yang dihasilkan agent saat chat di web (halaman chat maupun panel chat Virtual
Office) tersimpan di folder agent yang diminta, di dalam folder milik orang yang
meminta.

Keputusan pemilik (2026-10-29):
- **Akses:** semua tim bisa melihat, dengan subfolder per user. File privat hanya
  terlihat oleh pemiliknya.
- **Fitur:** unggah dan hapus. Menghapus hanya bisa dilakukan pemilik file atau admin.

## User Stories

- **US-FIL-1** — Sebagai anggota tim, saya ingin menjelajah file tiap agent seperti di Google Drive (folder, cari, petak/daftar, pratinjau).
- **US-FIL-2** — Sebagai anggota tim, saya ingin file yang dibuat agent untuk saya langsung tersimpan di folder saya dan bisa diunduh dari chat.
- **US-FIL-3** — Sebagai pemilik file, saya ingin mengunggah, menjadikan privat, atau menghapus file saya.

## Tasks

- [x] **T-117** Penyimpanan `<media>/<agent>/<user>/<nama>---<uuid>.<ext>`. Upload masuk ke folder orangnya. File lama (langsung di folder agent) tetap terbaca dan pemiliknya dicari dari pesan chat. Symlink tidak pernah didaftar atau dilayani. Skema v14 `agent_files` (pemilik, sumber upload/agent, percakapan, privat).
- [x] **T-118** API: `GET /api/agents/:id/files` (pemilik, sumber, privat, mine, canDelete); `GET …/:name` (privat hanya pemilik); `DELETE …/:name` (pemilik/admin, audit `file_deleted`); `PATCH …/:name {private}` (hanya pemilik).
- [x] **T-119** File buatan agent:
  - Setiap pesan ke agent membawa baris `[Folder file: …]`.
  - Setelah agent menjawab, file baru di folder itu diberi nama aman dan dilampirkan ke balasan.
  - Path lain yang disebut di balasan (dari /tmp, home profil agent, atau Hermes home) disalin masuk, dengan syarat ditulis saat giliran itu, jenisnya dokumen (bukan config), dan tidak berada di folder memories/sessions/logs/auth/dll.
  - Gambar base64 dari Hermes diubah jadi file.
  - Path server di teks diganti nama file.
- [x] **T-120** Halaman Drive:
  - "Baru" (unggah, juga seret-lepas), Terbaru, File saya, dan folder per agent dengan jumlah file.
  - Kotak telusur, filter Jenis/Sumber, tampilan petak/daftar (diingat), urut.
  - Folder per orang, ikon dan thumbnail sesuai jenis, label AI dan gembok.
  - Menu ⋮ (atau klik kanan): Pratinjau, Unduh, Jadikan privat/Bagikan, Hapus.
  - Ponsel: chip di atas, 2 kolom, tombol + mengambang.
  - Balasan agent di chat dan Virtual Office menampilkan lampirannya.
- [x] **T-121** Tes `test/files-drive.test.js` (6) + penyesuaian `agent-files`, `conversations`, `ui`.

## Acceptance Criteria

- Upload dan file buatan agent berada di `<agent>/<username>/`. Tim melihat semua folder; file privat tidak terlihat dan tidak bisa dibuka atau dihapus orang lain (termasuk admin).
- Hapus: pemilik atau admin saja (lainnya 403); file hilang dari disk dan tercatat di audit_log.
- Agent yang menyimpan file di folder yang diberitahu → file muncul di balasan chat dan di Drive dengan label AI.
- File lama, config/JSON, atau file di folder sensitif Hermes yang disebut di balasan tidak pernah tersalin.

## Automation Log

- 2026-10-29 Ditemukan pekerjaan 28 Okt (EPIC-004/019/020, skema v13) yang berjalan live tapi belum di-commit. Atas izin pemilik di-commit apa adanya (6b86d57) sebelum epic ini dikerjakan di atasnya.
- 2026-10-29 T-117…T-121 selesai di worktree `files-drive`. Dicek dengan tangkapan layar (Chromium headless, instance uji DB kosong, 2 user, Hermes tiruan yang membuat .xlsx): petak, daftar, menu, mobile, chat dengan lampiran dari agent. Gates PASS.

## Dependencies

- EPIC-004 (folder per agent), EPIC-011 (pratinjau file), EPIC-018 (panel chat Virtual Office).
- 2026-10-29 Laporan pemilik: minta Jaden membuat PDF infografik, "setelah 4 menit disconnected". Penyebab: batas tunggu giliran chat 4 menit (`lib/gateway.js`), sedangkan PDF jadi setelah ±6 menit (Hermes tetap bekerja; file tertangkap ke folder jaden/herry lewat "Coba lagi"). Batas dinaikkan ke 15 menit (sama dengan tugas rutin); pesan timeout kini menyarankan Coba lagi karena agent mungkin masih menyelesaikan. Browser tidak terpengaruh (sudah polling, Cloudflare memotong di ±100 dtk).
