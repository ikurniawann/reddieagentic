# EPIC-054: Switcher Agentic / ERP di sidebar

status: ready-for-qa
environment: dev
phase: 4
priority: P3
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Sidebar punya switcher **Agentic | ERP**. Nantinya ERP membuka halaman ERP dengan sidebarnya
sendiri. Untuk sekarang, ERP menampilkan halaman "Segera hadir".

## Keputusan

- Owner meminta switcher Agentic dan ERP, dengan ERP berstatus coming soon (2026-12-03).
- Switcher berada di bawah nama brand, di tempat bekas tombol Agent/Setup (EPIC-050).
  - Tombol ERP memakai label "SEGERA".
  - Switcher disembunyikan saat sidebar diciutkan.
- ERP membuka halaman `#erp`.
  - Isinya: hero "Reddie ERP · Segera hadir", tombol "Lihat Reddie ERP" (modal upgrade yang
    sudah ada), dan tombol "Kembali ke Agentic".
  - Ada 6 kartu modul: POS, Inventory, Finance, HR, Purchasing, Agent ERP.
- Tombol Agentic membawa kembali ke Beranda bila sedang di halaman ERP.
- Rencana ke depan: halaman ERP mengganti isi sidebar dengan menu ERP saat ERP rilis.

## Acceptance Criteria

- [x] Switcher Agentic / ERP ada di sidebar dan menandai aplikasi yang aktif.
- [x] ERP menampilkan halaman coming soon; ada jalan kembali ke Agentic.
- [x] Tampilan benar di desktop dan HP (dari tombol Menu).

## Automation Log

- 2026-12-03: dibuat.
  - Tes: `test/tutorial-forge.test.js`.
  - Playwright di desktop dan HP: Agentic → ERP → Agentic, tombol "Kembali ke Agentic", tanpa
    error halaman.
- 2026-12-15: Reddie ERP sudah berjalan, jadi owner meminta tombol ERP di switcher membuka
  `https://rederp.reddie.id` di tab baru. Label "SEGERA" diganti ikon tautan keluar. Halaman
  `#erp` masih ada, tetapi hanya terbuka dari pencarian atau tautan lama.
