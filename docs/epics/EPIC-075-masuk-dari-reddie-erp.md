# EPIC-075: Masuk otomatis dari tombol "Reddie ID" di Reddie ERP

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik tenant yang sedang login di Reddie ERP dan menekan "Reddie ID" langsung
masuk ke console di tab baru, tanpa mengetik password lagi.

## Keputusan

- ERP membuat tiket `<payload>.<HMAC-SHA256>` lewat `GET /api/reddie-id/launch`,
  berisi id pengguna ERP, email, company, `iat`, `exp` (60 detik), dan `jti`.
  Rahasianya `REDDIE_ID_SSO_SECRET` di ERP dan `CHAT_ERP_SSO_SECRET` di console,
  nilainya sama, minimal 32 karakter.
- Console hanya membuka akun yang membuat tenant itu: baris `erp_setups` dengan
  `erp_company_id` dan `erp_email` yang sama dengan tiket (keputusan pengguna,
  15 Des 2026). Rekan satu company di ERP, atau email yang sama di company lain,
  mendapat halaman login biasa.
- Tiket tidak pernah membuat akun. `jti` disimpan sampai tiket kedaluwarsa, jadi
  pemakaian kedua ditolak.
- Tiket yang sah tidak mengganti sesi akun console lain yang sedang aktif di
  browser itu. Browser itu tetap di akunnya sendiri dan audit mencatat
  `erp_sso_failed` dengan detail `other_session:<akun>`. Tanpa aturan ini, pemilik
  tenant bisa mengirim tiket miliknya ke orang lain dan menukar sesi orang itu ke
  akun pengirim.
- Rahasia dipangkas spasinya di kedua sisi, sama seperti ERP.
- Tanpa rahasia di salah satu sisi, tombol membuka console seperti biasa.

## Tasks

- [x] ERP (`erpos`): `src/lib/reddie-id/sso-ticket.ts`, `GET /api/reddie-id/launch`,
      sakelar Reddie ID membuka rute itu di tab baru
- [x] Console: `lib/erp-sso.js`, migrasi v48 `erp_sso_used`, `GET /auth/erp`,
      pesan di halaman login, event audit `erp_sso_ok` dan `erp_sso_failed`
- [ ] Rahasia dibuat dan dipasang di `.env` kedua server
- [ ] Uji di production: pemilik tenant masuk, rekannya mendapat halaman login

## Acceptance Criteria

- Pemilik tenant yang login di ERP masuk ke akun console-nya dengan satu klik.
- Tiket yang dipakai ulang, kedaluwarsa, salah tanda tangan, atau tanpa akun
  pasangan berakhir di `/login?erp=gagal` dan tercatat di audit.
- Rahasia tidak pernah muncul di respons, log, atau database.
