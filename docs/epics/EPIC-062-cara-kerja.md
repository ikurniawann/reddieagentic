# EPIC-062: Cara Kerja agent (SOP, peraturan kerja, Operating Instruction)

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: agents
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik menulis prosedur dan peraturan kerja untuk satu agent di Console, dan agent benar-benar
memakainya.

## Keputusan

- 2026-12-07: fase 2 dari EPIC-061. Owner memilih "Ya, fase 2".
- **SOP adalah skill Hermes.** SOP yang ditulis di Console disimpan di
  `profiles/<p>/skills/reddie-sop/<nama>/`: `SKILL.md` dibaca Hermes, `sop.json` dibaca Console.
  `sop.json` adalah sumbernya; `SKILL.md` selalu ditulis ulang dari situ.
- Nama skill (`sop-<judul>`) tidak berubah saat judul diganti, supaya saklar aktif/draft tetap
  berlaku.
- Aktif atau Draft memakai saklar skill yang sudah ada (EPIC-041).
- Agent bisa mengubah skill-nya sendiri lewat `skill_manage`. Console menandai SOP yang
  `SKILL.md`-nya tidak lagi sama ("diubah agent"), dan menyimpan ulang SOP memulihkannya.
- SOP yang dihapus dipindah ke `skills-removed/`, tidak dihapus permanen.
- Teks SOP dijadikan satu baris per kolom: tanpa baris baru, tanpa awalan `#`, `-`, `>`. Dengan
  begitu isi SOP tidak bisa menutup frontmatter atau membuat judul bagian sendiri.
- Batas: 30 SOP per agent, 15 langkah, 10 ketentuan.
- **Peraturan kerja** disimpan di `console_agents.rules` (migrasi v38) dan ditulis ke SOUL di
  atas "Aturan tetap". Maksimal 15 peraturan. Ini instruksi, bukan pengunci teknis; Console
  menulis hal itu di bawah kolomnya. Agent utama tim tidak punya baris di `console_agents`, jadi
  peraturannya belum bisa diubah dari Console.
- **Operating Instruction** menampilkan `SOUL.md` apa adanya, hanya-baca, dengan waktu ubah
  terakhir. Belum ada riwayat versi.
- Siapa boleh menulis: admin di workspace tim, pemilik akun di workspace trial. Anggota membaca.
- **Template tidak dibangun.** Mockup memuat daftar template dokumen. Reddie belum punya penanda
  "template" untuk file Data Room, dan menebaknya dari nama file akan menyesatkan.
- **Perbaikan EPIC-060:** `capability_requested`, `capability_approved`, dan
  `capability_rejected` belum terdaftar di `lib/audit.js`, sehingga pencatatannya gagal diam-diam
  sejak deploy 2026-12-07. Ketiganya sekarang terdaftar dan diuji.

## Tasks

- [x] `lib/agent-sop.js`: simpan, daftar, hapus, deteksi perubahan oleh agent
- [x] Asal skill `sop` di katalog skill
- [x] Migrasi v38 `console_agents.rules`, peraturan kerja di SOUL
- [x] Rute `GET/POST/PUT/DELETE /api/console-agents/work/:id[/sops/:nama]`
- [x] UI tab Cara Kerja: SOP, Peraturan Kerja, Operating Instruction
- [x] Event audit `agent_sop_saved`, `agent_sop_removed`, dan tiga event EPIC-060
- [x] Tes `test/agent-sop.test.js`

## Acceptance Criteria

- [x] SOP yang disimpan muncul sebagai skill agent dan bisa dijadikan draft.
- [x] Isi SOP tidak bisa keluar dari struktur file skill.
- [x] SOP yang diubah agent ditandai, dan menyimpan ulang memulihkannya.
- [x] Hanya admin (atau pemilik akun trial) yang bisa menulis dan menghapus SOP.
- [x] Peraturan kerja bertahan saat aturan tetap diperbarui di startup.

## Automation Log

- 2026-12-07: dibangun. Gate: 384 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek
  lewat Chromium headless di 1440 px dan 390 px: daftar dan detail SOP, editor, simpan, saklar
  draft, Peraturan Kerja, Operating Instruction. Belum diuji apakah Hermes memuat skill baru
  tanpa restart dan apakah model mengikuti SOP.
