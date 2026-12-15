# agenticreddie (deploy di server ini)

Instance HG Chat Center dari repo `ikurniawann/reddieagentic` (salinan
`ilhamwit/hgchatvirtual`). Cara kerja aplikasinya ada di `README.md`.

- Kategori: apps
- Port host: 4010 (`127.0.0.1:4010`)
- Domain: https://agenticreddie.reddie.id (cloudflared, ingress di /etc/cloudflared/config.yml)
- Repo/git: https://github.com/ikurniawann/reddieagentic (branch `main`)
- Image: `agenticreddie:20261129` (build dari `Dockerfile`)
- Volume: `./data` (bind ke `/app/data`)
- Database: SQLite `data/chat-center.db`
- Upload: `data/media`
- Backup: `data/backups` untuk snapshot aplikasi; salinan manual di `/mnt/hdd1/backup/agenticreddie` (jadwal belum diatur)
- Dibuat: 2026-11-29

## Jalankan

    cd /mnt/hdd1/project/apps/agenticreddie && project-up
    /mnt/hdd2/deploy/apps/agenticreddie/deploy.sh

## Stop

    cd /mnt/hdd1/project/apps/agenticreddie && docker compose down

## Setelah mengubah kode

    cd /mnt/hdd1/project/apps/agenticreddie && docker compose build && project-up

## Akun

Akun awal `admin`. Password sementaranya ada di `data/admin-initial-password.txt`
(mode 600). Ganti setelah login pertama, lalu hapus file itu.

    docker compose exec app node scripts/users.js list
    docker compose exec -T app node scripts/users.js reset-password admin < file-berisi-password

## Hermes (container khusus project, EPIC-026)

Chat memakai Hermes Agent di container `agenticreddie-hermes-1`
(`nousresearch/hermes-agent:v0.23.5`), terpisah dari Hermes di host.

- Data: `./data/hermes` (config, profil, memori, sesi), plus `./data/media` di `/app/data/media`
  (folder file Data Room, path sama dengan container app; EPIC-029).
- Tidak ada port ke host. Hanya service `app` yang menjangkau `http://hermes:8642`.
- Profil agent: `reddie` (agent utama, juga menulis ringkasan dan laporan) plus
  profil buatan halaman Multi Agent, dilayani satu gateway lewat `/p/<profil>/`
  (`gateway.multiplex_profiles`). Agent HG lama dihapus 2026-11-29 (EPIC-033).
- Kunci: `data/hermes/.env` dan `data/hermes/profiles/<profil>/.env` (mode 600).
  `API_SERVER_KEY` di sana sama dengan `HERMES_API_KEY` di `.env` project.
- Model: `deepseek-v4-flash`. Kunci `DEEPSEEK_API_KEY` disalin dari `~/.hermes/.env`.
- Tool untuk API server: `file`, `memory`, `skills`, `todo`, `session_search`.
  Terminal, browser, web, dan eksekusi kode DIMATIKAN per profil. Bawaan Hermes
  adalah semua tool, jadi profil baru wajib lewat skrip setup.
- Tool `file` boleh menulis hanya di `/opt/data` dan `/app/data/media`
  (`HERMES_WRITE_SAFE_ROOT`). Agent bisa membaca dan mengubah semua file Data Room,
  termasuk file privat akun lain (keputusan owner, EPIC-029).
- Deploy yang membuat ulang service `hermes` memutus chat yang sedang berjalan.
  Pengguna melihat "Hermes tidak bisa dihubungi" dan perlu menekan Coba lagi.

Menyiapkan atau memperbaiki (aman diulang):

    cd /mnt/hdd1/project/apps/agenticreddie && project-up
    /mnt/hdd2/deploy/apps/agenticreddie/hermes-setup.sh

Memeriksa:

    curl -s https://agenticreddie.reddie.id/healthz          # hermes: ok
    docker compose exec hermes hermes -p dave tools list --platform api_server
    docker compose logs hermes --tail 80

## Console untuk akun login (EPIC-027)

`https://agenticreddie.reddie.id/console` memakai desain yang sama dengan `/trial`,
tetapi percakapan "Reddie Console" memanggil agent sungguhan (profil Hermes
`reddie`) lewat `/api/conversations`. Halaman lain di console masih data contoh.

- Butuh login. Tanpa login dialihkan ke `/login`.
- Aktif hanya bila `CHAT_CONSOLE_AGENT` (default `reddie`) ada di `CHAT_AGENTS`.
- Kode chat: `trial/live-chat.js`, disisipkan oleh `scripts/build-trial-page.js`.
- `/trial` publik tetap simulasi: tanpa kunci login, halaman tidak memanggil API.
- Yang sudah sungguhan di `/console`: Chat Agent (EPIC-027), Schedule (EPIC-028),
  Data Room (EPIC-029), Multi Agent (EPIC-030). Halaman lain masih data contoh.
- Agent buatan admin di Multi Agent adalah profil Hermes sendiri (tabel
  `console_agents`, kolom `profile`). Aplikasi menyalin `config.yaml` dan `.env`
  dari profil `reddie`, menulis SOUL, lalu memanggil `serve-profile` di
  `data/hermes/gateway.sock`. Tidak ada restart. Profil yang dihapus dipindah ke
  `data/hermes/profiles/.deleted/`.
- Backup sebelum migrasi skema: `docker compose exec app node scripts/backup.js`,
  lalu salin file terbaru dari `data/backups/` ke `/mnt/hdd1/backup/agenticreddie/`.

## Trial console (EPIC-025)

Pengunjung reddie.id mengisi Nama, No HP, Email di bagian Contact, lalu dialihkan
ke `https://agenticreddie.reddie.id/trial` (demo simulasi dari `trial/console.html`).

- Lead tersimpan di reddie.id (`reddie-api`, tab admin "Pesan masuk"), bukan di sini.
  No HP ada di kolom pesan, diawali `[Trial Agent Console]`.
- `/trial/start` hanya menerima kiriman form dari origin di `CHAT_TRIAL_ORIGINS`.
- Kunci cookie: `data/trial.key`. Menghapusnya lalu restart mengakhiri semua sesi trial.
- Mengganti desain: taruh file baru di `trial/reddie-agent-dashboard.src.html`, lalu

      node scripts/build-trial-page.js trial/reddie-agent-dashboard.src.html
      docker compose build && project-up

- Sumber landing: `/home/wit/docker-infra/landing` (`index.html`, `style/script.js`).
  Cadangan sebelum diubah: `/mnt/hdd1/backup/reddie-landing/`.

## Akun trial dari reddie.id (EPIC-034)

Formulir di reddie.id membuat akun trial dan membuka `/console` sungguhan.
Akun trial: 7 hari, 50 pesan/hari, maks. 3 agent; data dan agent terpisah dari
tim, di container `hermes-trial` (data `data/hermes-trial`, file `data/media-trial`).

- Menyiapkan Hermes trial: `HERMES_SERVICE=hermes-trial HERMES_DATA_SUBDIR=hermes-trial /mnt/hdd2/deploy/apps/agenticreddie/hermes-setup.sh`
- Menonaktifkan akun trial: `docker compose exec app node scripts/users.js disable <username t-…>`
- Login Google (aktif bila diisi): buat OAuth Client (Web) di Google Cloud Console dengan
  redirect URI `https://agenticreddie.reddie.id/auth/google/callback`, lalu isi di `.env`:
  `CHAT_GOOGLE_SSO_CLIENT_ID=` dan `CHAT_GOOGLE_SSO_CLIENT_SECRET=`, kemudian `project-up`.

## Verifikasi email pendaftar (EPIC-035)

Mati sampai Resend diatur; selama mati, pendaftaran langsung membuka `/console`.
Setelah aktif: formulir reddie.id → email "Verifikasi email" → halaman
"Buat password" (`/verify`) → halaman login → `/console` (wizard mulai dari agent).

1. Di resend.com, tambahkan domain pengirim (mis. `reddie.id`) dan pasang
   record DNS yang diminta sampai statusnya Verified.
2. Buat API key (izin Sending), lalu isi sendiri di `.env` server:
   `CHAT_RESEND_API_KEY=re_…` dan `CHAT_MAIL_FROM=Reddie <halo@reddie.id>`.
3. `project-up`.

- Tautan berlaku 24 jam dan sekali pakai. Daftar ulang dengan email yang sama
  mengirim tautan baru (paling cepat satu menit sekali).
- Email gagal terkirim tercatat di audit (`trial_verify_mail_failed`) dan log app.

## Local Connection (EPIC-036)

Agent membaca file di PC pengguna yang sedang chat lewat Reddie Bridge. Fitur ini hanya
untuk akun tim dan hanya membaca.

- Nyala dengan `CHAT_LOCAL=on` (sudah di `docker-compose.yml`).
- Saat start, aplikasi membuat `data/local-mcp.key` dan menambahkan blok
  `reddie_local` (di antara penanda `# >>> reddie-local`) ke
  `data/hermes/profiles/*/config.yaml`. Hermes baru memuatnya setelah restart:
  `docker compose restart hermes`. Restart ini memutus chat yang sedang berjalan,
  jadi lakukan saat sepi.
- Pengguna memasang bridge dari halaman Local Connection di console. Perintahnya
  `curl -fsSL https://agenticreddie.reddie.id/local/install.sh | sh -s RD-…`
  (macOS/Linux) atau `$env:REDDIE_CODE='RD-…'; irm …/local/install.ps1 | iex`
  (Windows). Untuk menghapus: `~/.reddie/uninstall.sh` atau
  `%LOCALAPPDATA%\Reddie\uninstall.ps1`.
- `/mcp/local` menolak request lewat tunnel Cloudflare dan request tanpa header
  rahasia. Jangan buka port 4010 ke luar.

## Telegram (EPIC-037)

Setiap akun menghubungkan bot Telegram miliknya di halaman Telegram Integrations.
Hermes tidak perlu diatur apa pun.

- Aktif secara default. Matikan dengan `CHAT_TELEGRAM=off`.
- Server harus bisa menghubungi `https://api.telegram.org` (keluar saja; tidak
  ada webhook atau port masuk).
- Token bot dienkripsi dengan `data/telegram.key`. Kunci ini ikut di backup folder
  `data/`. Tanpa kunci itu, semua bot harus dihubungkan ulang.

## WhatsApp (EPIC-039)

Setiap akun menautkan satu nomor WhatsApp khusus bot lewat QR di halaman WA
Integrations.

- Service `wa` (`wa/`) menjalankan bridge WhatsApp Hermes per akun. Build dengan
  `docker compose build wa`. Sesi WhatsApp tersimpan di `data/wa/<userId>/`.
- App memanggil `CHAT_WA_URL=http://wa:4020` dengan rahasia `data/wa/.secret`.
  Kalau `CHAT_WA_URL` kosong, fitur ini mati.
- Batas akun per server: `CHAT_WA_MAX_ACCOUNTS` (default 20). Setiap akun yang
  tertaut memakai satu proses Node, sekitar 100 MB.
- Memakai library tidak resmi (Baileys). Pakai nomor khusus bot, karena WhatsApp
  bisa memblokir nomor yang terlihat seperti bot.

## Video tutorial

Pipeline video tutorial (subtitle saja, tanpa VO) ada di [`tutorial-video/`](tutorial-video/README.md). Render di server ini selalu lewat `tutorial-video/render.sh` (CPU dan memori dibatasi).
