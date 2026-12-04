# EPIC-059: Kontrol browser di PC lokal lewat Reddie Bridge

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: local-connection
retries: 0
prd: ../product/PRD.md

## Goal

Agent bisa membuka dan mengendalikan browser di PC pengguna saat diminta. Contoh: lewat
WhatsApp, pemilik meminta "buka browser di local saya" lalu agent membuka situs, membaca, klik,
mengisi form, dan mengirim screenshot.

## Keputusan

- 2026-12-04: agent WA milik owner menjawab bahwa ia tidak punya browser, karena Reddie Bridge
  hanya bisa membaca file. Owner memilih "Kontrol penuh", dan EPIC-058 di-deploy lebih dulu.
- **Browser milik Reddie sendiri.** Bridge 1.2.0 menjalankan Chrome, Edge, Brave, atau Chromium
  yang sudah terpasang, dengan profil terpisah di `~/.reddie/browser`. Jendelanya terlihat di
  layar pengguna. Agent tidak bisa melihat cookie atau password dari browser pribadi pengguna.
  Situs yang perlu login: pengguna login sendiri di jendela itu, dan sesinya tersimpan di profil
  Reddie.
- **Protokol:** Chrome DevTools Protocol lewat `127.0.0.1` (`--remote-debugging-port=0`, port
  dibaca dari `DevToolsActivePort`). Tidak ada dependency baru; WebSocket bawaan Node 22.4+.
  Installer sekarang memastikan Node punya WebSocket, dan memasang Node 22 di `~/.reddie/node`
  jika tidak ada.
- **Tool MCP:** `local_browser_open`, `_read`, `_click`, `_type`, `_scroll`, `_back`,
  `_screenshot`, `_close`.
  - Hasil open, read, click, dan type berisi judul, URL, teks halaman (maksimal 20.000 karakter),
    dan sampai 200 elemen bernomor (`ref`) untuk diklik atau diisi.
  - Teks yang tersembunyi dengan CSS tidak ikut terbaca.
  - Screenshot disimpan ke folder giliran di Data Room dan ikut terlampir di jawaban.
- **Batasan keamanan:**
  - Izin `browser` per PC (di dalam `perms_json`), mati secara bawaan. Menyalakannya meminta
    konfirmasi.
  - Hanya berlaku saat pemilik PC sendiri yang chat, sama seperti EPIC-058.
  - Hanya alamat `http(s)`; `file:`, `javascript:`, dan skema lain ditolak di server dan di bridge.
  - Agent tidak bisa mengisi kolom password.
  - Isi halaman ditandai sebagai DATA, bukan instruksi. Deskripsi tool melarang membeli,
    membayar, mengirim, atau menghapus sesuatu tanpa konfirmasi di chat.
  - Aksi browser dijalankan satu per satu, dan setiap aksi (termasuk yang ditolak) tercatat
    beserta URL-nya di Aktivitas.
- **Versi per izin.** Server mengirim `permVersions` (edit/move/delete 1.1.0, browser 1.2.0).
  Console meminta update Bridge hanya jika izin yang menyala butuh versi yang lebih baru dari
  yang terpasang di PC.
- `REDDIE_BROWSER`, `REDDIE_BROWSER_HEADLESS`, dan `REDDIE_BROWSER_NO_SANDBOX` hanya untuk tes,
  karena host CI ini tidak punya user namespace. Di PC pengguna, sandbox Chrome tetap aktif.
- **Hermes memuat daftar tool MCP saat start.** Tool baru baru terlihat oleh agent setelah
  container Hermes di-restart.

## Tasks

- [x] Bridge 1.2.0: cari browser, jalankan dengan profil Reddie, klien CDP, snapshot bernomor,
      click/type/scroll/back/screenshot/close, antrean aksi
- [x] Server: 8 tool MCP, izin `browser`, penanda DATA, screenshot ke Data Room, log URL
- [x] Installer: syarat Node dengan WebSocket
- [x] UI: saklar Kontrol browser, konfirmasi, label Aktivitas, peringatan versi per izin; Tutorial
- [x] Tes `test/local-browser.test.js` dengan Chromium headless sungguhan

## Acceptance Criteria

- [x] Izin mati: agent ditolak dengan pesan cara menyalakannya.
- [x] Izin menyala: agent bisa membuka situs, mengisi kolom, klik, mengikuti link, kembali,
      gulir, dan mengambil screenshot.
- [x] Kolom password dan alamat non-http ditolak.
- [x] Orang lain di WhatsApp/Telegram tidak bisa mengendalikan browser.
- [x] Screenshot masuk ke Data Room.

## Automation Log

- 2026-12-04: dibangun. Gate: 369 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek
  lewat Chrome headless, tanpa overflow dan tanpa error JS.
