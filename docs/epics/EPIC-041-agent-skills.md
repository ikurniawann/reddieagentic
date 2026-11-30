# EPIC-041: Skill & Koneksi per agent — bagian Skill

status: ready-for-qa
environment: dev
phase: 4
priority: P1
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Di kartu agent Multi Agent, pemilik memilih skill Hermes mana yang dipakai agent,
dan nanti juga koneksi yang boleh dipakai (Google, Notion, dan lainnya).

## Keputusan

- Skill dibaca dari `profiles/<profil>/skills/*/*/SKILL.md`. Hermes v0.23.5 punya 45 skill
  bawaan, dan statusnya ditentukan dari daftar kurasi (`lib/agent-capabilities.js`):
  - **siap** (11) dan **butuh Akses internet** (4): bisa disaklar;
  - **butuh koneksi** (`email-inbox-triage`, menunggu Google): mati;
  - **butuh terminal** (28): selalu mati. Skill ini menjalankan skrip, dan terminal
    sengaja tidak diberikan ke agent;
  - `hermes-agent`: selalu aktif.
  Skill baru di luar daftar dinilai otomatis: ada `scripts/`, kredensial wajib,
  `requires_toolsets: terminal`, atau hanya macOS berarti butuh terminal.
- Skill yang dimatikan ditulis ke `skills.disabled` dalam blok bertanda
  `# >>> reddie-skills` di config profil. Saat server start, skill yang butuh
  terminal dimatikan di semua profil.
- Profil yang dibuat dari console tidak pernah diisi skill bawaan oleh Hermes. App
  menyalin skill dari profil template (beserta `.bundled_manifest`) ke profil yang
  folder skill-nya kosong, saat server start dan saat agent baru dibuat.
- Koneksi melekat ke **akun pengguna** (seperti PC lokal). Google untuk tim dan
  pemakaian pribadi, bukan akun trial publik. Tab Koneksi sudah menampilkan
  rencananya; Google dikerjakan berikutnya.

## Tasks

- [x] **T-250** Katalog skill dan saklarnya (`skills`, `setSkill`, `seedSkills`), aturan terminal saat start.
- [x] **T-251** Route `GET/PUT /api/console-agents/capabilities/:id/skills` (tim: admin; trial: pemilik).
- [x] **T-252** Modal **Skill & Koneksi** di kartu agent, dengan nama dan penjelasan Bahasa Indonesia.
- [x] **T-253** Test (5 test di `test/agent-capabilities.test.js`).
- [ ] **T-254** Koneksi Google per akun (Gmail, Drive, Calendar, Docs, Sheets) lewat MCP app, menunggu OAuth Client.
- [ ] **T-255** Koneksi Notion.

## Automation Log

- 2026-11-30 Akses internet Reddie dinyalakan atas permintaan pengguna.
- 2026-11-30 Config semua profil di-backup ke `/mnt/hdd1/backup/agenticreddie/hermes-config-20261130-080759` sebelum blok skill ditulis. Setelah deploy: skill bawaan disalin ke `primmie-1908`, `batistuta-6722`, dan `batistuta-8dae`. Reddie dan Primmie: 16 dari 45 aktif; trial: 15 dari 44.
- 2026-11-30 Test: 296 lulus. QA PASS.
- 2026-11-30 Atas permintaan pengguna, setiap koneksi di tab Koneksi punya saklar per agent (EPIC-042, migrasi v26, tabel `agent_connections`). **PC lokal** langsung berlaku: kalau dimatikan, agent itu tidak pernah mendapat kunci PC, termasuk lewat Telegram dan WhatsApp. Defaultnya nyala, sesuai perilaku sebelumnya. Google, Notion, Microsoft 365, Canva, dan ClickUp/Asana/Trello menyimpan pilihannya dan aktif begitu koneksinya tersedia (default mati). Hanya admin (tim) atau pemilik agent (trial) yang bisa mengubahnya. Backup DB dibuat sebelum migrasi. Test: 298 lulus.
- 2026-11-30 Pengguna melihat label "Aktif", bukan saklar, karena memakai `demo@reddie.id` yang berperan member. Atas pilihan pengguna, akun demo dijadikan **admin**. Dicek lewat API: `canEdit` sekarang true.
- 2026-11-30 Keputusan owner: agent memperkenalkan diri memakai **AI dari WIT.ID** dan tidak pernah menyebut nama model atau penyedianya. Aturan tetap SOUL dipusatkan (`SOUL_RULES` di `lib/console-agents.js`) dan diperbarui di semua profil saat server start. Kalimat lama "tidak punya terminal atau internet" diganti "pakai hanya tool yang tersedia", karena internet kini per agent. SOUL di-backup sebelum diubah. Test: 299 lulus.
