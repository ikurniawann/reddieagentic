/* ================= LIVE MULTI AGENT (EPIC-030) =================
   Only on /console: the Multi Agent page lists the base agent and the console
   agents (personas) from /api/console-agents. Admins add, edit, rest and
   delete them; anyone opens a chat with one. Uses LMA and livePick from
   live-chat.js. Inlined into trial/console.html by scripts/build-trial-page.js. */
const LMA_COLORS=['#c62d22','#2563eb','#d4a017','#16a34a','#7c3aed','#0d9488','#db2777','#27272a'];
const lmaAdmin=()=>TRIAL.role==='admin'||TRIAL.role==='trial';
function liveMultiPage(){
  // EPIC-061: a visit lists the agents; one agent's page opens from a card
  // (ladOpen) or from Beranda, which leaves the agent and tab in LAD.next.
  if(LAD.next){const n=LAD.next;LAD.next=null;LAD.id=n.id;LAD.tab=n.tab||'overview';LAD.data=null;return ladPage()}
  LAD.id=null;
  const card=(a,base)=>`<div class="card agent-card"><div class="stripe" style="background:${a.color}"></div>
    <div class="row"><span class="mas">${agentFace(a,a.enabled?'happy':'sleep')}</span><div style="flex:1;min-width:0"><b style="font-size:16px">${esc(a.name)}</b><div class="role">${esc(a.role||'Agent')}</div></div>${base||!lmaAdmin()?'':sw(a.enabled,`data-lma-on="${a.id}"`)}</div>
    ${lmaCapRow(base?'main':a.id)}
    <div class="kv"><div><small>Otak AI</small><b>Reddie AI</b></div><div><small>Channel</small><b>Console</b></div><div><small>Jawaban</small><b>${a.answers} pesan</b></div><div><small>Status</small><b style="color:${a.enabled?'var(--green)':'var(--muted)'}">${a.enabled?'Aktif':'Istirahat'}</b></div></div>
    <div class="row"><button class="btn btn-red btn-sm" data-lma-open="${base?'main':a.id}" style="flex:1;justify-content:center">${ic('eye',14)}Buka</button><button class="btn btn-line btn-sm" data-lma-chat="${base?'':a.id}" style="flex:1;justify-content:center" ${a.enabled?'':'disabled'}>${ic('chat',14)}Chat</button>${base?`<span class="hint" style="flex:1;text-align:center">Agent bawaan</span>`:lmaAdmin()?`<button class="btn btn-line btn-sm" data-lma-edit="${a.id}" style="flex:1;justify-content:center">${ic('gear',14)}Atur</button>`:''}</div>
  </div>`;
  const base={id:'',name:S.agent.name,role:'Executive Assistant · agent utama',color:S.agent.color,enabled:true,answers:LMA.baseAnswers};
  const tr=TRIAL.role==='trial',baseN=tr?0:1;
  const on=LMA.agents.filter(a=>a.enabled).length+baseN;
  const tabs=`<div class="tabs lma-tabs" role="tablist" aria-label="Bagian Multi Agent">${[['agents','Agent','users'],['structure','Agent Structure','grid'],['brain','Second Brain','cpu']].map(([k,t,i])=>`<button role="tab" aria-selected="${LMA.tab===k}" class="${LMA.tab===k?'on':''}" data-lma-tab="${k}">${ic(i,14)}${t}</button>`).join('')}</div>`;
  const head=`<div class="page-h"><div><h2>Multi Agent</h2><p>${LMA.agents.length+baseN} agent · ${on} aktif${tr?` · trial maks. ${(TRIAL.trial||{}).maxAgents||3} agent`:''}. Setiap agent punya nama, peran, dan instruksi sendiri.</p></div><div class="r">${lmaAdmin()&&LMA.tab!=='brain'?`<button class="btn btn-red" id="lmaAdd">${ic('plus')}Tambah Agent</button>`:''}</div></div>${tabs}`;
  if(LMA.tab==='brain')return head+`<div class="lma-brain">${typeof brainPage==='function'?brainPage():''}</div>`;
  if(LMA.tab==='structure')return head+lmaOrg();
  return `${head}
  ${lmrCard()}
  ${lmapCard()}
  ${LMA.loaded?(tr&&!LMA.agents.length?`<div class="card empty">Belum ada agent. <button class="btn btn-red btn-sm" data-wizard="1">${ic('wand',14)}Buat lewat Setup Wizard</button></div>`:`<div class="grid g3">${tr?'':card(base,true)}${LMA.agents.map(a=>card(a,false)).join('')}</div>`):'<div class="card empty">Memuat agent…</div>'}`;
}
// EPIC-066: Agent Structure. The chart is drawn from what each agent's profile
// says: "Atasan langsung" naming another agent puts it under that agent, any
// other name becomes a person, and an empty one hangs under the account owner.
function lmaOrg(){
  if(!LMA.loaded)return '<div class="card empty">Memuat agent…</div>';
  const tr=TRIAL.role==='trial',norm=s=>String(s||'').trim().toLowerCase();
  const owner={kind:'owner',name:TRIAL.name||'Pemilik akun',kids:[]};
  const nodes=[...(tr?[]:[{kind:'agent',id:'main',base:true,a:{id:'',name:S.agent.name,role:'Agent utama',color:S.agent.color,enabled:true},kids:[]}]),
    ...LMA.agents.map(a=>({kind:'agent',id:a.id,a,sup:String(a.supervisor||'').trim(),kids:[]}))];
  const byName=new Map();nodes.forEach(n=>{const k=norm(n.a.name);if(k&&!byName.has(k))byName.set(k,n)});
  nodes.forEach(n=>{const p=n.sup?byName.get(norm(n.sup)):null;n.up=p&&p!==n?p:null});
  // two agents that name each other would loop: both go back under the owner
  nodes.forEach(n=>{let p=n.up,i=0;while(p&&i++<nodes.length){if(p===n){n.loop=true;break}p=p.up}});
  const people=new Map();let unset=0;
  for(const n of nodes){
    if(n.up&&!n.loop&&!n.up.loop){n.up.kids.push(n);continue}
    if(n.base||!n.sup||n.loop||norm(n.sup)===norm(owner.name)){owner.kids.push(n);if(!n.base&&!n.sup)unset++;continue}
    const k=norm(n.sup);if(!people.has(k)){const p={kind:'person',name:n.sup,kids:[]};people.set(k,p);owner.kids.push(p)}
    people.get(k).kids.push(n);
  }
  const box=n=>n.kind==='agent'
    ?`<button class="org-n" data-lma-open="${n.id}" style="--c:${esc(n.a.color||'var(--red)')}" title="Buka halaman ${esc(n.a.name)}"><span class="mas">${agentFace(n.a,n.a.enabled?'happy':'sleep')}</span><span class="org-t"><b>${esc(n.a.name)}</b><small>${esc(n.a.role||'Agent')}</small>${n.a.department?`<i class="org-d">${esc(n.a.department)}</i>`:''}</span><em class="${n.a.enabled?'on':''}">${n.a.enabled?'Aktif':'Istirahat'}</em></button>`
    :`<div class="org-n ${n.kind}"><span class="org-i">${ic(n.kind==='owner'?'key':'users',18)}</span><span class="org-t"><b>${esc(n.name)}</b><small>${n.kind==='owner'?'Pemilik akun':'Atasan (bukan agent)'}</small></span></div>`;
  // EPIC-068: an agent with agents under it can be handed one goal to split.
  const del=n=>n.kind==='agent'&&n.a.enabled&&n.kids.some(k=>k.kind==='agent'&&k.a.enabled)?`<button class="btn btn-line btn-sm org-del" data-lmd-ask="${n.id}">${ic('send',13)}Bagi tugas</button>`:'';
  const tree=n=>`<li>${box(n)}${del(n)}${n.kids.length?`<ul>${n.kids.map(tree).join('')}</ul>`:''}</li>`;
  const loops=nodes.filter(n=>n.loop).length;
  return `<div class="card org-card">
    <div class="org-wrap"><ul class="org">${tree(owner)}</ul></div>
    <p class="hint org-note">Bagan ini mengikuti isian <b>Atasan langsung</b> di halaman agent (tab Profil). Tulis nama agent lain supaya agent itu muncul di bawahnya.${unset?` ${unset} agent belum punya atasan, jadi tampil langsung di bawah pemilik akun.`:''}${loops?` ${loops} agent saling menunjuk sebagai atasan; perbaiki isiannya.`:''}</p></div>${lmdCard()}`;
}
// EPIC-068: delegasi. Pemilik memberi satu tujuan ke agent atasan; atasan
// membaginya, bawahan mengerjakan, atasan merangkum.
const LMD={list:null,sched:[],t:0};
const LMD_DAYS=[['1','Sen'],['2','Sel'],['3','Rab'],['4','Kam'],['5','Jum'],['6','Sab'],['0','Min']];
const LMD_ST={planning:['Membagi tugas','amber'],working:['Dikerjakan bawahan','amber'],summarizing:['Merangkum hasil','amber'],done:['Selesai','green'],error:['Gagal','red']};
const LMD_PART={pending:'Menunggu',running:'Dikerjakan',done:'Selesai',error:'Gagal',cancelled:'Dibatalkan'};
const lmdName=id=>id==='main'?S.agent.name:(LMA.agents.find(a=>a.id===id)||{name:'Agent'}).name;
async function lmdLoad(){try{const[a,b]=await Promise.all([liveApi('GET','/api/agent-delegations'),liveApi('GET','/api/delegation-schedules').catch(()=>({schedules:[]}))]);LMD.list=a.delegations;LMD.sched=b.schedules||[]}catch(e){LMD.list=null}}
function lmdCard(){
  const l=LMD.list;if(!l)return '<div id="lmdWrap"></div>';
  const open=d=>['planning','working','summarizing'].includes(d.status);
  const part=(p,d)=>`<li class="lmd-p ${p.status}"><span class="lmd-dot"></span><span class="lmd-pt"><b>${esc(p.name)}</b><small>${esc(p.task)}</small>${p.error?`<small class="lmd-err">${esc(p.error)}</small>`:''}</span><span class="lmd-ps">${LMD_PART[p.status]||p.status}</span>${p.status==='error'&&!open(d)?`<button class="btn btn-line btn-sm" data-lmd-retry="${d.id}" data-lmd-agent="${esc(p.agent)}">${ic('refresh',13)}Ulangi</button>`:''}${p.conversationId?`<button class="btn btn-ghost btn-sm" data-lmd-conv="${esc(p.conversationId)}" data-lmd-agent="${esc(p.agent)}">Lihat</button>`:''}</li>`;
  const row=d=>{const[t,c]=LMD_ST[d.status]||[d.status,''];return `<div class="lmd-row"><div class="lmd-top"><div class="t"><b>${esc(d.goal)}</b><small>Lewat ${esc(lmdName(d.agent))} · ${lntAgo(d.createdAt)}</small></div><span class="chip ${c}">${t}</span></div>
    ${d.parts.length?`<ul class="lmd-parts">${d.parts.map(p=>part(p,d)).join('')}</ul>`:''}
    ${d.error?`<p class="lmd-err">${esc(d.error)}</p>`:''}
    ${d.result?`<details class="lmd-res"><summary>Laporan ${esc(lmdName(d.agent))}</summary><div class="md">${liveMd(d.result)}</div></details>`:''}
    ${d.conversationId?`<button class="btn btn-line btn-sm" data-lmd-conv="${esc(d.conversationId)}" data-lmd-agent="${esc(d.agent)}">${ic('chat',13)}Buka percakapan</button>`:''}</div>`};
  return `<div class="card" id="lmdWrap" style="margin-top:16px"><b>Delegasi</b><div class="hint" style="margin-top:4px;line-height:1.6;max-width:72ch">Klik <b>Bagi tugas</b> pada agent yang punya bawahan. Agent itu membagi tujuanmu, tiap bawahan mengerjakan bagiannya, lalu atasannya menulis satu laporan untukmu.</div>
    ${LMD.sched.length?`<div style="margin-top:12px"><small class="hint">Delegasi rutin</small>${LMD.sched.map(s=>`<div class="lmd-sched"><div class="t"><b>${esc(s.goal)}</b><small>Lewat ${esc(lmdName(s.agent))} · ${esc(s.schedule)}${s.lastError?' · terakhir gagal: '+esc(s.lastError):''}</small></div><label class="row" style="gap:6px;font-size:12.5px"><input type="checkbox" data-lmd-son="${s.id}" ${s.enabled?'checked':''}>Aktif</label><button class="btn btn-ghost btn-sm" data-lmd-sdel="${s.id}" aria-label="Hapus delegasi rutin">${ic('trash',14)}</button></div>`).join('')}</div>`:''}
    ${l.length?l.map(row).join(''):'<p class="hint" style="margin:12px 0 0">Belum ada delegasi.</p>'}</div>`;
}
function lmdTick(){
  clearTimeout(LMD.t);
  if(page!=='multi'||LAD.id||LMA.tab!=='structure')return;
  if(!LMD.list||!LMD.list.some(d=>['planning','working','summarizing'].includes(d.status)))return;
  LMD.t=setTimeout(async()=>{await lmdLoad();const w=$('#lmdWrap');if(w&&page==='multi'&&LMA.tab==='structure'){const open=[...w.querySelectorAll('details[open]')].length;w.outerHTML=lmdCard();if(open)document.querySelectorAll('#lmdWrap details').forEach(x=>{x.open=true});lmdBind()}lmdTick()},5000);
}
function lmdAsk(id){
  const name=lmdName(id),norm=x=>String(x||'').trim().toLowerCase();
  const subs=LMA.agents.filter(a=>a.enabled&&norm(a.supervisor)===norm(name)&&a.id!==id);
  modal(`<h3>Bagi tugas lewat ${esc(name)}</h3><p class="sub">${esc(name)} membagi tujuan ini ke ${subs.map(a=>esc(a.name)).join(', ')}. Tiap bawahan mengerjakan bagiannya, lalu ${esc(name)} menulis satu laporan untukmu.</p>
    <div class="field"><label for="lmdGoal">Tujuan</label><textarea class="inp" id="lmdGoal" rows="5" maxlength="1500" placeholder="Siapkan rekap penjualan minggu ini dan draf pesan tindak lanjut untuk lima pelanggan terbesar."></textarea></div>
    <div class="field"><label>Kapan</label><div class="row" style="gap:14px;flex-wrap:wrap"><label class="row" style="gap:6px"><input type="radio" name="lmdW" value="now" checked>Sekarang</label><label class="row" style="gap:6px"><input type="radio" name="lmdW" value="rutin">Rutin</label></div>
      <div id="lmdRutin" hidden style="margin-top:10px"><div class="lmd-days" role="group" aria-label="Hari">${LMD_DAYS.map(([v,t])=>`<label><input type="checkbox" name="lmdD" value="${v}" ${'12345'.includes(v)?'checked':''}><span>${t}</span></label>`).join('')}</div>
        <div class="row" style="gap:8px;margin-top:10px"><input class="inp" type="time" id="lmdAt" value="08:00" style="width:auto" aria-label="Jam (WIB)"><span class="hint">WIB</span></div></div></div>
    <p class="hint" style="line-height:1.55">Tidak ada yang menunggu di chat selama delegasi berjalan. Perintah yang butuh izinmu ditolak, dan aksi keluar seperti mengirim email hanya diusulkan di percakapan agent itu.</p>
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lmdGo">${ic('send',15)}Bagikan</button></div>`);
  const ta=$('#lmdGoal');if(ta)ta.focus();
  document.querySelectorAll('[name=lmdW]').forEach(r=>r.onchange=()=>{$('#lmdRutin').hidden=r.value!=='rutin'||!r.checked;$('#lmdGo').lastChild.textContent=r.value==='rutin'&&r.checked?'Simpan jadwal':'Bagikan'});
  $('#lmdGo').onclick=async()=>{
    const goal=ta.value.trim();if(!goal){toast('Tulis tujuannya dulu');ta.focus();return}
    const b=$('#lmdGo');b.disabled=true;
    const rutin=document.querySelector('[name=lmdW]:checked').value==='rutin';
    try{
      if(rutin){
        const days=[...document.querySelectorAll('[name=lmdD]:checked')].map(x=>x.value).join('');
        if(!days){b.disabled=false;toast('Pilih minimal satu hari');return}
        await liveApi('POST','/api/delegation-schedules',{agent:id,goal,time:$('#lmdAt').value,days});closeModal();toast('Delegasi rutin disimpan');
      }else{await liveApi('POST','/api/agent-delegations',{agent:id,goal});closeModal();toast('Tujuan dibagikan lewat '+name)}
      await lmdLoad();lmaPaint();lmdTick()}
    catch(e){b.disabled=false;toast(e.message)}
  };
}
function lmdBind(){
  document.querySelectorAll('[data-lmd-ask]').forEach(b=>b.onclick=()=>lmdAsk(b.dataset.lmdAsk));
  document.querySelectorAll('[data-lmd-son]').forEach(el=>el.onchange=async()=>{try{await liveApi('PATCH','/api/delegation-schedules/'+el.dataset.lmdSon,{enabled:el.checked});toast(el.checked?'Delegasi rutin aktif':'Delegasi rutin dijeda')}catch(e){toast(e.message)}await lmdLoad();lmaPaint()});
  document.querySelectorAll('[data-lmd-sdel]').forEach(b=>b.onclick=async()=>{if(!confirm('Hapus delegasi rutin ini? Delegasi yang sudah berjalan tidak ikut terhapus.'))return;try{await liveApi('DELETE','/api/delegation-schedules/'+b.dataset.lmdSdel);toast('Delegasi rutin dihapus')}catch(e){toast(e.message)}await lmdLoad();lmaPaint()});
  document.querySelectorAll('[data-lmd-retry]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try{await liveApi('POST','/api/agent-delegations/'+b.dataset.lmdRetry+'/retry',{agent:b.dataset.lmdAgent});toast('Bagian ini dikerjakan ulang');await lmdLoad();lmaPaint();lmdTick()}
    catch(e){b.disabled=false;toast(e.message)}});
  document.querySelectorAll('[data-lmd-conv]').forEach(b=>b.onclick=()=>lntGo({conversationId:b.dataset.lmdConv,agent:b.dataset.lmdAgent}));
}
function lmaPaint(){if(page==='multi'){if(LAD.id){ladPaint();return}if(LMA.tab==='brain'&&$('#brnApp'))return;$('#content').innerHTML=liveMultiPage();lmaBind()}}
async function lmaReload(){try{await lmaLoad()}catch(e){LMA.loaded=true;toast(e.message)}await Promise.all([lmaCapsLoad(),lmrLoad(),lmdLoad()]);lmaPaint();lmapRefresh()}
// EPIC-060: capabilities an agent asked for. The agent cannot switch anything
// on itself; approving here runs the same switch as the console.
const LMR={list:null};
const LMR_KIND={web:'Akses internet',conn:'Koneksi',skill:'Skill',pc:'Izin PC',new:'Kemampuan baru'};
async function lmrLoad(){try{const d=await liveApi('GET','/api/capability-requests');LMR.list=d.available?d.requests:null}catch(e){LMR.list=null}}
function lmrCard(){
  const l=LMR.list;if(!l)return '';
  const wait=l.filter(r=>r.status==='pending'),done=l.filter(r=>r.status!=='pending');
  const act=r=>r.status!=='pending'?`<span class="chip ${r.status==='approved'?'green':''}">${r.status==='approved'?(r.kind==='new'?'Dicatat':'Disetujui'):'Ditolak'}</span>`
    :r.canApprove?`<div class="lmr-act"><button class="btn btn-red btn-sm" data-lmr-ok="${r.id}">${ic('check',13)}${r.kind==='new'?'Catat usulan':'Setujui'}</button><button class="btn btn-line btn-sm" data-lmr-no="${r.id}">Tolak</button></div>`
    :`<span class="chip amber">${r.kind==='pc'?'Menunggu pemilik PC':'Menunggu admin'}</span>`;
  const row=r=>`<div class="list-row lmr-row"><div class="t"><b>${esc(r.title)}</b><small>${esc(r.agentName)} · ${esc(LMR_KIND[r.kind]||r.kind)} · via ${esc(r.via||'Console')}${r.mine?'':' · dari pengguna lain'}</small>${r.asked?`<small class="lmr-q">Diminta: “${esc(r.asked)}”</small>`:''}${r.reason?`<small class="lmr-q">${esc(r.reason)}</small>`:''}${r.note&&r.status!=='pending'?`<small>${esc(r.note)}${r.decidedBy?' · '+esc(r.decidedBy):''}</small>`:''}</div>${act(r)}</div>`;
  return `<div class="card" id="lmrWrap" style="margin-bottom:16px"><div><b>Permintaan kemampuan</b>${wait.length?` <span class="chip amber">${wait.length} menunggu</span>`:''}<div class="hint" style="margin-top:4px;line-height:1.6">Saat agent belum bisa mengerjakan permintaanmu, agent mengajukan kemampuan yang dibutuhkan di sini. Agent tidak bisa menyalakannya sendiri.</div></div>
  ${wait.length?wait.map(row).join(''):'<div class="hint" style="margin-top:10px">Belum ada permintaan yang menunggu.</div>'}
  ${done.length?`<details style="margin-top:10px"><summary class="hint" style="cursor:pointer">${done.length} permintaan sudah diproses</summary>${done.map(row).join('')}</details>`:''}</div>`;
}
const LMR_WARN={browser:'Agent akan bisa membuka dan mengendalikan jendela browser khusus Reddie di PC ini, termasuk mengisi form dan mengklik tombol.',delete:'Agent akan bisa memindahkan file ke Sampah Reddie di PC ini. File di sampah terhapus permanen setelah 30 hari.'};
async function lmrDecide(id,ok){
  const r=(LMR.list||[]).find(x=>x.id===id);if(!r)return;
  const perm=r.kind==='pc'?r.option.split(':')[2]:null;
  if(ok&&perm&&LMR_WARN[perm]&&!confirm(r.title+'\n\n'+LMR_WARN[perm]+'\n\nSetujui?'))return;
  try{const d=await liveApi('POST','/api/capability-requests/'+id+'/'+(ok?'approve':'reject'));toast(ok?(d.request.note||'Disetujui')+' Minta agent mencoba lagi.':'Permintaan ditolak')}catch(e){toast(e.message)}
  await Promise.all([lmrLoad(),lmaCapsLoad()]);lmaPaint();
}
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
  ['notion','Notion','Halaman dan database Notion','doc',''],
  ['microsoft','Microsoft 365','Outlook, OneDrive, Excel, Teams','grid','Rencana'],
  ['canva','Canva','Membuat dan mencari desain','spark','Rencana'],
  ['tasks','ClickUp / Asana / Trello','Mengubah hasil chat jadi tugas','check','Rencana']
];
// EPIC-044: the services' own logos (Simple Icons, CC0; Google and Microsoft drawn from their marks).
const LMA_LOGO={"google": "<svg width=\"22\" height=\"22\" viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path fill=\"#EA4335\" d=\"M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z\"/><path fill=\"#4285F4\" d=\"M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z\"/><path fill=\"#FBBC05\" d=\"M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z\"/><path fill=\"#34A853\" d=\"M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z\"/></svg>", "notion": "<svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"#000000\" d=\"M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z\"/></svg>", "microsoft": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 23 23\" aria-hidden=\"true\"><path fill=\"#F25022\" d=\"M1 1h10v10H1z\"/><path fill=\"#7FBA00\" d=\"M12 1h10v10H12z\"/><path fill=\"#00A4EF\" d=\"M1 12h10v10H1z\"/><path fill=\"#FFB900\" d=\"M12 12h10v10H12z\"/></svg>", "canva": "<svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"#00C4CC\" d=\"M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zM6.962 7.68c.754 0 1.337.549 1.405 1.2.069.583-.171 1.097-.822 1.406-.343.171-.48.172-.549.069-.034-.069 0-.137.069-.206.617-.514.617-.926.548-1.508-.034-.378-.308-.618-.583-.618-1.2 0-2.914 2.674-2.674 4.629.103.754.549 1.646 1.509 1.646.308 0 .65-.103.96-.24.5-.264.799-.47 1.097-.8-.073-.885.704-2.046 1.851-2.046.515 0 .926.205.96.583.068.514-.377.582-.514.582s-.378-.034-.378-.17c-.034-.138.309-.07.275-.378-.035-.206-.24-.274-.446-.274-.72 0-1.131.994-1.029 1.611.035.275.172.549.447.549.205 0 .514-.31.617-.755.068-.308.343-.514.583-.514.102 0 .17.034.205.171v.138c-.034.137-.137.548-.102.651 0 .069.034.171.17.171.092 0 .436-.18.777-.459.117-.59.253-1.298.253-1.357.034-.24.137-.48.617-.48.103 0 .171.034.205.171v.138l-.136.617c.445-.583 1.097-.994 1.508-.994.172 0 .309.102.309.274 0 .103 0 .274-.069.446-.137.377-.309.96-.412 1.474 0 .137.035.274.207.274.171 0 .685-.206 1.096-.754l.007-.004c-.002-.068-.007-.134-.007-.202 0-.411.035-.754.104-.994.068-.274.411-.514.617-.514.103 0 .205.069.205.171 0 .035 0 .103-.034.137-.137.446-.24.857-.24 1.269 0 .24.034.582.102.788 0 .034.035.069.07.069.068 0 .548-.445.89-1.028-.308-.206-.48-.549-.48-.96 0-.72.446-1.097.858-1.097.343 0 .617.24.617.72 0 .308-.103.65-.274.96h.102a.77.77 0 0 0 .584-.24.293.293 0 0 1 .134-.117c.335-.425.83-.74 1.41-.74.48 0 .924.205.959.582.068.515-.378.618-.515.618l-.002-.002c-.138 0-.377-.035-.377-.172 0-.137.309-.068.274-.376-.034-.206-.24-.275-.446-.275-.686 0-1.13.891-1.028 1.611.034.275.171.583.445.583.206 0 .515-.308.652-.754.068-.274.343-.514.583-.514.103 0 .17.034.205.171 0 .069 0 .206-.137.652-.17.308-.171.48-.137.617.034.274.171.48.309.583.034.034.068.102.068.102 0 .069-.034.138-.137.138-.034 0-.068 0-.103-.035-.514-.205-.72-.548-.789-.891-.205.24-.445.377-.72.377-.445 0-.89-.411-.96-.926a1.609 1.609 0 0 1 .075-.649c-.203.13-.422.203-.623.203h-.17c-.447.652-.927 1.098-1.27 1.303a.896.896 0 0 1-.377.104c-.068 0-.171-.035-.205-.104-.095-.152-.156-.392-.193-.667-.481.527-1.145.805-1.453.805-.343 0-.548-.206-.582-.55v-.376c.102-.754.377-1.2.377-1.337a.074.074 0 0 0-.069-.07c-.24 0-1.028.824-1.166 1.373l-.103.445c-.068.309-.377.515-.582.515-.103 0-.172-.035-.206-.172v-.137l.046-.233c-.435.31-.87.508-1.075.508-.308 0-.48-.172-.514-.412-.206.274-.445.412-.754.412-.352 0-.696-.24-.862-.593-.244.275-.523.553-.852.764-.48.309-1.028.549-1.68.549-.582 0-1.097-.309-1.371-.583-.412-.377-.651-.96-.686-1.509-.205-1.68.823-3.84 2.4-4.8.378-.205.755-.343 1.132-.343zm9.77 3.291c-.104 0-.172.172-.172.343 0 .274.137.583.309.755a1.74 1.74 0 0 0 .102-.583c0-.343-.137-.515-.24-.515z\"/></svg>", "tasks": "<span style=\"display:flex;gap:1px\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"#7B68EE\" d=\"M2 18.439l3.69-2.828c1.961 2.56 4.044 3.739 6.363 3.739 2.307 0 4.33-1.166 6.203-3.704L22 18.405C19.298 22.065 15.941 24 12.053 24 8.178 24 4.788 22.078 2 18.439zM12.04 6.15l-6.568 5.66-3.036-3.52L12.055 0l9.543 8.296-3.05 3.509z\"/></svg><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"#F06A6A\" d=\"M18.78 12.653c-2.882 0-5.22 2.336-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.34 5.22-5.22-2.336-5.22-5.22-5.22zm-13.56 0c-2.88 0-5.22 2.337-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.338 5.22-5.22-2.336-5.22-5.22-5.22zm12-6.525c0 2.883-2.337 5.22-5.22 5.22-2.882 0-5.22-2.337-5.22-5.22 0-2.88 2.338-5.22 5.22-5.22 2.883 0 5.22 2.34 5.22 5.22z\"/></svg><svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"#0052CC\" d=\"M21.147 0H2.853A2.86 2.86 0 000 2.853v18.294A2.86 2.86 0 002.853 24h18.294A2.86 2.86 0 0024 21.147V2.853A2.86 2.86 0 0021.147 0zM10.34 17.287a.953.953 0 01-.953.953h-4a.954.954 0 01-.954-.953V5.38a.953.953 0 01.954-.953h4a.954.954 0 01.953.953zm9.233-5.467a.944.944 0 01-.953.947h-4a.947.947 0 01-.953-.947V5.38a.953.953 0 01.953-.953h4a.954.954 0 01.953.953z\"/></svg></span>"};
async function lmaSkills(id,name){
  let d;
  try{d=await liveApi('GET','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/skills')}catch(e){toast(e.message);return}
  let tab='skill';let cn=null,cnEdit=false,gst=null;
  try{const r=await liveApi('GET','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/connections');cn=r.connections;cnEdit=r.canEdit}catch(e){cn=[]}
  try{gst=await liveApi('GET','/api/connections/google')}catch(e){gst=null}
  // EPIC-044: the member's own Notion token, under the Notion switch.
  let nst=null,nOpen=false;
  try{nst=await liveApi('GET','/api/connections/notion')}catch(e){nst=null}
  const nAcct=()=>{if(!nst||!nst.available)return '';
    const form=nOpen?`<div style="padding:4px 0 10px 56px"><div class="hint" style="line-height:1.6;margin-bottom:8px">${esc(nst.help||'')}</div><div style="display:flex;gap:8px;flex-wrap:wrap"><input class="inp" id="nTok" type="password" autocomplete="off" spellcheck="false" placeholder="ntn_... atau secret_..." style="flex:1;min-width:200px"><button class="btn btn-red btn-sm" id="nSave">Simpan</button><button class="btn btn-line btn-sm" id="nCancel">Batal</button></div></div>`:'';
    return `<div class="list-row" style="padding-left:56px;border-top:0;margin-top:-6px"><div class="t"><small>${nst.connected?`Notion kamu: <b>${esc(nst.label||'terhubung')}</b>`:'Notion kamu belum terhubung.'}</small></div>${nOpen?'':nst.connected?`<button class="btn btn-line btn-sm" id="nEdit">Ganti token</button><button class="btn btn-line btn-sm" id="nDisc">Putuskan</button>`:`<button class="btn btn-red btn-sm" id="nEdit">${ic('link',13)}Masukkan token Notion</button>`}</div>${form}`};
  // EPIC-043: the signed-in member's own Google account, under the Google switch.
  // While the Google app is in Testing mode, Google only lets in emails an admin
  // added by hand, so a member first leaves their Google email (Minta akses).
  let gReqEdit=false,gReqs=null;
  const gTeamAdmin=cnEdit&&TRIAL.role!=='trial';
  if(gTeamAdmin){try{gReqs=(await liveApi('GET','/api/connections/google/requests')).requests}catch(e){gReqs=null}}
  const gAcct=()=>{if(!gst||(!gst.available&&!gst.canRequest))return '';
    if(gst.connected)return `<div class="list-row" style="padding-left:56px;border-top:0;margin-top:-6px"><div class="t"><small>Akun Google kamu: <b>${esc(gst.email||'-')}</b></small></div><button class="btn btn-line btn-sm" id="gDisc">Putuskan</button></div>`;
    const rq=gst.request&&gst.request.status!=='connected'?gst.request:null;
    const head=`<div class="list-row" style="padding-left:56px;border-top:0;margin-top:-6px"><div class="t"><small>${gst.expired?'<span style="color:var(--red)">Akses Google kamu kedaluwarsa.</span>':'Akun Google kamu belum terhubung.'}</small></div>${gst.available?`<a class="btn btn-red btn-sm" style="text-decoration:none" href="/api/connections/google/start">${ic('link',13)}${gst.expired?'Hubungkan ulang':'Hubungkan akun Google saya'}</a>`:''}</div>`;
    const form=`<div style="padding:0 0 10px 56px"><div class="hint" style="line-height:1.6;margin-bottom:8px">Selama masa uji, Google hanya mengizinkan email yang sudah didaftarkan admin. Tulis email Google yang akan kamu hubungkan.</div><div style="display:flex;gap:8px;flex-wrap:wrap"><input class="inp" id="gReqEmail" type="email" autocomplete="email" placeholder="nama@gmail.com" value="${esc(rq?rq.email:'')}" style="flex:1;min-width:200px"><button class="btn btn-red btn-sm" id="gReqSend">Minta akses</button>${rq?'<button class="btn btn-line btn-sm" id="gReqCancel">Batal</button>':''}</div></div>`;
    const state=rq?`<div style="padding:0 0 10px 56px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="chip ${rq.status==='added'?'green':'amber'}">${rq.status==='added'?'Sudah didaftarkan':'Menunggu admin'}</span><small class="hint">${esc(rq.email)}${rq.status==='added'?(gst.available?' · sekarang klik Hubungkan':' · tombol Hubungkan muncul setelah Google disiapkan'):''}</small><button class="btn btn-line btn-sm" id="gReqEditBtn">Ubah email</button></div>`:'';
    return head+(rq&&!gReqEdit?state:form)};
  // Admins: the list to copy into Google Cloud Console → Audience → Test users.
  const gReqList=()=>{if(!gTeamAdmin||!gReqs)return '';
    const wait=gReqs.filter(r=>r.status==='pending');
    return `<div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--line)"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:13px">Permintaan akses Google${wait.length?` · ${wait.length} menunggu`:''}</b>${wait.length?`<button class="btn btn-line btn-sm" id="gReqCopy">${ic('copy',13)}Salin email yang menunggu</button>`:''}</div>
      <div class="hint" style="margin:6px 0 8px;line-height:1.6">Tempel email ini di Google Cloud Console → Google Auth Platform → Audience → Test users (maksimal 100), lalu tandai sudah ditambahkan.</div>
      ${gReqs.length?gReqs.map(r=>`<div class="list-row"><div class="t"><b>${esc(r.name)}</b><small>${esc(r.email)}</small></div><span class="chip ${r.status==='pending'?'amber':'green'}">${r.status==='pending'?'Menunggu':r.status==='added'?'Ditambahkan':'Terhubung'}</span>${r.status==='pending'?`<button class="btn btn-red btn-sm" data-greq-add="${r.userId}">Sudah ditambahkan</button>`:''}<button class="btn btn-line btn-sm" data-greq-del="${r.userId}" title="Hapus permintaan">Hapus</button></div>`).join(''):'<div class="hint">Belum ada permintaan.</div>'}</div>`};
  const render=()=>{
    const sk=d.skills||[];
    const own=sk.filter(k=>k.origin==='agent');
    const ok=sk.filter(k=>(k.status==='ready'||k.status==='web')&&k.origin!=='agent');
    const conn=sk.filter(k=>k.status==='connection');
    const term=sk.filter(k=>k.status==='terminal');
    const lbl=k=>LMA_SKILL_ID[k.name]||[k.name,k.description];
    const row=k=>{const [t,dsc]=lbl(k);return `<div class="list-row"><div class="t"><b>${esc(t)}</b><small>${esc(dsc)}${k.status==='web'?` · <span style="color:${d.web?'var(--green)':'var(--amber)'}">butuh Akses internet${d.web?'':' (sedang mati)'}</span>`:''}</small></div>${d.canEdit?sw(k.enabled,`data-sk="${esc(k.name)}"`):`<span class="chip ${k.enabled?'green':''}">${k.enabled?'Aktif':'Mati'}</span>`}</div>`};
    const body=tab==='skill'?`
      <div class="hint" style="margin-bottom:8px">${ok.filter(k=>k.enabled).length} dari ${ok.length} skill aktif. Skill berlaku mulai pesan berikutnya.</div>
      ${ok.map(row).join('')}
      <div style="margin-top:14px"><b style="font-size:13px">Dibuat agent sendiri</b><div class="hint" style="margin:4px 0 6px;line-height:1.6">Agent menyimpan langkah kerja yang berhasil sebagai skill supaya lain kali lebih cepat. Setiap skill dipindai keamanannya sebelum tersimpan.</div>
        ${own.length?own.map(k=>`<div class="list-row"><div class="t"><b>${esc(k.name)}</b><small>${esc(k.description||'Tanpa deskripsi')}</small></div>${d.canEdit?sw(k.enabled,`data-sk="${esc(k.name)}"`)+`<button class="btn btn-line btn-sm" data-sk-del="${esc(k.name)}" title="Hapus skill">${ic('trash',13)}</button>`:`<span class="chip ${k.enabled?'green':''}">${k.enabled?'Aktif':'Mati'}</span>`}</div>`).join(''):'<div class="hint">Belum ada.</div>'}</div>
      ${conn.length?`<div style="margin-top:14px"><b style="font-size:13px">Butuh koneksi</b>${conn.map(k=>{const [t,dsc]=lbl(k);return `<div class="list-row"><div class="t"><b>${esc(t)}</b><small>${esc(dsc)}</small></div><span class="chip">Setelah ${esc(k.connection==='google'?'Google':k.connection)} terhubung</span></div>`}).join('')}</div>`:''}
      <details style="margin-top:14px"><summary class="hint" style="cursor:pointer">${term.length} skill butuh terminal (belum didukung)</summary><div class="hint" style="margin:8px 0;line-height:1.6">Skill ini menjalankan skrip atau program di server. Terminal sengaja tidak diberikan ke agent demi keamanan.</div>${term.map(k=>`<div class="list-row"><div class="t"><b class="mono" style="font-size:12.5px">${esc(k.name)}</b><small>${esc(k.description)}</small></div></div>`).join('')}</details>`
    :`<div class="hint" style="margin-bottom:10px">Pilih koneksi yang boleh dipakai agent ini. Koneksi melekat ke akun masing-masing pengguna: saat seseorang chat, agent memakai akun miliknya, bukan milik orang lain.</div>
      ${(cn||[]).map(c=>{const icn=(LMA_CONN.find(x=>x[0]===c.id)||[])[3]||'link';const logo=LMA_LOGO[c.id];return `<div class="list-row">${logo?`<div class="ico-box brand ${c.ready&&c.enabled?'on':''}" title="${esc(c.name)}">${logo}</div>`:`<div class="ico-box ${c.ready&&c.enabled?'green':''}">${ic(icn,18)}</div>`}<div class="t"><b>${esc(c.name)}</b><small>${esc(c.desc)}${c.ready?'':` · <span style="color:var(--amber)">${esc(c.note||'Belum tersedia')}${c.enabled?', aktif begitu tersedia':''}</span>`}</small></div>${cnEdit?sw(c.enabled,`data-cn="${esc(c.id)}"`):`<span class="chip ${c.enabled?'green':''}">${c.enabled?'Nyala':'Mati'}</span>`}</div>${c.id==='google'?gAcct():''}${c.id==='notion'&&c.ready?nAcct():''}`}).join('')}${gReqList()}`;
    modal(`<h3>Skill & Koneksi · ${esc(name)}</h3>
      <div class="tabs" style="margin:10px 0 14px"><button class="${tab==='skill'?'on':''}" data-sktab="skill">Skill</button><button class="${tab==='conn'?'on':''}" data-sktab="conn">Koneksi</button></div>
      <div style="max-height:60vh;overflow:auto;padding-right:4px">${body}</div>
      <div class="modal-foot"><button class="btn btn-line" data-close>Tutup</button></div>`);
    document.querySelectorAll('[data-sktab]').forEach(b=>b.onclick=()=>{tab=b.dataset.sktab;render()});
    const ge=$('#gReqEditBtn');if(ge)ge.onclick=()=>{gReqEdit=true;render();const i=$('#gReqEmail');if(i)i.focus()};
    const gc=$('#gReqCancel');if(gc)gc.onclick=()=>{gReqEdit=false;render()};
    const gs=$('#gReqSend');if(gs)gs.onclick=async()=>{const i=$('#gReqEmail');const v=(i&&i.value||'').trim();if(!v){toast('Tulis email Google kamu dulu');return}
      gs.disabled=true;try{gst=await liveApi('POST','/api/connections/google/request',{email:v});gReqEdit=false;toast('Permintaan terkirim ke admin');if(gTeamAdmin){try{gReqs=(await liveApi('GET','/api/connections/google/requests')).requests}catch(e){}}render()}catch(e){toast(e.message);gs.disabled=false}};
    const gcp=$('#gReqCopy');if(gcp)gcp.onclick=()=>copyText(gReqs.filter(r=>r.status==='pending').map(r=>r.email).join(', '));
    document.querySelectorAll('[data-greq-add]').forEach(b=>b.onclick=async()=>{try{gReqs=(await liveApi('POST','/api/connections/google/requests/'+b.dataset.greqAdd)).requests;toast('Ditandai sudah ditambahkan');render()}catch(e){toast(e.message)}});
    document.querySelectorAll('[data-greq-del]').forEach(b=>b.onclick=async()=>{if(!confirm('Hapus permintaan ini?'))return;try{gReqs=(await liveApi('DELETE','/api/connections/google/requests/'+b.dataset.greqDel)).requests;try{gst=await liveApi('GET','/api/connections/google')}catch(e){}render()}catch(e){toast(e.message)}});
    const gd=$('#gDisc');if(gd)gd.onclick=async()=>{if(!confirm('Putuskan akun Google kamu dari Reddie? Agent tidak bisa lagi membaca Gmail, Calendar, dan Drive kamu.'))return;try{gst=await liveApi('DELETE','/api/connections/google');toast('Akun Google diputuskan');render()}catch(e){toast(e.message)}};
    const ne=$('#nEdit');if(ne)ne.onclick=()=>{nOpen=true;render();const t=$('#nTok');if(t)t.focus()};
    const nc=$('#nCancel');if(nc)nc.onclick=()=>{nOpen=false;render()};
    const ns=$('#nSave');if(ns)ns.onclick=async()=>{const t=$('#nTok');const v=(t&&t.value||'').trim();if(!v){toast('Tempel token Notion dulu');return}
      ns.disabled=true;ns.textContent='Mengecek...';
      try{nst=await liveApi('PUT','/api/connections/notion',{token:v});nOpen=false;toast('Notion terhubung: '+(nst.label||''));render()}catch(e){toast(e.message);ns.disabled=false;ns.textContent='Simpan'}};
    const nd=$('#nDisc');if(nd)nd.onclick=async()=>{if(!confirm('Putuskan Notion kamu dari Reddie? Agent tidak bisa lagi membaca halaman Notion kamu.'))return;try{nst=await liveApi('DELETE','/api/connections/notion');toast('Notion diputuskan');render()}catch(e){toast(e.message)}};
    document.querySelectorAll('[data-cn]').forEach(el=>el.onchange=async()=>{
      try{const r=await liveApi('PUT','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/connections',{conn:el.dataset.cn,enabled:el.checked});cn=r.connections;LMAP.conn[id]=r.connections;toast((el.checked?'Koneksi dinyalakan':'Koneksi dimatikan')+' untuk '+name);
        // Turning Notion on asks for the token right away when this member has none.
        if(el.dataset.cn==='notion'&&el.checked&&nst&&nst.available&&!nst.connected)nOpen=true;
        render();const t=$('#nTok');if(t)t.focus()}catch(e){toast(e.message);el.checked=!el.checked}
    });
    document.querySelectorAll('[data-sk-del]').forEach(b=>b.onclick=async()=>{if(!confirm('Hapus skill "'+b.dataset.skDel+'" buatan agent? File-nya dipindah ke folder skills-removed di server.'))return;
      try{const r=await liveApi('DELETE','/api/console-agents/capabilities/'+encodeURIComponent(id)+'/skills/'+encodeURIComponent(b.dataset.skDel));d.skills=r.skills;toast('Skill dihapus');render()}catch(e){toast(e.message)}});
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
// EPIC-050: adding and editing an agent opens the agent forge (live-agent-forge.js).
function lmaModal(a){forgeOpen(a||null)}
function lmaDelete(a){
  modal(`<h3>Hapus ${esc(a.name)}?</h3><p class="sub">Agent Hermes-nya dihentikan dan disimpan di tempat sampah server, beserta memorinya. Percakapan dengan agent ini tetap bisa dibaca, tapi tidak bisa dilanjutkan.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lmDelGo">${ic('trash',15)}Hapus</button></div>`);
  $('#lmDelGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/console-agents/'+a.id);toast('Agent dihapus')}catch(e){toast(e.message)}
    if(LIVE.persona&&LIVE.persona.id===a.id)LIVE.persona=null;lmaReload()};
}
function lmaBind(){
  const all=s=>document.querySelectorAll(s);
  lmdBind();lmdTick();
  all('[data-lma-tab]').forEach(b=>b.onclick=()=>{if(LMA.tab===b.dataset.lmaTab)return;LMA.tab=b.dataset.lmaTab;$('#content').innerHTML=liveMultiPage();lmaBind()});
  const brn=$('#brnApp');if(brn&&LMA.tab==='brain'&&!brn.dataset.on&&typeof brainAfter==='function'){brn.dataset.on='1';brainAfter()}
  all('[data-lma-on]').forEach(el=>el.onchange=async()=>{
    try{await liveApi('PATCH','/api/console-agents/'+el.dataset.lmaOn,{enabled:el.checked});toast(el.checked?'Agent diaktifkan':'Agent diistirahatkan')}catch(e){toast(e.message)}lmaReload()});
  all('[data-lma-chat]').forEach(b=>b.onclick=()=>livePick(b.dataset.lmaChat||''));
  all('[data-lma-open]').forEach(b=>b.onclick=()=>ladOpen(b.dataset.lmaOpen));
  all('[data-lma-skills]').forEach(b=>b.onclick=()=>lmaSkills(b.dataset.lmaSkills,b.dataset.name));
  all('[data-lma-web]').forEach(el=>el.onchange=async()=>{
    try{await liveApi('PUT','/api/console-agents/capabilities/'+encodeURIComponent(el.dataset.lmaWeb),{web:el.checked});toast(el.checked?'Akses internet dinyalakan. Berlaku untuk pesan berikutnya.':'Akses internet dimatikan')}catch(e){toast(e.message);el.checked=!el.checked}
    await lmaCapsLoad();lmaPaint()});
  all('[data-lma-edit]').forEach(b=>b.onclick=()=>lmaModal(LMA.agents.find(x=>x.id===b.dataset.lmaEdit)));
  const add=$('#lmaAdd');if(add)add.onclick=()=>lmaModal(null);
  all('[data-lmr-ok]').forEach(b=>b.onclick=()=>lmrDecide(b.dataset.lmrOk,true));
  all('[data-lmr-no]').forEach(b=>b.onclick=()=>lmrDecide(b.dataset.lmrNo,false));
  if(LMA.tab==='agents')lmapBind();
}
function liveMultiAfter(){if(LAD.id){ladBind();ladLoad();if(LAD.tab==='pekerjaan')lajLoad();if(LAD.tab==='akses')lauLoad();if(LAD.tab==='cara')lawLoad()}else lmaBind();lmaReload()}

// Back from Google's consent page: say how it went, then tidy the address.
(function(){try{const q=new URLSearchParams(location.search);const g=q.get('google');if(!g)return;
  setTimeout(()=>toast(g==='ok'?'Akun Google terhubung'+(q.get('email')?': '+q.get('email'):''):'Google: '+g),900);
  history.replaceState(null,'',location.pathname+location.hash)}catch(e){}})();

/* ── Peta agent & integrasi (EPIC-045) ──
   Where messages come in (Console, Telegram, WhatsApp), which agent answers,
   and what each agent may use (Data Room, internet, PC, Google, Notion), from
   the account's real settings. "Jalankan simulasi" moves a sample message
   along the lines; it is an example, nothing is sent. */
const LMAP={tg:null,wa:null,g:null,n:null,conn:{},loaded:false,busy:false,seq:0};
const lmapAgents=()=>[...(TRIAL.role==='trial'?[]:[{key:'main',pid:null,name:S.agent.name,color:S.agent.color,role:'Agent utama'}]),
  ...LMA.agents.filter(a=>a.enabled).map(a=>({key:a.id,pid:a.id,name:a.name,color:a.color,role:a.role||'Agent'}))];
async function lmapLoad(){
  const keys=lmapAgents().map(a=>a.key);
  const get=p=>liveApi('GET',p).catch(()=>null);
  const [tg,wa,loc,g,n,...cs]=await Promise.all([get('/api/telegram'),get('/api/whatsapp'),get('/api/local'),TRIAL.role==='trial'?null:get('/api/connections/google'),TRIAL.role==='trial'?null:get('/api/connections/notion'),
    ...keys.map(k=>get('/api/console-agents/capabilities/'+encodeURIComponent(k)+'/connections').then(r=>[k,r?r.connections:[]]))]);
  Object.assign(LMAP,{tg,wa,loc,g,n,conn:Object.fromEntries(cs),loaded:true});
}
async function lmapRefresh(){const seq=++LMAP.seq;await lmapLoad();if(seq!==LMAP.seq||page!=='multi')return;const w=$('#lmapWrap');if(w){w.outerHTML=lmapCard();lmapBind()}}
// Nodes and edges from the settings.
function lmapModel(){
  const ags=lmapAgents();
  const keyOf=pid=>{const a=ags.find(x=>(x.pid||null)===(pid||null));return a?a.key:null};
  const tgOn=!!(LMAP.tg&&LMAP.tg.connected&&LMAP.tg.bot),waOn=!!(LMAP.wa&&LMAP.wa.linked&&LMAP.wa.bot);
  const tgTo=tgOn?keyOf(LMAP.tg.bot.personaId):null,waTo=waOn?keyOf(LMAP.wa.bot.personaId):null;
  const ch=[
    {id:'console',name:'Console',sub:'Chat di web',ico:ic('chat',17),on:true,to:ags.map(a=>a.key),label:'Console'},
    {id:'wa',name:'WhatsApp',sub:waOn?'+'+String(LMAP.wa.bot.phone||'').replace(/^\+/,''):'Belum dihubungkan',ico:ic('wa',17),on:waOn&&!!waTo,to:waTo?[waTo]:[],label:'WhatsApp'},
    {id:'tg',name:'Telegram',sub:tgOn?'@'+(LMAP.tg.bot.username||'bot'):'Belum dihubungkan',ico:ic('tg',17),on:tgOn&&!!tgTo,to:tgTo?[tgTo]:[],label:'Telegram'}
  ];
  const conn=(k,id)=>(LMAP.conn[k]||[]).find(c=>c.id===id)||{};
  const uses=(id,test)=>ags.filter(a=>test(a)).map(a=>a.key);
  const acct=(st)=>!!(st&&st.connected);
  const mk=(id,name,ico,brand,to,offSub,extra)=>({id,name,ico,brand,to,on:to.length>0,sub:to.length?(extra||'Dipakai '+to.length+' agent'):offSub});
  const gUse=uses('google',a=>conn(a.key,'google').ready&&conn(a.key,'google').enabled);
  const nUse=uses('notion',a=>conn(a.key,'notion').ready&&conn(a.key,'notion').enabled);
  // EPIC-047: an agent reaches the PC only when a PC is given to it.
  const pcs=(LMAP.loc&&LMAP.loc.devices)||[];
  const lUse=uses('local',a=>conn(a.key,'local').ready&&conn(a.key,'local').enabled&&(!pcs.length||pcs.some(d=>!d.agents||d.agents.includes(a.key))));
  const tr=TRIAL.role==='trial';
  const integ=[
    mk('data','Data Room',ic('folder',17),false,ags.map(a=>a.key),'—','File kerja semua agent'),
    mk('web','Internet',ic('globe',17),false,uses('web',a=>LMA.caps&&LMA.caps[a.key]&&LMA.caps[a.key].web),'Nyalakan di kartu agent'),
    mk('local','PC lokal',ic('monitor',17),false,lUse,'Belum dipakai',lUse.length&&!pcs.length?'PC belum terhubung':null),
    mk('google','Google',LMA_LOGO.google,true,gUse,tr?'Belum untuk trial':'Belum dipakai',gUse.length&&!acct(LMAP.g)?'Akun Google belum dihubungkan':null),
    mk('notion','Notion',LMA_LOGO.notion,true,nUse,tr?'Belum untuk trial':'Belum dipakai',nUse.length&&!acct(LMAP.n)?'Token Notion belum dimasukkan':null)
  ];
  integ.forEach(x=>{x.ready=x.id==='google'?acct(LMAP.g):x.id==='notion'?acct(LMAP.n):x.id==='local'?pcs.length>0:true});
  return {ags,ch,integ};
}
function lmapCard(){
  if(!LMAP.loaded)return `<div class="card" id="lmapWrap" style="margin-bottom:16px"><div class="card-h"><div><h3>Peta agent & integrasi</h3><p>Memuat peta…</p></div></div></div>`;
  const {ags,ch,integ}=lmapModel();
  const node=(kind,x,inner)=>`<div class="lmap-node ${kind} ${x.on===false?'off':''}" data-lmap="${kind}:${esc(x.id||x.key)}">${inner}</div>`;
  const chips=a=>{const c=ch.filter(x=>x.on&&x.to.includes(a.key)).map(x=>x.name),i=integ.filter(x=>x.on&&x.to.includes(a.key)).map(x=>x.name);
    return `<div class="lmap-chips">${c.map(t=>`<span class="chip">${esc(t)}</span>`).join('')}${i.map(t=>`<span class="chip green">${esc(t)}</span>`).join('')}</div>`};
  return `<div class="card" id="lmapWrap" style="margin-bottom:16px">
    <div class="card-h"><div><h3>Peta agent & integrasi</h3><p>Dari mana pesan masuk, agent mana yang menjawab, dan apa saja yang boleh dipakai agent. Diambil dari pengaturan akunmu.</p></div><div class="r"><button class="btn btn-red btn-sm" id="lmapSim" ${ags.length?'':'disabled'}>${ic('play',14)}Jalankan simulasi</button></div></div>
    ${ags.length?`<div class="lmap lmap-heads" aria-hidden="true"><div class="lmap-h">Masuk lewat</div><div class="lmap-h">Agent</div><div class="lmap-h">Terhubung ke</div></div>
    <div class="lmap" id="lmap"><svg class="lmap-svg" id="lmapSvg" aria-hidden="true"></svg>
      <div class="lmap-col"><div class="lmap-h lmap-hm">Masuk lewat</div>${ch.map(x=>node('ch',x,`<div class="lmap-ico">${x.ico}</div><div><b>${esc(x.name)}</b><small>${esc(x.sub)}</small></div>`)).join('')}</div>
      <div class="lmap-col"><div class="lmap-h lmap-hm">Agent</div>${ags.map(a=>node('ag',{id:a.key,on:true},`<span class="mas">${agentFace(a,'happy')}</span><div style="min-width:0"><b>${esc(a.name)}</b><small>${esc(a.role)}</small>${chips(a)}</div>`)).join('')}</div>
      <div class="lmap-col"><div class="lmap-h lmap-hm">Terhubung ke</div>${integ.map(x=>node('in',x,`<div class="lmap-ico ${x.brand?'brand':''}">${x.ico}</div><div><b>${esc(x.name)}</b><small>${esc(x.sub)}</small></div>`)).join('')}</div>
    </div>
    <div class="lmap-cap" id="lmapCap"><span class="hint">Garis menyala = jalur yang aktif sekarang. Klik <b>Jalankan simulasi</b> untuk melihat contoh perjalanan sebuah pesan.</span></div>`
    :`<div class="empty">Belum ada agent aktif. Buat atau aktifkan agent dulu.</div>`}
  </div>`;
}
// Lines between the nodes, drawn after layout (and again on resize).
function lmapDraw(){
  const box=$('#lmap'),svg=$('#lmapSvg');if(!box||!svg)return;
  if(getComputedStyle(svg).display==='none'){svg.innerHTML='';return}
  const {ags,ch,integ}=lmapModel(),R=box.getBoundingClientRect();
  svg.setAttribute('viewBox',`0 0 ${R.width} ${R.height}`);
  const at=(sel,side)=>{const el=box.querySelector(`[data-lmap="${sel}"]`);if(!el)return null;const r=el.getBoundingClientRect();return [side==='r'?r.right-R.left:r.left-R.left,r.top-R.top+r.height/2]};
  const path=(a,b)=>{const dx=Math.max(30,(b[0]-a[0])/2);return `M${a[0]},${a[1]} C${a[0]+dx},${a[1]} ${b[0]-dx},${b[1]} ${b[0]},${b[1]}`};
  let out='';
  for(const c of ch)for(const k of (c.to.length?c.to:[])){const a=at('ch:'+c.id,'r'),b=at('ag:'+k,'l');if(a&&b)out+=`<path class="lmap-path ${c.on?'':'dim'}" data-e="ch:${c.id}|ag:${k}" d="${path(a,b)}" stroke="var(--red)"/>`}
  for(const x of integ)for(const k of x.to){const a=at('ag:'+k,'r'),b=at('in:'+x.id,'l');const col=(ags.find(g=>g.key===k)||{}).color||'var(--red)';if(a&&b)out+=`<path class="lmap-path ${x.ready?'':'dim'}" data-e="ag:${k}|in:${x.id}" d="${path(a,b)}" stroke="${col}"/>`}
  svg.innerHTML=out+'<circle class="lmap-dot" id="lmapDot" r="6" cx="0" cy="0" style="opacity:0"/>';
}
const LMAP_SC={
  google:['Apa jadwal saya besok?','membuka Google Calendar milikmu','Besok ada 2 acara: rapat tim 09.00 dan demo klien 14.00.'],
  notion:['Ringkas halaman Rencana Q1 di Notion','membaca halaman Notion milikmu','Rencana Q1 punya 3 target utama: 3 klien baru, rilis fitur, dan efisiensi biaya.'],
  local:['Cari file proposal di laptop saya','mencari di PC lokal lewat Reddie Bridge','Ketemu 2 file: Proposal-Agri.pdf dan Proposal-Agri-v2.docx.'],
  web:['Cari berita terbaru soal kompetitor','mencari dan membaca halaman web','Ada 3 berita minggu ini, ringkasannya sudah aku susun.'],
  data:['Simpan ringkasan rapat ke Data Room','menyimpan file ke Data Room','Ringkasan-Rapat.md sudah tersimpan di Data Room.']
};
const lmapWait=ms=>new Promise(r=>setTimeout(r,ms));
function lmapMove(e,back,ms){return new Promise(res=>{
  const p=document.querySelector(`#lmapSvg [data-e="${e}"]`),dot=$('#lmapDot');if(!p||!dot)return res(false);
  const L=p.getTotalLength(),t0=performance.now();
  const step=t=>{if(!document.body.contains(p))return res(false);const k=Math.min(1,(t-t0)/ms),q=back?1-k:k,pt=p.getPointAtLength(L*(q<.5?2*q*q:1-Math.pow(-2*q+2,2)/2));dot.style.opacity=1;dot.setAttribute('cx',pt.x);dot.setAttribute('cy',pt.y);k<1?requestAnimationFrame(step):res(true)};
  requestAnimationFrame(step)})}
function lmapHot(sel){document.querySelectorAll('.lmap-node.hot').forEach(n=>n.classList.remove('hot'));if(sel){const n=document.querySelector(`[data-lmap="${sel}"]`);if(n)n.classList.add('hot')}}
async function lmapSim(){
  if(LMAP.busy)return;
  const {ags,ch,integ}=lmapModel();
  const order=['google','notion','local','web','data'];
  const runs=ags.map(a=>{const c=['wa','tg','console'].map(id=>ch.find(x=>x.id===id)).find(x=>x.on&&x.to.includes(a.key));
    const i=order.map(id=>integ.find(x=>x.id===id)).find(x=>x.on&&x.ready&&x.to.includes(a.key));return c&&i?{a,c,i}:null}).filter(Boolean);
  if(!runs.length)return;
  const cap=$('#lmapCap'),btn=$('#lmapSim'),say=h=>{if(cap)cap.innerHTML=h};
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches,T=reduce?1:900;
  LMAP.busy=true;if(btn)btn.disabled=true;
  try{
    for(const {a,c,i} of runs){
      const [q,doing,ans]=LMAP_SC[i.id];
      lmapHot('ch:'+c.id);say(`<b>1.</b> Pesan masuk lewat <b>${esc(c.label)}</b>: “${esc(q)}”`);await lmapWait(T);
      if(!await lmapMove(`ch:${c.id}|ag:${a.key}`,false,T))return;
      lmapHot('ag:'+a.key);say(`<b>2.</b> <b>${esc(a.name)}</b> menerima pesan dan ${esc(doing)}`);
      if(!await lmapMove(`ag:${a.key}|in:${i.id}`,false,T))return;
      lmapHot('in:'+i.id);await lmapWait(T*0.7);
      if(!await lmapMove(`ag:${a.key}|in:${i.id}`,true,T))return;
      lmapHot('ag:'+a.key);
      if(!await lmapMove(`ch:${c.id}|ag:${a.key}`,true,T))return;
      lmapHot('ch:'+c.id);say(`<b>3.</b> Balasan ${esc(a.name)} terkirim lewat <b>${esc(c.label)}</b>: “${esc(ans)}”`);await lmapWait(T*2.2);
    }
    lmapHot(null);say('<span class="hint">Simulasi selesai. Ini contoh alur, tidak ada pesan yang dikirim. Jawaban asli bergantung pada data di akunmu.</span>');
  }finally{LMAP.busy=false;const d=$('#lmapDot');if(d)d.style.opacity=0;const b=$('#lmapSim');if(b)b.disabled=false}
}
function lmapBind(){requestAnimationFrame(lmapDraw);const b=$('#lmapSim');if(b)b.onclick=lmapSim}
if(TRIAL.live)window.addEventListener('resize',()=>{clearTimeout(LMAP.rt);LMAP.rt=setTimeout(lmapDraw,120)});
