# EPIC-072: Halaman agent tanpa pindah halaman, pilih folder PC dengan menjelajah

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik mengurus satu agent dari halaman agent itu sendiri, tanpa terlempar ke Data Room atau
Schedule. Di Local Connection, pemilik memilih folder dengan menjelajah PC, bukan mengetik path.
Owner memintanya pada 2026-12-08: "jangan sampai loncat loncat page" dan "bisa browse ke local pc
bukan di ketik".

## Keputusan

- **Pengetahuan dikelola di tempat.** Tab Pengetahuan menampilkan semua file di folder Data Room
  agent itu, dengan unggah (tombol atau seret), buka, unduh, dan hapus. Tombol "Buka Data Room"
  dihapus. Rute yang dipakai sama dengan Data Room (`/upload`, `/api/agents/:id/files`).
- **Jadwal dikelola di tempat.** Tab Jadwal bisa membuat, menjalankan, menyalakan, mematikan,
  menghapus, dan membuka hasil jadwal. Akun trial memakai `/api/schedules`; agent utama akun tim
  memakai rutin (`/api/agent-config`, hanya admin yang mengubah).
  - Agent buatan di akun tim belum punya jadwal rutin. Tab itu mengatakannya dan mengarahkan ke
    Pekerjaan (tugas pada waktu tertentu) atau delegasi rutin. Ini lubang lama, belum ditutup.
  - Angka "Tugas rutin aktif" agent utama tim sekarang menghitung rutin. Sebelumnya selalu 0.
- **Tanya dari Overview.** Kotak di Overview mengirim pesan dan menampilkan jawabannya di halaman
  itu. Kalau agent minta izin perintah, tombol Izinkan sekali dan Tolak muncul di kotak yang sama
  (aturan EPIC-067 tetap). Jawaban yang sudah tampil ditandai terbaca.
- **Menunggu kamu per agent.** Overview menampilkan hal dari daftar EPIC-071 yang menyangkut
  agent itu, dan jawaban yang belum dibuka bisa dibaca di modal.
- **Empat aksi cepat** di Overview membuka tab yang bersangkutan: Berikan tugas, Atur jadwal,
  Unggah file, Tulis SOP.
- **Yang tetap pindah halaman:** tombol "Chat dengan agent" dan "Lanjutkan di chat". Keduanya
  memang membuka halaman Chat dan labelnya mengatakan itu.
- **Pilih folder dengan menjelajah.** Reddie Bridge 1.3.0 punya perintah `dirs`: daftar nama
  folder di dalam folder pengguna.
  - Tidak pernah mengembalikan file, folder tersembunyi, folder terlarang, atau apa pun di luar
    folder pengguna. Symlink diikuti dulu baru diperiksa.
  - Hanya pemilik PC yang bisa memanggilnya, dari Console (`GET /api/local/devices/:id/dirs`).
    Ini bukan tool agent: giliran chat tidak bisa menjangkaunya.
  - Folder yang dipilih tetap melewati aturan folder lama di server dan di Bridge.
  - **Yang bertambah terbuka:** nama folder di dalam folder pengguna terkirim ke server saat
    pemilik menjelajah. Isi file tidak.
  - PC dengan Bridge lama mendapat pesan untuk memperbarui, beserta perintahnya. Mengetik path
    tetap bisa.
- Browser tidak bisa dipakai untuk ini: pemilih folder bawaan browser tidak memberi path lengkap,
  dan PC yang diatur belum tentu PC yang sedang membuka Console.

## Tasks

- [x] `bridge/reddie-bridge.js`: perintah `dirs`, versi 1.3.0
- [x] `lib/local-bridge.js`: `consoleDirs`, `dirsVersion`
- [x] `server.js`: rute `dirs`
- [x] `trial/live-local.js`: modal pilih folder
- [x] `trial/live-agent.js`: tab Jadwal dan Pengetahuan di tempat, kotak tanya, kartu menunggu,
      aksi cepat
- [x] `lib/api.js`: hitungan rutin agent utama tim
- [x] Tes `test/local-dirs.test.js`

## Acceptance Criteria

- [x] Dari halaman agent, mengunggah file dan membuat jadwal tidak mengganti halaman.
- [x] `dirs` menolak path di luar folder pengguna, folder tersembunyi, dan symlink keluar.
- [x] PC orang lain tidak bisa dijelajahi; Bridge lama diberi tahu cara memperbarui.

## Automation Log

- 2026-12-08: dibangun. 414 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek lewat
  Chromium headless (1440 px dan 390 px, tanpa overflow, tanpa error JS) dengan PC palsu yang
  menjawab `dirs`. Belum terbukti: `dirs` di Windows dan macOS sungguhan. PC yang sudah
  terhubung masih memakai Bridge 1.2.0 dan perlu diperbarui pemiliknya.
