# Naskah seri video tutorial

Draf subtitle untuk seluruh seri. Video yang sudah jadi naskahnya pindah ke `videos/<id>.js`;
dokumen ini tetap menjadi daftar seri dan tempat review teks sebelum dibuat videonya.

Sumber langkah: menu **Tutorial** di console (`trial/live-tutorial.js`), wizard (`trial/live-wizard.js`),
dan tour (`trial/live-tour.js`). Teks dalam **tebal** = nama tombol atau menu persis seperti di layar.

Format setiap video: intro (judul + ikon), satu bab per langkah, outro (rangkuman + tutorial berikutnya).
Landscape 16:9 dulu; versi 9:16 bisa dibuat dari naskah yang sama (`--portrait`).

## Daftar seri

| No | Video | File | Status |
| --- | --- | --- | --- |
| 01 | Setup agent pertama (wizard) | `videos/onboarding.js` | Render pertama selesai, menunggu review |
| 02 | Daftar akun trial dan verifikasi email | - | Draf. Alur reddie.id → email → `/verify` perlu dicek di layar |
| 03 | Chat dengan agent | - | Draf. Butuh percakapan contoh di instance demo |
| 04 | Multi Agent dan gaya komunikasi | - | Draf |
| 05 | Tautkan WhatsApp | - | Draf |
| 06 | Hubungkan Telegram | - | Draf |
| 07 | Local Connection (file di PC) | - | Draf |
| 08 | Schedule & Automation | - | Draf |
| 09 | Data Room | - | Draf |
| 10 | Digital Virtual Office | - | Belum ditulis. Perlu cek EPIC-048 |
| 11 | Koneksi Google (Gmail, Calendar, Drive) | - | Belum ditulis. Perlu cek EPIC-043 |

---

## 01 · Setup agent pertama

Sudah jadi `videos/onboarding.js`. Ringkasan bab: Identitas Agent → AI Brain → Channel Chat →
Aktifkan → WhatsApp → Tour.

## 02 · Daftar akun trial dan verifikasi email

> Perlu dicek di layar sebelum dibuat: teks tombol di landing reddie.id, isi email verifikasi,
> dan halaman `/verify` (buat password).

1. Buka **reddie.id**, klik tombol daftar dan isi nama serta email kerjamu.
2. Cek kotak masuk. Klik tautan verifikasi dari Reddie.
3. Buat password, minimal 10 karakter. Kamu memakai email dan password ini untuk masuk lagi.
4. Console terbuka, dan wizard setup langsung menyambutmu. Lanjut ke video 01.

## 03 · Chat dengan agent

> Instance demo tidak tersambung ke Hermes, jadi balasan agent perlu disiapkan di shot (field `do`).

1. Buka menu **Chat Agent**. Pilih agent yang ingin kamu ajak bicara.
2. Ketik pertanyaan atau tugas dalam kalimat biasa, lalu kirim.
3. Lampirkan file, misalnya PDF penawaran, lalu minta agent meringkasnya.
4. Minta agent membuat dokumen. Hasilnya tersimpan di folder agent itu di Data Room.

## 04 · Multi Agent dan gaya komunikasi

1. Buka menu **Multi Agent**, klik **Tambah Agent**.
2. Isi nama, lalu pilih class sesuai pekerjaannya.
3. Pilih gaya komunikasi: **Profesional**, **Casual**, atau **Educative**.
4. Pilih avatar: maskot Reddie, preset, atau upload foto sendiri.
5. Klik **Rekrut Agent**. Agent baru langsung bisa kamu ajak chat.
6. Mau mengubah gaya agent lama? Klik **Atur** pada kartunya, pilih gaya, lalu **Simpan**.
7. Gaya baru berlaku di Console, WhatsApp, dan Telegram mulai percakapan berikutnya.

## 05 · Tautkan WhatsApp

1. Siapkan nomor khusus untuk bot. Jangan pakai nomor pribadi.
2. Buka **WA Integrations**, pilih agent yang menjawab, klik **Tampilkan QR**.
3. Di HP nomor bot, buka **Setelan → Perangkat tertaut → Tautkan perangkat**, lalu scan QR-nya.
4. Klik **Buat kode penghubung** dan kirim kodenya dari WhatsApp pribadimu.
5. Tambahkan nomor lain yang boleh dibalas di **Nomor diizinkan**.
6. Bot hanya membalas kamu dan nomor yang kamu izinkan.

## 06 · Hubungkan Telegram

1. Di Telegram, buka **@BotFather** dan kirim `/newbot`.
2. Beri nama dan username bot. Username harus berakhiran `bot`.
3. Salin **HTTP API token** dari BotFather.
4. Buka **Telegram Integrations** di console, tempel tokennya.
5. Hubungkan akun Telegram-mu. Sekarang kamu bisa chat dengan agent yang sama dari Telegram.

## 07 · Local Connection

1. Buka **Local Connection**, pilih agent yang boleh memakai PC ini.
2. Klik **Buat kode**. Kode berlaku 10 menit.
3. Di PC itu, buka Terminal atau PowerShell, tempel perintahnya, lalu tekan Enter.
4. Tunggu sampai PC tampil **online**.
5. Tambahkan folder yang boleh dibaca agent. Agent hanya melihat folder yang kamu izinkan.

## 08 · Schedule & Automation

1. Buka **Schedule & Automation**.
2. Buat jadwal baru, lalu tulis tugasnya dalam kalimat biasa. Contoh: "Rangkum penjualan kemarin setiap pagi."
3. Pilih agent dan waktunya: harian, mingguan, atau sekali.
4. Simpan. Setiap kali jadwal berjalan, hasilnya muncul di riwayat dan di chat.

## 09 · Data Room

1. Buka **Data Room**. Setiap agent punya folder sendiri.
2. Pilih folder agent, lalu unggah file: PDF, Excel, Word, atau gambar.
3. Buka **Chat Agent** dan minta agent membaca atau meringkas file itu.
