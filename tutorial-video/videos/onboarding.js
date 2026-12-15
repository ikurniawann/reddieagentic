// Video tutorial 01: wizard setup agent pertama (EPIC-034/036/049/053). Klaim dicek ke trial/live-wizard.js dan trial/live-tour.js.
// Satu sumber untuk subtitle dan animasi (_tools/engine.js). Tanpa VO.
// beats[].vo      : teks subtitle. <b>..</b> = nama tombol/menu, tampil berwarna (di SRT tag dibuang)
// beats[].text    : frasa singkat di kolom kiri
// beats[].shot    : nama file di _assets/screens (lihat _tools/shots.json)
// beats[].page    : lokasi di console, tampil di bilah judul jendela
// beats[].target  : teks elemen di layar; posisinya diukur capture.mjs ke rects.js
// beats[].focus   : area yang dibingkai kamera [x, y, w, h] dalam px logis 1920x1080
// beats[].sticker : stiker yang memantul saat klik
// beats[].hold    : durasi minimal beat (detik), bila subtitle pendek tapi layar perlu waktu
window.VIDEO_META = { title: 'Reddie Tutorial 01 - Setup Agent Pertama' };
const C = { red: '#c62d22', ink: '#141414', blush: '#fdecea' };   // palet dashboard Reddie Agent
const PAGE = 'Console / Setup agent';
window.SCENES = [
  {
    id: 'intro', kind: 'intro', lead: 1.5, tail: 0.5,
    hero: 'Reddie', badge: 'Tutorial', tag: ['Setup agent', 'pertamamu'],
    icons: ['id-card', 'cpu', 'messages-square', 'power', 'smartphone', 'compass'], sticker: '6 langkah singkat',
    beats: [
      { vo: 'Selamat datang di Reddie Agent Console.' },
      { vo: 'Di video ini kamu menyiapkan agent AI pertama, dari memberi nama sampai menautkan WhatsApp.' },
      { vo: 'Wizard setup terbuka sendiri saat kamu login pertama kali.' },
    ],
  },
  {
    id: 'agent', kind: 'module', word: 'Identitas Agent', color: C.red,
    beats: [
      { vo: '<b>Langkah 1.</b> Beri agent kamu nama. Nama ini muncul di chat dan di WhatsApp.', text: 'Beri nama agent', shot: 'wz-agent', page: PAGE, target: 'Nama agent', focus: [660, 120, 920, 420] },
      { vo: 'Pilih class sesuai pekerjaannya, misalnya <b>Sales Assistant</b> untuk mengejar prospek.', text: 'Pilih class (peran)', shot: 'wz-agent-filled', page: PAGE, target: 'Sales Assistant', focus: [660, 300, 920, 380], sticker: 'Sales Assistant' },
      { vo: 'Gaya bicara, avatar, dan instruksi tambahan ada di bawahnya. Setelah itu klik <b>Lanjut</b>.', text: 'Gaya, avatar, instruksi', shot: 'wz-agent-filled', page: PAGE, target: 'Lanjut', focus: [660, 560, 920, 400] },
    ],
  },
  {
    id: 'brain', kind: 'module', word: 'AI Brain', color: C.ink,
    beats: [
      { vo: '<b>Langkah 2.</b> Agent memakai <b>Reddie AI</b> yang sudah terpasang di server. Kamu tidak perlu menyiapkan API key.', text: 'Reddie AI, tanpa API key', shot: 'wz-brain', page: PAGE, target: 'Reddie AI', focus: [660, 120, 920, 420], sticker: 'Tanpa API key' },
    ],
  },
  {
    id: 'channel', kind: 'module', word: 'Channel Chat', color: C.blush,
    beats: [
      { vo: '<b>Langkah 3.</b> Agent langsung bisa kamu ajak chat di <b>Console</b>.', text: 'Console langsung aktif', shot: 'wz-channel', page: PAGE, target: 'Console', focus: [680, 130, 880, 420] },
      { vo: 'Kamu menautkan WhatsApp setelah agent aktif. Telegram bisa kamu hubungkan nanti dari menunya.', text: 'WhatsApp dan Telegram menyusul', shot: 'wz-channel', page: PAGE, target: 'WhatsApp', focus: [680, 260, 880, 420] },
    ],
  },
  {
    id: 'activate', kind: 'module', word: 'Aktifkan', color: C.red,
    beats: [
      { vo: '<b>Langkah 4.</b> Cek ringkasannya, lalu klik <b>Aktifkan Agent</b>.', text: 'Cek ringkasan', shot: 'wz-review', page: PAGE, target: 'Aktifkan Agent', focus: [660, 420, 920, 500] },
      { vo: 'Rina sudah aktif, lengkap dengan folder Data Room miliknya sendiri.', text: 'Agent aktif', shot: 'wz-active', page: PAGE, target: 'sudah aktif', focus: [660, 120, 920, 420], sticker: 'Aktif!' },
    ],
  },
  {
    id: 'wa', kind: 'module', word: 'WhatsApp', color: C.ink,
    beats: [
      { vo: '<b>Langkah 5.</b> Siapkan nomor WhatsApp khusus bot, bukan nomor pribadi. Klik <b>Tampilkan QR</b>.', text: 'Nomor khusus bot', shot: 'wz-wa', page: PAGE, target: 'Tampilkan QR', focus: [660, 120, 920, 420] },
      { vo: 'Di HP nomor bot, buka <b>Setelan → Perangkat tertaut → Tautkan perangkat</b>, lalu scan QR-nya.', text: 'Scan QR dari HP bot', shot: 'wz-wa-qr', page: PAGE, target: 'Perangkat tertaut', focus: [660, 200, 920, 520], hold: 5.5 },
      { vo: 'Nomor tertaut. Belum punya nomor bot? Klik <b>Lewati, nanti saja</b> dan tautkan dari menu WA Integrations.', text: 'Bisa dilewati dulu', shot: 'wz-wa-linked', page: PAGE, target: 'sudah tertaut', focus: [660, 120, 920, 420], sticker: 'Tertaut' },
    ],
  },
  {
    id: 'tour', kind: 'module', word: 'Tour', color: C.blush,
    beats: [
      { vo: '<b>Langkah 6.</b> Klik <b>Mulai tour</b> untuk mengenal menu console.', text: 'Mulai tour', shot: 'wz-tour', page: PAGE, target: 'Mulai tour', focus: [660, 560, 920, 400] },
      { vo: 'Tour menyorot menu satu per satu. Klik <b>Lanjut</b> atau tekan tombol panah.', text: 'Menu satu per satu', shot: 'tour-1', page: 'Console / Beranda', target: 'Lanjut', focus: [0, 60, 1000, 640] },
      { vo: 'Mau mengulang? Tombol <b>Tour</b> di kanan atas selalu ada.', text: 'Ulangi kapan saja', shot: 'tour-end', page: 'Console / Beranda', target: 'Tour', focus: [1000, 0, 920, 520], sticker: 'Tour' },
    ],
  },
  {
    id: 'outro', kind: 'outro', color: '#f6f6f7', lead: 6.4, tail: 3.6,
    flow: [['id-card', 'Identitas', '#FFFFFF'], ['cpu', 'AI Brain', '#c62d22'], ['messages-square', 'Channel', '#FFFFFF'], ['power', 'Aktifkan', '#141414'], ['smartphone', 'WhatsApp', '#FFFFFF'], ['compass', 'Tour', '#c62d22'], ['bot', 'Reddie', '#fdecea']],
    flowIcon: 'rocket', lines: ['Agent pertamamu', 'siap kerja.'],
    endTitle: 'Reddie', endBadge: 'Agent', endSub: 'Berikutnya: chat dengan agent', contact: 'agenticreddie.reddie.id',
    beats: [
      { vo: 'Selesai. Agent pertamamu sudah siap kerja.' },
      { vo: 'Lanjut ke tutorial berikutnya: chat dengan agent.' },
    ],
  },
];
