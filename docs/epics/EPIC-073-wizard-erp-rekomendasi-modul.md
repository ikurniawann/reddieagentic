# EPIC-073: Wizard Setup Reddie ERP yang nyata, tahap 1 (rekomendasi modul)

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Wizard "Setup Reddie ERP" di console tadinya mockup: sepuluh langkah, semua
skrip di browser, tanpa satu panggilan ke server, dan daftar aplikasinya tidak
ada di Reddie ERP. Tahap 1 membuatnya nyata sampai titik "pilihan tersimpan":
pengguna memilih industri, sistem merekomendasikan modul Reddie ERP, pengguna
menyesuaikan, lalu console menyimpan hasilnya per akun. Tenant di Reddie ERP
belum dibuat; itu tahap 2 dan dikerjakan di repo `erpos`.

## Keputusan

- **Sumber modul adalah Reddie ERP, bukan console.** `scripts/sync-erp-catalog.mjs`
  membaca registry, preset industri, kebijakan trial, dan label Indonesia langsung
  dari sumber TypeScript `erpos`, lalu menulis `lib/erp-catalog.json` (50 modul,
  14 industri, 18 kebutuhan). Tidak ada kunci modul yang diketik tangan.
  Menyegarkan snapshot: `node --experimental-strip-types scripts/sync-erp-catalog.mjs /mnt/hdd1/project/apps/erpos`.
- **Rekomendasi adalah port dari `recommendModules()` milik ERP** (`lib/erp-catalog.js`).
  Snapshot membawa lima jawaban contoh dari ERP sendiri dan tes membandingkan
  port dengan jawaban itu, jadi port yang menyimpang gagal di tes.
- **Langkah wizard dipangkas dari sepuluh jadi empat:** industri, ukuran dan
  kebutuhan, modul, ringkasan. Plan, Payment, AI Assistant, Theme, dan Installing
  dibuang karena Reddie ERP tidak punya padanannya (tidak ada tabel paket atau
  langganan). Yang dibuang tidak digantikan tiruan.
- **Dua cara setup.** Manual: pengguna memilih sendiri. Reddie Agent: pengguna
  bercerita dengan kata sendiri, agent miliknya menentukan industri, ukuran,
  dan kebutuhan.
- **Agent tidak memilih modul.** Agent hanya mengisi industri, ukuran, dan
  kebutuhan dari daftar yang dikirim di prompt; server membuang nilai di luar
  katalog dan sistem yang menghitung modulnya. Field `modules` dari agent
  diabaikan. Satu pesan = satu `askOnce`, tidak tersimpan sebagai percakapan.
  Batas 30 giliran per jam per akun (`CHAT_ERP_SETUP_TURNS_PER_HOUR`).
- **Ketergantungan modul dijaga di dua sisi.** Menyalakan modul menarik modul
  yang ia perlukan; mematikan modul mematikan yang bergantung padanya, dan
  wizard menyebut modul mana yang ikut berubah. Server menghitung ulang saat
  menyimpan, jadi daftar tersimpan selalu memuat modul inti dan ketergantungan.
- **Modul yang diblokir untuk trial tetap bisa dipilih**, dengan label "Belum
  tersedia di masa trial" dan hitungan di ringkasan. Reddie ERP memblokir 15
  modul untuk company trial karena tabelnya belum punya `company_id`. Keputusan
  status tenant (trial atau aktif) ada di tahap 2.
- **Satu setup per akun** (tabel `erp_setups`, skema v46). Simpan terakhir menang.
- **CSP halaman wizard** mendapat `connect-src 'self'`. Halaman tetap tidak
  bicara ke host lain.
- **Perbaikan sampingan:** tiga event audit delegasi (`agent_delegation_created`,
  `agent_delegation_retried`, `delegation_schedule_created`) tidak terdaftar di
  `lib/audit.js`, jadi catatannya dibuang diam-diam sejak EPIC-066. Ketiganya
  sekarang terdaftar bersama `erp_setup_saved`.

## Tasks

- [x] Skrip penyalin katalog dari `erpos` dan snapshot `lib/erp-catalog.json`
- [x] `lib/erp-catalog.js`: `recommend`, `resolve`, `needsFor`, `publicCatalog`
- [x] `lib/erp-setup.js`: simpan per akun, rekomendasi, giliran agent, batas laju
- [x] Migrasi v46 `erp_setups`
- [x] Rute `GET/PUT /api/erp-setup`, `POST /api/erp-setup/recommend`, `POST /api/erp-setup/agent`
- [x] Tulis ulang `trial/erp-wizard.html`: empat langkah, mode manual dan agent
- [x] Tes `test/erp-setup.test.js` (7 tes), penyesuaian `test/erp-wizard.test.js`
- [x] Tahap 2: endpoint provisioning di `erpos` dan pembuatan tenant dari console (lihat EPIC-074)

## Acceptance Criteria

- Given pengguna memilih industri F&B, ukuran Kecil, dan "Jual online", when
  membuka langkah Modul, then POS, CRM, Promo, Gudang, Pengadaan, dan Toko
  Online tercentang dengan alasan masing-masing.
- Given pengguna mematikan POS, then Promo dan Toko Online ikut mati dan wizard
  menyebutnya.
- Given pengguna menyimpan, then `GET /api/erp-setup` mengembalikan pilihan itu
  untuk akun tersebut saja.
- Given agent menjawab dengan industri atau modul karangan, then nilai itu tidak
  masuk ke draf maupun ke daftar modul.
- Given Hermes tidak menjawab atau jawabannya bukan JSON, then wizard
  menampilkan pesan gagal dan pengguna bisa lanjut manual.

## Automation Log

- 2026-12-14: analisa. Mockup tidak punya panggilan jaringan; `erpos` sudah punya
  registry modul, preset 14 industri, `recommendModules`, dan `company_modules`,
  tetapi tidak punya endpoint pembuatan tenant untuk sistem lain. Pemilik
  memilih mulai dari tahap 1.
- 2026-12-14: port rekomendasi cocok dengan lima contoh dari ERP (fnb, manufacturing,
  clinic, legal, holding).
- 2026-12-14: gerbang. 421 tes lulus, QA PASS, security PASS (1 peringatan lama).
- 2026-12-14: Chromium 1440 dan 390 px, Hermes palsu. Jalur manual dan jalur
  agent sampai tersimpan, ubah modul dari ringkasan agent, pesan gagal saat
  jawaban agent tidak terbaca, dan dialog di console menutup setelah Selesai.
  Tanpa error JS, tanpa overflow mendatar.
- Belum diuji: Hermes sungguhan memetakan cerita pengguna ke industri.
