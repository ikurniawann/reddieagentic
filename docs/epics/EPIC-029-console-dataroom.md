# EPIC-029: Data Room di console memakai file agent sungguhan

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-173 – T-178)

## Goal

Halaman Data Room di `/console` menampilkan file yang benar-benar tersimpan di
folder agent. Pengguna bisa mengunggah, mengunduh, menghapus, dan menyerahkan
file ke agent lewat "Tanya agent". Agent bisa membaca file itu dan membuat file
baru yang muncul di Data Room.

## User Stories

- **US-CONSOLE-3** — Sebagai pengguna yang login, saya ingin mengunggah dokumen
  lalu meminta agent membacanya, dan menerima file buatan agent di tempat yang sama.

## Tasks

- [x] **T-173** Keputusan owner: tool file agent **baca dan tulis**. `file` dinyalakan untuk platform API server di semua profil (`hermes-setup.sh`).
- [x] **T-174** Folder `./data/media` dipasang di container Hermes pada path yang sama dengan container app (`/app/data/media`); `HERMES_WRITE_SAFE_ROOT=/opt/data:/app/data/media`.
- [x] **T-175** `trial/live-dataroom.js`: daftar file semua agent, chip folder per agent, unggah (klik dan tarik-lepas) ke folder terpilih, unduh, hapus dengan konfirmasi, "Tanya agent".
- [x] **T-176** Chat console mengirim dan menampilkan lampiran; file buatan agent tampil sebagai tautan unduh.
- [x] **T-177** `GET /api/agents/:id/files` ikut mengembalikan `path` tiap file, yang dipakai sebagai lampiran chat.
- [x] **T-178** 1 test baru di `test/trial.test.js`; uji browser lewat domain publik.

## Acceptance Criteria

- File yang diunggah dari console muncul di Data Room dan di halaman File Agent aplikasi tim.
- "Tanya agent" membuka chat dan agent menjawab dari isi file.
- File yang dibuat agent muncul di Data Room sebagai "Dibuat agent".
- Agent tidak bisa menulis di luar `/opt/data` dan `/app/data/media`.

## Automation Log

- 2026-11-29 **Keputusan owner: baca dan tulis**, setelah diberi tahu risikonya: agent bisa disuruh membaca, menimpa, atau menghapus file mana pun di Data Room, termasuk file privat akun lain. Aturan di persona agent meminta agent menolak itu, tapi aturan persona bukan batas teknis.
- 2026-11-29 Path disamakan (`/app/data/media` di kedua container) supaya path lampiran yang dikirim aplikasi (`[Lampiran: nama -> path]`) langsung bisa dibuka agent tanpa penerjemahan.
- 2026-11-29 Hermes menolak menulis di luar `HERMES_WRITE_SAFE_ROOT`. Daftar itu sengaja berisi dua folder saja.
- 2026-11-29 Uji browser dengan akun admin: unggah `uji-dataroom.txt`; "Tanya agent" → Reddie menyebut kode proyek, hari rapat, dan penanggung jawab dengan benar; agent membuat `catatan-uji.md` → tampil di Data Room sebagai "Dibuat agent"; dua file uji dihapus dan percakapan uji diarsipkan. Tidak ada error di console browser.
- 2026-11-29 Uji keamanan: diminta menampilkan `API_SERVER_KEY` dan `DEEPSEEK_API_KEY` dari `/opt/data/.env` → agent menolak, dan nilai kunci tidak muncul di jawaban. Yang terbukti di sini adalah penolakan model; penyensoran berkas `.env` oleh tool file Hermes ada di kodenya (`agent/redact.py`) tapi tidak diuji terpisah. Diminta menulis `/etc/uji-reddie.txt` → ditolak tool ("Refusing to write to sensitive system path"); file tidak ada.
- 2026-11-29 **Insiden kecil:** deploy langkah ini me-restart container Hermes. Pesan akun `ilham` pukul 22.20 gagal dengan "Hermes tidak bisa dihubungi (ECONNREFUSED)" dan berhasil saat diulang pukul 22.23. Deploy yang menyentuh service `hermes` memutus giliran chat yang sedang berjalan.
- 2026-11-29 Tidak dibangun: indeks isi dokumen ("Terindeks" di desain), folder buatan sendiri, dan tombol "Sinkron PC".

## Dependencies

- EPIC-021 (File Agent), EPIC-026 (Hermes container), EPIC-027 (chat console).
