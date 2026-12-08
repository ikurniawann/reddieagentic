# EPIC-069: Catatan jempol turun menjadi peraturan, dan ulangi bagian delegasi yang gagal

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Dua lanjutan EPIC-068 yang owner setujui pada 2026-12-08: jempol turun harus mengubah perilaku
agent, dan satu bagian delegasi yang gagal harus bisa diulang tanpa membagi ulang seluruh tujuan.

## Keputusan

- **Migrasi v43.** `messages.rating_note`.
- **Catatan jempol turun.**
  - Rute rating menerima `note` (paling banyak 300 karakter). Catatan hanya disimpan bersama
    jempol turun; jempol naik atau menarik penilaian menghapusnya.
  - Klik jempol turun membuka modal catatan. Jempol turunnya sendiri sudah tersimpan saat
    diklik, jadi menutup modal tidak membatalkannya.
  - Di modal, pemilik bisa mencentang "Jadikan peraturan kerja" dan menulis peraturannya sendiri
    (paling banyak 160 karakter). Peraturan ditambahkan ke Peraturan Kerja agent lewat rute yang
    sudah ada (`PATCH /api/console-agents/:id`), jadi hak ubahnya sama dengan tab Cara Kerja.
  - Pemilik yang menulis peraturannya. Agent tidak mengubah peraturannya sendiri dari catatan,
    sesuai batas "agent boleh belajar cara kerja, tidak boleh memberi dirinya akses".
  - Agent utama tim tidak punya peraturan yang bisa diubah dari Console, jadi untuknya hanya
    catatan yang tersimpan.
  - Kalau catatan tersimpan tapi peraturan gagal disimpan, modal tetap menutup dan pesan
    menyebut peraturan mana yang belum tersimpan.
  - Kinerja menampilkan sepuluh catatan terbaru milik pengguna yang melihat. Catatan orang lain
    tidak tampil.
- **Ulangi bagian delegasi.**
  - `POST /api/agent-delegations/:id/retry` dengan `{agent}`. Hanya untuk delegasi yang sudah
    berakhir, dan hanya bagian yang gagal.
  - Bagian itu berjalan sebagai tugas baru, lalu atasan merangkum ulang di percakapan yang sama.
  - Batas delegasi terbuka dan batas tugas terbuka tetap berlaku.

## Tasks

- [x] Migrasi v43, `note` di `conv.rate` dan rute rating
- [x] `feedback` di `lib/agent-detail.js`
- [x] `retry` di `lib/agent-delegations.js` dan rutenya di `server.js`
- [x] UI: modal catatan, tautan catatan di bawah jawaban, kartu catatan di Kinerja, tombol Ulangi
- [x] Tes di `test/notices-delegation-rating.test.js`

## Acceptance Criteria

- [x] Catatan hanya menempel pada jempol turun dan hanya terlihat oleh penulisnya.
- [x] Hanya bagian yang gagal yang bisa diulang, dan hanya oleh pemilik delegasi.
- [x] Setelah diulang, atasan menulis laporan baru yang memuat hasil bagian itu.

## Automation Log

- 2026-12-08: dibangun. UI dicek lewat Chromium headless (1440 px dan 390 px). Server tes tidak
  punya Hermes, jadi penyimpanan peraturan dari modal belum terbukti dari browser; rutenya sama
  dengan tombol Simpan di tab Cara Kerja.
