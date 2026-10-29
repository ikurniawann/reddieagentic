# EPIC-008: Menu WhatsApp

status: ready-for-qa
environment: dev
phase: 2
priority: P1
area: Frontend
retries: 0
prd: ../product/PRD.md
stories: -
tasks: T-041 … T-045

## Goal

Bagian **WhatsApp** di sidebar HG Chat dengan tiga menu langsung (tanpa
dropdown): Pilih Group, Summary Chat, dan Koneksikan WA. (Awalnya grup
"WhatsApp Agent" dengan 4 submenu termasuk Inbox; diubah atas permintaan user.) Tahap pertama hanya
kerangka menu dan halaman placeholder; **detail tiap fitur akan dijelaskan
user** dan dipecah jadi task setelahnya.

Konteks teknis untuk nanti: Hermes sudah menjalankan WhatsApp bridge
(`scripts/whatsapp-bridge/bridge.js`, port 3010, sesi di
`~/.hermes/whatsapp/session`, mode bot) sebagai bagian dari `hermes-gateway`.

## User Stories

- **US-WA-1** — Sebagai anggota tim, saya ingin menu WhatsApp Agent di sidebar, supaya semua fitur WhatsApp ada di satu tempat.
- **US-WA-2..5** — _menunggu penjelasan user untuk tiap submenu._

## Tasks

### Kerangka menu

- [x] **T-041** Grup sidebar "WhatsApp Agent" (bisa dibuka/tutup) dengan 4 submenu; tiap submenu membuka halaman sendiri menggantikan panel riwayat + chat, dengan judul, deskripsi singkat, dan status "Segera hadir"; alamat `#wa-connect`, `#wa-groups`, `#wa-inbox`, `#wa-summary` bertahan saat reload; kembali ke chat lewat "Chat & Discussion" atau memilih agent.

### Fitur (detail menyusul dari user)

- [x] **T-042** Koneksikan WA — status nomor WhatsApp Hermes + pairing QR dari web ke sesi pending; pemasangan & restart Hermes lewat `scripts/wa-apply.sh` (dijalankan manusia), dengan backup dan rollback.
- [x] **T-043** Pilih Group — daftar grup dari arsip grup bridge Hermes (nama dari bridge) → chat read-only.
- [x] ~~**T-044** Inbox~~ — dibatalkan oleh user (2026-10-18), menu dihapus.
- [x] **T-045** Summary Chat — grup + rentang tanggal → ringkasan Markdown oleh Aurix (tetap; awalnya agent pilihan, default Dave) oleh agent Hermes, tersimpan dengan riwayat.

## Acceptance Criteria

**Epic-level**

- Keempat submenu bisa dibuka dari sidebar dan kembali ke chat tanpa reload.
- (Fitur) ditentukan setelah user menjelaskan detailnya.

**Per-task**

- **T-041** — menu tampil di sidebar; klik submenu menampilkan halamannya dan menandai item aktif; reload di `#wa-inbox` membuka Inbox lagi; klik "Chat & Discussion" atau agent kembali ke chat; chat yang sedang berjalan tidak terganggu.

## Automation Log

- 2026-10-18 Epic dibuat atas permintaan user: menu WhatsApp Agent + 4 submenu, kerangka dulu; detail fitur menyusul — on-progress
- 2026-10-18 T-041: grup sidebar "WhatsApp Agent" (di atas Tools, bisa dibuka/tutup, chevron, aria-expanded) dengan 4 submenu → halaman placeholder (breadcrumb, ikon, badge "Segera hadir", deskripsi singkat) yang menggantikan panel riwayat + chat; `#wa-connect|groups|inbox|summary` dibuka lagi saat reload; "Chat & Discussion", menu lain, atau memilih agent kembali ke chat (turn yang sedang berjalan tetap tersimpan di server). Hanya frontend (`public/`), tidak perlu restart. 4 test wiring (`test/ui.test.js`), total 55 PASS. Belum dilihat di browser oleh agent (tidak ada browser di server) — done
- 2026-10-18 T-042..T-045 menunggu penjelasan detail dari user — on-progress
- 2026-10-18 T-042 Koneksikan WA — permintaan user: pairing QR WhatsApp Hermes dari web, termasuk ganti nomor. Riset: WhatsApp Hermes milik profil default (bot mode, bridge :3010, sesi ~/.hermes/whatsapp/session); bridge punya mode `--pair-only --pair-json` (dipakai dashboard Hermes, yang tidak berjalan); Hermes tidak punya operasi ganti nomor (start pairing dengan creds lama = langsung "connected"). Desain pertama (web me-restart hermes-gateway) DITOLAK classifier keamanan (Production Deploy / Interfere With Workloads); user memilih desain aman — info
- 2026-10-18 T-042 implementasi: `lib/whatsapp.js` (status bridge + akun dari creds.json, pairing ke staging `session.pairing-*` → `session.pending` setelah scan, QR → SVG memakai encoder qrcode-terminal milik bridge Hermes, satu pairing sekaligus, kedaluwarsa 3 menit, batal, bersih-bersih staging saat start, proses pairing dihentikan saat server berhenti); API `GET /api/wa/status`, `POST/DELETE /api/wa/pair` (semua user login, keputusan user); audit `wa_pair_started|scanned|cancelled|failed`. `scripts/wa-apply.sh` (manusia): tampilkan lama→baru, konfirmasi (EOF = tidak), stop gateway, sesi lama → `.bak-<waktu>`, pasang baru, start, tunggu bridge connected sebagai akun baru (90 dtk), rollback otomatis bila gagal, audit `wa_number_changed|wa_apply_failed`. UI: kartu nomor aktif + status bridge, kartu "nomor baru siap" + perintah + tombol Salin, area QR + langkah scan, Batal; polling 2 dtk saat pairing. Juga: `hashchange` diikuti (back/forward). 12 test baru dengan bridge/systemctl/health palsu (2 bug ditemukan & diperbaiki: prompt EOF keluar diam-diam; cwd bridge), total 67 PASS. Screenshot UI via Chromium bawaan Hermes (sandbox, bridge palsu): menu, QR, nomor siap — tampil benar. Belum: uji scan sungguhan oleh user — implemented
- 2026-10-18 T-043/T-045 — permintaan user: Pilih Group = daftar grup bot → chat read-only; Summary Chating = grup + rentang tanggal → ringkasan. Riset: bridge Hermes punya arsip grup opt-in (`WHATSAPP_GROUP_ARCHIVE`) yang ternyata sudah aktif (15 pesan, 2 grup sejak 21:17), group_policy open + require_mention; nama grup lewat bridge `GET /chat/<id>`; cron Hermes `wa-group-summary` sudah ada. Keterbatasan disampaikan & disetujui: riwayat sejak arsip aktif, balasan bot tidak diarsip (bridge melewati fromMe di grup), media hanya label, grup muncul setelah pesan pertama. Keputusan user: semua user login boleh membaca semua grup; agent peringkas bisa dipilih, default Dave — info
- 2026-10-18 T-043/T-045 implementasi: migrasi 4 (`wa_messages` + unique dedup, `wa_groups`, `wa_archive_state` dengan offset+inode+hash kepala file, `wa_summaries`); `lib/wa-archive.js` (indeks inkremental hanya-baca, baris setengah ditulis ditunda, rotasi aman; nama grup dari bridge di-cache 6 jam; halaman pesan newest-first + hasMore; ringkasan latar belakang via `lib/gateway.js` dengan sesi Hermes `hgchat-wasum-<id>-<n>`, map-reduce per 20k karakter, prompt melarang tool & kirim pesan, maks 92 hari/5000 pesan, satu proses per grup, yang terputus restart ditandai gagal). API `GET /api/wa/groups`, `GET /api/wa/groups/:id/messages`, `GET|POST /api/wa/summaries`, `GET /api/wa/summaries/:id`. UI: daftar grup + chat read-only gaya WhatsApp (pemisah hari, warna pengirim, label media, link, muat lebih lama, refresh 15 dtk); form ringkasan (grup, dari/sampai, agent) + hasil Markdown + riwayat. Renderer Markdown umum diperbaiki: heading `#..####` dan list di tengah blok (juga memperbaiki balasan agent di chat). 7 test baru (temuan: rotasi file bisa memakai ulang inode → ditambah hash kepala file), total 74 PASS; migrasi v3→v4 diuji pada salinan DB production; screenshot dengan data contoh — done
- 2026-10-18 Tindak lanjut user untuk Pilih Group: (1) `@110935482048547` → ternyata LID bot (mention WhatsApp memakai LID); kini mention diganti nama: bot dari creds.json (me.lid → "Rederp"), anggota lewat `lid-mapping-<lid>_reverse.json` → nomor → nama pengirim terakhir; (2) balasan bot kini ditampilkan: dibaca hanya-baca dari `~/.hermes/state.db` (sesi WhatsApp grup, assistant final), diimpor inkremental ke `wa_messages` (from_me=1), tampil di kanan + ikut dalam ringkasan sebagai "(bot)"; (3) tombol ↻ Refresh + "Diperbarui jam" di header chat. Data asli (memori, read-only): 7 balasan bot, mention jadi @Rederp/@Cahyo Febrianto. Kiriman cron Hermes tidak tersedia (deliveries.db tanpa target/isi). 2 test baru, total 76 PASS — done
- 2026-10-18 Rilis Pilih Group + Summary Chating + tindak lanjut (mention/balasan bot/refresh): restart oleh user 23:40:53 (PID 319708), schema v4, `/healthz` ok. Data production: HG Bot Testing 19 pesan (6 balasan bot), WIT. Surabaya - Strategic 4 pesan (1 balasan bot); nama grup dari bridge; user ilham sudah membuka halaman grup (200) — done
- 2026-10-18 Permintaan user: sidebar tanpa dropdown — bagian "WhatsApp" berisi Pilih Group, Summary Chat (dulu "Summary Chating"), Koneksikan WA, langsung tampil seperti menu lain; Inbox dihapus (T-044 batal). Dihapus juga: grup "WhatsApp Agent" yang bisa dibuka/tutup, kartu placeholder "Segera hadir", dan CSS-nya; breadcrumb jadi "WhatsApp / …"; `#wa-inbox` lama kini kembali ke chat. Hanya frontend (tanpa restart). Test UI ditulis ulang untuk struktur baru (urutan, tanpa dropdown/Inbox/placeholder); screenshot dicek — done
- 2026-10-18 Status → ready-for-qa: semua menu live; QA tersisa = uji ganti nomor WhatsApp sungguhan lewat Koneksikan WA + `wa-apply.sh` — ready-for-qa
- 2026-10-18 Permintaan user "UI dirapikan" (Summary Chat): tombol keluar dari kartu (5 kolom dipaksa satu baris) → formulir jadi Grup lebar penuh + info "N pesan · data sejak … · N anggota", lalu Dari/Sampai/Agent, lalu chip rentang cepat (Hari ini / 7 hari / 30 hari, chip aktif mengikuti tanggal) + tombol di kanan; catatan keterbatasan satu baris kecil; riwayat jadi kartu yang jelas bisa diklik dengan pill status berwarna, waktu dibuat, dan panah; kartu hasil punya Salin (Markdown) + Tutup; satu kolom di layar sempit. Hanya frontend. Screenshot dicek di 1440 px dan 1000 px — done
- 2026-10-18 Permintaan user: ringkasan tidak perlu pilih agent — selalu oleh **Aurix**. Hermes: profil `aurix` diberi `API_SERVER_KEY` yang sama (backup `.env` di `~/.hermes/backups/pre-aurix-key-20261018-235112`); langsung berlaku tanpa restart Hermes (`/p/aurix/v1/models` 401 → 200), uji balasan Aurix: "Aurix". Chat Center: agent ringkasan jadi konfigurasi server `CHAT_WA_SUMMARY_AGENT` (default `aurix`), `agentId` dari browser diabaikan, validasi agent dihapus; UI: dropdown Agent dihapus, Dari/Sampai dua kolom, keterangan "Diringkas oleh Aurix" di samping tombol; nama agent di riwayat ditampilkan "Aurix". Ringkasan lama tetap tercatat dengan agent aslinya (Dave). Test diperbarui (agent dari browser diabaikan → /p/aurix), 76 PASS — done
- 2026-10-19 Pemilik mengeluarkan bot dari grup "WIT. Surabaya - Strategic", tapi grupnya
  tetap di daftar. Bridge tidak bisa dipakai untuk mendeteksi bot keluar: `GET /chat/<id>`
  menelan error `groupMetadata` dan saat itu gagal juga untuk "HG Bot Testing" yang botnya
  masih ada. Jadi dibuat manual: admin bisa "Hapus dari daftar" (Pilih Group dan panel
  Aurix di Virtual Office), opsional "Hapus juga riwayat pesannya" (permanen). Skema v12:
  `wa_groups.hidden_at/hidden_by/purged_before`. Grup tersembunyi kembali sendiri bila ada
  pesan yang lebih baru (bot dimasukkan lagi); pesan yang dihapus tidak diimpor ulang walau
  file arsip dibaca ulang (rotasi). Audit `wa_group_hidden` / `wa_group_purged`. Data di
  Chat Center saja; file arsip Hermes tidak diubah. Tes: hide/unhide/purge + rotasi, API
  403 untuk member. Tes 154/154, gates PASS.

- 2026-10-29 T-122 — permintaan user: Aurix di grup WA tidak bisa menjawab "di sini ada siapa
  aja?". Akar masalah: gateway Hermes hanya meneruskan JID grup ke agent (chatName berisi angka
  ID grup, bukan nama), tanpa daftar anggota, dan mention sampai sebagai LID mentah
  (`@88411935400179`). Solusi tanpa mengubah kode Hermes: plugin Hermes
  `deploy/hermes/plugins/wa-group-context` (hook `pre_llm_call`, hanya-baca). Pada giliran grup
  WhatsApp, plugin menambahkan nama grup dan anggotanya ke pesan user: ID anggota dari bridge
  `GET /chat/<jid>` (cache 5 menit, list lama dipakai bila bridge gagal, fallback = yang pernah
  bicara di arsip), LID → nomor dari `lid-mapping-*_reverse.json`, nama dari senderName terbaru
  di arsip grup, bot dari `creds.json` ("ini kamu"). Nomor penuh tidak pernah ditampilkan
  (anggota tanpa nama: "nomor berakhiran XXXX"); nama dibersihkan dan ditandai sebagai label,
  bukan instruksi. Dikirim sekali per sesi, lagi bila daftar berubah, dan tiap 15 giliran.
  Pemasangan oleh pemilik: `bash scripts/install-wa-group-context.sh` (salin plugin, pratinjau
  per grup, `hermes plugins enable`, konfirmasi restart hermes-gateway). Tes: 7 unittest Python
  (dijalankan juga lewat `test/wa-group-context.test.js`), uji loader plugin Hermes asli di
  HERMES_HOME uji terhadap bridge live (grup "Management HG": Cahyo Febrianto, Ilham Kurniawan,
  Irfan Arsandi, Yanata Chandra, AURIX), `hermes plugins doctor` OK. Gates 193/193. Belum aktif
  sampai pemilik menjalankan skrip pasang. Keterbatasan: anggota yang belum pernah kirim pesan
  sejak arsip aktif tanpa nama; info admin tidak tersedia — implemented

## Dependencies

- Tidak ada untuk kerangka menu. Fitur nanti kemungkinan bergantung pada WhatsApp bridge di Hermes.
