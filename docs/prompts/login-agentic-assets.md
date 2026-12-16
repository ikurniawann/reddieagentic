# Prompt ChatGPT: aset login Agentic per section

Unggah dua gambar ke ChatGPT (fitur yang bisa menjalankan Python), beri nama `dark.webp` dan `light.webp`, lalu tempel prompt di bawah. Hasilnya satu zip dengan susunan yang sama seperti aset login RedERP (`public/brand/login/erp/{dark,light}`).

```text
Saya mengunggah dua gambar isometrik berukuran 1672×941 px: dark.webp (tema gelap) dan light.webp (tema terang). Potong keduanya per section dengan Python (Pillow) dan buatkan satu file zip aset. Jangan menggambar ulang atau mengubah piksel gambar; semua aset harus potongan dari gambar asli.

Untuk setiap tema, buat:
1. base.webp: gambar penuh 1672×941. Di dalam setiap poligon section, timpa dengan "soket": tema gelap = hitam alpha 0,6; tema terang = putih alpha 0,6. Di luar poligon, piksel tetap asli.
2. <id>.webp untuk setiap section: potong ke kotak pembatas poligon (bounding box, dibulatkan ke piksel), piksel di luar poligon transparan. Tepi mask dibuat halus: gambar mask di 4× ukuran lalu perkecil dengan LANCZOS. Simpan WebP dengan alpha, quality 92.
3. preview.png: gambar asli dengan garis tepi semua poligon (hijau, 3 px) dan nama id-nya, untuk pengecekan.

Koordinat poligon dalam piksel gambar asli, urutan titik [x, y]:

DARK (dark.webp)
hub:      [[600,135],[700,45],[980,45],[1080,170],[1080,370],[1062,522],[985,562],[840,664],[576,530],[600,390]]
data:     [[360,150],[475,150],[575,215],[580,370],[520,395],[430,385],[360,290]]
plan:     [[1120,195],[1225,155],[1350,165],[1350,315],[1215,375],[1120,375]]
auto:     [[290,360],[390,365],[480,400],[480,555],[400,570],[290,545]]
apps:     [[1185,385],[1290,365],[1395,370],[1395,515],[1310,550],[1185,535]]
multi:    [[410,555],[515,555],[625,585],[625,750],[505,760],[410,720]]
approval: [[972,588],[1085,555],[1165,590],[1165,760],[1060,770],[962,705]]

LIGHT (light.webp)
hub:      [[610,120],[580,15],[700,10],[960,20],[1075,30],[1135,85],[1260,90],[1260,195],[1090,270],[1050,330],[1150,480],[1130,560],[930,640],[835,690],[620,600],[525,520],[560,430],[650,400],[665,190]]
plan:     [[380,195],[490,150],[605,160],[605,285],[490,370],[380,370]]
data:     [[230,285],[345,285],[440,360],[440,550],[330,555],[290,500],[230,410]]
apps:     [[410,520],[520,515],[660,525],[660,670],[505,725],[410,715]]
auto:     [[1095,240],[1185,195],[1285,200],[1285,390],[1200,420],[1095,415]]
approval: [[1210,395],[1315,380],[1435,390],[1435,540],[1310,585],[1210,580]]
multi:    [[930,640],[1060,565],[1195,580],[1195,735],[1105,790],[930,780]]

Isi tiap section (untuk mengecek potongan tidak memotong objek):
- hub: chip di tengah, kolom kaca merah berisi kubus melayang, otak jaringan (gelap), dan panel ikon yang tersambung ke kolom.
- data: robot putih duduk di balok dengan tablet/laptop dan panel grafik batang.
- plan: robot merah menunjuk panel flowchart.
- auto: robot merah dengan roda gigi.
- apps: gelap = robot putih berlutut dengan tumpukan layer menyala; terang = robot putih berdiri menunjuk panel grafik donat.
- multi: gelap = robot putih berlutut dengan kubus rakitan; terang = robot merah berlutut menyusun kubus.
- approval: robot dengan panel checklist.
Kalau sebuah objek terpotong di tepi poligon, perlebar poligon itu secukupnya, catat perubahannya, dan pakai koordinat baru di sections.json.

Juga buat sections.json:
{
  "size": [1672, 941],
  "dark":  { "<id>": { "box": [x, y, w, h], "points": [[x, y], ...] }, ... },
  "light": { "<id>": { "box": [x, y, w, h], "points": [[x, y], ...] }, ... }
}
"box" adalah kotak pembatas yang dipakai untuk memotong <id>.webp, supaya potongan bisa ditaruh kembali tepat di posisinya di atas base.webp.

Susunan zip (nama file huruf kecil):
agentic/
  dark/  base.webp hub.webp data.webp plan.webp auto.webp apps.webp multi.webp approval.webp preview.png
  light/ base.webp hub.webp data.webp plan.webp auto.webp apps.webp multi.webp approval.webp preview.png
  sections.json

Beri nama zip agentic-login-assets.zip dan berikan tautan unduhnya. Tampilkan juga kedua preview.png di chat.
```
