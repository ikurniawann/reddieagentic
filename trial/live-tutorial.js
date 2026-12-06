/* ================= LIVE: TUTORIAL (EPIC-050) =================
   The "Tutorial" menu: every setup the console needs, in the setup wizard's
   look (dark rail of topics, steps on the right). Any topic opens directly;
   each says whether it is done, how to do it, and has a button that goes
   straight to the action. Statuses come from the same loads the pages use
   (LMA, LWA, LTG, LLC and /api/console/summary). */
const TUT={k:'agent',sum:null,loading:false};
const tutAdmin=()=>typeof lmaAdmin==='function'?lmaAdmin():true;
const tutNoStyle=()=>LMA.agents.filter(a=>!a.style);
// [key, title, short, done(), why, steps[], actions[[label, icon, fn]]]
function tutTopics(){
  const tr=TRIAL.role==='trial',sum=TUT.sum;
  return [
    ['agent','Buat agent','Class, gaya, avatar',()=>LMA.agents.length>0,
      'Setiap agent punya nama, peran, gaya komunikasi, memori, dan folder sendiri. Buat beberapa agent untuk pekerjaan yang berbeda.',
      ['Buka menu <b>Multi Agent</b>, klik <b>Tambah Agent</b>.','Isi nama, lalu pilih <b>class</b> (peran) agent.','Pilih <b>gaya komunikasi</b>: Profesional, Casual, atau Educative.','Pilih avatar: maskot, atau upload foto sendiri.','Klik <b>Rekrut Agent</b>. Agent langsung bisa diajak chat.'],
      tutAdmin()?[['Rekrut agent sekarang','plus',()=>forgeOpen(null)],['Buka Multi Agent','users',()=>go('multi')]]:[['Buka Multi Agent','users',()=>go('multi')]]],
    ['style','Gaya komunikasi','Cara agent bicara',()=>LMA.agents.length>0&&!tutNoStyle().length,
      'Gaya komunikasi mengubah cara agent menjawab di Console, WhatsApp, dan Telegram: Profesional (baku, "Anda"), Casual (santai, "kamu"), atau Educative (menjelaskan dengan contoh).',
      ['Buka menu <b>Multi Agent</b>.','Klik <b>Atur</b> pada agent yang ingin diubah.','Pilih gaya di bagian <b>Gaya komunikasi</b>, lalu <b>Simpan</b>.','Gaya baru berlaku untuk percakapan berikutnya.'],
      tutAdmin()&&tutNoStyle().length?[['Atur '+tutNoStyle()[0].name,'gear',()=>forgeOpen(tutNoStyle()[0])],['Buka Multi Agent','users',()=>go('multi')]]:[['Buka Multi Agent','users',()=>go('multi')]]],
    ['wa','WhatsApp','Tautkan nomor bot',()=>!!S.wa.connected,
      'Agent menjawab dari nomor WhatsApp khusus bot. Kamu dan nomor yang kamu izinkan bisa chat dengan agent dari HP.',
      ['Siapkan <b>nomor khusus untuk bot</b>, bukan nomor pribadi.','Buka <b>WhatsApp Integrasi</b>, pilih agent yang menjawab, klik <b>Tampilkan QR</b>.','Di HP nomor bot: <b>⋮ / Setelan → Perangkat tertaut → Tautkan perangkat</b>, lalu scan QR.','Klik <b>Buat kode penghubung</b> dan kirim kodenya dari WhatsApp pribadimu.','Tambahkan nomor lain yang boleh dibalas di <b>Nomor diizinkan</b>.'],
      [['Buka WhatsApp Integrasi','wa',()=>go('wa')]]],
    ['tg','Telegram','Hubungkan bot',()=>!!S.tg.connected,
      'Bot Telegram milikmu menjadi jalur chat ke agent yang sama dengan di Console.',
      ['Buka <b>@BotFather</b> di Telegram, kirim <span class="mono">/newbot</span>.','Beri nama dan username bot (harus diakhiri <span class="mono">bot</span>).','Salin <b>HTTP API token</b>.','Buka <b>Telegram Integrasi</b>, tempel token, lalu hubungkan akun Telegram-mu.'],
      [['Buka Telegram Integrasi','tg',()=>go('tg')]]],
    ['local','Local Connection','Akses file di PC',()=>!!S.local.connected,
      'Agent bisa membaca file di laptop atau PC kamu, hanya di folder yang kamu izinkan, dan hanya agent yang kamu pilih. Kamu juga bisa mengizinkan agent mengedit, memindah, atau menghapus file di PC itu.',
      ['Buka <b>Local Connection</b>, pilih agent yang boleh memakai PC ini.','Klik <b>Buat kode</b> (berlaku 10 menit).','Di PC itu, buka Terminal atau PowerShell, tempel perintahnya, tekan Enter.','Tunggu PC tampil <b>online</b>, lalu tambahkan folder yang boleh dibaca agent.','Jika perlu, nyalakan <b>Edit</b>, <b>Pindah</b>, <b>Hapus</b>, atau <b>Kontrol browser</b> di kartu PC. File yang dihapus masuk Sampah Reddie di PC itu selama 30 hari.'],
      [['Buka Local Connection','monitor',()=>go('local')]]],
    ['schedule','Jadwal rutin','Tugas otomatis',()=>!!(sum&&sum.routines&&sum.routines.total),
      'Agent mengerjakan tugas rutin sendiri, mis. laporan setiap pagi jam 8, dan hasilnya masuk ke chat.',
      ['Buka <b>Schedule & Automation</b>.','Klik buat jadwal, tulis tugasnya dalam kalimat biasa.','Pilih agent dan waktunya (harian, mingguan, atau sekali).','Simpan. Hasil tiap jalan muncul di riwayat dan chat.'],
      [['Buka Schedule & Automation','clock',()=>go('schedule')]]],
    ['data','Data Room','Simpan file kerja',()=>!!(sum&&sum.files&&sum.files.total),
      'File di Data Room bisa dibaca agent. Setiap agent punya folder sendiri.',
      ['Buka <b>Data Room</b>.','Pilih folder agent, lalu unggah file (PDF, Excel, Word, gambar).','Di Chat, minta agent membaca atau meringkas file itu.'],
      [['Buka Data Room','folder',()=>go('data')]]],
    ['tour','Tour console','Kenali semua menu',null,
      'Tour menyorot menu utama console satu per satu dengan penjelasan singkat. Bisa diulang kapan saja dari tombol Tour di kanan atas.',
      ['Klik <b>Mulai tour</b>.','Pakai <b>Lanjut</b> dan <b>Kembali</b> (atau tombol panah) untuk pindah langkah.','Tekan <b>Esc</b> atau ikon tutup untuk berhenti.'],
      [['Mulai tour','spark',()=>ltourStart()]]]
  ].filter(t=>!(tr&&t[0]==='schedule'&&!TRIAL.live));
}
function tutPage(){
  const list=tutTopics(),i=Math.max(0,list.findIndex(t=>t[0]===TUT.k)),t=list[i];
  const [key,title,,done,why,steps,acts]=t;
  const counted=list.filter(x=>x[3]),fin=counted.filter(x=>x[3]()).length;
  const state=done?(done()?`<div class="ok-box">${ic('check')}Sudah selesai. Kamu tetap bisa membuka dan mengubahnya.</div>`:`<div class="tut-todo">${ic('clock',16)}Belum diatur</div>`):'';
  return `<div class="page-h"><div><h2>Tutorial</h2><p>Pilih yang ingin kamu atur. ${fin} dari ${counted.length} sudah selesai.</p></div></div>
  <div class="wz-box tut-box">
    <div class="wz-rail">
      <div class="row" style="position:relative;z-index:1"><span style="width:40px;height:40px;display:block">${mascot(S.agent.color)}</span><div><b style="font-size:19px;font-weight:800">Reddie Tutorial</b><div style="font-size:12px;color:#8b8b92">Panduan setup</div></div></div>
      <div class="wz-steps">${list.map(([k,tt,sh,d],n)=>{const ok=d&&d();return `<button type="button" class="wz-step tut-step ${k===key?'on':ok?'done':''}" data-tut="${k}"><span class="n">${ok?ic('check',16):n+1}</span><div><b>${tt}</b><small>${sh}</small></div></button>`}).join('')}</div>
    </div>
    <div class="wz-main">
      <div class="wz-body">
        <h2>${title}</h2><p class="sub">${esc(why)}</p>
        ${state}
        <ol class="tut-steps">${steps.map(s=>`<li><span>${s}</span></li>`).join('')}</ol>
        <div class="tut-acts">${acts.map(([l,ic_],n)=>`<button class="btn ${n?'btn-line':'btn-red'}" data-tut-act="${n}">${ic(ic_,16)}${esc(l)}</button>`).join('')}</div>
      </div>
      <div class="wz-foot">
        <div class="prog"><i style="width:${counted.length?fin/counted.length*100:0}%"></i></div>
        <span style="flex:1"></span>
        ${i>0?`<button class="btn btn-line" id="tutPrev">${ic('chevL',16)}Sebelumnya</button>`:''}
        ${i<list.length-1?`<button class="btn btn-line" id="tutNext">Berikutnya${ic('chevR',16)}</button>`:''}
      </div>
    </div>
  </div>`;
}
function tutCss(){
  if($('#tutCss'))return;
  const st=document.createElement('style');st.id='tutCss';
  st.textContent=`.tut-box{width:100%;height:min(640px,calc(var(--vh) - 190px));min-height:520px;animation:none;box-shadow:var(--shadow)}
.tut-step{width:100%;text-align:left;cursor:pointer;font:inherit;background:none;border:0}
.tut-step:hover{color:#fff}
.tut-step.done{color:#d6d6da}.tut-step.done .n{background:#22c55e;border-color:#22c55e;color:#fff}
.tut-steps{margin:18px 0 22px 0;padding:0;list-style:none;counter-reset:t;display:grid;gap:10px;max-width:640px}
.tut-steps li{counter-increment:t;display:flex;gap:12px;align-items:flex-start;line-height:1.6;font-size:14px}
.tut-steps li::before{content:counter(t);flex-shrink:0;width:26px;height:26px;border-radius:50%;background:var(--surface-2);display:grid;place-items:center;font-weight:700;font-size:12px}
.tut-acts{display:flex;gap:10px;flex-wrap:wrap}
.tut-todo{display:inline-flex;gap:8px;align-items:center;background:var(--amber-soft,#fef3c7);color:var(--amber,#b45309);padding:9px 14px;border-radius:12px;font-weight:600;font-size:13px}
@media (max-width:820px){.tut-box{height:auto;min-height:0;grid-template-columns:1fr}.tut-box .wz-rail{padding:16px}.tut-box .wz-steps{flex-direction:row;overflow-x:auto;margin-top:12px}.tut-box .wz-step small{display:none}.tut-box .wz-step b{white-space:nowrap}}`;
  document.head.appendChild(st);
}
function tutPaint(){if(page==='tutorial'){$('#content').innerHTML=tutPage();tutBind()}}
function tutBind(){
  tutCss();
  const list=tutTopics(),i=Math.max(0,list.findIndex(t=>t[0]===TUT.k));
  document.querySelectorAll('[data-tut]').forEach(b=>b.onclick=()=>{TUT.k=b.dataset.tut;tutPaint()});
  document.querySelectorAll('[data-tut-act]').forEach(b=>b.onclick=()=>list[i][6][+b.dataset.tutAct][2]());
  const p=$('#tutPrev');if(p)p.onclick=()=>{TUT.k=list[i-1][0];tutPaint()};
  const n=$('#tutNext');if(n)n.onclick=()=>{TUT.k=list[i+1][0];tutPaint()};
}
// Opens on the first topic that still needs doing, once the statuses are in.
async function tutAfter(){
  tutBind();
  if(!TRIAL.live||TUT.loading)return;
  TUT.loading=true;
  const first=!TUT.sum;
  await Promise.allSettled([lmaLoad(),lwaLoad(),ltgLoad(),llcLoad(),liveApi('GET','/api/console/summary').then(d=>{TUT.sum=d})]);
  TUT.loading=false;
  if(first){const todo=tutTopics().find(t=>t[3]&&!t[3]());if(todo)TUT.k=todo[0]}
  try{renderNav()}catch(e){}
  tutPaint();
}
