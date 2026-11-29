# EPIC-032: Folder Data Room yang diatur tim, dan folder otomatis per agent

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-195 – T-200)

## Goal

Tim bisa membuat, mengganti nama, dan menghapus folder di Data Room. Setiap
agent yang dibuat di Multi Agent otomatis punya folder sendiri, dan file yang
dibuat agent itu masuk ke foldernya.

## Tasks

- [x] **T-195** Migrasi v20: tabel `dataroom_folders` untuk folder buatan tim.
- [x] **T-196** `lib/dataroom-folders.js`: tiga jenis folder (agent tim dari `CHAT_AGENTS`, agent console dari `console_agents.profile`, folder buatan tim), `ids()` sebagai satu-satunya daftar yang dipakai semua pemeriksaan file.
- [x] **T-197** Rute `GET/POST /api/dataroom/folders`, `PATCH/DELETE /api/dataroom/folders/:id`. Membuat: semua akun. Ubah nama dan hapus: pembuat atau admin. Hapus hanya folder kosong.
- [x] **T-198** Unggahan, lampiran chat, dan rute file menerima folder mana pun di `ids()`; giliran chat agent console menyimpan file di folder agent itu.
- [x] **T-199** Agent console baru → direktori foldernya dibuat. Agent dihapus → folder yang berisi file tetap ada sebagai folder biasa "Nama (agent dihapus)"; folder kosong ikut hilang.
- [x] **T-200** `test/dataroom-folders.test.js` (3 test); halaman Data Room: chip folder dari server, "Folder baru", "Ubah nama", "Hapus folder"; uji browser.

## Acceptance Criteria

- Folder baru langsung bisa dipakai untuk unggah dan "Tanya agent".
- Folder berisi file tidak bisa dihapus; file tidak pernah ikut terhapus bersama folder.
- Agent baru punya folder bernama sama dengan agent; file buatannya masuk ke sana.
- Folder agent tim dan agent console tidak bisa diganti nama atau dihapus dari Data Room.

## Automation Log

- 2026-11-29 Permintaan owner: "folder Data Room bisa kita atur, tapi setiap membuat agent baru otomatis ada folder agent tersebut". Sebelumnya folder = daftar agent tetap di `CHAT_AGENTS`, sehingga agent buatan `ilham` ("Primmie") tidak punya folder dan file-nya masuk folder Reddie.
- 2026-11-29 Folder tetap berupa direktori `<media>/<id>/<orang>/` seperti folder agent, supaya File Agent di aplikasi tim, Hermes (mount yang sama), dan pemeriksaan path yang sudah ada tetap berlaku. Yang berubah hanya daftar id yang diizinkan: dari `CHAT_AGENTS` menjadi `folders.ids()`. `/api/agents` untuk aplikasi tim tidak berubah, jadi folder tidak muncul sebagai agent di sana.
- 2026-11-29 Id folder buatan tim berawalan `f-` (mis. `f-kontrak-klien-1a2b`), jadi tidak bisa bentrok dengan nama profil agent. Nama folder unik tanpa memandang huruf besar-kecil.
- 2026-11-29 Membuat folder dibolehkan untuk semua akun, karena unggah juga untuk semua. Mengubah dan menghapus dibatasi pada pembuat atau admin.
- 2026-11-29 Deploy: backup `chat-center-20261129-231351.db` (skema v19) ke `/mnt/hdd1/backup/agenticreddie/`; skema v20; hanya container aplikasi yang di-restart (pesan terakhir `ilham` 20 menit sebelumnya).
- 2026-11-29 Uji browser dengan akun admin: chip menampilkan agent tim, Reddie, dan Primmie; folder "Harga UJI" dibuat dan langsung terpilih; unggah ke folder itu; hapus folder berisi ditolak ("folder masih berisi 1 file"); ganti nama; hapus file lalu folder; agent "Folderie UJI" dibuat → foldernya muncul; agent dihapus (tanpa file) → foldernya hilang. Satu-satunya error di console browser adalah 409 dari penolakan hapus yang memang diuji.

## Dependencies

- EPIC-029 (Data Room), EPIC-030 (agent console).
