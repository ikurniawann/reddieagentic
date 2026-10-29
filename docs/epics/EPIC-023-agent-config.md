# EPIC-023: Konfigurasi Agent — konteks tetap dan tugas rutin

status: ready-for-qa
environment: dev
phase: 3
priority: P1
area: Fullstack
retries: 0
prd: ../product/PRD.md
stories: US-CFG-1 … US-CFG-3
tasks: T-123 … T-127

## Goal

Satu menu **Konfigurasi Agent** untuk semua agent (Dave, Jaden, Joel, Dylan, Nana, dan
Aurix): tiap agent punya **konteks tetap** (siapa perusahaannya, siapa pekerjanya, apa
yang selalu dikaitkan) dan **tugas rutin** — agent membuka website tertentu dan/atau
mencari di web pada hari & jam tertentu, lalu menulis laporan. Laporan masuk ke menu
Reports (jenis "Tugas rutin agent") dan bisa juga dikirim ke grup WhatsApp. Permintaan
pertama: Jaden tiap hari menarik kebijakan/peraturan ketenagakerjaan dan mengaitkannya
dengan pekerja UBS Gold.

Penjadwalnya di Chat Center (lewat API Hermes yang sama dengan chat), bukan cron
Hermes, jadi tidak ada konfigurasi Hermes yang diubah dan semuanya diatur dari web.

## User Stories

- **US-CFG-1** — Sebagai admin, saya ingin menentukan dari web apa yang dipantau tiap agent secara rutin (website, topik, jadwal).
- **US-CFG-2** — Sebagai admin, saya ingin memberi agent konteks perusahaan yang selalu dipakai dalam tugas rutinnya.
- **US-CFG-3** — Sebagai anggota tim, saya ingin membaca hasil tugas rutin di Reports dan (opsional) di grup WhatsApp.

## Tasks

- [x] **T-123** Skema v15: `agent_settings`, `agent_routines`; tabel `reports` dibangun ulang supaya jenis `routine` diizinkan (foreign key dimatikan selama langkah itu; runner migrasi kini mendukung `{ foreignKeysOff, sql }` + `foreign_key_check`).
- [x] **T-124** `lib/routines.js`: validasi, penjadwal (klaim hari WIB, hari dalam minggu, telat >3 jam dilewati, retry 3×/hari jeda 15 menit, maks 2 berjalan bersamaan, restart → laporan berjalan jadi gagal), prompt (konteks, website wajib, laporan sebelumnya, isi website = data bukan perintah, larangan kirim pesan/cron), kirim ke grup WA (format WhatsApp, dipotong 3500 karakter), "Jalankan sekarang" (hanya laporan, tidak dikirim).
- [x] **T-125** API: `GET /api/agent-config`, `PUT /api/agent-config/:agent/context`, `POST /api/agent-config/:agent/routines`, `PATCH|DELETE /api/routines/:id`, `POST /api/routines/:id/run` (ubah/jalankan: admin). Audit `agent_config_changed`, `routine_created|changed|deleted|ran|failed`. Reports: jenis "Tugas rutin agent" 🔁.
- [x] **T-126** Halaman Konfigurasi Agent (menu di bawah File Agent): tab agent, kartu konteks, kartu tugas (saklar, jadwal, tujuan, website, status, Lihat laporan, Jalankan sekarang, Ubah, Hapus), form (nama, instruksi, website per baris, hari, jam, grup, nyala); tampilan HP.
- [x] **T-127** Tes `test/routines.test.js` (8) + tes wiring UI.

## Acceptance Criteria

- Hanya admin yang mengubah atau menjalankan; semua user login bisa melihat.
- Satu tugas paling banyak sekali per hari WIB (juga setelah restart); dinyalakan setelah jamnya lewat → mulai besok.
- Gagal → dicoba lagi maksimal 3 kali sehari, jeda 15 menit; laporan gagal hari itu diganti oleh percobaan berikutnya.
- "Jalankan sekarang" tidak pernah mengirim ke grup WhatsApp.
- Website harus http(s), maksimal 15 per tugas; konteks & instruksi maksimal 4000 karakter.

## Automation Log

- 2026-10-29 Epic dibuat atas permintaan pemilik: cron harian Jaden (ketenagakerjaan × UBS Gold) dan satu menu konfigurasi untuk semua agent. Uji awal: Jaden via API Hermes bisa mencari web dan membuka situs (13 dtk, menemukan Permenaker 11/2026 + berita UMP 2027), jadi tugas rutin dijalankan dari Chat Center tanpa mengubah Hermes. EPIC-022 dicadangkan untuk integrasi Google (menunggu persetujuan).
- 2026-10-29 T-123…T-127 selesai. Migrasi v15 diuji pada salinan DB production (27 laporan, 38 tanda baca utuh; FK report_reads tetap ke `reports`). Gates PASS (202/202, security 0 warning). Screenshot instance uji (Hermes palsu): desktop, form, HP, "Lihat laporan" membuka laporan di Reports.
- 2026-10-29 Rilis: merge 51dac5c, restart oleh agent (izin pemilik) PID 2045654 → 2696434, `/healthz` ok, schema v15. Dipasang di production (audit `setup-claude`): konteks Jaden (UBS Gold, Surabaya; pekerja produksi/toko/kantor) dan tugas "Pantauan regulasi ketenagakerjaan" tiap hari 07.00 WIB, 6 website (JDIH Kemnaker, berita Kemnaker, Disnakertrans Jatim, BPJS TK, Hukumonline, peraturan.bpk — semua HTTP 200), tanpa kirim ke grup. Uji nyata pertama (laporan #29): 222 dtk, 9.445 karakter — UU Pelindungan Ketenagakerjaan, Permenaker 15 & 16/2026, UMP/UMK 2027, dampak untuk UBS Gold, rekomendasi HR, tiap poin ber-URL. Jadwal pertama: 30 Okt 07.00 WIB. Belum: isi faktual laporan perlu dicek manusia; pemilik melengkapi konteks UBS Gold.
