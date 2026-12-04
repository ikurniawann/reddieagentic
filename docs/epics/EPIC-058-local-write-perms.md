# EPIC-058: Izin edit, pindah, dan hapus file di PC lokal

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: local-connection
retries: 0
prd: ../product/PRD.md

## Goal

Pemilik PC bisa mengizinkan agent mengedit, memindah, dan menghapus file di PC yang terhubung
lewat Local Connection, selain membaca. Izin ini bisa dinyalakan dan dimatikan per PC.

## Keputusan

- Owner meminta fitur ini pada 2026-12-03: "untuk agent yang terkoneksi dengan local, dibuatkan
  juga pengaturannya agar bisa dikasih akses untuk memindahkan file / edit, dan hapus juga".
- **Izin per PC.** Kolom baru `local_devices.perms_json` (migrasi v35) menyimpan
  `{edit, move, delete}`. Nilai NULL berarti hanya baca, sehingga PC yang sudah terhubung tidak
  berubah. Agent mana yang boleh memakai PC tetap diatur oleh `agents_json` (EPIC-047).
- **Hanya untuk giliran milik pemilik.** `startTurn(..., { write })` hanya bernilai true jika
  pemilik PC sendiri yang menulis pesan, di Console atau dari WhatsApp/Telegram miliknya sendiri.
  Orang lain yang diizinkan chat lewat bot tetap hanya bisa membaca.
- **Tiga tool MCP baru:**
  - `local_write`: membuat atau menimpa file teks, atau menambah teks di akhir file, maksimal
    200 KB. Hanya untuk ekstensi dokumen/data (txt, md, csv, json, html, ...), tidak untuk
    skrip. Isi lama disalin ke sampah lebih dulu.
  - `local_move`: memindah atau mengganti nama file dan folder. Tidak pernah menimpa file, tidak
    boleh mengubah ekstensi file, dan membuat folder tujuan yang belum ada.
  - `local_delete`: memindahkan file atau folder ke Sampah Reddie di PC itu (`~/.reddie/trash`),
    lalu menghapusnya permanen setelah 30 hari.
- **Bridge memeriksa ulang.** Reddie Bridge 1.1.0 menerima izin bersama folder di setiap poll dan
  menolak aksi yang izinnya mati. Aturan tambahan di bridge:
  - Path baru juga harus berada di dalam folder yang diizinkan (`checkNew`), tanpa bagian yang
    tersembunyi atau masuk deny list.
  - Folder yang diizinkan itu sendiri tidak bisa dipindah atau dihapus.
  - Folder yang berisi file tersembunyi atau rahasia (.env, kunci) tidak bisa dipindah atau
    dihapus.
- **Update bridge tanpa pairing ulang.** Installer menerima `update` sebagai pengganti kode
  pairing (`sh -s update`, atau `$env:REDDIE_CODE='update'`). Console menampilkan perintah ini
  jika versi bridge di PC lebih lama dari 1.1.0 dan ada izin yang menyala. Bridge versi lama
  menjawab "perintah tidak dikenal", dan server mengubah jawaban itu menjadi pesan agar pengguna
  memperbarui bridge.
- **Self-update otomatis ditolak.** Jika server boleh mengganti kode bridge sendiri, server yang
  dibobol bisa menjalankan kode di semua PC pengguna. Karena itu update tetap dijalankan
  pengguna sendiri.
- **UI:** kartu PC di halaman Local Connection punya tiga saklar. Menyalakan Hapus meminta
  konfirmasi. Aktivitas mencatat setiap aksi, termasuk yang ditolak, dan setiap perubahan izin.

## Tasks

- [x] Migrasi v35 `local_devices.perms_json`
- [x] `setPerms`, rute `PUT /api/local/devices/:id/perms`, izin dikirim di setiap poll
- [x] Tool `local_write`, `local_move`, `local_delete` dengan gating per PC dan per giliran
- [x] Reddie Bridge 1.1.0: write, move, remove, sampah 30 hari, cek ulang izin dan folder
- [x] Mode `update` di install.sh dan install.ps1
- [x] Saklar izin, peringatan versi, dan perintah update di halaman Local Connection; langkah di Tutorial
- [x] Tes `test/local-write.test.js`

## Acceptance Criteria

- [x] Izin mati berarti agent tidak bisa mengubah apa pun, dan penolakannya tercatat.
- [x] Izin edit menyala: agent bisa membuat dan mengubah file teks; isi lama ada di sampah.
- [x] Pindah tidak pernah menimpa file, tidak keluar dari folder yang diizinkan, dan tidak
      mengubah ekstensi.
- [x] Hapus memindahkan ke Sampah Reddie dan bisa dikembalikan.
- [x] Orang selain pemilik (WhatsApp/Telegram) tidak bisa mengubah file meski izin menyala.
- [x] Bridge lama memberi pesan update yang jelas.

## Automation Log

- 2026-12-03: dibangun. Gate: 366 tes lulus, QA PASS, security PASS (1 warning lama). UI dicek
  lewat Chrome headless (desktop 1440 px dan HP 390 px, tanpa overflow, tanpa error JS).
