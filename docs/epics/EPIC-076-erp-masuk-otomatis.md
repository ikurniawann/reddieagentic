# EPIC-076: Masuk otomatis ke Reddie ERP dari console

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik akun console yang sudah membuat Reddie ERP lewat wizard (EPIC-074) menekan
tombol **ERP** di sidebar dan langsung masuk ke dashboard `rederp.reddie.id` di tab
baru, tanpa mengetik email dan password. Ini arah sebaliknya dari EPIC-075 (tombol
"Reddie ID" di ERP masuk ke console). Akun console tanpa tenant tetap dibawa ke
halaman login ERP seperti sekarang (EPIC-054).

## Keputusan

- **Tiket bertanda tangan, sama seperti EPIC-075.** Rencana awal (tiket diminta ke ERP
  lewat token mesin `handoff:write`) diganti setelah EPIC-075 memasang rahasia bersama
  `CHAT_ERP_SSO_SECRET` di console dan `REDDIE_ID_SSO_SECRET` di ERP (keputusan pengguna,
  15 Des 2026: kedua arah harus bisa). Tidak ada endpoint dan token baru.
- **Alur.**
  1. Tombol ERP membuka `GET /erp/buka` di console, di tab baru.
  2. Console menandatangani tiket `<payload>.<HMAC-SHA256>` berisi `aud: "rederp"`, id akun
     console, `erp_email`, `erp_company_id`, `iat`, `exp` (60 detik), dan `jti` acak.
  3. Console mengarahkan ke `https://rederp.reddie.id/api/reddie-id/sso?ticket=…`
     (`CHAT_ERP_PUBLIC_URL` bila diisi; `CHAT_ERP_URL` tetap alamat antar-server).
  4. ERP memeriksa tanda tangan, penerima, dan umur tiket, menghabiskan `jti`
     (`auth.reddie_id_sso_used`), lalu masuk lewat `completePrimaryLogin`. Akun yang wajib
     MFA tetap diminta kode MFA.
- **Setiap tiket menyebut penerimanya (`aud`).** Tiket ERP untuk console membawa
  `aud: "console"`, tiket console untuk ERP membawa `aud: "rederp"`, dan masing-masing
  menolak `aud` milik sisi lain. Tiket satu arah tidak bisa dipakai ulang di arah
  sebaliknya walau rahasianya sama. Console tetap menerima tiket tanpa `aud` dari build
  ERP sebelum perubahan ini.
- **Siapa yang dibuka di ERP.** Hanya admin yang dibuat saat console membuat tenant itu:
  `configuration.trial_signups` berstatus `provisioned` dengan `company_id` dan email yang
  cocok, email `auth.users` yang sama, dan `companies.industry_detail.source = 'console'`.
  Rekan satu company, tenant dari `/register`, super admin, dan akun yang diblokir ditolak.
- **Sesi akun lain tidak ditimpa**, sama seperti perbaikan EPIC-075: browser yang sudah
  masuk ke ERP sebagai akun lain tetap di akunnya dan menuju `/dashboard`.
- **Gagal berarti tanpa masuk otomatis.** Tanpa tenant atau tanpa rahasia, console
  membuka halaman depan ERP seperti sebelumnya (EPIC-054). Tiket yang ditolak ERP
  berakhir di `/login?sso_error=reddie_id` dengan pesan.
- **Tidak ada migrasi di console.** ERP mendapat satu migrasi:
  `20261231190000_reddie_id_sso_used.sql`.

## Risiko yang diterima

- **Tiket ada di query string** dan bisa tercatat di log Cloudflare. Tiket sekali pakai dan
  berumur 60 detik.
- **Keamanan akun ERP mengikuti akun console.** Siapa pun yang bisa masuk ke akun console
  pemilik bisa masuk ke ERP-nya lewat tombol ini, kecuali akun itu wajib MFA di ERP.
- **Login CSRF.** Orang yang punya tenant bisa mengirim tautan tiketnya sendiri ke orang
  lain dalam 60 detik, dan browser tanpa sesi ERP akan masuk ke akun pengirim. Risiko
  yang sama sudah diterima di EPIC-075.
- **Password awal yang sama.** `CHAT_ERP_INITIAL_PASSWORD` (EPIC-074) tetap membuat semua
  tenant baru berbagi satu password. Kosongkan sebelum console dibuka untuk umum.

## Tasks

- [x] Console: `issue()` di `lib/erp-sso.js`, rute `GET /erp/buka`, tombol ERP mengarah ke
      rute itu, `redeem()` menolak `aud` selain `console`. Tes di `test/erp-sso.test.js`.
- [x] ERP (`erpos`, cabang `feat/reddie-id-masuk-dari-console`): `verifySsoTicket`,
      `redeemConsoleTicket`, `GET /api/reddie-id/sso`, migrasi `auth.reddie_id_sso_used`,
      pesan `login.ssoError.reddie_id`, `aud: "console"` di tiket Reddie ID.
- [ ] ERP dirilis (PR ke `development`, lalu `production`) dan migrasinya dijalankan
- [ ] Console di-deploy dari `main`
- [ ] Uji di production: pemilik tenant klik ERP dan sampai di dashboard; akun tanpa
      tenant ke halaman depan ERP

## Acceptance Criteria

- Pemilik tenant yang dibuat lewat console masuk ke dashboard ERP dengan satu klik.
- Akun console tanpa tenant membuka halaman depan ERP; tiket yang ditolak berakhir di
  halaman login ERP dengan pesan.
- Tiket ERP untuk console ditolak di ERP, dan tiket console untuk ERP ditolak di console.
- Tiket yang dipakai ulang, kedaluwarsa, atau berumur lebih dari 60 detik ditolak.

## Automation Log

- 2026-12-15: dirancang dengan tiket dari ERP lewat token mesin. Belum dikerjakan.
- 2026-12-15: desain diganti ke tiket bertanda tangan dengan rahasia EPIC-075 dan klaim
  `aud`. Console: tes `test/erp-sso.test.js` lolos. ERP: tes `src/lib/reddie-id` dan
  `src/app/api/reddie-id/sso` lolos dengan database tiruan; belum diuji terhadap Postgres
  dan ERP sungguhan.

## Dependencies

- EPIC-075 (rahasia bersama dan format tiket; arah ERP ke console).
- EPIC-074 (tenant ERP dari wizard; `erp_company_id` dan `erp_email` di `erp_setups`).
- EPIC-054 (tombol ERP di sidebar).
