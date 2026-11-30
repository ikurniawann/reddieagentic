/* ================= LIVE MULTI AGENT (EPIC-030) =================
   Only on /console: the Multi Agent page lists the base agent and the console
   agents (personas) from /api/console-agents. Admins add, edit, rest and
   delete them; anyone opens a chat with one. Uses LMA and livePick from
   live-chat.js. Inlined into trial/console.html by scripts/build-trial-page.js. */
const LMA_COLORS=['#c62d22','#2563eb','#d4a017','#16a34a','#7c3aed','#0d9488','#db2777','#27272a'];
const lmaAdmin=()=>TRIAL.role==='admin'||TRIAL.role==='trial';
function liveMultiPage(){
  const card=(a,base)=>`<div class="card agent-card"><div class="stripe" style="background:${a.color}"></div>
    <div class="row"><span class="mas">${mascot(a.color,a.enabled?'happy':'sleep')}</span><div style="flex:1;min-width:0"><b style="font-size:16px">${esc(a.name)}</b><div class="role">${esc(a.role||'Agent')}</div></div>${base||!lmaAdmin()?'':sw(a.enabled,`data-lma-on="${a.id}"`)}</div>
    ${lmaCapRow(base?'main':a.id)}
    <div class="kv"><div><small>Model</small><b>DeepSeek V4 Flash</b></div><div><small>Channel</small><b>Console</b></div><div><small>Jawaban</small><b>${a.answers} pesan</b></div><div><small>Status</small><b style="color:${a.enabled?'var(--green)':'var(--muted)'}">${a.enabled?'Aktif':'Istirahat'}</b></div></div>
    <div class="row"><button class="btn btn-line btn-sm" data-lma-chat="${base?'':a.id}" style="flex:1;justify-content:center" ${a.enabled?'':'disabled'}>${ic('chat',14)}Chat</button>${base?`<span class="hint" style="flex:1;text-align:center">Agent bawaan</span>`:lmaAdmin()?`<button class="btn btn-line btn-sm" data-lma-edit="${a.id}" style="flex:1;justify-content:center">${ic('gear',14)}Atur</button>`:''}</div>
  </div>`;
  const base={id:'',name:S.agent.name,role:'Executive Assistant · agent utama',color:S.agent.color,enabled:true,answers:LMA.baseAnswers};
  const tr=TRIAL.role==='trial',baseN=tr?0:1;
  const on=LMA.agents.filter(a=>a.enabled).length+baseN;
  return `<div class="page-h"><div><h2>Multi Agent</h2><p>${LMA.agents.length+baseN} agent · ${on} aktif${tr?` · trial maks. ${(TRIAL.trial||{}).maxAgents||3} agent`:''}. Setiap agent punya nama, peran, dan instruksi sendiri.</p></div><div class="r">${lmaAdmin()?`<button class="btn btn-red" id="lmaAdd">${ic('plus')}Tambah Agent</button>`:''}</div></div>
  <div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>Cara kerja</h3><p>Setiap agent adalah agent Hermes sendiri, dengan memori dan riwayat terpisah. Semua agent bisa membaca dan membuat file di Data Room. <b>Akses internet</b> (mencari dan membaca halaman web) dinyalakan per agent lewat saklar di kartunya. Tanpa terminal.</p></div></div></div>
  ${LMA.loaded?(tr&&!LMA.agents.length?`<div class="card empty">Belum ada agent. <button class="btn btn-red btn-sm" data-wizard="1">${ic('wand',14)}Buat lewat Setup Wizard</button></div>`:`<div class="grid g3">${tr?'':card(base,true)}${LMA.agents.map(a=>card(a,false)).join('')}</div>`):'<div class="card empty">Memuat agent…</div>'}`;
}
function lmaPaint(){if(page==='multi'){$('#content').innerHTML=liveMultiPage();lmaBind()}}
async function lmaReload(){try{await lmaLoad()}catch(e){LMA.loaded=true;toast(e.message)}await lmaCapsLoad();lmaPaint()}
// EPIC-040: per-agent capabilities (internet access).
async function lmaCapsLoad(){try{const d=await liveApi('GET','/api/console-agents/capabilities');LMA.caps=d.available?Object.fromEntries((d.agents||[]).map(a=>[a.id,a])):null}catch(e){LMA.caps=null}}
// EPIC-041: Skill & Koneksi, per agent.
const LMA_SKILL_ID={
  'humanizer':['Tulisan lebih natural','Merapikan tulisan supaya tidak terasa seperti tulisan AI'],
  'songwriting-and-ai-music':['Menulis lagu','Lirik, struktur lagu, dan prompt musik AI'],
  'baoyu-infographic':['Infografis','Merancang infografis dari data atau teks'],
  'claude-design':['Desain halaman','Membuat desain halaman web/HTML yang rapi'],
  'architecture-diagram':['Diagram arsitektur','Diagram sistem dan alur dalam bentuk gambar/HTML'],
  'popular-web-designs':['Referensi desain web','Pola desain situs populer sebagai acuan'],
  'p5js':['Grafis interaktif','Animasi dan visual interaktif dengan p5.js'],
  'document-to-action-items':['Dokumen jadi tindakan','Mengubah dokumen menjadi daftar tugas dan penanggung jawab'],
  'meeting-action-items':['Notulen jadi tugas','Keputusan, PIC, dan tindak lanjut dari catatan rapat'],
  'weekly-review-planning':['Review mingguan','Evaluasi minggu ini dan rencana minggu depan'],
  'local-pc-file-access':['File di PC','Panduan membaca file di PC lewat Local Connection'],
  'product-price-monitor':['Pantau harga produk','Membandingkan harga produk dari web'],
  'competitor-news-monitor':['Pantau berita kompetitor','Merangkum berita terbaru tentang kompetitor'],
  'grounded-citations':['Jawaban bersumber','Jawaban dengan kutipan dan tautan sumber'],
  'blocked-page-recovery':['Halaman web terblokir','Cara lain membaca halaman yang menolak dibuka'],
  'email-inbox-triage':['Sortir inbox email','Memilah email penting dan menyiapkan balasan'],
  'hermes-agent':['Dasar Hermes','Pengetahuan dasar agent tentang dirinya (selalu aktif)']
};
const LMA_CONN=[
  ['local','PC lokal','','monitor',''],
  ['google','Google','Gmail, Drive, Calendar, Docs, Sheets','globe','Disiapkan: menunggu OAuth Client Google'],
  ['notion','Notion','Halaman dan database Notion','doc','Berikutnya'],
  ['microsoft','Microsoft 365','Outlook, OneDrive, Excel, Teams','grid','Rencana'],
  ['canva','Canva','Membuat dan mencari desain','spark','Rencana'],
  ['tasks','ClickUp / Asana / Trello','Mengubah hasil chat jadi tugas','check','Rencana']
];
async function lmaSkills(id,name){
  let d;
  try{d=await liveApi('GET','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/skills')}catch(e){toast(e.message);return}
  let tab='skill';let cn=null,cnEdit=false;
  try{const r=await liveApi('GET','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/connections');cn=r.connections;cnEdit=r.canEdit}catch(e){cn=[]}
  const render=()=>{
    const sk=d.skills||[];
    const ok=sk.filter(k=>k.status==='ready'||k.status==='web');
    const conn=sk.filter(k=>k.status==='connection');
    const term=sk.filter(k=>k.status==='terminal');
    const lbl=k=>LMA_SKILL_ID[k.name]||[k.name,k.description];
    const row=k=>{const [t,dsc]=lbl(k);return `<div class="list-row"><div class="t"><b>${esc(t)}</b><small>${esc(dsc)}${k.status==='web'?` · <span style="color:${d.web?'var(--green)':'var(--amber)'}">butuh Akses internet${d.web?'':' (sedang mati)'}</span>`:''}</small></div>${d.canEdit?sw(k.enabled,`data-sk="${esc(k.name)}"`):`<span class="chip ${k.enabled?'green':''}">${k.enabled?'Aktif':'Mati'}</span>`}</div>`};
    const body=tab==='skill'?`
      <div class="hint" style="margin-bottom:8px">${ok.filter(k=>k.enabled).length} dari ${ok.length} skill aktif. Skill berlaku mulai pesan berikutnya.</div>
      ${ok.map(row).join('')}
      ${conn.length?`<div style="margin-top:14px"><b style="font-size:13px">Butuh koneksi</b>${conn.map(k=>{const [t,dsc]=lbl(k);return `<div class="list-row"><div class="t"><b>${esc(t)}</b><small>${esc(dsc)}</small></div><span class="chip">Setelah ${esc(k.connection==='google'?'Google':k.connection)} terhubung</span></div>`}).join('')}</div>`:''}
      <details style="margin-top:14px"><summary class="hint" style="cursor:pointer">${term.length} skill butuh terminal (belum didukung)</summary><div class="hint" style="margin:8px 0;line-height:1.6">Skill ini menjalankan skrip atau program di server. Terminal sengaja tidak diberikan ke agent demi keamanan.</div>${term.map(k=>`<div class="list-row"><div class="t"><b class="mono" style="font-size:12.5px">${esc(k.name)}</b><small>${esc(k.description)}</small></div></div>`).join('')}</details>`
    :`<div class="hint" style="margin-bottom:10px">Pilih koneksi yang boleh dipakai agent ini. Koneksi melekat ke akun masing-masing pengguna: saat seseorang chat, agent memakai akun miliknya, bukan milik orang lain.</div>
      ${(cn||[]).map(c=>{const icn=(LMA_CONN.find(x=>x[0]===c.id)||[])[3]||'link';return `<div class="list-row"><div class="ico-box ${c.ready&&c.enabled?'green':''}">${ic(icn,18)}</div><div class="t"><b>${esc(c.name)}</b><small>${esc(c.desc)}${c.ready?'':` · <span style="color:var(--amber)">${esc(c.note||'Belum tersedia')}${c.enabled?', aktif begitu tersedia':''}</span>`}</small></div>${cnEdit?sw(c.enabled,`data-cn="${esc(c.id)}"`):`<span class="chip ${c.enabled?'green':''}">${c.enabled?'Nyala':'Mati'}</span>`}</div>`}).join('')}`;
    modal(`<h3>Skill & Koneksi · ${esc(name)}</h3>
      <div class="tabs" style="margin:10px 0 14px"><button class="${tab==='skill'?'on':''}" data-sktab="skill">Skill</button><button class="${tab==='conn'?'on':''}" data-sktab="conn">Koneksi</button></div>
      <div style="max-height:60vh;overflow:auto;padding-right:4px">${body}</div>
      <div class="modal-foot"><button class="btn btn-line" data-close>Tutup</button></div>`);
    document.querySelectorAll('[data-sktab]').forEach(b=>b.onclick=()=>{tab=b.dataset.sktab;render()});
    document.querySelectorAll('[data-cn]').forEach(el=>el.onchange=async()=>{
      try{const r=await liveApi('PUT','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/connections',{conn:el.dataset.cn,enabled:el.checked});cn=r.connections;toast((el.checked?'Koneksi dinyalakan':'Koneksi dimatikan')+' untuk '+name);render()}catch(e){toast(e.message);el.checked=!el.checked}
    });
    document.querySelectorAll('[data-sk]').forEach(el=>el.onchange=async()=>{
      try{const r=await liveApi('PUT','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/skills',{name:el.dataset.sk,enabled:el.checked});d.skills=r.skills;toast(el.checked?'Skill diaktifkan':'Skill dimatikan')}catch(e){toast(e.message);el.checked=!el.checked}
    });
  };
  render();
}
function lmaCapRow(id){
  const c=LMA.caps&&LMA.caps[id];if(!c)return '';
  return `<div class="row" style="justify-content:space-between;padding:10px 12px;margin:10px 0 4px;background:var(--surface-2);border-radius:12px"><div class="row" style="gap:8px">${ic('globe',16)}<div><b style="font-size:13px">Akses internet</b><div class="hint" style="font-size:11.5px">Cari & baca halaman web</div></div></div>${c.canEdit?sw(c.web,`data-lma-web="${esc(id)}"`):`<span class="chip ${c.web?'green':''}">${c.web?'Nyala':'Mati'}</span>`}</div>
  <button class="btn btn-line btn-sm" data-lma-skills="${esc(id)}" data-name="${esc(c.name)}" style="width:100%;justify-content:center;margin-bottom:6px">${ic('spark',14)}Skill & Koneksi</button>`;
}
function lmaModal(a){
  const ed=!!a;a=a||{name:'',role:'',persona:'',color:LMA_COLORS[1]};
  modal(`<h3>${ed?'Atur agent':'Tambah agent baru'}</h3><p class="sub">${ed?'Perubahan nama, peran, atau instruksi berlaku untuk percakapan baru.':'Agent dibuat sebagai agent Hermes baru dengan memori sendiri. Butuh beberapa detik.'}</p>
  <div class="field"><label>Nama agent</label><input class="inp" id="lmN" maxlength="40" value="${esc(a.name)}" placeholder="mis. Marketie"></div>
  <div class="field"><label>Peran</label><input class="inp" id="lmR" maxlength="80" value="${esc(a.role)}" placeholder="mis. Social Media Specialist"></div>
  <div class="field"><label>Instruksi & gaya bicara</label><textarea class="inp" id="lmP" maxlength="2000" placeholder="mis. Bantu menulis caption Instagram. Gaya santai, maksimal 3 hashtag.">${esc(a.persona)}</textarea></div>
  <div class="field"><label>Warna</label><div class="colors" id="lmC">${LMA_COLORS.map(c=>`<button style="background:${c}" class="${c===a.color?'on':''}" data-c="${c}"></button>`).join('')}</div></div>
  <div class="modal-foot">${ed?`<button class="btn btn-line" id="lmDel" style="margin-right:auto;color:var(--red)">${ic('trash',15)}Hapus</button>`:''}<button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lmSave">${ed?'Simpan':'Tambah'}</button></div>`);
  let col=a.color;
  document.querySelectorAll('#lmC button').forEach(b=>b.onclick=()=>{col=b.dataset.c;document.querySelectorAll('#lmC button').forEach(x=>x.classList.toggle('on',x===b))});
  $('#lmSave').onclick=async()=>{
    const body={name:$('#lmN').value.trim(),role:$('#lmR').value.trim(),persona:$('#lmP').value.trim(),color:col};
    if(!body.name){$('#lmN').focus();return}
    const btn=$('#lmSave');btn.disabled=true;btn.textContent=ed?'Menyimpan…':'Membuat agent…';
    try{ed?await liveApi('PATCH','/api/console-agents/'+a.id,body):await liveApi('POST','/api/console-agents',body)}catch(e){toast(e.message);btn.disabled=false;btn.textContent=ed?'Simpan':'Tambah';return}
    closeModal();toast(ed?'Agent disimpan':body.name+' ditambahkan');lmaReload();
  };
  const del=$('#lmDel');if(del)del.onclick=()=>{
    modal(`<h3>Hapus ${esc(a.name)}?</h3><p class="sub">Agent Hermes-nya dihentikan dan disimpan di tempat sampah server, beserta memorinya. Percakapan dengan agent ini tetap bisa dibaca, tapi tidak bisa dilanjutkan.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lmDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#lmDelGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/console-agents/'+a.id);toast('Agent dihapus')}catch(e){toast(e.message)}
      if(LIVE.persona&&LIVE.persona.id===a.id)LIVE.persona=null;lmaReload()}};
}
function lmaBind(){
  const all=s=>document.querySelectorAll(s);
  all('[data-lma-on]').forEach(el=>el.onchange=async()=>{
    try{await liveApi('PATCH','/api/console-agents/'+el.dataset.lmaOn,{enabled:el.checked});toast(el.checked?'Agent diaktifkan':'Agent diistirahatkan')}catch(e){toast(e.message)}lmaReload()});
  all('[data-lma-chat]').forEach(b=>b.onclick=()=>livePick(b.dataset.lmaChat||''));
  all('[data-lma-skills]').forEach(b=>b.onclick=()=>lmaSkills(b.dataset.lmaSkills,b.dataset.name));
  all('[data-lma-web]').forEach(el=>el.onchange=async()=>{
    try{await liveApi('PUT','/api/console-agents/capabilities/'+encodeURIComponent(el.dataset.lmaWeb),{web:el.checked});toast(el.checked?'Akses internet dinyalakan. Berlaku untuk pesan berikutnya.':'Akses internet dimatikan')}catch(e){toast(e.message);el.checked=!el.checked}
    await lmaCapsLoad();lmaPaint()});
  all('[data-lma-edit]').forEach(b=>b.onclick=()=>lmaModal(LMA.agents.find(x=>x.id===b.dataset.lmaEdit)));
  const add=$('#lmaAdd');if(add)add.onclick=()=>lmaModal(null);
}
function liveMultiAfter(){lmaBind();lmaReload()}
