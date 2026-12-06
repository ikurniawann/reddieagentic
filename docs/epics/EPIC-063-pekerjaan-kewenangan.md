# EPIC-063: Berikan tugas ke agent dan kewenangan per aksi

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: agents
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik akun memberi satu agent tugas sekali jalan dari halaman agent, sekarang atau pada waktu
tertentu, lalu membaca hasilnya di sana. Pemilik juga melihat apa saja yang boleh dilakukan agent
itu, dan bisa melarang aksi keluar (mengirim email, menulis ke Notion) per agent.

## Keputusan

- 2026-12-07: fase 3 dari halaman agent (EPIC-061, EPIC-062). Owner menjawab "Ya, fase 3".
- **Tugas ("Berikan tugas").**
  - Tabel `agent_jobs` (migrasi v39). Tugas berjalan lewat `api.channelTurn` dengan channel
    `task`, sama seperti jadwal. Aturan chat tetap berlaku: Hermes milik akun, batas harian
    trial, agent yang istirahat, koneksi pemilik.
  - Hasil masuk ke percakapan sendiri berjudul "Tugas: <judul>". 2000 karakter pertama disimpan
    di baris tugas.
  - Setiap tugas menulis satu baris `agent_runs` (`schedule_id` NULL), jadi Kinerja ikut
    menghitungnya.
  - Batas: judul 100 karakter, instruksi 2000 karakter, waktu paling jauh 90 hari, 10 tugas
    yang belum selesai per orang (`CHAT_MAX_OPEN_JOBS`).
  - Hanya tugas yang belum berjalan bisa dibatalkan. Tugas yang sedang berjalan saat server
    berhenti ditandai gagal saat server menyala lagi.
  - Orang hanya melihat dan membatalkan tugasnya sendiri. Admin tidak melihat tugas anggota.
- **Tugas tidak pernah mengirim sendiri.** Saat tugas berjalan pemilik tidak ada di chat. Aksi
  yang butuh persetujuan hanya diusulkan, lalu menunggu di percakapan tugas itu.
  - Batas yang diketahui: usulan kedaluwarsa setelah 30 menit. Kalau pemilik membuka percakapan
    lebih lama dari itu, agent harus mengusulkan ulang.
- **Kewenangan per aksi.**
  - Tabel `agent_action_rules` (migrasi v39): `ask` atau `deny` per workspace, agent, dan aksi.
    Aksi yang bisa diatur: `google:email_send`, `google:email_draft`, `google:event_create`,
    `notion:write`.
  - Tidak ada mode "tanpa persetujuan" untuk aksi keluar. Agent membaca email dan halaman web
    dari orang lain; kalau aksi keluar bisa jalan tanpa persetujuan, satu email jahat bisa
    menyuruh agent mengirim sesuatu. API menolak `mode: allow` dengan 400.
  - Larangan diperiksa dua kali: saat agent mengusulkan dan saat pemilik menyetujui. Usulan yang
    dibuat sebelum aksi dilarang ikut ditolak.
  - Kalau tabel aturan tidak terbaca, semua aksi yang bisa diatur dianggap dilarang.
  - Hanya admin (atau akun trial itu sendiri) yang bisa mengubah. Perubahan masuk audit
    (`agent_action_rule_changed`).
  - Kartu "Kewenangan & izin aksi" di tab Akses & Tools juga menampilkan hal yang diatur di
    tempat lain (Data Room, akses internet, baca koneksi, izin PC) sebagai baris baca-saja.
- **Tidak dibangun:** "Batas Persetujuan Rp" (agent tidak punya aksi pembayaran), lingkup akses
  per departemen, template tugas.

## Tasks

- [x] Migrasi v39 `agent_jobs` dan `agent_action_rules`
- [x] `lib/agent-jobs.js`: buat, daftar, batal, jalankan, pulihkan
- [x] server.js: rute `/api/agent-jobs` untuk tim dan trial
- [x] api.js: `authorityView`, rute `/api/console-agents/authority/:id`, larangan diteruskan ke
      Google dan Notion per giliran
- [x] google-connect.js dan apps-connect.js: tolak di propose dan confirm
- [x] agent-detail.js: tugas hari ini masuk daftar "hari ini"
- [x] UI: tab Pekerjaan, modal Berikan tugas, kartu kewenangan
- [x] Tes `test/agent-jobs.test.js`, tambahan di `google-connect.test.js` dan
      `apps-connect.test.js`

## Acceptance Criteria

- [x] Tugas "sekarang" berjalan sekali; tugas terjadwal menunggu waktunya.
- [x] Hasil atau alasan gagal tersimpan dan percakapannya bisa dibuka.
- [x] Orang lain tidak bisa melihat atau membatalkan tugas itu.
- [x] Aksi yang dilarang ditolak saat diusulkan dan saat disetujui; aksi lain tetap jalan.
- [x] Tidak ada cara menjalankan aksi keluar tanpa persetujuan.

## Automation Log

- 2026-12-07: dibangun. Gate: 390 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek
  lewat Chromium headless (1440 px dan 390 px, tanpa overflow, tanpa error JS): memberi tugas,
  menjadwalkan, membuka percakapan hasil, mengubah kewenangan Notion.
- Belum diuji di produksi: apakah model benar-benar berhenti di usulan saat tugas butuh aksi
  keluar. Server menolak konfirmasi di giliran yang sama, jadi aksi tetap tidak terkirim.
