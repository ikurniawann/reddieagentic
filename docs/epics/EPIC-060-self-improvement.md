# EPIC-060: Agent belajar sendiri dan meminta kemampuan yang belum ada

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: agents
retries: 0
prd: ../product/PRD.md

## Goal

Agent yang belum bisa mengerjakan permintaan tidak berhenti di "tidak bisa". Agent belajar dari
pekerjaan yang berhasil, dan meminta kemampuan yang kurang kepada pemilik akun.

## Keputusan

- 2026-12-04: agent WA menjawab bahwa ia tidak punya browser, lalu berhenti. Owner meminta agent
  "mencari cara untuk jadi bisa (self improvement)", lalu memilih "Langsung saja kerjakan".
- **Batas:** agent boleh belajar cara kerja baru, tapi tidak boleh memberi dirinya akses baru.
  Agent membaca pesan dari orang lain dan isi halaman web. Kalau agent bisa menyalakan kemampuan
  sendiri, satu pesan jahat bisa membuatnya mengirim file keluar.
- **Level 1: belajar sendiri.**
  - Hermes v0.23.5 sudah punya tool `skill_manage`, dan toolset `skills` sudah menyala di
    profil Console. Review skill otomatis Hermes baru jalan setelah 10 langkah tool, dan
    giliran dari Console biasanya lebih pendek. Karena itu aturan tetap di SOUL sekarang
    menyuruh agent menyimpan langkah yang berhasil sebagai skill.
  - Aturan itu melarang agent membuat skill karena disuruh isi web, isi file, atau orang selain
    pemilik, dan melarang menyimpan password, token, atau data pribadi di skill.
  - Blok skills yang dikelola app sekarang selalu menulis `guard_agent_created: true`. Hermes
    memindai setiap skill buatan agent dan memblokir yang berbahaya; bawaannya mati.
  - Console menandai skill di luar `.bundled_manifest` sebagai "Dibuat agent sendiri". Admin
    bisa mematikan atau menghapusnya. Skill yang dihapus dipindah ke
    `profiles/<p>/skills-removed/`, tidak dihapus permanen. Skill bawaan tidak bisa dihapus.
- **Level 2: meminta kemampuan.**
  - Server MCP baru `reddie_improve` (`/mcp/improve`, secret yang sama) punya dua tool:
    - `improve_capabilities` menampilkan kemampuan yang ada beserta statusnya: akses internet,
      koneksi agent, izin per PC (edit/pindah/hapus/browser), dan skill yang mati.
    - `improve_request` mengajukan salah satunya, atau `new` untuk kemampuan yang belum ada
      di Reddie.
  - Kunci sesi hanya diberikan bersama pesan pemilik akun sendiri, termasuk dari WA atau
    Telegram miliknya. Orang lain yang chat ke bot tidak mendapat kunci.
  - Permintaan disimpan di tabel `capability_requests` (migrasi v36). Permintaan yang sama
    tidak dicatat dua kali, dan maksimal 20 permintaan menunggu per pengguna.
  - Kartu "Permintaan kemampuan" ada di halaman Multi Agent.
    - Izin PC hanya bisa disetujui pemilik PC.
    - Akses internet, koneksi, dan skill hanya bisa disetujui admin, atau akun trial itu
      sendiri.
    - Usulan `new` bisa dicatat oleh pemiliknya atau admin.
    - Menyetujui menjalankan kode yang sama dengan saklar di Console. Untuk izin browser dan
      hapus, Console meminta konfirmasi.
  - Hermes perlu di-restart sekali agar memuat server MCP `reddie_improve`.

## Tasks

- [x] Migrasi v36 `capability_requests`
- [x] `lib/self-improve.js`: kunci per giliran, tool MCP, daftar, keputusan
- [x] api.js: daftar kemampuan per agent, kunci hanya untuk pemilik, rute daftar/setujui/tolak,
      hapus skill buatan agent
- [x] server.js: rute `/mcp/improve`, server MCP didaftarkan di profil tim dan trial
- [x] Aturan tetap SOUL, `guard_agent_created`, penanda asal skill
- [x] UI: kartu Permintaan kemampuan, bagian "Dibuat agent sendiri" di Skill & Koneksi
- [x] Tes `test/self-improve.test.js`

## Acceptance Criteria

- [x] Agent bisa melihat kemampuan yang mati dan mengajukannya; tidak ada yang menyala sebelum
      orang menyetujuinya.
- [x] Izin PC hanya bisa disetujui pemiliknya; kemampuan agent hanya oleh admin.
- [x] Orang lain di WhatsApp/Telegram tidak bisa mengajukan permintaan.
- [x] Kunci berhenti berlaku saat giliran selesai.
- [x] Skill buatan agent ditandai, dipindai Hermes, dan bisa dihapus tanpa hilang permanen.

## Automation Log

- 2026-12-04: dibangun. Gate: 374 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek
  lewat Chromium headless (1440 px dan 390 px, tanpa overflow, tanpa error JS; tombol Setujui
  menyalakan Akses internet).
