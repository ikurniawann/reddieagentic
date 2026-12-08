# EPIC-066: Tab Multi Agent, Agent Structure, dan daftar chat per agent

status: ready-for-qa
environment: dev
phase: 4
priority: P2
area: console
retries: 0
prd: ../product/PRD.md

## Goal

Second Brain pindah ke halaman Multi Agent sebagai tab. Halaman itu mendapat tab Agent Structure
berbentuk bagan organisasi. Menu Chat terbuka di daftar chat per agent.

## Keputusan

- 2026-12-08: owner meminta tiga tab di Multi Agent (Agent, Agent Structure, Second Brain) dan
  menu Second Brain dihapus dari sidebar. Tautan lama ke halaman Second Brain mendarat di tabnya.
- **Agent Structure** digambar dari isian "Atasan langsung" tiap agent, tanpa data baru:
  - isian yang sama dengan nama agent lain menaruh agent di bawah agent itu;
  - isian lain menjadi kotak orang ("Atasan (bukan agent)");
  - isian kosong menaruh agent langsung di bawah pemilik akun, dan bagan menyebut jumlahnya;
  - dua agent yang saling menunjuk kembali ke bawah pemilik akun, dan bagan memintanya diperbaiki.
- **Daftar chat** muncul saat menu Chat diklik di ponsel (lebar sampai 900 px). Owner meminta
  desktop tetap dua panel seperti sebelumnya. Satu baris per
  agent: foto, nama, peran, pesan terakhir, dan waktunya, urut dari yang terbaru. Datanya dari
  `GET /api/conversations?agent=`; tidak ada rute atau migrasi baru. Agent yang istirahat tampil
  tapi tidak bisa dibuka. Jalan lain ke chat (tombol Chat di kartu agent, "Tanya agent" di Data
  Room, riwayat pekerjaan) langsung membuka percakapannya.
- Tampilan chat ponsel (PR 30): layar penuh, topik terlipat ke header, jawaban tanpa balon.

## Tasks

- [x] Tab di `trial/live-multi.js`, bagan `lmaOrg()`, Second Brain di dalam tab
- [x] Menu Second Brain dihapus dari `NAV`
- [x] Daftar chat `liveInboxHtml()` dan tombol kembali di `trial/live-chat.js`
- [x] Tes `test/brain-page.test.js`, `test/trial.test.js`

## Acceptance Criteria

- [x] Multi Agent punya tiga tab; Second Brain tidak ada di sidebar.
- [x] Bagan mengikuti isian atasan dan tidak mengarang hubungan.
- [x] Menu Chat membuka daftar per agent; baris membuka chat agent itu; tombol kembali berfungsi.

## Automation Log

- 2026-12-08: dibangun. UI dicek lewat Chromium headless di 1440 px dan 390 px, tanpa overflow
  dan tanpa error JS.
