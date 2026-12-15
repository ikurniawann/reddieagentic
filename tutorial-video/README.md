# Video tutorial Reddie Agent Console

Video tutorial pendek per fitur console, tanpa voice-over: musik latar, efek suara, dan subtitle
bahasa Indonesia berukuran besar. Mesin animasinya diambil dari pipeline "Motion v2" Reddie OS
(salinan referensi di `uploads/referensi-motion-v2/`, tidak masuk git). Tampilannya mengikuti
dashboard Reddie Agent (light theme): kanvas `#f6f6f7`, kartu putih radius 24 dengan bayangan lembut,
panel gelap `#141414` dengan cahaya merah, aksen `#c62d22`, font Plus Jakarta Sans (OFL, di `_assets/fonts`).
Override tema ada di bagian akhir `<style>` di `_tools/motion.html`.

## Isi folder

| Path | Isi |
| --- | --- |
| `videos/<id>.js` | Naskah satu video: adegan, subtitle, shot, target klik. Satu file per video |
| `NASKAH.md` | Daftar seri dan draf subtitle semua video, sebelum dijadikan `videos/<id>.js` |
| `_tools/shots.json` | Daftar screenshot: path console dan skrip yang menyiapkan tampilan |
| `_tools/capture.mjs` | Mengambil screenshot dari instance demo, mengukur posisi tombol ke `_tools/rects.js` |
| `_tools/engine.js`, `motion.html` | Mesin animasi deterministik (semua dihitung dari waktu t) |
| `_tools/render.mjs` | Render frame lewat Chromium headless, gabung dengan ffmpeg |
| `render.sh` | Pembungkus `render.mjs` dengan batas CPU 2 core dan memori 3 GB (wajib di REDDIE-SERVER) |
| `out/` | Video jadi (`.mp4`) dan subtitle (`.srt`). Tidak masuk git |

## Langkah membuat video

1. **Jalankan instance demo** (bukan production, database terpisah, data fiktif):

   ```bash
   D=$PWD/data/tutorial-demo
   CHAT_DEV=1 CHAT_AGENTS=reddie CHAT_PORT=8650 CHAT_HOST=127.0.0.1 \
     CHAT_MEDIA_DIR=$D/media CHAT_DB_PATH=$D/chat-center.db node server.js
   ```

   Akun demo dibuat sekali: `printf '%s\n' "<password>" | CHAT_DB_PATH=$D/chat-center.db node scripts/users.js add demo --name "Demo Reddie" --admin`,
   lalu simpan password di `data/tutorial-demo/.demo-pass` (mode 600).

2. **Ambil screenshot** (viewport 1366x768, gambar 3840x2160):

   ```bash
   cd tutorial-video
   node _tools/capture.mjs                 # semua shot
   node _tools/capture.mjs wz-wa-qr        # satu shot
   node _tools/capture.mjs --probe /console   # cek label yang terlihat di satu halaman
   ```

   Skrip menolak alamat production. Tampilan yang butuh data (QR WhatsApp, agent aktif) diisi
   lewat field `do` di `shots.json`, di browser saja, tanpa menulis ke server.

3. **Cek gambar dulu, baru render penuh:**

   ```bash
   ./render.sh --video onboarding --contact 25     # lembar kontak -> _build/stills-onboarding/contact.jpg
   ./render.sh --video onboarding --stills 20,95   # frame tertentu
   ./render.sh --video onboarding                  # MP4 + SRT -> out/
   ./render.sh --video onboarding --portrait       # versi 9:16
   ```

## Aturan naskah

- Satu beat = satu kalimat atau dua kalimat pendek. Durasi beat dihitung dari panjang subtitle
  (12 huruf per detik, minimal 3,2 detik); pakai `hold` bila layar butuh waktu lebih lama.
- Nama tombol dan menu ditulis persis seperti di layar dan dibungkus `<b>..</b>`, supaya tampil berwarna.
- Klaim fitur dicek ke kode (`trial/live-*.js`) dan epic terkait, bukan dikarang.
- Bahasa: "kamu", kalimat aktif, tanpa tanda pisah panjang.
