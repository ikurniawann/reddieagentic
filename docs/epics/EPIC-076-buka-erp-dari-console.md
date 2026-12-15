# EPIC-076: Buka Reddie ERP dari console tanpa login ulang

status: review
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik tenant yang sedang login di console dan menekan tautan "ERP" di header
(atau "Buka Reddie ERP" di wizard) langsung masuk ke Reddie ERP di tab baru.
Ini kebalikan dari EPIC-075.

## Keputusan

- Console membuat tiket lewat `GET /erp/open` untuk akun yang punya baris
  `erp_setups` dengan `erp_company_id` dan `erp_email`. Tiketnya `v: 2`,
  `aud: "erp"`, berlaku 60 detik, ditandatangani `CHAT_ERP_SSO_SECRET`.
- ERP memeriksa tiket di `GET /api/auth/sso/reddie-id` dengan
  `REDDIE_ID_SSO_SECRET`, mencari `auth.users` dengan email itu dan
  `configuration.users.company_id` yang sama, lalu membuat sesi lewat
  `completePrimaryLogin`. Akun ber-MFA tetap diminta kode.
- Tiket `v: 1` (ERP ke console) dan `v: 2` (console ke ERP) tidak bisa
  saling dipakai.
- ERP mencatat `jti` yang sudah dipakai di memori. RedERP jalan di satu
  container, dan tiket mati dalam 60 detik, jadi tidak perlu tabel baru.
- Browser yang sudah login sebagai akun ERP lain tetap memakai sesinya.
- Tanpa sesi console, tanpa tenant, atau secret kosong: `/erp/open` membuka
  halaman depan ERP seperti dulu.

## Tasks

- [x] `lib/erp-sso.js`: `issue(user)`.
- [x] `server.js`: `GET /erp/open`, audit `erp_open_ticket` dan `erp_open_plain`.
- [x] Tautan header console dan tombol wizard ke `/erp/open`.
- [x] ERP (`ikurniawann/erpos`): `verifyConsoleTicket` dan rute `/api/auth/sso/reddie-id`.

## Acceptance Criteria

- Pemilik tenant yang login di console menekan "ERP" dan sampai di dasbor ERP
  sebagai akun admin tenant itu.
- Tiket yang sama ditolak saat dipakai ulang.
- Akun tanpa tenant membuka halaman depan ERP.

## Automation Log

- 2026-12-15: tes console 436 lolos, 0 gagal.
- 2026-12-15: `CHAT_ERP_PUBLIC_URL` (PR #47) menentukan alamat ERP untuk browser bila
  `CHAT_ERP_URL` hanya bisa dijangkau server. Kosong = perilaku sebelumnya.
