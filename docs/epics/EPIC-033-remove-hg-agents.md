# EPIC-033: Hapus agent bawaan HG (Dave, Jaden, Joel, Dylan, Nana, Aurix)

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: agents
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-201 – T-205)

## Goal

Agent warisan HG Chat Center tidak lagi muncul di mana pun di deploy ini.
Reddie menjadi agent utama; agent lain dibuat tim lewat Multi Agent.

## Tasks

- [x] **T-201** `.env`: `CHAT_AGENTS=reddie`; `CHAT_WA_SUMMARY_AGENT=reddie` dan `CHAT_EVENT_AGENT=reddie` (ringkasan, agenda, laporan mingguan kini ditulis Reddie). `.env` lama disalin ke `data/.env.bak-<waktu>`.
- [x] **T-202** Profil Hermes `dave`, `jaden`, `joel`, `dylan`, `nana`, `aurix`: `unserve-profile` lewat `gateway.sock`, lalu folder dipindah ke `data/hermes/profiles/.deleted/` (bisa dikembalikan). `hermes-setup.sh` hanya membuat `reddie`.
- [x] **T-203** Aplikasi tim (`/`): daftar agent hanya Reddie dengan logo Reddie (`public/assets/agents/reddie.webp`, dari landing reddie.id); 26 teks "Aurix" menjadi "Reddie"; teks bawaan "Hi! I'm Dave" di `index.html` diganti; menu Virtual Office disembunyikan karena kantornya dibuat untuk lima agent HG.
- [x] **T-204** `test/ui.test.js` menyesuaikan agent awal (`AGENTS[0].id`).
- [x] **T-205** Uji browser `/console` dan `/`.

## Automation Log

- 2026-11-29 Permintaan owner: "nama nama seperti jaden, dave dll itu hapus saja". Aurix ikut dihapus karena namanya muncul di pilihan agent Schedule dan di banyak teks aplikasi tim; tugasnya dipindah ke Reddie.
- 2026-11-29 Data yang terikat sebelum dihapus: satu percakapan uji (milik admin) masing-masing dengan Dave, Joel, Nana; satu laporan Aurix; tidak ada file, jadwal, atau konteks agent. Percakapan dan laporan itu tetap tersimpan dan bisa dibaca; pesan baru ke agent yang sudah dihapus akan gagal karena profil Hermes-nya tidak ada.
- 2026-11-29 `CHAT_AGENTS` default di `server.js` (`dave,jaden,joel,dylan,nana`) tidak diubah, karena kode ini juga dipakai deploy HG asli. Yang berubah hanya `.env` deploy ini. Test memakai `CHAT_AGENTS` sendiri.
- 2026-11-29 `public/office.js` dan `office3d.js` masih berisi kelima agent HG. Halaman itu tidak lagi bisa dibuka dari menu aplikasi tim; hash `#office` masih bisa membukanya.
- 2026-11-29 Uji: `/console` (Beranda, Chat, Multi Agent, Schedule, Data Room) tanpa nama HG; pilihan agent di Jadwal baru hanya "Reddie"; chip Data Room "Semua | Reddie | Primmie"; Reddie tetap menjawab. Aplikasi tim: tidak ada nama HG yang terlihat, sidebar hanya Reddie, menu Virtual Office tersembunyi, 0 error. `/p/dave` dan `/p/aurix` di Hermes → 404; `/p/reddie` dan `/p/primmie-1908` → 200. Hermes tidak di-restart.
- 2026-11-29 Catatan proses: satu deploy berjalan saat satu test UI lama masih gagal (rantai perintah tidak berhenti karena `grep` sukses). Yang gagal hanya ekspektasi test terhadap `switchAgent('dave')`; test disesuaikan dan seluruh 251 test lolos setelahnya.

## Dependencies

- EPIC-026 (Hermes container), EPIC-030 (agent console), EPIC-032 (folder Data Room).
