# HG Chat AI Agent — Epics

> **Canonical status registry.** File ini + frontmatter tiap `EPIC-XXX-*.md` adalah
> *status kerja yang hidup*. Kalau backlog, PRD, atau catatan lain berbeda dengan
> sebuah epic, **epic yang menang**. Template ada di
> [`EPIC-template.md`](EPIC-template.md) (dari agentic-workflow-kit).

Tujuan besar: menjadikan HG Chat AI Agent (agents.herrygunawan.com) sistem yang
layak pakai untuk **tim internal** (Ilham, Irfan, Cahyo, dll) — multi-user,
riwayat tersimpan di server, dan agent yang benar-benar membantu kerja tim.

## Registry

| Epic                                                   | Phase   | Focus                                   | Priority | Status  |
| ------------------------------------------------------ | ------- | --------------------------------------- | -------- | ------- |
| [EPIC-000](EPIC-000-foundation.md)                     | Phase 0 | Fondasi repo, struktur file, env        | P0       | done |
| [EPIC-001](EPIC-001-multi-user-auth.md)                | Phase 1 | Akun per orang & sesi login             | P0       | done |
| [EPIC-002](EPIC-002-server-side-history.md)            | Phase 1 | Riwayat percakapan di server + API chat | P0       | done |
| [EPIC-003](EPIC-003-streaming-chat-ux.md)              | Phase 2 | Streaming & UX percakapan               | P1       | backlog |
| [EPIC-004](EPIC-004-attachments-retention.md)          | Phase 2 | Lampiran per percakapan + retensi       | P1       | backlog |
| [EPIC-005](EPIC-005-operations.md)                     | Phase 2 | Operasional: backup, health, log        | P1       | done |
| [EPIC-006](EPIC-006-team-agents.md)                    | Phase 3 | Agent untuk kerja tim (Backstage dll)   | P2       | backlog |
| [EPIC-007](EPIC-007-hermes-backend.md)                 | Phase 1 | Backend agent pindah ke Hermes          | P0       | done |
| [EPIC-008](EPIC-008-whatsapp-agent.md)                 | Phase 2 | Menu WhatsApp (grup, ringkasan, nomor)  | P1       | ready-for-qa |
| [EPIC-009](EPIC-009-schedule.md)                       | Phase 2 | Schedule: jadwal & meeting (agenda, kirim ke grup, pengingat) | P1       | on-progress |
| [EPIC-010](EPIC-010-task-focus.md)                     | Phase 2 | Task Focus: tugas tim, fokus saya, papan | P1       | on-progress |
| [EPIC-011](EPIC-011-chat-sessions-files.md)            | Phase 2 | Sesi chat per agent & pratinjau file    | P1       | ready-for-qa |
| [EPIC-012](EPIC-012-team-discussion.md)                | Phase 2 | Chat & Discussion: channel, DM, real-time | P1       | ready-for-qa |
| [EPIC-013](EPIC-013-api-integration.md)                | Phase 2 | Integrasi API: agent WA membuat jadwal  | P1       | on-progress |
| [EPIC-014](EPIC-014-settings.md)                       | Phase 2 | Settings: akun tim, API key, status      | P1       | ready-for-qa |
| [EPIC-015](EPIC-015-reports.md)                        | Phase 2 | Reports: arsip laporan agent, mingguan   | P1       | ready-for-qa |
| [EPIC-016](EPIC-016-voice-mode.md)                     | Phase 3 | Voice mode: ngobrol suara dengan agent   | P1       | on-progress |
| [EPIC-017](EPIC-017-mobile-responsive.md)              | Phase 3 | Mobile responsive yang rapi              | P1       | ready-for-qa |
| [EPIC-018](EPIC-018-virtual-office.md)                 | Phase 3 | Virtual Office 3D: klik agent untuk chat | P2       | ready-for-qa |
| [EPIC-019](EPIC-019-performance.md)                    | Phase 3 | Performance: angka tim satu pandangan    | P2       | ready-for-qa |
| [EPIC-020](EPIC-020-automation.md)                     | Phase 3 | Automation: pesan terjadwal ke grup WA   | P2       | ready-for-qa |
| [EPIC-021](EPIC-021-files-drive.md)                    | Phase 3 | File Agent ala Google Drive, file agent per orang | P1 | ready-for-qa |
| [EPIC-022](EPIC-022-google-account.md)                 | Phase 3 | Akun Google kantor untuk semua agent      | P1 | ready-for-qa |
| [EPIC-023](EPIC-023-agent-config.md)                   | Phase 3 | Konfigurasi Agent: konteks + tugas rutin (web) | P1 | ready-for-qa |
| [EPIC-024](EPIC-024-document-masking.md)               | Phase 3 | Masking data pribadi pada dokumen diunggah | P1 | on-progress |
| [EPIC-025](EPIC-025-trial-console.md)                  | Phase 4 | Trial console dari landing page reddie.id | P1 | ready-for-qa |
| [EPIC-026](EPIC-026-hermes-container.md)               | Phase 4 | Hermes Agent di container khusus project | P0 | ready-for-qa |
| [EPIC-027](EPIC-027-console-live-chat.md)              | Phase 4 | Console desain baru dengan Chat Agent sungguhan | P1 | ready-for-qa |
| [EPIC-028](EPIC-028-console-schedule.md)               | Phase 4 | Schedule di console memakai tugas rutin sungguhan | P1 | ready-for-qa |
| [EPIC-029](EPIC-029-console-dataroom.md)               | Phase 4 | Data Room di console memakai file agent sungguhan | P1 | ready-for-qa |
| [EPIC-030](EPIC-030-console-multi-agent.md)            | Phase 4 | Multi Agent di console, satu agent satu profil Hermes | P1 | ready-for-qa |
| [EPIC-031](EPIC-031-console-home-honest.md)            | Phase 4 | Beranda sungguhan, Markdown, tanpa data karangan | P1 | ready-for-qa |
| [EPIC-032](EPIC-032-dataroom-folders.md)               | Phase 4 | Folder Data Room diatur tim, folder otomatis per agent | P1 | ready-for-qa |
| [EPIC-033](EPIC-033-remove-hg-agents.md)               | Phase 4 | Hapus agent bawaan HG; Reddie jadi agent utama | P1 | ready-for-qa |
| [EPIC-034](EPIC-034-trial-signup.md)                   | Phase 4 | Daftar dari reddie.id ke console sungguhan (akun trial) | P0 | ready-for-qa |
| [EPIC-035](EPIC-035-email-verification.md)             | Phase 4 | Verifikasi email pendaftar reddie.id | P1 | ready-for-qa |
| [EPIC-036](EPIC-036-local-connection.md)               | Phase 4 | Local Connection: agent membaca file di PC pengguna | P1 | ready-for-qa |
| [EPIC-037](EPIC-037-telegram.md)                       | Phase 4 | Telegram Integrations & Telegram Summary | P1 | ready-for-qa |
| [EPIC-038](EPIC-038-dataroom-pc.md)                    | Phase 4 | Data Room "PC saya" dan tampilan HP ala Google Drive | P2 | ready-for-qa |
| [EPIC-039](EPIC-039-whatsapp.md)                       | Phase 4 | WhatsApp Integrations & WA Summary | P1 | ready-for-qa |
| [EPIC-040](EPIC-040-agent-capabilities.md)             | Phase 4 | Kemampuan agent: akses internet per agent | P1 | ready-for-qa |
| [EPIC-041](EPIC-041-agent-skills.md)                   | Phase 4 | Skill & Koneksi per agent | P1 | on-progress |
| [EPIC-043](EPIC-043-google-connection.md)              | Phase 4 | Koneksi Google per akun | P1 | ready-for-qa |
| [EPIC-044](EPIC-044-api-token-connections.md)          | Phase 4 | Koneksi cukup token API (Notion dulu) | P1 | ready-for-qa |
| [EPIC-045](EPIC-045-trial-schedule-agent-map.md)       | Phase 4 | Schedule trial dan peta agent & integrasi | P1 | ready-for-qa |
| [EPIC-046](EPIC-046-trial-local-connection.md)         | Phase 4 | Local Connection untuk akun trial | P1 | ready-for-qa |
| [EPIC-047](EPIC-047-local-pc-per-agent.md)             | Phase 4 | PC lokal per agent | P1 | ready-for-qa |
| [EPIC-048](EPIC-048-live-virtual-office.md)            | Phase 4 | Digital Virtual Office dengan agent asli | P2 | ready-for-qa |
| [EPIC-049](EPIC-049-wizard-wa-tour.md)                 | Phase 4 | Langkah WhatsApp di wizard dan tour penggunaan | P2 | ready-for-qa |
| [EPIC-050](EPIC-050-tutorial-agent-forge.md)           | Phase 4 | Tutorial, tambah agent bergaya game, gaya komunikasi, avatar | P2 | ready-for-qa |
| [EPIC-051](EPIC-051-channel-owner-confirm-access.md)   | Phase 4 | Konfirmasi pemilik dan akses per orang di Telegram/WhatsApp | P1 | ready-for-qa |
| [EPIC-052](EPIC-052-avatar-presets.md)                 | Phase 4 | Preset avatar agent berkategori | P3 | ready-for-qa |
| [EPIC-053](EPIC-053-wizard-agent-form.md)              | Phase 4 | Langkah agent di wizard memakai form Tambah Agent | P2 | ready-for-qa |
| [EPIC-054](EPIC-054-erp-switcher.md)                   | Phase 4 | Switcher Agentic / ERP di sidebar | P3 | ready-for-qa |
| [EPIC-055](EPIC-055-second-brain.md)                   | Phase 4 | Second Brain: peta skill dan catatan tiap agent | P2 | ready-for-qa |
| [EPIC-056](EPIC-056-erp-upgrade-wizard.md)             | Phase 4 | Dialog Upgrade ke Reddie ERP memakai wizard ERP | P2 | ready-for-qa |
| [EPIC-057](EPIC-057-brain-v2-wizard-dialog.md)         | Phase 4 | Second Brain v2 dan wizard ERP hanya dialog | P3 | ready-for-qa |
| [EPIC-058](EPIC-058-local-write-perms.md)              | Phase 4 | Izin edit, pindah, hapus file di PC lokal | P2 | ready-for-qa |
| [EPIC-059](EPIC-059-local-browser.md)                  | Phase 4 | Kontrol browser di PC lokal lewat Reddie Bridge | P2 | ready-for-qa |
| [EPIC-060](EPIC-060-self-improvement.md)               | Phase 4 | Agent belajar sendiri dan meminta kemampuan yang belum ada | P2 | ready-for-qa |
| [EPIC-061](EPIC-061-agent-page.md)                     | Phase 4 | Halaman per agent dan Beranda baru | P2 | ready-for-qa |
| [EPIC-062](EPIC-062-cara-kerja.md)                     | Phase 4 | Cara Kerja agent: SOP jadi skill, peraturan kerja | P2 | ready-for-qa |
| [EPIC-063](EPIC-063-pekerjaan-kewenangan.md)          | Phase 4 | Berikan tugas ke agent, kewenangan per aksi | P2 | ready-for-qa |
| [EPIC-064](EPIC-064-chat-ai-components.md)           | Phase 4 | Chat Agent: berpikir, tool, loader, izin, mode, dikte | P2 | ready-for-qa |
| [EPIC-066](EPIC-066-multi-agent-tabs-daftar-chat.md) | Phase 4 | Tab Multi Agent, Agent Structure, daftar chat per agent | P2 | ready-for-qa |
| [EPIC-067](EPIC-067-belum-dibaca-topik-izin-perintah.md) | Phase 4 | Belum dibaca, opsi topik, izin perintah, foto via keyboard | P2 | ready-for-qa |
| [EPIC-068](EPIC-068-notifikasi-delegasi-rating.md) | Phase 4 | Notifikasi pemilik, delegasi Agent Structure, jempol jawaban | P2 | ready-for-qa |
| [EPIC-069](EPIC-069-catatan-jempol-ulangi-delegasi.md) | Phase 4 | Catatan jempol turun jadi peraturan, ulangi bagian delegasi | P2 | ready-for-qa |
| [EPIC-070](EPIC-070-ringkasan-pagi.md) | Phase 4 | Ringkasan pagi untuk pemilik | P2 | ready-for-qa |
| [EPIC-071](EPIC-071-menunggu-cari-izin-hp-delegasi-rutin.md) | Phase 4 | Menunggu Kamu, cari percakapan, izin dari HP, delegasi rutin | P2 | ready-for-qa |
| [EPIC-072](EPIC-072-halaman-agent-di-tempat-pilih-folder.md) | Phase 4 | Halaman agent tanpa pindah halaman, pilih folder PC dengan menjelajah | P2 | ready-for-qa |
| [EPIC-073](EPIC-073-wizard-erp-rekomendasi-modul.md) | Phase 4 | Wizard Setup Reddie ERP yang nyata, tahap 1 (rekomendasi modul) | P1 | ready-for-qa |
| [EPIC-074](EPIC-074-wizard-erp-buat-tenant.md) | Phase 4 | Wizard Setup Reddie ERP, tahap 2 (membuat tenant ERP) | P1 | ready-for-qa |
| [EPIC-075](EPIC-075-masuk-dari-reddie-erp.md) | Phase 4 | Masuk otomatis dari tombol "Reddie ID" di Reddie ERP | P1 | ready-for-qa |
| [EPIC-076](EPIC-076-buka-erp-dari-console.md) | Phase 4 | Buka Reddie ERP dari console tanpa login ulang | P1 | review |

**Definition of MVP:** selesainya EPIC-000 → EPIC-002.

## Status Lifecycle

```
backlog → on-progress → coding → review → testing → deploying-dev → ready-for-qa → done
                                                                   ↘ blocked (on failure)
```

| Status          | Meaning                                                        |
| --------------- | -------------------------------------------------------------- |
| `backlog`       | Belum dimulai; **diabaikan otomasi**.                          |
| `on-progress`   | Diambil loop; siap diproses.                                   |
| `coding`        | Sedang mengimplementasi satu task.                             |
| `review`        | Sedang code/QA review.                                         |
| `testing`       | Menjalankan test/quality gate.                                 |
| `deploying-dev` | Deploy ke DEV (bukan production).                              |
| `ready-for-qa`  | Semua task lolos gate — **perlu QA manusia** sebelum done.     |
| `blocked`       | Gagal setelah `retries` maksimum — **perlu tindakan manusia**. |
| `done`          | Selesai; **diabaikan otomasi**.                                |

`environment` maju terpisah: `dev → staging → prod`. Catatan: saat ini Chat Center
hanya punya satu lingkungan (service `chat-center` di port 8643, dipublikasikan
lewat Cloudflare Tunnel) — EPIC-000 menyiapkan instance dev terpisah.

## Conventions

- **Satu epic = satu fitur/milestone.** Dipecah jadi blok `### task group`
  (seukuran satu PR) di dalam file epic.
- **T-ID berurutan lintas epic** (T-001, T-002, …) supaya tidak bentrok.
- **Automation Log adalah jangkar durabilitas.** Setiap keputusan penting dan
  setiap run dicatat di `## Automation Log` epic terkait, format
  `YYYY-MM-DD <apa yang terjadi> — <hasil>`.
- **Tambah epic baru:** salin [`EPIC-template.md`](EPIC-template.md), beri nomor
  berikutnya, lalu tambahkan baris di registry di atas.
