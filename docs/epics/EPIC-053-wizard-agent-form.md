# EPIC-053: Langkah agent di wizard memakai form "Tambah Agent"

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Langkah "Identitas Agent" di wizard login pertama diisi dengan form yang sama seperti
"Tambah Agent" di Multi Agent.

## Keputusan

- Owner meminta isian wizard disamakan dengan tambah agent baru (2026-12-03).
- Wizard memakai `forgeForm()` dari `trial/live-agent-forge.js`, bukan form sendiri.
  - Isinya: nama, class, gaya komunikasi dengan contoh jawaban, avatar berkategori (Robot
    Reddie, Doodle, Realistis, Upload), warna aura, dan instruksi tambahan.
  - Form forge sekarang bisa dipasang di wadah lain lewat `FG.scope` dan `FG.onChange`.
- Wizard tidak memakai panggung karakter, karena rail langkah sudah ada di kiri.
  - Pratinjau agent di atas form dan logo rail ikut berubah mengikuti avatar yang dipilih.
- Saat diaktifkan, wizard membuat agent dengan nama, peran, instruksi, warna, dan gaya, lalu
  mengunggah avatar bila ada. Kalau upload gagal, agent tetap aktif.
- Form lama wizard (`#lwN`, `LWZ_ROLES`, pilihan gaya berupa chip) dihapus.

## Acceptance Criteria

- [x] Langkah agent di wizard menampilkan isian yang sama dengan "Tambah Agent".
- [x] Isian tetap ada saat pindah langkah lalu kembali.
- [x] Agent yang dibuat wizard menyimpan class, gaya, warna, instruksi, dan avatar.

## Automation Log

- 2026-12-03: dibuat.
  - Tes: `test/tutorial-forge.test.js`.
  - Playwright dengan Hermes tiruan, di desktop dan HP: wizard → Sales Assistant, Educative,
    Doodle 3, hijau, instruksi. Agent tersimpan dengan avatar 12248 byte (sama dengan presetnya).
    Tidak ada error halaman.
