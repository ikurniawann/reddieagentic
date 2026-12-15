# EPIC-076: Masuk otomatis ke Reddie ERP dari console

status: backlog
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik akun console yang sudah membuat Reddie ERP lewat wizard (EPIC-074) menekan
tombol **ERP** di sidebar dan langsung masuk ke dashboard `rederp.reddie.id` di tab
baru, tanpa mengetik email dan password. Akun console yang belum punya tenant tetap
dibawa ke halaman login ERP seperti sekarang (EPIC-054).

## Keputusan

- **Tiket sekali pakai, bukan SSO OIDC.** SSO di ERP (`src/lib/auth/sso.ts`) memilih
  provider dari domain email, sedangkan akun trial console kebanyakan memakai Gmail.
  Menjadikan console penyedia OIDC berarti membangun authorize, token, dan JWKS di
  console. Tiket cukup untuk satu tombol dan memakai token mesin yang sudah ada.
- **Alur.**
  1. Pengguna klik ERP. Console langsung membuka tab kosong, supaya tidak diblokir
     sebagai popup, lalu memanggil `POST /api/erp-setup/login`.
  2. Console meminta tiket ke ERP dengan token mesin: `POST /api/provisioning/login-tickets`
     berisi `company_id` dan `email` yang tersimpan di `erp_setups`.
  3. ERP membalas tiket acak 32 byte. ERP hanya menyimpan hash SHA-256 tiket itu,
     berlaku 60 detik, dan sekali pakai.
  4. Console mengarahkan tab ke `https://rederp.reddie.id/login/handoff#ticket=…`.
     Tiket ada di fragmen URL, jadi tidak sampai ke log Cloudflare atau server.
     Polanya sama dengan tautan password ERP (`/register/password#token=…`).
  5. Halaman handoff mengirim tiket lewat `POST /api/auth/handoff`. ERP
     menyelesaikannya dengan `completePrimaryLogin`, sehingga akun yang wajib MFA
     tetap diminta kode MFA, lalu menuju dashboard.
- **Siapa yang boleh mendapat tiket.** Hanya admin company dari tenant yang dibuat lewat
  console: baris `configuration.trial_signups` berstatus `provisioned` dengan
  `company_id` dan email yang cocok, dan `companies.industry_detail.source = 'console'`.
  Akun super admin, akun company lain, dan tenant dari `/register` biasa ditolak.
  Tanpa batas ini, pemegang token mesin bisa masuk sebagai siapa saja di ERP.
- **Cakupan token baru `handoff:write`.** Cakupan ini terpisah dari `provisioning:write`
  dan tidak terbuka lewat `*`. Console memegangnya sebagai token kedua,
  `CHAT_ERP_HANDOFF_TOKEN`, jadi token pembuat tenant yang bocor tidak bisa dipakai
  untuk masuk ke akun orang.
- **Gagal berarti fallback.** Kalau console belum punya tenant, ERP menolak, atau ERP
  tidak menjawab dalam 5 detik, tab tetap dibuka ke `https://rederp.reddie.id/login`.
  Tombol ERP tidak pernah menjadi tombol mati.
- **Tidak ada migrasi di console.** `erp_company_id` dan `erp_email` di `erp_setups`
  (migrasi v47) sudah cukup.

## Risiko yang diterima

- **Login CSRF terbatas.** Orang yang memegang tiket miliknya bisa membuat korban masuk
  ke ERP sebagai dirinya, tetapi hanya dalam 60 detik. ERP menampilkan email akun di
  header setelah masuk.
- **Keamanan akun ERP mengikuti akun console.** Siapa pun yang bisa masuk ke akun console
  bisa masuk ke ERP-nya lewat tombol ini.
- **Password awal yang sama.** `CHAT_ERP_INITIAL_PASSWORD` (EPIC-074) tetap membuat semua
  tenant baru berbagi satu password. Epic ini tidak mengubahnya. Kosongkan variabel itu
  sebelum console dibuka untuk umum.

## Tasks

### ERP: tiket login (repo `erpos`, PR ke `development`)

- [ ] **T-262** Migrasi `auth.login_tickets` (`token_hash`, `user_id`, `company_id`,
      `expires_at`, `used_at`, `created_by_token_id`) dan modul cakupan `handoff`
      (sensitif, tidak terbuka lewat `*`).
- [ ] **T-263** `POST /api/provisioning/login-tickets`: super admin lewat token dengan
      `handoff:write`, cek tenant console sesuai keputusan di atas, batas 30 tiket per
      menit per token, catat audit `auth.handoff_ticket`.
- [ ] **T-264** Halaman `/login/handoff` dan `POST /api/auth/handoff`: tukar tiket dengan
      `UPDATE … SET used_at = now() WHERE used_at IS NULL AND expires_at > now()`, lalu
      `completePrimaryLogin(userId, "sso", …)`. Header `Referrer-Policy: no-referrer`.
      Tiket kedaluwarsa atau terpakai diarahkan ke `/login?handoff_error=expired`.

### Console: tombol ERP memakai tiket

- [ ] **T-265** `lib/erp-provision.js`: `loginUrl(user)` meminta tiket untuk tenant akun
      itu, timeout 5 detik, batas 10 kali per menit per akun. Rute
      `POST /api/erp-setup/login` membalas `{ url }` dan selalu memberi URL login biasa
      bila gagal. Token mesin dan tiket tidak masuk log atau audit console.
- [ ] **T-266** Sidebar: `<a>` ERP tetap ada sebagai fallback tanpa JavaScript. Di
      console yang login, klik membuka tab kosong, memanggil rute itu, lalu mengarahkan
      tab. Tes di `test/erp-provision.test.js` dan `test/tutorial-forge.test.js`.

### Rilis

- [ ] **T-267** Rilis ERP ke `production`. Super admin membuat token `handoff:write` dan
      mengisi `CHAT_ERP_HANDOFF_TOKEN` di `.env` console, lalu dicatat di `.env.example`.
      Uji dari awal sampai akhir: tenant uji, klik ERP, dashboard terbuka; akun tanpa
      tenant tetap ke halaman login.

## Acceptance Criteria

**Epic-level**

- Pemilik tenant yang dibuat lewat console masuk ke dashboard ERP dengan satu klik.
- Akun console tanpa tenant, dan semua kegagalan, berakhir di halaman login ERP.
- Tiket tidak pernah muncul di query string, log, audit, atau database dalam bentuk asli.

**Per-task**

- **T-262**: Token dengan cakupan `*` saja ditolak 403 di endpoint tiket.
- **T-263**: Tiket untuk super admin, akun company lain, atau tenant `/register` ditolak.
- **T-264**: Tiket yang sama ditukar dua kali: yang kedua gagal. Tiket berumur lebih dari
  60 detik gagal. Akun wajib MFA sampai di layar MFA, bukan dashboard.
- **T-265**: Tanpa tenant, tanpa token, atau ERP mati: rute tetap membalas URL login
  biasa dalam 5 detik.
- **T-266**: Klik ERP tidak diblokir browser sebagai popup, di desktop dan HP.
- **T-267**: Uji ujung ke ujung tercatat di Automation Log.

## Automation Log

- 2026-12-15: dirancang. Kode SSO ERP dibaca: provider dipilih per domain email
  (`src/lib/auth/sso.ts`), login selesai lewat `completePrimaryLogin`
  (`src/lib/auth/login-flow.ts`), sesi 14 hari di cookie `arkiv_session` (`sameSite: lax`).
  Owner memilih tiket sekali pakai. Belum dikerjakan.

## Dependencies

- EPIC-074 (tenant ERP dari wizard; `erp_company_id` dan `erp_email` di `erp_setups`).
- EPIC-075 (arah sebaliknya: tombol "Reddie ID" di ERP masuk ke console, PR #45).
  Tiket dan rahasia di sana terpisah dari rencana ini.
- EPIC-054 (tombol ERP di sidebar membuka `rederp.reddie.id` di tab baru).
- Repo `erpos`: PR dan rilis terpisah untuk T-262 sampai T-264.
