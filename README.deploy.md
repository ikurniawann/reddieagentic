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
- Backup: `data/backups` untuk snapshot aplikasi; dump ke `/mnt/hdd1/backup/agenticreddie` (jadwal belum diatur)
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

## Hermes (belum tersambung)

Chat butuh Hermes API server. `.env` mengarah ke `http://host.docker.internal:8642`
dengan `HERMES_API_KEY` acak. Agar agent menjawab:

1. Jalankan Hermes API server di host pada alamat yang bisa dijangkau container
   (127.0.0.1 saja tidak cukup untuk jaringan bridge Docker).
2. Samakan `API_SERVER_KEY` tiap profil Hermes dengan `HERMES_API_KEY` di `.env`.
3. Isi `CHAT_AGENTS` di `.env` dengan nama profil yang ada, lalu `project-up`.

Sampai itu selesai `/healthz` menjawab 503 (`hermes: unreachable`). Healthcheck
container memakai `/login`, jadi container tetap berstatus healthy.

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
