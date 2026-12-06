# EPIC-061: Halaman per agent dan Beranda baru

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: agents
retries: 0
prd: ../product/PRD.md

## Goal

Setiap agent punya halaman sendiri yang dalam: ringkasan, profil, jadwal, pengetahuan, akses, dan
kinerja. Beranda menampilkan ringkasan agent utama akun.

## Keputusan

- 2026-12-06: owner mengirim empat mockup (Overview, Kinerja, Cara Kerja, Akses & Tools) dan
  meminta halaman per agent sedalam itu. Pekerjaan dibagi tiga fase; owner memilih "Ya, fase 1".
- 2026-12-07: owner mengirim mockup Overview yang lebih sederhana ("dibuat dashboard lebih simple
  nya"), lalu menetapkan "image terakhir itu menggantikan page beranda".
- **Angka hanya dari data yang tercatat.** Mockup memuat "Waktu Dihemat" dan "Tepat Waktu".
  Reddie tidak mencatat keduanya, jadi halaman Kinerja tidak menampilkannya dan menulis alasannya.
  Yang dihitung:
  - pesan dijawab dan giliran gagal, dari `messages` (role `assistant` dan `error`);
  - jadwal dijalankan, dari tabel baru `agent_runs`;
  - file buatan agent, dari folder Data Room agent;
  - permintaan kemampuan yang menunggu (EPIC-060).
- **Riwayat run.** `agent_schedules` hanya menyimpan run terakhir. Migrasi v37 menambah
  `agent_runs`; setiap run jadwal menulis satu baris. Riwayat tetap ada setelah jadwal dihapus.
  Run sebelum deploy tidak punya riwayat.
- **Siapa melihat apa.** Jumlah pesan dijawab dihitung dari semua orang yang chat dengan agent
  itu, tanpa isi pesan. Jadwal, run, dan permintaan kemampuan hanya milik orang yang melihat.
  File mengikuti aturan Data Room (file privat hanya untuk pemiliknya).
- **Atasan dan departemen** adalah teks bebas di `console_agents` (kolom baru di v37). Keduanya
  hanya tampil di halaman agent dan tidak masuk SOUL.
- **Beranda** memakai tampilan Overview yang sama untuk agent utama: agent utama tim, atau agent
  aktif pertama di akun trial. Akun trial tanpa agent tetap melihat halaman setup lama.
- **Kotak "Ingin mendelegasikan pekerjaan?"** membuka chat dengan teks terisi. Pesan tidak
  terkirim sampai orangnya menekan kirim.
- Jadwal per agent baru ada di workspace trial (EPIC-045). Di workspace tim, tab Jadwal dan
  "Pekerjaan hari ini" menulis hal itu apa adanya.
- **Belum dikerjakan (fase berikutnya):** Cara Kerja (editor SOP yang menjadi skill, template,
  versi SOUL), Pekerjaan ("Berikan tugas"), dan kewenangan "Perlu persetujuan" per aksi.

## Tasks

- [x] Migrasi v37: `agent_runs`, kolom `supervisor` dan `department`
- [x] `lib/agent-schedules.js`: setiap run ditulis ke `agent_runs`
- [x] `lib/agent-detail.js`: ringkasan, checklist, perlu perhatian, kinerja, log aktivitas
- [x] Rute `GET /api/console-agents/detail/:id?days=7|30`
- [x] UI `trial/live-agent.js`: halaman agent dengan menu samping dan enam tab
- [x] Beranda memakai Overview agent utama
- [x] Tes `test/agent-detail.test.js`

## Acceptance Criteria

- [x] Kartu agent di Multi Agent punya tombol Buka yang membuka halaman agent.
- [x] Kinerja 7 dan 30 hari dihitung per hari WIB dan tidak memuat angka perkiraan.
- [x] Tanpa percobaan, tingkat berhasil kosong, bukan 0% atau 100%.
- [x] Agent yang tidak dikenal menjawab 404; periode selain 7 atau 30 menjawab 400.
- [x] Tidak ada overflow di lebar 1440 px dan 390 px, dan tidak ada error JS.

## Automation Log

- 2026-12-07: dibangun. Gate: 378 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek
  lewat Chromium headless di 1440 px dan 390 px: Beranda, enam tab, ganti periode, kembali ke
  daftar, dan kotak delegasi membuka chat dengan teks terisi.
- 2026-12-07: di-deploy bersama EPIC-060 (schema v37, Hermes di-restart), PR 21 di-merge.
