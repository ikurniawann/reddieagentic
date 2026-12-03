# EPIC-049: Langkah WhatsApp di wizard dan tour penggunaan

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Wizard login pertama menautkan WhatsApp setelah agent aktif, lalu menawarkan tour
tooltip yang menjelaskan menu console satu per satu. Tombol "Tour" di kanan atas
mengulang tour kapan saja.

## Keputusan

- Owner meminta langkah WA di wizard, pilihan tour tooltip, dan menu "Tour" di kanan atas
  (2026-12-03).
- Urutan wizard: Identitas Agent → AI Brain → Channel Chat → Aktifkan → WhatsApp → Tour.
  Langkah WhatsApp ada setelah Aktifkan karena nomor bot butuh agent yang menjawab.
- Langkah WhatsApp memakai `/api/whatsapp` yang sama dengan menu WA Integrations; QR dipasang
  dengan agent yang baru dibuat (`personaId`). Langkah ini bisa dilewati. Melewati saat QR tampil
  membatalkan penautan itu; nomor yang sudah tertaut tidak disentuh.
- Tour (`trial/live-tour.js`) berjalan di browser saja dan tidak menyimpan apa pun, jadi tidak
  ada migrasi. Delapan langkah: Chat Agent, Multi Agent, Schedule & Automation, Data Room,
  Digital Virtual Office, WA Integrations, Local Connection, tombol Tour.
- Di HP sidebar tersembunyi: tour menunjuk tombol yang sama di navigasi bawah, atau tombol Menu.
- Posisi tooltip membagi koordinat dengan `html{zoom}` halaman (0.8), supaya cincin tepat di menu.
- Ikut diperbaiki: di layar ≤1100px `.user div{display:none}` ikut menyembunyikan avatar, sehingga
  tombol akun kosong. Aturannya sekarang `.user div:not(.avatar)`.

## Acceptance Criteria

- [x] Setelah agent aktif, wizard menampilkan QR WhatsApp dan berubah ke "tertaut" saat nomor ditautkan.
- [x] Langkah WhatsApp bisa dilewati ("Lewati, nanti saja").
- [x] Langkah terakhir menawarkan "Mulai tour" atau "Lewati tour"; keduanya berakhir di chat agent baru.
- [x] Tour menyorot menu satu per satu dengan Lanjut, Kembali, Tutup, penanda posisi, Esc dan panah.
- [x] Tombol "Tour" di kanan atas mengulang tour, untuk akun trial dan akun tim.
- [x] Tampilan benar di desktop (1400px) dan HP (390px).

## Automation Log

- 2026-12-03: dibuat. `test/wizard-tour.test.js` (6 tes). Dicek dengan Playwright di server uji
  (WhatsApp dan pembuatan agent di-mock): wizard sampai tertaut, tour 8 langkah, ulang dari tombol
  Tour, Esc, tanpa error halaman, desktop dan HP. Gates: 328 tes lulus, QA PASS, SECURITY PASS.
