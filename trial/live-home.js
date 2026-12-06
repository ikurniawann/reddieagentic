/* ================= LIVE HOME + NOT-YET PAGES (EPIC-031) =================
   Only on /console: Beranda from /api/console/summary and /healthz; the pages
   that are not connected yet (WhatsApp, Telegram, Local Connection) say so
   instead of showing sample data; the Office carries a "sample" note; the
   bell and the user menu show real things. Uses liveApi from live-chat.js.
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const LHOME={data:null,hermes:null,agent:null,loaded:false};
const lhAgo=ms=>{const m=Math.round((Date.now()-ms)/60000);if(m<1)return 'baru saja';if(m<60)return m+' mnt';const h=Math.round(m/60);if(h<24)return h+' jam';return new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short'}).format(ms)};
const lhName=id=>String(id||'').charAt(0).toUpperCase()+String(id||'').slice(1);
function lhActivityRow(a){
  const k={chat:['chat','red','Menjawab: '],routine:['clock','amber','Jadwal: '],file:['folder','blue',a.source==='agent'?'File dibuat: ':'File diunggah: ']}[a.kind]||['spark','','' ];
  const sub=a.kind==='routine'?(a.status==='done'?'Selesai':a.status==='error'?'Gagal':'Berjalan')+' · '+lhName(a.agent):lhName(a.agent);
  return `<div class="list-row"><div class="ico-box ${k[1]}">${ic(k[0],18)}</div><div class="t"><b>${esc(k[2]+a.title)}</b><small>${esc(sub)}</small></div><span class="hint">${lhAgo(a.at)}</span></div>`;
}
// EPIC-061: Beranda is the overview of the account's main agent (the team's
// main agent; on a trial account its first active agent). An account without
// an agent, or a server that cannot say, keeps the set-up page below.
const lhAgentId=()=>TRIAL.role==='trial'?((LMA.agents.find(a=>a.enabled)||LMA.agents[0]||{}).id||null):'main';
function liveHomePage(){
  if(!LHOME.loaded)return '<div class="card empty">Memuat…</div>';
  const d=LHOME.agent,ts=TRIAL.trial||{};
  if(!d)return liveHomeSetup();
  return ladOverview(d)+(TRIAL.role==='trial'?`<p class="hint" style="margin-top:14px">Akun trial ${ts.expired?'sudah berakhir':'aktif '+ts.daysLeft+' hari lagi'}. ${(LHOME.data&&LHOME.data.today.questions)||ts.messagesToday||0} dari ${ts.dailyLimit||50} pesan terpakai hari ini.</p>`:'');
}
function lhBind(){
  const d=LHOME.agent;if(!d||page!=='home')return;
  const id=d.agent.id,all=s=>document.querySelectorAll('#content '+s),chat=()=>livePick(id==='main'?'':id);
  all('[data-lad-tab]').forEach(b=>{const f=()=>{LAD.next={id,tab:b.dataset.ladTab};go('multi')};b.onclick=f;if(b.getAttribute('role')==='button')b.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();f()}}});
  all('[data-lad-go]').forEach(b=>b.onclick=()=>go(b.dataset.ladGo));
  const ask=$('#ladAsk');if(ask)ask.onsubmit=e=>{e.preventDefault();const v=$('#ladAskInp').value.trim();chat();if(v)setTimeout(()=>{const i=$('#chatInp');if(i){i.value=v;i.focus()}},60)};
}
function liveHomeSetup(){
  const d=LHOME.data,h=LHOME.hermes,name=S.agent.name;
  const v=x=>d?x:'…';
  const tr=TRIAL.role==='trial',ts=TRIAL.trial||{};
  const steps=tr?[
    ['Password dibuat',!!ts.passwordSet,'wizard'],
    ['Agent pertama dibuat',!!(d&&d.agents.extra),'wizard'],
    ['Pesan pertama',!!(d&&d.conversations),'chat'],
    ['File pertama di Data Room',!!(d&&d.files.total),'data'],
    ['WhatsApp terhubung',S.wa.connected,'wa'],
    ['Telegram terhubung',S.tg.connected,'tg']]:[
    [`Agent ${name} aktif`,h===true,'chat'],
    ['Agent tambahan dibuat',!!(d&&d.agents.extra),'multi'],
    ['Jadwal pertama dibuat',!!(d&&d.routines.total),'schedule'],
    ['File pertama di Data Room',!!(d&&d.files.total),'data'],
    ['WhatsApp terhubung',S.wa.connected,'wa'],
    ['Telegram terhubung',S.tg.connected,'tg']];
  const done=steps.filter(s=>s[1]).length;
  const pill=(ok,t)=>`<span class="pill"><i class="dot ${ok?'':'off'}"></i>${t}</span>`;
  return `
  <div class="hero">
    <div class="mas">${mascot(S.agent.color)}</div>
    <div>
      <h2>Halo ${esc(TRIAL.first)}, ${tr?'selamat datang di Reddie':esc(name)+' siap kerja'} 👋</h2>
      <p>${tr?`Akun trial kamu aktif ${ts.expired?'(sudah berakhir)':ts.daysLeft+' hari lagi'}. Pakai ${(d&&d.today.questions)||ts.messagesToday||0} dari ${ts.dailyLimit||50} pesan hari ini.`:esc(name)+' dan agent lain berjalan di server. Ajak ngobrol, beri tugas terjadwal, atau simpan file kerja di Data Room.'}</p>
      <div class="pills">
        ${pill(h===true,h===null?'Memeriksa agent…':h?'Agent online':'Agent tidak terjangkau')}
        ${pill(S.wa.connected,S.wa.connected?'WhatsApp '+esc(S.wa.number):'WhatsApp belum tersambung')}
        ${pill(S.tg.connected,S.tg.connected?'Telegram @'+esc(S.tg.bot):'Telegram belum tersambung')}
        <span class="pill">${ic('spark',14)}Reddie AI</span>
      </div>
    </div>
    <div class="act">
      <button class="btn btn-red" data-go="chat">${ic('chat')}Chat dengan ${esc(name)}</button>
      <button class="btn" style="background:rgba(255,255,255,.1);color:#fff" data-go="multi">${ic('users')}Kelola agent</button>
    </div>
  </div>
  <div class="grid g4 keep" style="margin-top:16px">
    ${[['chat','Jawaban agent hari ini',v(d&&d.today.answers),d?d.today.questions+' pertanyaan':'','red'],['users','Percakapan aktif kamu',v(d&&d.conversations),'','green'],['zap','Jadwal aktif',v(d&&d.routines.enabled),d?'dari '+d.routines.total:'','blue'],['folder','File di Data Room',v(d&&d.files.total),d?d.files.byAgent+' dibuat agent':'','amber']].map(([i,l,val,sub,c])=>`
    <div class="card stat"><div class="top"><div class="ico-box ${c}">${ic(i)}</div><span class="delta" style="color:var(--muted)">${esc(sub)}</span></div><div><div class="v">${val}</div><div class="l">${l}</div></div></div>`).join('')}
  </div>
  <div class="grid g-main" style="margin-top:16px">
    <div class="card">
      <div class="card-h"><div><h3>Aktivitas terbaru</h3><p>Jawaban agent untuk kamu, jadwal yang berjalan, dan file baru</p></div><div class="r"><button class="btn btn-line btn-sm" data-go="chat">Buka chat ${ic('arrow',14)}</button></div></div>
      ${!d?'<div class="empty">Memuat…</div>':d.activity.length?d.activity.map(lhActivityRow).join(''):'<div class="empty">Belum ada aktivitas. Mulai dengan mengirim pesan ke '+esc(name)+'.</div>'}
    </div>
    <div class="card">
      <div class="card-h"><div><h3>Status setup</h3><p>${done} dari ${steps.length} langkah selesai</p></div></div>
      <div class="meter" style="margin-bottom:12px"><i style="width:${done/steps.length*100}%"></i></div>
      ${steps.map(([t,ok,g])=>`<div class="list-row"><div class="ico-box ${ok?'green':''}">${ic(ok?'check':'clock',18)}</div><div class="t"><b>${t}</b><small>${ok?'Selesai':'Belum'}</small></div>${ok?'':g==='wizard'?`<button class="btn btn-line btn-sm" data-wizard="1">Atur</button>`:`<button class="btn btn-line btn-sm" data-go="${g}">Atur</button>`}</div>`).join('')}
    </div>
  </div>
  <div class="grid g3" style="margin-top:16px">
    ${[['Minta draf','"Buatkan draf email penawaran untuk klien baru"','doc','chat'],['Unggah dokumen','Simpan file lalu tanya isinya ke agent','upload','data'],['Buat jadwal','Agent mengerjakan tugas rutin tiap hari','cal','schedule']].map(([t,s,i,g])=>`
    <button class="card" style="text-align:left;display:flex;gap:14px;align-items:center" data-go="${g}" ${g==='chat'?`data-prompt="${esc(s.replace(/"/g,''))}"`:''}><div class="ico-box red">${ic(i)}</div><div style="flex:1"><b style="font-size:14px">${t}</b><p class="hint" style="margin-top:3px">${esc(s)}</p></div>${ic('chevR',18)}</button>`).join('')}
  </div>`;
}
async function liveHomeAfter(){
  const [s,hz]=await Promise.all([
    liveApi('GET','/api/console/summary').catch(e=>{toast(e.message);return null}),
    fetch('/healthz',{credentials:'same-origin'}).then(r=>r.json()).catch(()=>null)]);
  if(!LMA.loaded){try{await lmaLoad()}catch(e){}}
  const id=lhAgentId();
  LHOME.agent=id?await liveApi('GET','/api/console-agents/detail/'+encodeURIComponent(id)).catch(()=>null):null;
  LHOME.data=s;LHOME.hermes=!!(hz&&hz.hermes==='ok');LHOME.loaded=true;
  if(page==='home'){$('#content').innerHTML=liveHomePage();lhBind()}
  lwzAutoOpen();
}
/* Pages that are not connected yet: what they will do, no sample data. */
const LNOT={
  wa:['WhatsApp Integrasi','wa','Hubungkan nomor WhatsApp supaya agent bisa diajak ngobrol dan diberi tugas lewat WhatsApp.'],
  wasum:['WhatsApp Summary','pie','Ringkasan percakapan WhatsApp yang dibuat agent, setelah WhatsApp tersambung.'],
  tg:['Telegram Integrasi','tg','Hubungkan bot Telegram sebagai jalur chat dan perintah ke agent.'],
  tgsum:['Telegram Summary','doc','Ringkasan percakapan Telegram, setelah bot Telegram tersambung.'],
  local:['Local Connection','monitor','Jalankan agent di PC kamu agar bisa membuka file dan aplikasi di sana.']};
function livePlaceholder(id){
  const [t,i,s]=LNOT[id];
  return `<div class="page-h"><div><h2>${t}</h2><p>${s}</p></div></div>
  <div class="card" style="display:flex;gap:16px;align-items:center;padding:28px"><div class="ico-box amber" style="width:52px;height:52px;border-radius:16px">${ic(i)}</div><div style="flex:1"><b style="font-size:16px">Belum tersedia di akun ini</b><p class="hint" style="margin-top:4px">Fitur ini sedang disiapkan. Sementara itu, kamu bisa mengobrol dengan agent lewat Chat Agent dan menyimpan file di Data Room.</p></div><button class="btn btn-red" data-go="chat">${ic('chat')}Buka Chat Agent</button></div>`;
}
function liveNotif(){
  const a=(LHOME.data&&LHOME.data.activity)||[];
  return `<div style="padding:8px 10px 4px"><b>Aktivitas terbaru</b></div>`+(a.length?a.slice(0,4).map(lhActivityRow).join(''):`<div class="hint" style="padding:10px">Belum ada aktivitas.</div>`);
}
function liveUserModal(){
  modal(`<div class="row" style="margin-bottom:18px"><div class="avatar" style="width:52px;height:52px;font-size:20px">${esc(TRIAL.initial)}</div><div><h3>${esc(TRIAL.name)}</h3><p class="hint">${TRIAL.role==='trial'?'Akun trial':TRIAL.role==='admin'?'Admin · akun tim':'Anggota · akun tim'}</p></div></div>
  ${TRIAL.role==='trial'?`<button class="list-row" style="width:100%;text-align:left" data-upgrade="1"><div class="ico-box red">${ic('zap',18)}</div><div class="t"><b>Upgrade</b><small>Trial ${(TRIAL.trial||{}).expired?'sudah berakhir':((TRIAL.trial||{}).daysLeft+' hari lagi')}</small></div></button>`:`<a class="list-row" style="width:100%;text-decoration:none;color:inherit" href="/"><div class="ico-box">${ic('grid',18)}</div><div class="t"><b>Buka aplikasi tim</b><small>Tampilan lama: Discussion, Tasks, Reports, Settings</small></div></a>`}
  <button class="list-row" style="width:100%;text-align:left" id="liveLogout"><div class="ico-box red">${ic('logout',18)}</div><div class="t"><b>Keluar</b><small>Akhiri sesi di perangkat ini</small></div></button>
  <div class="modal-foot"><button class="btn btn-line" data-close>Tutup</button></div>`);
  $('#liveLogout').onclick=async()=>{try{await fetch('/logout',{method:'POST',credentials:'same-origin'})}catch(e){}location.href='/login'};
}
