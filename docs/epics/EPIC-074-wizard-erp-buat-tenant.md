# EPIC-074: Wizard Setup Reddie ERP, tahap 2 (membuat tenant ERP)

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Setup yang tersimpan di wizard (EPIC-073) menjadi tenant Reddie ERP sungguhan.
Pengguna mengisi nama usaha, nama, email, dan telepon; console mengirim pilihan
industri, ukuran, kebutuhan, dan modul ke ERP; ERP membuat tenant trial dan
mengirim tautan pembuatan password ke email itu.

## Keputusan

- ERP yang membuat tenant. Console hanya memegang satu token mesin
  (`CHAT_ERP_PROVISION_TOKEN`) dan alamat ERP (`CHAT_ERP_URL`). Tanpa keduanya
  fitur mati dan wizard berhenti di "tersimpan" seperti tahap 1.
- Tenant lahir berstatus trial. ERP memblokir 15 modul untuk trial karena
  tabelnya belum punya `company_id`; tenant aktif di database bersama bisa
  membocorkan data antar pelanggan. Modul terblokir yang dipilih dicatat sebagai
  "menunggu aktivasi" dan ditampilkan ke pengguna.
- Console tidak pernah melihat atau mengatur password ERP. Kepemilikan email
  dibuktikan lewat tautan yang dikirim ERP.
- Selama pengirim email ERP belum siap, console mengirim password awal dari
  `CHAT_ERP_INITIAL_PASSWORD` (keputusan owner, 2026-12-15). ERP memakainya dan tidak
  mengirim email. Password ini sama untuk semua tenant baru dan ERP belum mewajibkan
  penggantian saat login pertama, jadi kosongkan sebelum dibuka untuk umum.
- Satu tenant per akun console. Modul dan industri diambil dari setup tersimpan,
  bukan dari isi permintaan.
- Di ERP: hanya super admin, dan lewat token hanya dengan cakupan
  `provisioning:write` atau `*`. Admin company ditolak walau tokennya `*`.

## Tasks

- [x] ERP (`erpos`, cabang `feat/provisioning-tenant-partner`): `POST /api/provisioning/tenants`,
      cakupan token `provisioning`, `planTenantModules`, `provisionPartnerTenant`
- [x] Console: `lib/erp-provision.js`, migrasi v47, `POST /api/erp-setup/provision`
- [x] Wizard: formulir "Buat Reddie ERP" dan layar hasil
- [ ] ERP dirilis lewat pipeline (PR ke `development`, lalu tag rilis)
- [x] Token mesin dibuat di ERP produksi dan dipasang di env console
- [ ] Uji ujung ke ujung terhadap ERP sungguhan

## Acceptance Criteria

- Setup tersimpan + formulir valid menghasilkan satu tenant trial dengan industri,
  ukuran, dan modul pilihan; modul terblokir trial tetap mati.
- Email yang sudah punya akun ERP ditolak dengan pesan yang jelas.
- Permintaan kedua dari akun yang sama ditolak.
- Token mesin tidak pernah muncul di jawaban API, pesan galat, atau database console.

## Automation Log

- 2026-12-15: dibangun dan diuji lokal. ERP: 95 tes lulus termasuk 5 tes terhadap
  Postgres lokal (836 migrasi); tes database menemukan dan saya perbaiki satu galat
  tipe uuid di INSERT modul. Console: 5 tes modul lulus, QA dan keamanan lulus;
  Chromium 1440 dan 390 dengan ERP tiruan. Belum diuji terhadap ERP sungguhan.
