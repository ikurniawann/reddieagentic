# EPIC-050: Menu Tutorial, tambah agent bergaya game, gaya komunikasi, dan avatar

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Sidebar tanpa tombol Agent/Setup dan dengan menu Tutorial di bagian paling bawah. Tutorial
menampilkan semua setup dalam tampilan wizard, dan pengguna bisa langsung membuka topik
mana pun. Form tambah agent menjadi layar pembuatan karakter. Setiap agent punya gaya
komunikasi yang mengubah cara agent menjawab, dan avatar yang bisa diunggah.

## Keputusan

- Owner meminta keempat perubahan ini pada 2026-12-03.
- Tombol Agent/Setup di sidebar dihapus beserta CSS-nya. Menu baru ada di bagian "BANTUAN" → "Tutorial".
- Tutorial (`trial/live-tutorial.js`) memakai kotak wizard (`.wz-box`) sebagai halaman.
  - Delapan topik: Buat agent, Gaya komunikasi, WhatsApp, Telegram, Local Connection,
    Jadwal rutin, Data Room, dan Tour console.
  - Setiap topik berisi status selesai/belum, langkah-langkah, dan tombol yang langsung
    menuju aksinya.
  - Halaman dibuka pada topik pertama yang belum selesai.
  - Status diambil dari data yang dipakai halaman lain, jadi tidak ada data baru.
- Form tambah/atur agent (`trial/live-agent-forge.js`) meniru layar pembuatan karakter di game RPG.
  - Desainnya buatan sendiri, dengan gaya visual Reddie. Tidak ada aset, nama, atau tampilan
    dari game tertentu.
  - Panggung kiri: karakter melayang, aura warna, dan tiga stat (Formal, Ramah, Detail) yang
    berubah sesuai gaya.
  - Panel kanan: nama, class (peran), gaya komunikasi dengan contoh jawaban, avatar, warna
    aura, dan instruksi tambahan.
- Gaya komunikasi `professional | casual | educative` disimpan di `console_agents.style`
  (migrasi v33).
  - Baris gayanya ditulis ke SOUL agent sebelum instruksi pemilik, jadi berlaku di Console,
    WhatsApp, dan Telegram.
  - Agent lama tetap tanpa gaya: SOUL-nya tidak berubah sampai pemilik memilih gaya.
  - Wizard login pertama juga menanyakan gaya, dengan Profesional sebagai bawaan.
- Avatar disimpan sebagai BLOB di `console_agents.avatar` (migrasi v33).
  - Browser memotong gambar menjadi persegi 256 px sebelum mengunggah.
  - Server hanya menerima PNG/JPEG/WebP yang dicek dari byte awal, maksimal 256 KB.
  - SVG ditolak karena bisa membawa skrip.
  - Gambar dikirim dengan `nosniff` dan CSP `sandbox`.
  - URL memakai `?v=updated_at`, jadi gambar baru langsung tampil.
  - Avatar tampil di Multi Agent, daftar dan kepala Chat, peta agent, Local Connection,
    jadwal, HUD, dan feed Office. Model 3D di kantor tetap memakai maskot berwarna.
- Endpoint: `PUT/DELETE/GET /api/console-agents/:id/avatar`. Aturan aksesnya sama dengan
  mengubah agent: admin tim, atau pemilik akun trial.

## Acceptance Criteria

- [x] Tombol Agent/Setup tidak ada; menu Tutorial ada di bawah sidebar.
- [x] Tutorial bisa langsung membuka topik mana pun, menampilkan status dan langkahnya, dan tombolnya menuju aksi.
- [x] Tambah agent tampil sebagai layar karakter; class, gaya, warna, dan foto langsung terlihat di panggung.
- [x] Gaya komunikasi tersimpan dan masuk ke SOUL; mengganti gaya menulis ulang SOUL.
- [x] Foto yang diunggah tampil sebagai avatar; SVG, file yang menyamar, dan file di atas 256 KB ditolak.
- [x] Tampilan benar di desktop (1400px) dan HP (390px).

## Automation Log

- 2026-12-03: dibuat.
  - Tes: `test/agent-style-avatar.test.js` (5) dan `test/tutorial-forge.test.js` (6).
  - Playwright dengan Hermes tiruan: tutorial, forge, dan upload foto 600x400 tersimpan
    sebagai 256 px. SOUL berisi baris gaya Casual. Avatar tampil di Multi Agent dan Chat.
    Tidak ada error halaman, di desktop maupun HP.
  - Gates: 339 tes lulus, QA PASS, SECURITY PASS.
