# EPIC-025: Trial console dari landing page reddie.id

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: trial
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-152 – T-157)

## Goal

Calon customer mengisi Nama, No HP, dan Email di reddie.id, lalu langsung
mencoba Reddie AI Agent Console di `agenticreddie.reddie.id/trial`. Console itu
demo simulasi: memakai desain `reddie-agent-dashboard.html` apa adanya, data
contoh, jawaban agent tiruan, dan ajakan upgrade setelah 5 pesan. Tanpa login
dan tanpa Hermes.

## User Stories

- **US-TRIAL-1** — Sebagai calon customer, saya ingin mencoba console setelah
  mengisi tiga data singkat, supaya tahu rasanya memakai Reddie sebelum daftar.
- **US-TRIAL-2** — Sebagai tim penjualan, saya ingin setiap orang yang mencoba
  tercatat di "Pesan masuk" admin reddie.id, supaya bisa dihubungi.

## Tasks

### Pintu trial di server

- [x] **T-152** `lib/trial.js`: cookie bertanda tangan HMAC (nama + kedaluwarsa 7 hari), cek origin, penyisipan nama ke halaman.
- [x] **T-153** Rute publik `POST /trial/start` dan `GET /trial` di `server.js`, sebelum gerbang login; batas 20 percobaan per 15 menit per alamat.

### Halaman demo

- [x] **T-154** `scripts/build-trial-page.js` mengubah file desain menjadi `trial/console.html`: nama pengunjung menggantikan nama contoh, tombol upgrade menuju pendaftaran.

### Landing page

- [x] **T-155** Form kontak reddie.id menjadi Nama, No HP, Email; lead disimpan lewat `/api/leads` yang sudah ada, lalu browser dialihkan ke `/trial/start`.

### Verifikasi

- [x] **T-156** `test/trial.test.js` (16 test: token, origin, penyisipan nama, alur ujung ke ujung, batas percobaan, rute mati tanpa origin).
- [ ] **T-157** QA manusia di ponsel dan desktop: isi form di reddie.id, sampai di console, kantor 3D tampil, modal upgrade membuka pendaftaran.

## Acceptance Criteria

**Epic-level**

- Kiriman form dari reddie.id membuka `/trial` dengan nama pengunjung di sapaan dan chip pengguna.
- `/trial` tanpa cookie yang sah mengembalikan pengunjung ke form di reddie.id.
- Cookie trial tidak membuka apa pun selain `/trial`: aplikasi tim tetap meminta login.
- Lead (nama, No HP, email) muncul di admin reddie.id.

**Per-task**

- **T-153** — kiriman dari origin lain, atau tanpa nama, tidak memasang cookie.
- **T-154** — skrip berhenti bila satu penggantian tidak cocok tepat satu kali.
- **T-155** — kegagalan menyimpan lead menampilkan pesan error dan tidak mengalihkan.

## Automation Log

- 2026-11-29 Keputusan owner: isi trial adalah **demo simulasi** (bukan aplikasi asli), dan form lead **menggantikan form kontak** reddie.id.
- 2026-11-29 **Lead tidak disimpan di server ini.** reddie.id sudah punya `POST /api/leads` (tabel `leads` di Postgres `reddie-api`, tampil di tab admin "Pesan masuk"). Menambah tabel kedua di sini berarti dua daftar lead yang bisa berbeda, jadi server ini hanya menjaga pintu demo. No HP masuk ke kolom `message` karena tabel itu tidak punya kolom telepon dan mengubah `reddie-api` berarti membangun ulang API produksi.
- 2026-11-29 **Pintu memakai header Origin, bukan token bersama.** `/trial/start` menerima kiriman form lintas situs hanya dari origin di `CHAT_TRIAL_ORIGINS` (default `https://reddie.id,https://www.reddie.id`). Alternatif yang ditolak: tiket bertanda tangan dari `reddie-api`, karena butuh rahasia bersama dan perubahan API produksi. Batasnya: `curl` bisa memalsukan Origin, jadi pintu ini menahan orang yang melewati form di browser, bukan skrip. Yang didapat pemalsu hanyalah halaman demo tanpa data.
- 2026-11-29 Cookie `reddie_trial` dibatasi `Path=/trial` dan ditandatangani kunci di `data/trial.key` (dibuat otomatis, mode 600). Menghapus file itu mengakhiri semua sesi trial.
- 2026-11-29 Bug ditemukan test: `audit.record` menolak event yang tidak terdaftar dan menjatuhkan proses. `trial_start` ditambahkan ke daftar `EVENTS`. Nama pengunjung sengaja tidak ditulis ke audit log.
- 2026-11-29 Tombol "Upgrade sekarang" di desain menampilkan toast "Tim WIT akan menghubungi kamu" padahal tidak ada yang dikirim ke siapa pun. Diganti membuka `rederp.reddie.id/register`, tautan yang sama dengan tombol "Start Free Trial" di landing.
- 2026-11-29 Halaman demo memuat three.js dari jsdelivr dan font dari Google Fonts; CSP halaman hanya mengizinkan dua sumber itu. Nama pengunjung disisipkan sebagai JSON dengan `<` di-escape.
- 2026-11-29 Terbuka: nama klien dan proyek di data contoh desain (UBS, Omnimora, Kotak Kayu, Paskali) ikut tampil ke publik. Menunggu keputusan owner apakah diganti nama fiktif.

## Dependencies

- Landing page reddie.id (`/home/wit/docker-infra/landing`) dan `reddie-api` untuk penyimpanan lead.
- Tidak tergantung Hermes.
