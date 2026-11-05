# EPIC-024: Masking data pribadi pada dokumen yang diunggah

status: on-progress
environment: dev
phase: 3
priority: P1
area: privacy
retries: 0
prd: ../product/PRD.md
stories: ../product/USER-STORIES.md
tasks: ../product/ENGINEERING-TASKS.md (T-134…T-151)

## Goal

Setiap dokumen yang diunggah orang ke Chat Center (PDF, Word, Excel) dibersihkan
dari data pribadi **di server ini**, sebelum path-nya diberikan ke agent Hermes —
sehingga CV bisa diproses AI untuk screening tanpa nama, NIK, nomor HP, alamat,
atau foto kandidat pernah sampai ke model. Redaction menghapus teks dan gambar
aslinya (bukan kotak hitam di atasnya), nilai yang sama dalam satu dokumen dapat
token yang sama, dan beberapa field dipanen lebih dulu (umur, jenis kelamin,
kota) untuk analisis pola keputusan screening nanti. Dokumen mentah tidak pernah
masuk folder media dan dihapus setelah dikonfirmasi.

Epik ini **hanya** masking. Screening dan analisis bias menyusul di epik lain.

## User Stories

- **US-PRV-1** — Sebagai orang yang menyeleksi CV, saya ingin data pribadi kandidat
  sudah dihitamkan sebelum CV masuk ke AI, supaya saya bisa memakai agent untuk
  screening tanpa menyerahkan identitas pelamar ke model.
- **US-PRV-2** — Sebagai pengunggah, saya ingin melihat hasil masking berdampingan
  dengan aslinya dan bisa membetulkan yang kelewat atau yang keliru, supaya saya
  yang memutuskan file itu layak diteruskan.
- **US-PRV-3** — Sebagai pemilik sistem, saya ingin bukti bahwa teks asli benar-benar
  hilang dari file hasil, bukan sekadar tertutup.

## Tasks

### Sidecar masking (fondasi)

- [x] **T-134** `deploy/masking/`: venv lewat `~/.hermes/bin/uv` (pip sistem rusak:
      tidak ada `pip`/`ensurepip`, `python3 -m venv` gagal), `requirements.txt`
      ter-pin, `scripts/install-masking.sh`, readiness check. Nol dependency npm baru.
- [x] **T-135** Kontrak proses: `maskcv.py` sebagai **worker yang hidup terus**
      (JSON-lines lewat stdin/stdout, dinyalakan sekali oleh `server.js`), bukan
      spawn per file — load model NER 5–15 dtk tidak boleh terjadi tiap upload.
      Offline total: tanpa jaringan, tanpa LLM, tanpa panggilan keluar.
- [x] **T-136** Layer deteksi regex + normalisasi kanonik: NIK, KK, NPWP, paspor/SIM,
      HP/WA, email, rekening, tanggal lahir, URL profil. Kunci kanonik (digit-only,
      lowercase, normalisasi nama) supaya `0812-3456-7890` dan `081234567890`
      dapat token yang sama.
- [ ] **T-137** Layer NER lokal untuk nama orang + penentuan peran. Benchmark
      GLiNER multilingual vs `cahya/bert-base-indonesian-NER` di korpus uji,
      angkanya dilaporkan sebelum model dipilih. Peran (`REFERENSI`/`ATASAN`/
      `REKAN`/`KELUARGA`/`PEMBIMBING`) ditentukan heuristik heading seksi + kata
      kunci, bukan model; peran tidak jelas → `[NAMA_LAIN_N]`, tidak menebak.
      Gelar ikut dimasking bersama nama, jabatan dibiarkan.

### Mesin redaction

- [x] **T-138** PDF teks: PyMuPDF `apply_redactions` (hapus glyph, bukan overlay)
      + scrub XMP/DocInfo, annotation, form field, bookmark, embedded attachment.
- [ ] **T-139** OOXML/ODF (`.docx`, `.xlsx`, `.odt`, `.ods`): `zipfile`+`lxml` atas
      `document.xml`, header/footer, comments, footnotes, `sharedStrings.xml`,
      worksheet, `content.xml`, `docProps/*`, `meta.xml`; `media/*` diganti kotak
      hitam; `embeddings/*` dibuang. Biner lama (`.doc`/`.xls`/`.ppt`) **ditolak**
      dengan pesan minta simpan ulang — tidak bisa diredact dengan aman.
- [ ] **T-140** Foto: image XObject + deteksi wajah (`opencv-headless` haarcascade,
      tanpa torch) → `[FOTO_N]`; default konservatif semua gambar di blok header.
- [ ] **T-141** Jalur scan/OCR: `pdftoppm` → `tesseract -l ind+eng` TSV (box per
      kata) → hitamkan region di gambarnya. Tesseract 5 + bahasa `ind` sudah
      terpasang. Confidence di bawah ambang → tolak, jangan loloskan.

### Gate verifikasi + ekstraksi

- [x] **T-142** Gate verifikasi: file hasil dibaca ulang (teks, metadata,
      annotation, attachment, shared strings); satu nilai terdeteksi masih ada →
      seluruh hasil dibuang dan upload gagal. Fail closed, termasuk saat sidecar
      mati atau timeout.
- [ ] **T-143** Ekstraksi sebelum hapus: umur, jenis kelamin (kolom → digit tanggal
      NIK +40 → `tidak diketahui`; **tidak** ditebak dari nama), kota/kecamatan
      (kode wilayah NIK, lebih akurat dari parsing alamat), ada foto, ada
      portofolio. Disimpan sebagai field terstruktur, **tidak ditampilkan** saat
      screening supaya tidak mencemari studi bias.

### Jalur upload di server

- [ ] **T-144** Staging di luar `~/.openclaw/media/inbound` dan di luar `~/.hermes`:
      dokumen mentah tidak pernah ada di folder yang bisa dibaca agent. Hanya
      hasil masking yang masuk folder media. Sweeper TTL 60 menit + hapus saat
      konfirmasi.
- [x] **T-145** Schema v17: `doc_masking` (status, jenis+jumlah temuan tanpa isi,
      field hasil ekstraksi), `cv_candidates` (kode global `KDT-0001` incremental).
      **Tanpa** tabel token map — keputusan user: map dibuang setelah masking.
      Event audit baru: `doc_mask_pending`, `doc_masked`, `doc_mask_failed`,
      `doc_mask_rejected`.
- [ ] **T-146** `POST /upload` jadi asinkron: mengembalikan id pending, bukan path.
      Progres dan hasil disiarkan lewat `lib/hub.js` (SSE). Tiga pemanggil di
      `public/app.js` (`:626` chat, `:2356` diskusi, `:3388` Files) menyesuaikan —
      lampiran baru terpasang setelah dikonfirmasi.

### Halaman Files

- [ ] **T-147** Menu `File Agent` → **`Files`** (hash `#files` tidak berubah), dengan
      tab antrian "Menunggu review". Hanya upload milik sendiri yang tampil.
- [ ] **T-148** Preview berdampingan (asli vs hasil masking), masking manual
      (seleksi teks + blok area), **batalkan masking yang keliru** (masking
      dijalankan ulang tanpa item itu, mungkin karena asli masih hidup di staging),
      tombol "Lanjut proses".
- [ ] **T-149** Badge status per file (`Termasking` / `Menunggu review` / `Ditolak`)
      + log masking per dokumen (jenis data + jumlah, tanpa isi), dan setting
      untuk mematikan langkah review (default: nyala/wajib).

### Testing

- [ ] **T-150** Korpus uji: CV dummy PDF teks, PDF scan, `.docx`, `.xlsx` berisi
      semua jenis data dengan variasi penulisan (NIK berspasi/bertitik, HP `+62`,
      nama satu kata, nama dengan gelar).
- [ ] **T-151** `node --test` untuk jalur upload/API/UI + test Python untuk sidecar,
      termasuk assertion negatif: nama perusahaan, kampus, sekolah, lembaga
      sertifikasi, nama produk/proyek, riwayat kerja, jurusan, skill, gaji yang
      diharapkan, agama, status pernikahan, dan kota domisili tetap utuh.

## Acceptance Criteria

**Epic-level**

- Tidak ada dokumen mentah yang pernah berada di dalam `~/.openclaw/media/inbound`
  atau `~/.hermes`; agent hanya pernah menerima path file hasil masking.
- Teks asli tidak bisa diambil dari file hasil: ekstraksi ulang (teks, metadata,
  annotation, attachment) tidak memuat satu pun nilai yang terdeteksi.
- Nilai yang sama dalam satu dokumen selalu memakai token yang sama walau
  penulisannya berbeda; tiap kandidat punya kode global `KDT-NNNN`.
- Data yang dikecualikan (perusahaan, kampus, jurusan, skill, gaji, agama, status
  pernikahan, kota domisili) tetap utuh di file hasil.
- Kegagalan apa pun (sidecar mati, OCR buruk, gate verifikasi menolak) berakhir
  dengan upload gagal, bukan dokumen tanpa masking yang lolos.
- `scripts/qa.sh`, `scripts/test.sh`, `scripts/security-check.sh` PASS.

**Per-task**

- **T-134** — `bash scripts/install-masking.sh` berhasil di mesin ini tanpa sudo; readiness check melaporkan versi PyMuPDF, Tesseract, dan model NER.
- **T-135** — worker tetap hidup antar upload; upload kedua tidak menanggung ongkos load model lagi.
- **T-136** — semua varian penulisan di T-150 memetakan ke satu token per nilai.
- **T-137** — recall nama orang pada korpus uji terukur dan dilaporkan; peran tak jelas selalu jadi `[NAMA_LAIN_N]`.
- **T-138/T-139** — `pdftotext`/ekstraksi XML atas file hasil tidak memuat nilai yang diredact.
- **T-140** — pas foto dan foto KTP di korpus uji tidak lagi ada sebagai piksel aslinya.
- **T-141** — PDF scan di korpus uji terhitamkan di posisi yang benar; OCR gagal → upload ditolak.
- **T-142** — test yang menyuntikkan nilai sisa membuat gate menolak dan file dibuang.
- **T-143** — umur, jenis kelamin, kota/kecamatan, ada-foto, ada-portofolio benar untuk setiap CV uji; gender `tidak diketahui` bila tidak ada kolom maupun NIK.
- **T-144** — tidak ada file mentah tersisa setelah konfirmasi maupun setelah TTL habis.
- **T-145** — migrasi naik ke v17 di database kosong dan database yang sudah ada; log masking tidak menyimpan isi data.
- **T-146** — lampiran tidak pernah terkirim ke agent sebelum dikonfirmasi.
- **T-147/T-148/T-149** — review, masking manual, pembatalan masking keliru, dan badge status bekerja di instance dev.
- **T-150/T-151** — gate test hijau, termasuk assertion negatif.

> Done means each criterion is demonstrably true (test asserts it, a gate passes,
> or a reviewer verifies it) AND the cross-project `DEFINITION-OF-DONE.md` checklist passes.

## Automation Log

- 2026-10-29 Eksplorasi codebase sebelum rencana — temuan: (1) Chat Center tidak pernah mengirim isi file ke model; agent Hermes diberi path absolut (`lib/api.js:98`) dan membaca sendiri dari disk dengan user Unix yang sama, jadi "masking sebelum ke model" harus berarti dokumen mentah tidak pernah ada di folder media. (2) Hanya ada **satu** endpoint upload, `POST /upload` (`server.js:501`), dipakai tiga jalur UI — hook masking cukup di satu tempat. (3) Telegram nol kode di repo ini dan `platforms:` di `~/.hermes/config.yaml` hanya mengaktifkan whatsapp (gateway Telegram OpenClaw di-stop 2026-10-18, EPIC-007) — channel kedua adalah pekerjaan sisi Hermes, bukan repo ini.
- 2026-10-29 Cek environment — `python3` 3.12 ada tetapi `pip`, `ensurepip`, dan `python3 -m venv` **rusak**; `~/.hermes/bin/uv` 0.12.6 jalan dan pypi+huggingface reachable → venv dipasang dengan `uv`, tanpa sudo. `tesseract` 5 terpasang dengan bahasa `ind`+`eng`. `pdftotext`/`pdftoppm`/`gs` ada. **LibreOffice/soffice/unoconv/pandoc tidak ada** → rute "convert Office → PDF" dibatalkan; docx/xlsx/odt/ods diredact native dengan `zipfile`+`lxml` (tanpa dependency sistem baru, format asli tidak hilang). Repo ini nol dependency npm → sidecar Python dipagari di `deploy/masking/`, `server.js` hanya bicara lewat worker.
- 2026-10-29 Keputusan user (1/4) **token map dibuang** setelah masking — tidak ada tabel pasangan token↔nilai asli. Konsekuensi yang disetujui: kandidat yang diterima tidak bisa dihubungi dari sistem ini, dan pembatalan masking yang keliru hanya mungkin **sebelum** konfirmasi (selama asli masih hidup di staging).
- 2026-10-29 Keputusan user (2/4) cakupan = **dokumen saja: pdf, excel, word** (+`.odt`/`.ods` ditambahkan karena mesinnya identik). Keberatan yang diajukan dan ditolak user: masking semua dokumen akan melubangi invoice/kontrak/laporan — dimitigasi dengan pembatalan masking di halaman review (ongkosnya satu klik, bukan file rusak). **Celah yang diketahui dan diterima:** gambar (`.jpg/.png/.webp/.heic` — rute foto KTP & screenshot CV) dan teks biasa (`.txt/.csv/.md`) serta `.pptx` **tidak** dimasking; keduanya sudah diizinkan di `lib/media.js:21`. Jalur OCR T-141 membuat penambahan gambar nanti murah.
- 2026-10-29 Keputusan user (3/4) channel kedua ditunda — web dulu, plugin Hermes menyusul setelah epik ini terbukti.
- 2026-10-29 Keputusan user (4/4) langkah review manusia **wajib**, setting untuk mematikannya disiapkan sejak awal (default nyala). Asumsi yang dinyatakan dan belum dibantah: review hanya muncul untuk dokumen yang ada temuannya (temuan nol = file tidak berubah = lolos otomatis), dan masking berlaku untuk dokumen yang **diunggah orang**, bukan yang dibuat agent (`lib/agent-files.js` `finishTurn`).
- 2026-10-29 Keputusan user (nama menu) satu menu saja, bernama **`Files`** — menu `File Agent` yang ada diganti nama, antrian review jadi tab di dalamnya; tidak ada menu baru.

- 2026-10-29 **T-134 done** — `deploy/masking/.venv` dipasang dengan `uv` tanpa sudo; readiness `ready: true` (PyMuPDF 2.0, pytesseract 0.3.13, OpenCV 5.0, Pillow 13, lxml 6.1, numpy 2.5; tesseract `ind`+`eng`; poppler). Catatan: PyMuPDF 2.0 menarik `pymupdf-layout`/`pymupdf4llm`/protobuf/psutil, dan nama `fitz` sudah deprecated → seluruh sidecar memakai `import pymupdf`. NER (torch ±2,5 GB) sengaja dipisah ke `requirements-ner.in`, belum dipasang.
- 2026-10-29 **T-135 done** — `maskcv.py` jadi worker JSON-lines (ops `ping`/`detect`/`mask_text`), hidup antar upload supaya load model NER tidak terjadi per file. Jaminan yang diuji: input buruk hanya menggagalkan call itu (worker tetap hidup), dan `detect` tidak pernah memantulkan nilai aslinya — hanya kind, offset, token, dan jumlah per jenis.
- 2026-10-29 **T-136 done** — layer regex + kunci kanonik di `detectors.py`. Keputusan desain yang diambil: (a) nilai yang butuh cue (rekening, SIM, paspor, tanggal) **tidak** dimasking atas bentuk saja, karena memasking tanggal tanpa cue akan menghancurkan riwayat kerja yang justru harus dibaca screening; (b) tanggal lahir dikenali dari cue **atau** dari kecocokan dengan tanggal di NIK yang terdeteksi; (c) 16 digit tanpa cue tetap dimasking sebagai NIK — label bisa salah, kebocoran tidak boleh; (d) alamat dimasking sampai akhir baris termasuk kota, karena kota dikembalikan sebagai field terstruktur (T-143), sesuai spec.
- 2026-10-29 Bug ditemukan test sendiri — gelar Indonesia bertitik (`S.T.`, `S.Kom.`, `A.Md.Kom.`) tidak tertangkap pola kata biasa; ditambahkan `RE_DEGREE` dengan daftar gelar tertutup (bukan "huruf bertitik apa pun", yang akan ikut memakan inisial tengah dan bisa menyatukan dua orang berbeda ke satu token).
- 2026-10-29 Test sidecar (29 test, termasuk assertion negatif untuk perusahaan/kampus/jurusan/skill/gaji/tanggal kerja) disambungkan ke `scripts/test.sh`, dilewati rapi bila venv belum ada. Gate: qa PASS, test PASS, security PASS.

- 2026-10-29 **T-137 sebagian** — NER stack terpasang: torch 2.15.0+**cpu** (assertion di install script menolak wheel CUDA), transformers 5.16.1, gliner 0.2.29; venv jadi 1,4 GB. Bug ditemukan saat ini: `uv venv` menolak jalan kalau venv sudah ada → install ulang (mis. menambah `--ner`) gagal; `scripts/install-masking.sh` dibuat idempoten.
- 2026-10-29 `ner.py` — pemisahan yang jadi dasar desain: **apakah** sebuah span nama orang diputuskan model (salah = kebocoran identitas, threshold rendah sengaja dipilih), **peran siapa** diputuskan heuristik seksi+cue di sini (salah = label keliru, nama tetap tertutup). Peran tidak jelas → `[NAMA_LAIN_N]`, tidak menebak. Span diperluas hanya atas gelar/titel yang terdaftar, jadi `Dr. Budi Santoso, S.T., HR Manager` → `[NAMA_REFERENSI_1], HR Manager` (jabatan tetap terbaca, sesuai spec). Varian nama disatukan dengan subset-matching yang **menolak** menyatukan bila ambigu: `Budi` di antara `Budi Santoso` dan `Budi Hartono` tetap token sendiri — dua orang jadi satu token lebih buruk daripada satu orang dapat dua token.
- 2026-10-29 Dua bug ditemukan test sendiri di penentuan seksi: (1) `section_at` memindai `text[:pos]` sehingga baris nama terpotong, dan potongan pendek itu lolos sebagai judul seksi; (2) uji judul "≤4 kata" membuat baris isi `Proyek dikerjakan bersama-sama oleh ...` membajak peran seluruh bagian jadi `NAMA_REKAN`. Diperbaiki: hanya baris **utuh** di atas posisi yang dihitung, judul mixed-case maksimal 3 kata, dan baris `label: isi` tidak pernah dianggap judul.
- 2026-10-29 Korpus berlabel `corpus/names.json` (10 dokumen, 14 nama, 25 nilai yang wajib utuh) berisi jebakan yang sengaja dipilih: lembaga bernama orang (`Universitas Budi Luhur`, `Bank Mandiri`, `Toko Sari Rasa`) dan jalan bernama orang (`Jalan Ahmad Yani` — harus jadi `[ALAMAT_N]`, bukan nama orang). Korpus buatan sendiri, jadi angkanya batas ATAS; CV asli lebih kotor.
- 2026-10-29 Test sidecar jadi 44 (15 baru di `test_ner.py`, pakai backend tiruan supaya separuh deterministik T-137 teruji lepas dari model mana yang menang). Gate: qa PASS, test PASS, security PASS. **Benchmark model belum selesai** — pemilihan GLiNER vs cahya/bert belum diputuskan.

- 2026-10-29 **Penyederhanaan atas keluhan user ("ko ribet gini caranya")** — tujuh token peran nama diganti satu token generik: `[NAMA_KANDIDAT]` untuk pemilik CV (dari label `Nama:`) + `[NAMA_N]` untuk sisanya. Perlindungan privasi identik, yang hilang hanya labelnya; seluruh lapisan heuristik peran (akurasi 71%, 3 bug terbuka) jadi tidak terpakai dan diparkir di belakang flag `ner.ROLES` — masih ada dan masih diuji, tinggal dinyalakan bila labelnya dibutuhkan. Urutan kerja juga diubah: langsung ke jalur terpendek yang bisa dipakai (PDF teks end-to-end), sisanya menyusul.
- 2026-10-29 **Model NER dipilih: `cahya/bert-base-indonesian-NER`.** Benchmark 10 dokumen: GLiNER bocor 0/14 nama, salah-hapus 2/25, load 193,6 s, prediksi 0,92 s; cahya bocor 0/14, salah-hapus 1/25, load 44,2 s, prediksi 0,39 s. Penentu bukan angkanya: **GLiNER menelan `Supervisor Gudang` ke dalam span nama**, pelanggaran langsung aturan "jabatan dibiarkan". Satu `RUSAK` sisa pada cahya adalah label korpus yang salah (`Surabaya` memang ikut terhapus by design, dikembalikan sebagai field di T-143) — efektifnya nol salah-hapus. Peringatan: nol kebocoran atas 14 nama tulisan tangan sendiri hanya cukup untuk MENGGUGURKAN model buruk, tidak untuk menyatakan sebuah model aman. Recall lapangan belum diketahui sampai ada CV asli.
- 2026-10-29 Bug penomoran token ditemukan saat penyederhanaan: `mask_text` menetapkan token di dalam loop yang mengganti dari belakang, jadi `[NAMA_2]` muncul sebelum `[NAMA_1]`. Test lama lolos karena kebetulan nilai pertama dan terakhir sama. Dipisah jadi dua pass (nomor maju, ganti mundur) + test yang tidak bisa lolos secara kebetulan.
- 2026-10-29 **T-138 + T-142 done** — `pdfmask.py`: `apply_redactions` menghapus glyph dari content stream, lalu `doc.scrub()` membersihkan metadata/XMP/attachment/JavaScript/form field/link/bookmark/teks tak terlihat dalam satu panggilan (nama kandidat sangat sering ada di field author DocInfo buatan Word). Gate verifikasi membuka ulang hasilnya dan mencari tiap nilai di teks, metadata, annotation, widget, dan bookmark; satu saja lolos → hasil dibuang dan upload gagal. Dibuktikan 9 test: PyMuPDF, `pdftotext` eksternal, dan pemeriksaan byte mentah tiap stream yang didekompresi — ketiganya tidak menemukan data asli, sementara `PT Maju Jaya Sentosa`/`Universitas Gadjah Mada`/`Teknik Informatika`/`Rp 12.000.000` utuh.
- 2026-10-29 **T-144/T-145/T-146 (sebagian) done** — `lib/masking.js` menjembatani Node ke worker: spawn lazy (model 44 s dibayar sekali, bukan per upload dan bukan saat boot), timeout 300 s untuk permintaan pertama / 120 s berikutnya, worker yang menggantung di-SIGKILL, dan **semuanya fail closed** — worker mati/timeout/gate menolak = upload gagal, tidak ada file masuk folder media. Upload PDF di-stream ke `data/masking-staging` (mode 0700, di luar folder media dan di luar `~/.hermes`) lalu dihapus segera setelah masking; sweeper tiap 15 menit membuang sisa >1 jam. Schema v17 `doc_masking` menyimpan jenis+jumlah saja. Uji end-to-end di port terpisah: upload PDF → file di folder media sudah bertoken, staging kosong, baris log tanpa nilai, audit `doc_masked`.
- 2026-10-29 **INSIDEN production** — sesi Claude lain me-restart `chat-center.service` 14:51:51 atas izin owner untuk merilis `f1ead8f`; restart memuat working tree, jadi migrasi v17 yang belum di-commit ikut jalan di database production. Database live kini v17 sementara HEAD hanya punya 16 migrasi → **restart dari checkout bersih akan menolak start** ("schema v17 is newer than this code"). `lib/masking.js`/`server.js`/`lib/audit.js` disimpan SETELAH restart, jadi masking tidak hidup di production. Mitigasi yang diambil: `CHAT_MASKING` default **off** (restart berikutnya tidak menyalakan masking untuk tim tanpa diuji), v17 SQL dibekukan (perubahan schema berikutnya wajib v18), dan sesi lain sudah konfirmasi tidak akan commit/menyentuh file EPIC-024 maupun me-restart lagi. Commit `lib/db.js` menunggu keputusan owner.

- 2026-10-29 **Tiga bug ditemukan CV asli pertama** (`CV_ATS_Cahyo_Febrianto`, ditolak dua kali — fail closed bekerja, tidak ada file tersimpan): (1) **batas 512 token** model BERT; CV itu menghasilkan 744 dan model raise, bukan truncate → teks dipotong jadi jendela ≤1200 karakter, potongan jatuh di batas baris supaya tidak ada nama terbelah. (2) **nama termasking separuh**: setelah dipotong, model yang melihat nama terkubur ratusan baris konteks hanya mengembalikan kata pertamanya (`[NAMA_1] Santoso` — nama belakang masih terbaca), padahal pada baris tunggal ia benar → model dijalankan ulang per baris yang memuat nama, span terpanjang menang. Dipilih karena memakai kekuatan model sendiri, bukan aturan tangan tentang kata apa yang boleh menyusul nama. (3) **lubang di gate verifikasi**: ia mencari nilai utuh, jadi nama termasking separuh dinyatakan bersih → tiap kata nama ≥5 huruf ikut diperiksa.
- 2026-10-29 **Batas gate yang tidak bisa ditutup kode** (dicatat supaya tidak diklaim berlebihan): gate hanya memverifikasi nilai yang **terdeteksi**. Nama yang sama sekali tidak dikenali model tidak punya apa pun untuk dicari, dan gate akan menyatakan bersih. Jadi gate membuktikan "yang ditemukan benar-benar dihapus", BUKAN "semua nama ditemukan". Jaminan kedua hanya bisa datang dari langkah review manusia (T-148) — alasan tambahan bahwa keputusan user "review wajib" memang benar.
- 2026-10-29 **Kebocoran senyap ditemukan dan ditutup** — PDF hasil scan (tanpa text layer) sebelumnya LOLOS dengan `ok=true, log={}`: tidak ada teks → tidak ada deteksi → gate tidak punya apa pun untuk dicari → file penuh data pribadi tersimpan di folder media dan tercatat `status: masked`. Ini kegagalan yang lebih buruk daripada error karena senyap. Sekarang `scanned_pages()` menolak halaman yang punya gambar/drawing tapi teksnya <150 karakter non-spasi, dengan pesan yang menyebut nomor halamannya; dibuktikan lewat jalur upload asli (422, nol file tersimpan). Halaman kosong tanpa gambar tidak dianggap scan.
- 2026-10-29 `pdfmask.mask()` kini menghapus output-nya sendiri saat gate menolak, tidak mengandalkan caller; prefix exception Python dibuang dari pesan yang sampai ke user; pesan upload tidak lagi menyalahkan "masking gagal" untuk kasus "belum didukung". Test sidecar jadi 61 (termasuk 3 test khusus PDF scan dan 2 test dokumen panjang). Gate: qa PASS, test PASS, security PASS.

## Dependencies

- EPIC-021 (File Agent) — halaman dan tabel `agent_files` yang diperluas epik ini.
- EPIC-012 (`lib/hub.js` SSE) — untuk progres masking asinkron.
- Tidak tergantung epik lain yang belum selesai.
