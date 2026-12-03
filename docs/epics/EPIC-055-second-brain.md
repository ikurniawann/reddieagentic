# EPIC-055: Second Brain — peta skill dan catatan tiap agent

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Menu **Second Brain** menampilkan peta pengetahuan 3D dari agent akun itu: kepribadian (SOUL.md),
skill (SKILL.md), dan catatan .md di Data Room yang saling terhubung. Tampilannya mengikuti
`graph-view.html` dari owner.

## Keputusan

- Owner memberi desain `graph-view.html` dan menyetujui rencananya (2026-12-03).
- Data diambil otomatis di server (`lib/second-brain.js`), jadi pengguna tidak perlu mengunggah folder.
  - Agent tersambung ke SOUL.md, skill-nya, dan file .md di folder Data Room-nya.
  - Skill tersambung ke kategorinya dan ke `related_skills` di header SKILL.md.
  - Skill yang sama di beberapa agent menjadi satu node bersama.
  - Catatan .md tersambung ke apa pun yang disebut lewat `[[...]]` atau `[teks](file.md)`. Nama
    dicocokkan tanpa memedulikan huruf besar-kecil, spasi, `-`, atau `_`.
  - Nama yang belum ada tampil sebagai node abu-abu. Kalau nama itu adalah skill nonaktif,
    pembaca menjelaskan bahwa skill tersebut belum aktif.
- Bawaannya hanya skill yang aktif (sesuai "Skill & Koneksi"). Toggle **Semua skill bawaan**
  menampilkan sekitar 240 skill Hermes.
- Isi note dimuat per klik lewat `GET /api/brain/note?id=`, maksimal 200 KB.
- Akses mengikuti aturan yang sudah ada:
  - Akun trial hanya melihat agentnya sendiri.
  - File Data Room memakai aturan lihat `agentFiles.list`/`find`.
  - Id note divalidasi supaya tidak bisa keluar dari folder (path traversal).
- Mesin graph dari `graph-view.html` dipindahkan ke `trial/live-brain.js` dalam satu closure,
  supaya nama globalnya tidak bentrok dengan console. Perbedaannya dari file asli:
  - Warna node per jenis: agent memakai avatarnya, SOUL kuning, skill merah, kategori putih,
    file biru.
  - Ada filter per agent.
  - Interaksi memakai pointer, jadi bisa dipakai dengan sentuhan.
  - Animasi berhenti saat halaman ditinggalkan.
- Keamanan Markdown: hanya `http(s)` dan `mailto` yang menjadi tautan, dan gambar dari isi file
  tidak dimuat. Di file asli, `javascript:` dan `<img src>` dari isi file ikut dijalankan.
- Belum termasuk: mengedit note dari graph, dan memori percakapan agent (tersimpan di database
  Hermes, bukan file .md).

## Acceptance Criteria

- [x] Menu Second Brain menampilkan graph agent, SOUL, skill aktif, kategori, dan file .md.
- [x] Klik node membuka isinya di panel pembaca, dengan tautan dan tag yang bisa diklik.
- [x] Filter agent, cari, mode 3D/2D, semua skill, tag, dan label berfungsi.
- [x] Akun lain dan file yang tidak boleh dilihat tidak muncul; tautan berbahaya tidak dijalankan.
- [x] Tampilan benar di desktop dan HP.

## Automation Log

- 2026-12-03: dibuat.
  - Tes: `test/second-brain.test.js` (4) dan `test/brain-page.test.js` (2).
  - Playwright memakai 243 SKILL.md asli dan 2 catatan tiruan:
    - Bawaan: 26 note, 46 link.
    - Semua skill: 62 note.
    - Tautan `javascript:` tidak menjadi link.
    - Tidak ada error halaman, di desktop maupun HP.
  - Gates: 355 tes lulus, QA PASS, SECURITY PASS.
