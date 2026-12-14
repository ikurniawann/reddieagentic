/* ================= LIVE AGENT PAGE (EPIC-061) =================
   One agent, in depth: opened from a card on the Multi Agent page. A side
   menu (Overview, Profil & Peran, Jadwal, Pengetahuan, Akses & Tools, Kinerja)
   over GET /api/console-agents/detail/:id. Every number is counted by the
   server from recorded chats, schedule runs and files; nothing is estimated.
   Uses LMA, liveApi, livePick, forgeOpen and lmaSkills.
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const LAD={id:null,tab:'overview',days:7,data:null,seq:0,next:null};
const LAD_TABS=[['overview','grid','Overview'],['profil','users','Profil & Peran'],['pekerjaan','check','Pekerjaan'],['jadwal','clock','Jadwal'],['pengetahuan','book','Pengetahuan'],['cara','doc','Cara Kerja'],['akses','key','Akses & Tools'],['kinerja','zap','Kinerja']];
const LAD_DAYS='MSSRKJS';
function ladOpen(id){LAD.id=id||'main';LAD.tab='overview';LAD.data=null;ladPaint();ladLoad()}
function ladClose(){LAD.id=null;LAD.data=null;lmaPaint()}
async function ladLoad(){
  const seq=++LAD.seq,id=LAD.id;if(!id)return;
  try{const d=await liveApi('GET','/api/console-agents/detail/'+encodeURIComponent(id)+'?days='+LAD.days);if(seq!==LAD.seq||LAD.id!==id)return;LAD.data=d}
  catch(e){if(seq!==LAD.seq)return;toast(e.message);if(!LAD.data){ladClose();return}}
  ladPaint();
  // Tabs that keep their own list load it once the agent is known.
  if(LAD.tab==='jadwal'&&LAS.id!==id)lasLoad();
  if(LAD.tab==='pengetahuan'&&LAK.id!==id)lakLoad();
}
// The right column scrolls on its own, so a repaint of the same tab keeps its position.
function ladPaint(){if(page==='multi'&&LAD.id){const key=LAD.id+'/'+LAD.tab,m=$('.lad-main'),keep=m&&LAD.shown===key?m.scrollTop:0;$('#content').innerHTML=ladPage();ladBind();LAD.shown=key;const n=$('.lad-main');if(n&&keep)n.scrollTop=keep}}
function ladWhen(ms){
  const d=new Date(ms),n=new Date(),day=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((day(n)-day(d))/864e5),hm=String(d.getHours()).padStart(2,'0')+'.'+String(d.getMinutes()).padStart(2,'0');
  return (diff===0?'Hari ini':diff===1?'Kemarin':d.toLocaleDateString('id-ID',{day:'numeric',month:'short'}))+', '+hm;
}
function ladSchedDays(s){return s==='0123456'?'Setiap hari':s==='12345'?'Sen–Jum':[...s].map(c=>['Min','Sen','Sel','Rab','Kam','Jum','Sab'][c]).join(', ')}
function ladSide(a){
  return `<aside class="lad-side"><div class="lad-face">${agentFace(a,a.enabled?'happy':'sleep')}</div><b class="lad-name">${esc(a.name)}</b><span class="lad-role">${esc(a.role||'Agent')}</span><span class="lad-status ${a.enabled?'on':''}"><i></i>${a.enabled?'Aktif · Siap bekerja':'Istirahat'}</span>
    <nav class="lad-nav">${LAD_TABS.map(([id,i,t])=>`<button class="${LAD.tab===id?'on':''}" data-lad-tab="${id}">${ic(i,17)}<span>${t}</span></button>`).join('')}</nav><button class="lad-chatbtn" data-lad-chat ${a.enabled?'':'disabled'}>${ic('chat',16)}Chat dengan ${esc(a.name)}</button></aside>`;
}
function ladHead(title,sub,right){const a=LAD.data.agent;
  return `<div class="page-h"><div><h2>${title} <span class="chip ${a.enabled?'green':''}" style="vertical-align:middle"><i class="dot"></i>${a.enabled?'Aktif':'Istirahat'}</span></h2><p>${sub}</p></div><div class="r">${right||''}</div></div>`;
}
function ladActRow(x){
  const tone=x.kind==='run'||x.kind==='decision'?(x.ok?'green':'red'):x.kind==='request'?'amber':'';
  const i={run:x.ok?'check':'x',output:'doc',file:'upload',request:'key',decision:x.ok?'check':'x'}[x.kind]||'doc';
  return `<div class="list-row"><span class="lad-ico ${tone}">${ic(i,15)}</span><div class="t"><b>${esc(x.text)}</b>${x.note?`<small>${esc(x.note)}</small>`:''}</div><span class="hint" style="white-space:nowrap">${ladWhen(x.at)}</span></div>`;
}
function ladOverview(d){
  const a=d.agent,c=d.checklist,left=c.total-c.done;
  const done=d.today.filter(t=>t.state==='done').length,fail=d.today.filter(t=>t.state==='error').length,pend=d.performance.totals.pending;
  const h=new Date().getHours(),greet=h<11?'Selamat pagi':h<15?'Selamat siang':h<19?'Selamat sore':'Selamat malam';
  // One sentence from today's real numbers; an idle agent says so.
  const rest=d.today.length-done-fail;
  const say=!a.enabled?'Saya sedang istirahat dan tidak menjawab pesan.':
    (done?`Saya sudah menyelesaikan ${done} pekerjaan hari ini.`:d.today.length?'Belum ada pekerjaan yang selesai hari ini.':'Belum ada pekerjaan terjadwal untuk hari ini.')+
    (rest?` ${rest} pekerjaan lagi menunggu gilirannya.`:'')+(fail?` ${fail} jadwal gagal dijalankan.`:'')+(pend?` Ada ${pend} hal yang perlu persetujuan Anda.`:'');
  const st=(i,tone,v,l,tab)=>`<div class="card lad-stat" ${tab?`data-lad-tab="${tab}" role="button" tabindex="0"`:''}><span class="lad-ico ${tone} lg">${ic(i,20)}</span><div><b>${v}</b><small>${l}</small></div></div>`;
  const state={done:['green','Selesai'],error:['red','Gagal'],scheduled:['blue','Terjadwal'],waiting:['amber','Menunggu'],running:['blue','Berjalan']};
  return `<div class="page-h"><div><h2>Overview</h2><p>Ringkasan pekerjaan, status, dan aktivitas ${esc(a.name)}.</p></div><div class="r"><span class="chip">${ic('clock',13)}${new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'short',year:'numeric'})}</span></div></div>
  <div class="card lad-hero"><div><h3>${ic('spark',20)} ${greet}, ${esc(TRIAL.first)}.</h3><p>${esc(say)}</p></div></div>
  ${left?`<button class="lad-setupline" data-lad-tab="${(c.items.find(i=>!i.done&&i.tab)||{}).tab||'profil'}"><span class="lad-prog"><i style="width:${c.percent}%"></i></span><b>${c.percent}%</b><span>Siapkan ${esc(a.name)}: ${esc((c.items.find(i=>!i.done)||{}).label||'')}${left>1?` dan ${left-1} lainnya`:''}</span>${ic('arrow',14)}</button>`:''}
  <div class="lad-stats lad-gap">${st('doc','red',d.today.length,'Tugas hari ini','pekerjaan')}${st('check','green',done,'Selesai','pekerjaan')}${st('shield','amber',pend,'Butuh persetujuan','akses')}${st('clock','red',d.stats.schedules,'Tugas rutin aktif','jadwal')}</div>
  ${ladWaitCard()}
  <div class="lad-quick lad-gap">${[['pekerjaan','plus','Berikan tugas','Sekali jalan, sekarang atau nanti'],['jadwal','clock','Atur jadwal','Tugas rutin agent ini'],['pengetahuan','upload','Unggah file','Bahan yang boleh dibaca agent'],['cara','doc','Tulis SOP','Prosedur yang harus diikuti']].map(([t,i,l,sub])=>`<button class="lad-q" data-lad-tab="${t}"><span class="lad-ico red">${ic(i,16)}</span><span><b>${l}</b><small>${sub}</small></span></button>`).join('')}</div>
  <div class="grid g-main lad-gap"><div class="card"><div class="card-h"><h3>Pekerjaan hari ini</h3><div class="r"><button class="btn btn-ghost btn-sm" data-lad-tab="pekerjaan">Lihat semua</button></div></div>
    ${d.today.length?d.today.map(t=>`<div class="list-row"><span class="lad-check ${t.state}">${t.state==='done'?ic('check',13):t.state==='error'?ic('x',13):''}</span><div class="t"><b class="${t.state==='done'?'lad-done':''}">${esc(t.title)}</b><small>${esc(t.time.replace(':','.'))} · ${state[t.state][1]}${t.error?' · '+esc(t.error):''}</small></div>${t.state==='done'?'':`<span class="chip ${state[t.state][0]}">${state[t.state][1]}</span>`}</div>`).join(''):`<div class="hint">${d.schedulesAvailable?'Tidak ada pekerjaan untuk hari ini.':'Belum ada tugas untuk hari ini. Beri tugas lewat tab Pekerjaan.'}</div>`}</div>
   <div class="grid" style="align-content:start"><div class="card"><div class="card-h"><h3>Aktivitas terbaru</h3><div class="r"><button class="btn btn-ghost btn-sm" data-lad-tab="kinerja">Lihat semua</button></div></div>
      ${d.activity.length?d.activity.slice(0,4).map(ladActRow).join(''):'<div class="hint">Belum ada aktivitas tercatat.</div>'}</div>
    ${laqCard(a)}</div></div></div>`;
}
function ladProfil(d){
  const a=d.agent;
  return ladHead('Profil & Peran','Nama, peran, dan instruksi kerja '+esc(a.name)+'.',a.editable?`<button class="btn btn-red" data-lad-edit>${ic('gear',15)}Ubah profil</button>`:'')+
  `<div class="grid g2 lad-gap"><div class="card"><div class="card-h"><h3>Identitas</h3></div><div class="lad-kv"><span>Nama</span><b>${esc(a.name)}</b><span>Peran</span><b>${esc(a.role||'Agent')}</b><span>Status</span><b>${a.enabled?'Aktif':'Istirahat'}</b></div></div>
   <div class="card"><div class="card-h"><h3>Struktur</h3></div>${a.editable?`<div class="field"><label>Atasan langsung</label><input class="inp" id="ladSup" maxlength="60" value="${esc(a.supervisor||'')}" placeholder="Misalnya CEO"></div><div class="field"><label>Departemen</label><input class="inp" id="ladDep" maxlength="60" value="${esc(a.department||'')}" placeholder="Misalnya Executive Office"></div><button class="btn btn-line btn-sm" id="ladInfoSave">${ic('check',14)}Simpan</button>`:`<div class="hint">${a.id==='main'?'Agent utama tim diatur oleh admin server.':'Hanya admin yang bisa mengubah agent ini.'}</div>`}</div></div>
  <div class="card lad-gap"><div class="card-h"><h3>Instruksi kerja</h3></div>${a.persona?`<div class="lad-pre">${esc(a.persona)}</div>`:`<div class="hint">${a.id==='main'?'Instruksi agent utama tersimpan di server.':'Belum ada instruksi. Klik Ubah profil untuk menulisnya.'}</div>`}</div>`;
}
/* What waits for the owner on this agent (EPIC-071 list, filtered). */
function ladWaitCard(){
  const items=(typeof LWT!=='undefined'&&LWT.items||[]).filter(x=>(x.agent||'main')===LAD.id);if(!items.length)return '';
  const canAllow=TRIAL.role==='admin'||TRIAL.role==='trial';
  return `<div class="card lad-gap lad-warn"><div class="card-h"><h3>Menunggu kamu</h3><p>${items.length} hal</p></div>${items.slice(0,4).map(x=>{const i=LWT.items.indexOf(x);const[ico,,label]=LWT_KIND[x.kind]||['bell','',''];
    return `<div class="list-row lmr-row"><span class="lad-ico amber">${ic(ico,15)}</span><div class="t"><b>${esc(x.title)}</b><small>${esc(label)}${x.body?' · '+esc(String(x.body).slice(0,120)):''}</small></div><div class="lmr-act">${x.kind==='approval'&&canAllow?`<button class="btn btn-red btn-sm" data-ladw-ap="once" data-i="${i}">Izinkan sekali</button><button class="btn btn-line btn-sm" data-ladw-ap="deny" data-i="${i}">Tolak</button>`:x.kind==='request'?`<button class="btn btn-line btn-sm" data-lad-tab="akses">Lihat</button>`:x.conversationId?`<button class="btn btn-line btn-sm" data-ladw-read="${i}">Lihat jawaban</button>`:''}</div></div>`}).join('')}</div>`;
}
/* Ask from the Overview: the answer comes back here, no page change. */
const LAQ={id:null,cid:null,q:'',busy:false,answer:null,error:null,approval:null,t:0};
function laqCard(a){
  const mine=LAQ.id===LAD.id,canAllow=TRIAL.role==='admin'||TRIAL.role==='trial';
  const body=mine&&LAQ.busy?`<div class="laq-q">${esc(LAQ.q)}</div>${LAQ.approval?`<div class="laq-wait"><b>${ic('shield',14)} ${esc(a.name)} minta izin menjalankan perintah</b><code>${esc(LAQ.approval.command)}</code>${canAllow?`<div class="row" style="gap:8px;margin-top:8px"><button class="btn btn-red btn-sm" data-laq-ap="once">Izinkan sekali</button><button class="btn btn-line btn-sm" data-laq-ap="deny">Tolak</button></div>`:'<small class="hint">Hanya admin yang bisa mengizinkan. Tanpa jawaban, perintah ditolak.</small>'}</div>`:`<div class="laq-wait" role="status"><span class="laq-dots"><i></i><i></i><i></i></span>${esc(a.name)} sedang mengerjakan…</div>`}`
    :mine&&(LAQ.answer||LAQ.error)?`<div class="laq-q">${esc(LAQ.q)}</div><div class="laq-a ${LAQ.error?'err':''}">${LAQ.error?esc(LAQ.error):`<div class="md">${liveMd(LAQ.answer)}</div>`}</div><div class="row" style="gap:8px;margin:10px 0 12px;flex-wrap:wrap">${LAQ.cid?`<button class="btn btn-line btn-sm" data-laq-chat>${ic('chat',13)}Lanjutkan di chat</button>`:''}${LAQ.answer?`<button class="btn btn-ghost btn-sm" data-laq-copy>${ic('copy',13)}Salin</button>`:''}</div>`
    :`<p class="hint">Tulis di sini. Jawabannya muncul di halaman ini.</p>`;
  return `<div class="card lad-ask" id="laqBox"><b>${ic('spark',16)} Tanya atau minta ${esc(a.name)}</b>${body}
    ${mine&&LAQ.busy?'':`<form class="lad-askbox" id="ladAsk"><input class="inp" id="ladAskInp" maxlength="2000" placeholder="${mine&&LAQ.cid?'Lanjutkan pertanyaanmu':'Rangkum pekerjaan minggu ini.'}" ${a.enabled?'':'disabled'} aria-label="Pesan untuk ${esc(a.name)}"><button class="btn btn-red" type="submit" aria-label="Kirim" ${a.enabled?'':'disabled'}>${ic('send',16)}</button></form>`}</div>`;
}
function laqPaint(){const b=$('#laqBox');if(b&&LAD.data&&LAD.tab==='overview'&&page==='multi'){b.outerHTML=laqCard(LAD.data.agent);laqBind()}}
function laqBind(){
  const ask=$('#ladAsk');if(ask)ask.onsubmit=e=>{e.preventDefault();const v=$('#ladAskInp').value.trim();if(v)laqSend(v)};
  document.querySelectorAll('[data-laq-chat]').forEach(b=>b.onclick=()=>lntGo({conversationId:LAQ.cid,agent:LAQ.id}));
  document.querySelectorAll('[data-laq-copy]').forEach(b=>b.onclick=()=>copyText(LAQ.answer));
  document.querySelectorAll('[data-laq-ap]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await liveApi('POST','/api/conversations/'+LAQ.cid+'/approval',{choice:b.dataset.laqAp});LAQ.approval=null}catch(e){toast(e.message)}laqPaint()});
}
async function laqSend(text){
  const id=LAD.id;clearTimeout(LAQ.t);
  Object.assign(LAQ,{cid:LAQ.id===id?LAQ.cid:null,id,q:text,busy:true,answer:null,error:null,approval:null});laqPaint();
  const watch=()=>{LAQ.t=setTimeout(async()=>{if(!LAQ.busy||LAQ.id!==id)return;
    try{const d=await liveApi('GET','/api/conversations/'+LAQ.cid+'/messages');const ap=d.progress&&d.progress.approval||null;if(!!ap!==!!LAQ.approval){LAQ.approval=ap;laqPaint()}}catch(e){}
    watch()},2500)};
  try{
    if(!LAQ.cid)LAQ.cid=(await liveApi('POST','/api/conversations',{agentId:TRIAL.agentId,personaId:id==='main'?null:id})).conversation.id;
    watch();
    const r=await liveApi('POST','/api/conversations/'+LAQ.cid+'/messages',{text});
    if(LAQ.id!==id)return;
    if(r.reply&&r.reply.role==='assistant')LAQ.answer=r.reply.content;else LAQ.error=(r.reply&&r.reply.content)||'Agent tidak menjawab.';
    // Seen here: it should not wait as "belum dibuka".
    liveApi('POST','/api/conversations/'+LAQ.cid+'/read').catch(()=>{});
  }catch(e){if(LAQ.id!==id)return;LAQ.error=e.message}
  clearTimeout(LAQ.t);LAQ.busy=false;LAQ.approval=null;laqPaint();
  if(typeof lwtLoad==='function')lwtLoad();
}
/* ── Jadwal: this agent's routines, managed here ── */
const LAS={id:null,rows:null,mode:null,key:null,full:false,error:null,seq:0,t:0};
async function lasLoad(){
  if(!LAD.data)return;
  const seq=++LAS.seq,id=LAD.id;clearTimeout(LAS.t);
  let rows=[],mode='none',key=null,full=false,error=null;
  try{
    if(TRIAL.role==='trial'){const d=await liveApi('GET','/api/schedules');mode='trial';full=(d.schedules||[]).length>=(d.max||3);
      rows=(d.schedules||[]).filter(r=>(r.personaId||'main')===id).map(r=>({id:r.id,title:r.title,instruction:r.instruction,schedule:r.schedule,enabled:r.enabled,running:r.running,next:r.enabled?lsctWhen(r.next):'—',state:r.running?'running':r.last?r.last.status:'',error:r.last&&r.last.error,res:r.conversationId||null}))}
    else if(id==='main'){const d=await liveApi('GET','/api/agent-config');const a=(d.agents||[]).find(x=>x.id===(LAD.data&&LAD.data.agent.folder))||(d.agents||[])[0];
      if(a){mode='team';key=a.id;rows=(a.routines||[]).map(r=>({id:r.id,title:r.title,instruction:r.instruction,schedule:r.schedule,enabled:r.enabled,running:r.running,next:lschNext(r),state:lschState(r),error:r.lastReport&&r.lastReport.error,res:r.lastReport?r.lastReport.id:null}))}}
  }catch(e){error=e.message}
  if(seq!==LAS.seq||LAD.id!==id)return;
  Object.assign(LAS,{id,rows,mode,key,full,error});
  if(LAD.tab==='jadwal'&&page==='multi'){if(!document.querySelector('#modal.show'))ladPaint();
    if(rows.some(r=>r.running))LAS.t=setTimeout(()=>{if(LAD.tab==='jadwal'&&page==='multi'&&LAD.id===id)lasLoad()},3000)}
}
function ladJadwal(d){
  const a=d.agent,w=LAS.id===LAD.id?LAS:null,canAdd=w&&(w.mode==='trial'?!w.full:w.mode==='team'&&TRIAL.role==='admin');
  const head=ladHead('Jadwal','Tugas rutin yang dijalankan '+esc(a.name)+' sendiri. Jam mengikuti WIB.',w&&w.mode!=='none'?`<button class="btn btn-red" id="lasAdd" ${canAdd&&a.enabled?'':'disabled'}>${ic('plus',15)}Jadwal baru</button>`:'');
  if(!w)return head+'<div class="card empty">Memuat jadwal…</div>';
  if(w.error)return head+`<div class="card"><div class="hint">Jadwal tidak bisa dimuat: ${esc(w.error)}</div></div>`;
  if(w.mode==='none')return head+`<div class="card"><div class="hint" style="line-height:1.6">Di akun tim, jadwal rutin baru tersedia untuk agent utama. Untuk ${esc(a.name)}, beri tugas sekali jalan pada waktu tertentu, atau jadwalkan lewat atasannya dengan delegasi rutin.</div><div class="row" style="gap:8px;margin-top:12px"><button class="btn btn-line btn-sm" data-lad-tab="pekerjaan">${ic('check',14)}Berikan tugas</button></div></div>`;
  const chip=r=>r.state==='running'?'<span class="chip amber">Berjalan…</span>':r.state==='done'?'<span class="chip green">Selesai</span>':r.state==='error'?`<span class="chip red" title="${esc(r.error||'')}">Gagal</span>`:'<span class="chip">Belum pernah</span>';
  const edit=w.mode==='trial'||TRIAL.role==='admin';
  return head+`<div class="card">${w.rows.length?w.rows.map(r=>`<div class="las-row"><div class="t"><b>${esc(r.title)}</b><small>${esc(r.schedule)} · berikutnya ${esc(r.next)}${r.state==='error'&&r.error?' · '+esc(r.error):''}</small></div>${chip(r)}
      <div class="las-act">${r.res?`<button class="btn btn-line btn-sm" data-las-res="${r.id}">${ic('doc',13)}Hasil</button>`:''}${edit?`<button class="btn btn-line btn-sm" data-las-run="${r.id}" ${r.running?'disabled':''}>${ic('play',13)}Jalankan</button>${sw(r.enabled,`data-las-on="${r.id}" aria-label="Jadwal aktif"`)}<button class="btn btn-ghost btn-sm" data-las-del="${r.id}" aria-label="Hapus jadwal">${ic('trash',14)}</button>`:''}</div></div>`).join('')
    :`<div class="hint">Belum ada jadwal untuk ${esc(a.name)}.${canAdd?' Klik Jadwal baru untuk membuat yang pertama.':w.mode==='team'?' Admin bisa membuatnya.':''}</div>`}</div>
  ${w.mode==='trial'&&w.full?'<p class="hint" style="margin-top:14px">Kuota jadwal akun trial sudah penuh. Hapus satu jadwal untuk membuat yang baru.</p>':''}`;
}
function lasBind(){
  const all=s=>document.querySelectorAll(s),w=LAS,base=w.mode==='trial'?'/api/schedules/':'/api/routines/';
  const act=async(fn,ok)=>{try{await fn();if(ok)toast(ok)}catch(e){toast(e.message)}lasLoad();ladLoad()};
  const add=$('#lasAdd');if(add)add.onclick=()=>{
    modal(`<h3>Jadwal baru</h3><p class="sub">${esc(LAD.data.agent.name)} menjalankan tugas ini pada jadwalnya.</p>
    <div class="field"><label for="lasN">Nama</label><input class="inp" id="lasN" maxlength="100" placeholder="Ringkasan pagi"></div>
    <div class="field"><label for="lasI">Tugas untuk agent</label><textarea class="inp" id="lasI" rows="5" maxlength="4000" placeholder="Buat 3 prioritas kerja hari ini dari catatan di Data Room."></textarea></div>
    <div class="grid g2"><div class="field"><label for="lasF">Frekuensi</label><select class="inp" id="lasF">${LSCH_FREQ.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div><div class="field"><label for="lasT">Jam (WIB)</label><input class="inp" type="time" id="lasT" value="08:00"></div></div>
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lasSave">${ic('check',15)}Simpan jadwal</button></div>`);
    $('#lasSave').onclick=async()=>{const title=$('#lasN').value.trim(),instruction=$('#lasI').value.trim();
      if(!title){$('#lasN').focus();return}if(!instruction){$('#lasI').focus();return}
      const b=$('#lasSave');b.disabled=true;const body={title,instruction,time:$('#lasT').value,days:$('#lasF').value,enabled:true};
      try{if(w.mode==='trial')await liveApi('POST','/api/schedules',{...body,personaId:LAD.id==='main'?null:LAD.id});else await liveApi('POST','/api/agent-config/'+encodeURIComponent(w.key)+'/routines',body)}
      catch(e){toast(e.message);b.disabled=false;return}
      closeModal();toast('Jadwal dibuat');lasLoad();ladLoad()}};
  all('[data-las-on]').forEach(el=>el.onchange=()=>act(()=>liveApi('PATCH',base+el.dataset.lasOn,{enabled:el.checked}),el.checked?'Jadwal dinyalakan':'Jadwal dimatikan'));
  all('[data-las-run]').forEach(b=>b.onclick=()=>{b.disabled=true;act(()=>liveApi('POST',base+b.dataset.lasRun+'/run'),'Dijalankan. Hasilnya muncul di tombol Hasil.')});
  all('[data-las-del]').forEach(b=>b.onclick=()=>{const r=w.rows.find(x=>String(x.id)===b.dataset.lasDel);
    modal(`<h3>Hapus jadwal?</h3><p class="sub">"${esc(r?r.title:'')}" tidak akan dijalankan lagi.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lasDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#lasDelGo').onclick=()=>{closeModal();act(()=>liveApi('DELETE',base+b.dataset.lasDel),'Jadwal dihapus')}});
  all('[data-las-res]').forEach(b=>b.onclick=async()=>{const r=w.rows.find(x=>String(x.id)===b.dataset.lasRes);if(!r)return;let text,md=false;
    try{
      if(w.mode==='trial'){const d=await liveApi('GET','/api/conversations/'+encodeURIComponent(r.res)+'/messages');const last=[...(d.messages||[])].reverse().find(m=>m.role==='assistant'||m.role==='error');
        text=d.pending?'Agent masih mengerjakan tugas ini. Coba buka lagi sebentar lagi.':last?last.content:'(belum ada hasil)';md=!d.pending&&!!last&&last.role==='assistant'}
      else{const p=(await liveApi('GET','/api/reports/'+r.res)).report;text=p.status==='running'?'Agent masih mengerjakan tugas ini. Coba buka lagi sebentar lagi.':p.status==='error'?'Gagal: '+(p.error||'tanpa keterangan'):(p.body||'(kosong)');md=p.status==='done'}
    }catch(e){toast(e.message);return}
    modal(`<h3>${esc(r.title)}</h3><p class="sub">Hasil terakhir</p><div style="max-height:56vh;overflow:auto;font-size:13.5px;line-height:1.6;border:1px solid var(--line-2);border-radius:14px;padding:14px">${md?`<div class="md">${liveMd(text)}</div>`:esc(text)}</div><div class="modal-foot"><button class="btn btn-line" id="lasCopy">${ic('copy',15)}Salin</button><button class="btn btn-red" data-close>Tutup</button></div>`);
    $('#lasCopy').onclick=()=>copyText(text)});
}
/* ── Pengetahuan: the agent's Data Room folder, managed here ── */
const LAK={id:null,files:null,error:null,busy:0,seq:0};
async function lakLoad(){
  if(!LAD.data)return;
  const seq=++LAK.seq,id=LAD.id,folder=LAD.data.agent.folder;
  let files=[],error=null;
  if(folder){try{files=(await liveApi('GET','/api/agents/'+encodeURIComponent(folder)+'/files')).files||[]}catch(e){error=e.message}}
  if(seq!==LAK.seq||LAD.id!==id)return;
  Object.assign(LAK,{id,files,error});
  if(LAD.tab==='pengetahuan'&&page==='multi'&&!document.querySelector('#modal.show'))ladPaint();
}
function ladPengetahuan(d){
  const a=d.agent,w=LAK.id===LAD.id?LAK:null;
  const kb=n=>n>1e6?(n/1e6).toFixed(1)+' MB':Math.max(1,Math.round(n/1e3))+' KB';
  const head=ladHead('Pengetahuan','File yang bisa dibaca '+esc(a.name)+', tersimpan di folder Data Room miliknya.',a.folder?`<button class="btn btn-red" id="lakAdd" ${w&&w.busy?'disabled':''}>${ic('upload',15)}${w&&w.busy?'Mengunggah…':'Unggah file'}</button><input type="file" id="lakFile" multiple hidden>`:'');
  if(!a.folder)return head+'<div class="card"><div class="hint">Agent ini belum punya folder Data Room.</div></div>';
  if(!w||!w.files)return head+'<div class="card empty">Memuat file…</div>';
  if(w.error)return head+`<div class="card"><div class="hint">File tidak bisa dimuat: ${esc(w.error)}</div></div>`;
  const url=f=>'/api/agents/'+encodeURIComponent(a.folder)+'/files/'+encodeURIComponent(f.name);
  const list=[...w.files].sort((x,y)=>y.modified-x.modified);
  return head+`<div class="card lak-drop" id="lakDrop"><div class="card-h"><h3>${list.length} file</h3><p>Seret file ke sini untuk mengunggah</p></div>
  ${list.length?list.map((f,i)=>`<div class="las-row"><span class="lad-ico">${ic(f.source==='agent'?'bot':'doc',15)}</span><div class="t"><b style="overflow-wrap:anywhere">${esc(f.originalName)}</b><small>${f.source==='agent'?'Dibuat agent':'Diunggah'} · ${kb(f.size)} · ${ladWhen(f.modified)}</small></div>
    <div class="las-act"><a class="btn btn-line btn-sm" href="${url(f)}" target="_blank" rel="noopener">${ic('eye',13)}Buka</a><a class="btn btn-line btn-sm" href="${url(f)}?download=1">${ic('download',13)}Unduh</a><button class="btn btn-ghost btn-sm" data-lak-del="${i}" aria-label="Hapus ${esc(f.originalName)}">${ic('trash',14)}</button></div></div>`).join('')
    :`<div class="hint">Belum ada file. Unggah dokumen supaya ${esc(a.name)} bisa membacanya saat bekerja.</div>`}</div>`;
}
async function lakUpload(files){
  const id=LAD.id,folder=LAD.data.agent.folder;let ok=0;if(!folder||!files.length)return;
  LAK.busy=files.length;ladPaint();
  for(const f of files){
    try{const r=await fetch('/upload',{method:'POST',credentials:'same-origin',headers:{'X-Upload-Name':encodeURIComponent(f.name),'X-Upload-Agent':folder,'Content-Type':f.type||'application/octet-stream'},body:f});
      const d=await r.json().catch(()=>({}));
      if(r.status===401){location.href='/login';return}
      if(!r.ok||!d.path)throw new Error(d.error||(r.status===413?'File terlalu besar':'Upload gagal'));ok++}
    catch(e){toast(f.name+': '+e.message)}
    LAK.busy--;
  }
  LAK.busy=0;if(ok)toast(ok+' file diunggah');
  if(LAD.id===id){await lakLoad();ladLoad()}
}
function lakBind(){
  const add=$('#lakAdd'),inp=$('#lakFile');
  if(add&&inp){add.onclick=()=>inp.click();inp.onchange=()=>{const fs=[...inp.files];inp.value='';lakUpload(fs)}}
  const drop=$('#lakDrop');
  if(drop){drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};drop.ondragleave=()=>drop.classList.remove('over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');lakUpload([...e.dataTransfer.files])}}
  const list=[...(LAK.files||[])].sort((x,y)=>y.modified-x.modified),folder=LAD.data.agent.folder;
  document.querySelectorAll('[data-lak-del]').forEach(b=>b.onclick=()=>{const f=list[Number(b.dataset.lakDel)];if(!f)return;
    modal(`<h3>Hapus file?</h3><p class="sub">"${esc(f.originalName)}" dihapus dari Data Room dan tidak bisa dibaca agent lagi.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lakDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#lakDelGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/agents/'+encodeURIComponent(folder)+'/files/'+encodeURIComponent(f.name));toast('File dihapus')}catch(e){toast(e.message)}await lakLoad();ladLoad()}});
}
function ladAkses(d){
  const a=d.agent,pend=d.requests.filter(r=>r.status==='pending');
  return ladHead('Akses & Tools','Kemampuan yang menyala untuk '+esc(a.name)+'.',`<button class="btn btn-red" data-lad-skills>${ic('spark',15)}Atur Skill & Koneksi</button>`)+
  (pend.length?`<div class="card lad-gap lad-warn"><div class="card-h"><h3>Permintaan dari agent</h3></div>${pend.map(r=>`<div class="list-row lmr-row"><div class="t"><b>${esc(r.title)}</b>${r.asked?`<small class="lmr-q">“${esc(r.asked)}”</small>`:''}${r.reason?`<small>${esc(r.reason)}</small>`:''}</div>${r.canApprove?`<div class="lmr-act"><button class="btn btn-red btn-sm" data-lad-ok="${r.id}">Setujui</button><button class="btn btn-line btn-sm" data-lad-no="${r.id}">Tolak</button></div>`:'<span class="chip amber">Menunggu admin</span>'}</div>`).join('')}</div>`:'')+
  `<div class="card"><div class="card-h"><h3>Kemampuan</h3><p>${d.options.filter(o=>o.on).length} dari ${d.options.length} menyala</p></div>
  ${d.options.length?d.options.map(o=>`<div class="list-row"><span class="lad-ico">${ic(o.id==='web'?'globe':o.id.startsWith('pc:')?'monitor':o.id.startsWith('skill:')?'spark':'link',15)}</span><div class="t"><b>${esc(o.name)}</b><small>${esc(o.desc||'')}</small></div><span class="chip ${o.on?'green':''}">${o.on?'Nyala':'Mati'}</span></div>`).join(''):'<div class="hint">Daftar kemampuan tidak tersedia di server ini.</div>'}</div>`+lauCard();
}
function ladKinerja(d){
  const p=d.performance,t=p.totals,a=d.agent;
  const trend=t.prevAnswers?Math.round((t.answers-t.prevAnswers)/t.prevAnswers*100):null;
  const tile=(i,tone,l,v,sub)=>`<div class="card lad-tile"><span class="lad-ico ${tone} lg">${ic(i,19)}</span><div><small>${l}</small><b>${v}</b><span class="hint">${sub}</span></div></div>`;
  const max=Math.max(1,...p.series.map(s=>Math.max(s.answers,s.runsOk+s.runsFail)));
  const dense=p.series.length>10;
  return ladHead('Kinerja '+esc(a.name),'Dihitung dari percakapan, jadwal, dan file yang tercatat.',`<div class="tabs">${[7,30].map(n=>`<button class="${LAD.days===n?'on':''}" data-lad-days="${n}">${n} hari</button>`).join('')}</div>`)+
  `<div class="lad-tiles lad-gap">
    ${tile('chat','green','Pesan dijawab',t.answers,trend===null?'Belum ada pembanding':(trend>=0?'▲ +':'▼ ')+trend+'% vs '+d.days+' hari sebelumnya')}
    ${tile('check','red','Tingkat berhasil',p.successRate===null?'–':String(p.successRate).replace('.',',')+'%',t.failed+' giliran gagal')}
    ${tile('spark','green','Jawaban disukai',p.likedRate===null||p.likedRate===undefined?'–':String(p.likedRate).replace('.',',')+'%',(t.liked||0)+(t.disliked||0)?(t.liked||0)+' suka · '+(t.disliked||0)+' kurang tepat':'Belum ada yang dinilai')}
    ${tile('clock','blue','Jadwal dijalankan',t.runsOk+' / '+t.runs,t.runsFail?t.runsFail+' gagal':'Tanpa kegagalan')}
    ${tile('doc','blue','Output dihasilkan',t.outputs,'File buatan agent')}
    ${tile('shield','amber','Butuh tindakan',t.pending,'Menunggu persetujuan')}</div>
  <div class="card lad-gap"><div class="card-h"><h3>Aktivitas per hari</h3><div class="r lad-legend"><span><i style="background:var(--red)"></i>Pesan dijawab</span><span><i style="background:var(--red-soft);border:1px solid var(--red)"></i>Jadwal dijalankan</span></div></div>
    <div class="lad-chart ${dense?'dense':''}">${p.series.map((s,i)=>`<div class="lad-col" title="${s.date}: ${s.answers} pesan, ${s.runsOk+s.runsFail} jadwal"><div class="lad-bars"><i class="a" style="height:${Math.round(s.answers/max*100)}%">${!dense&&s.answers?`<em>${s.answers}</em>`:''}</i><i class="r" style="height:${Math.round((s.runsOk+s.runsFail)/max*100)}%">${!dense&&s.runsOk+s.runsFail?`<em>${s.runsOk+s.runsFail}</em>`:''}</i></div><span>${dense?(i%5===0||i===p.series.length-1?Number(s.date.slice(8)):''):s.day}</span></div>`).join('')}</div></div>
  ${(p.feedback||[]).length?`<div class="card lad-gap"><div class="card-h"><h3>Catatan jawaban kurang tepat</h3><p>${p.feedback.length} catatan darimu</p></div>${p.feedback.map(f=>`<div class="law-rule">${ic('chat',13)}<span>${esc(f.note)}</span></div>`).join('')}</div>`:''}
  <div class="grid g2 lad-gap"><div class="card"><div class="card-h"><h3>Hasil pekerjaan terbaru</h3><div class="r"><button class="btn btn-ghost btn-sm" data-lad-tab="pengetahuan">Lihat semua</button></div></div>
      ${d.outputs.length?d.outputs.map(f=>`<div class="list-row"><span class="lad-ico red">${ic('doc',15)}</span><div class="t"><b>${esc(f.originalName)}</b><small>${ladWhen(f.at)}</small></div></div>`).join(''):'<div class="hint">Agent belum membuat file.</div>'}</div>
    <div class="card"><div class="card-h"><h3>Log aktivitas</h3></div>${d.activity.length?`<div class="lad-log">${d.activity.map(ladActRow).join('')}</div>`:'<div class="hint">Belum ada aktivitas tercatat.</div>'}</div></div>
  <p class="hint" style="margin-top:14px">Reddie belum mengukur waktu yang dihemat atau ketepatan waktu, jadi angka itu tidak ditampilkan.</p>`;
}
/* ── Pekerjaan (EPIC-063): one-off tasks for this agent ── */
const LAJ={data:null,id:null,seq:0,open:null,t:null};
const LAJ_ST={pending:['amber','Menunggu'],running:['blue','Berjalan'],done:['green','Selesai'],error:['red','Gagal'],cancelled:['','Dibatalkan']};
async function lajLoad(){
  const seq=++LAJ.seq,id=LAD.id;clearTimeout(LAJ.t);
  try{const d=await liveApi('GET','/api/agent-jobs?agent='+encodeURIComponent(id));if(seq!==LAJ.seq||LAD.id!==id)return;LAJ.data=d;LAJ.id=id}
  catch(e){if(seq!==LAJ.seq)return;LAJ.data={error:e.message,jobs:[]};LAJ.id=id}
  if(LAD.tab==='pekerjaan'&&page==='multi'){
    if(!document.querySelector('#modal.show'))ladPaint();
    // A running or waiting task changes by itself: look again while this tab is open.
    if((LAJ.data.jobs||[]).some(j=>j.status==='running'||(j.status==='pending'&&(!j.dueAt||j.dueAt-Date.now()<12e4))))LAJ.t=setTimeout(()=>{if(LAD.tab==='pekerjaan'&&page==='multi'&&LAD.id===id)lajLoad()},5000);
  }
}
function ladPekerjaan(d){
  const a=d.agent,w=LAJ.id===LAD.id?LAJ.data:null;
  const head=ladHead('Pekerjaan','Tugas sekali jalan yang kamu berikan ke '+esc(a.name)+'.',`<button class="btn btn-red" id="lajAdd" ${a.enabled?'':'disabled'}>${ic('plus',15)}Berikan tugas</button>`);
  if(!w)return head+'<div class="card empty">Memuat tugas…</div>';
  if(w.error)return head+`<div class="card"><div class="hint">Daftar tugas tidak bisa dimuat: ${esc(w.error)}</div></div>`;
  const row=j=>{const st=j.status==='pending'&&j.dueAt&&j.dueAt>Date.now()?['blue','Terjadwal']:LAJ_ST[j.status],open=LAJ.open===j.id,when=j.status==='pending'&&j.dueAt?'Dijadwalkan '+ladWhen(j.dueAt):j.finishedAt?ladWhen(j.finishedAt):'Dibuat '+ladWhen(j.createdAt);
    return `<div class="laj-item"><button class="list-row laj-row" data-laj-open="${j.id}" aria-expanded="${open}"><span class="lad-check ${j.status==='done'?'done':j.status==='error'?'error':''}">${j.status==='done'?ic('check',13):j.status==='error'?ic('x',13):''}</span><div class="t"><b>${esc(j.title)}</b><small>${when}</small></div><span class="chip ${st[0]}">${st[1]}</span></button>
      ${open?`<div class="laj-body"><b class="law-sub" style="margin-top:0">Instruksi</b><div class="lad-pre">${esc(j.instruction)}</div>${j.result?`<b class="law-sub">Hasil</b><div class="lad-pre">${esc(j.result)}${j.result.length>=2000?'…':''}</div>`:''}${j.error?`<b class="law-sub">Kenapa gagal</b><div class="lad-pre">${esc(j.error)}</div>`:''}
        <div class="row" style="gap:8px;margin-top:12px">${j.conversationId?`<button class="btn btn-line btn-sm" data-laj-conv="${esc(j.conversationId)}">${ic('chat',14)}Buka percakapan</button>`:''}${j.status==='pending'?`<button class="btn btn-line btn-sm" data-laj-cancel="${j.id}">${ic('x',14)}Batalkan</button>`:''}</div></div>`:''}</div>`};
  return head+`<div class="card">${w.jobs.length?w.jobs.map(row).join(''):`<div class="hint">Belum ada tugas. Klik Berikan tugas, tulis apa yang harus dikerjakan, lalu pilih sekarang atau waktu tertentu.</div>`}</div>
  <p class="hint" style="margin-top:14px">Saat tugas berjalan kamu tidak sedang di chat. Aksi yang butuh persetujuanmu (misalnya mengirim email) hanya diusulkan; buka percakapannya untuk menyetujui. Maksimal ${w.max} tugas yang belum selesai.</p>`;
}
function lajEditor(){
  const pad=n=>String(n).padStart(2,'0'),n=new Date(Date.now()+36e5),min=new Date();
  const loc=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  modal(`<h3>Berikan tugas</h3><p class="sub">${esc(LAD.data.agent.name)} mengerjakannya sekali, lalu menulis hasilnya.</p>
    <div class="field"><label for="lajT">Judul</label><input class="inp" id="lajT" maxlength="100" placeholder="Rekap laporan penjualan"></div>
    <div class="field"><label for="lajI">Apa yang harus dikerjakan</label><textarea class="inp" id="lajI" rows="5" maxlength="2000" placeholder="Rangkum penjualan minggu ini dari file di Data Room, lalu tulis tiga hal yang perlu saya putuskan."></textarea></div>
    <div class="field"><label>Kapan</label><div class="row" style="gap:14px;flex-wrap:wrap"><label class="row" style="gap:6px"><input type="radio" name="lajW" value="now" checked>Sekarang</label><label class="row" style="gap:6px"><input type="radio" name="lajW" value="at">Pada waktu tertentu</label></div>
      <input class="inp" type="datetime-local" id="lajAt" value="${loc(n)}" min="${loc(min)}" style="margin-top:8px" hidden aria-label="Waktu tugas"></div>
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lajSave">${ic('check',15)}Berikan tugas</button></div>`);
  document.querySelectorAll('[name=lajW]').forEach(r=>r.onchange=()=>{$('#lajAt').hidden=document.querySelector('[name=lajW]:checked').value!=='at'});
  $('#lajSave').onclick=async()=>{const b=$('#lajSave');b.disabled=true;
    const at=document.querySelector('[name=lajW]:checked').value==='at'?new Date($('#lajAt').value).getTime():null;
    if(at!==null&&!Number.isFinite(at)){toast('Isi waktu tugas');b.disabled=false;return}
    try{const r=await liveApi('POST','/api/agent-jobs',{agent:LAD.id,title:$('#lajT').value,instruction:$('#lajI').value,dueAt:at});LAJ.open=r.job.id;closeModal();toast(at?'Tugas dijadwalkan':'Tugas diberikan. Agent mulai mengerjakan.');lajLoad()}
    catch(e){toast(e.message);b.disabled=false}};
}
function lajBind(){
  const all=s=>document.querySelectorAll(s);
  const add=$('#lajAdd');if(add)add.onclick=lajEditor;
  all('[data-laj-open]').forEach(b=>b.onclick=()=>{const id=Number(b.dataset.lajOpen);LAJ.open=LAJ.open===id?null:id;ladPaint()});
  all('[data-laj-cancel]').forEach(b=>b.onclick=async()=>{try{await liveApi('POST','/api/agent-jobs/'+b.dataset.lajCancel+'/cancel');toast('Tugas dibatalkan')}catch(e){toast(e.message)}lajLoad()});
  all('[data-laj-conv]').forEach(b=>b.onclick=()=>{clearTimeout(LIVE.t);LIVE.inbox=false;LIVE.persona=LAD.id==='main'?null:LMA.agents.find(a=>a.id===LAD.id)||null;LIVE.cid=b.dataset.lajConv;LIVE.msgs=[];LIVE.busy=false;LIVE.loaded=false;curConv='console';go('chat')});
}

/* ── Kewenangan (EPIC-063): what this agent may do; outward actions ask first ── */
const LAU={data:null,id:null,seq:0};
async function lauLoad(){
  const seq=++LAU.seq,id=LAD.id;
  try{const d=await liveApi('GET','/api/console-agents/authority/'+encodeURIComponent(id));if(seq!==LAU.seq||LAD.id!==id)return;LAU.data=d;LAU.id=id}
  catch(e){if(seq!==LAU.seq)return;LAU.data=null}
  if(LAD.tab==='akses')ladPaint();
}
function lauCard(){
  const w=LAU.id===LAD.id?LAU.data:null;if(!w)return '';
  const M={allow:['green','Diizinkan'],ask:['amber','Perlu persetujuan'],deny:['red','Tidak diizinkan']};
  return `<div class="card lad-gap"><div class="card-h"><div><h3>Kewenangan & izin aksi</h3><p>Apa saja yang boleh dilakukan agent ini</p></div></div>
    ${w.actions.map(a=>`<div class="list-row"><div class="t"><b>${esc(a.name)}</b><small>${esc(a.off?'Koneksinya mati untuk agent ini':a.desc)}</small></div>${a.editable&&w.canEdit?`<select class="inp lau-sel ${M[a.mode][0]}" data-lau="${esc(a.id)}" aria-label="Kewenangan: ${esc(a.name)}"><option value="ask" ${a.mode==='ask'?'selected':''}>Perlu persetujuan</option><option value="deny" ${a.mode==='deny'?'selected':''}>Tidak diizinkan</option></select>`:`<span class="chip ${M[a.mode][0]}">${M[a.mode][1]}</span>`}</div>`).join('')}
    <p class="hint" style="margin-top:12px">"Perlu persetujuan": agent menunjukkan ringkasan aksinya dan baru menjalankannya setelah kamu setuju di chat. Tidak ada pilihan "tanpa persetujuan" untuk mengirim email atau menulis ke aplikasi lain, supaya isi email atau halaman web tidak bisa menyuruh agent mengirim sesuatu.</p></div>`;
}
function lauBind(){
  document.querySelectorAll('[data-lau]').forEach(el=>el.onchange=async()=>{
    try{LAU.data=await liveApi('PUT','/api/console-agents/authority/'+encodeURIComponent(LAD.id),{action:el.dataset.lau,mode:el.value});toast(el.value==='deny'?'Aksi ini sekarang tidak diizinkan':'Aksi ini perlu persetujuanmu')}catch(e){toast(e.message)}
    ladPaint()});
}

/* ── Cara Kerja (EPIC-062): SOPs that become skills, working rules, the SOUL ── */
const LAW={data:null,id:null,sub:'sop',sel:null,seq:0};
async function lawLoad(){
  const seq=++LAW.seq,id=LAD.id;
  try{const d=await liveApi('GET','/api/console-agents/work/'+encodeURIComponent(id));if(seq!==LAW.seq||LAD.id!==id)return;LAW.data=d;LAW.id=id}
  catch(e){if(seq!==LAW.seq)return;LAW.data={error:e.message};LAW.id=id}
  if(LAD.tab==='cara')ladPaint();
}
function lawSop(w){
  const sel=w.sops.find(s=>s.name===LAW.sel)||w.sops[0]||null;
  const row=s=>`<button class="list-row law-row ${sel&&sel.name===s.name?'on':''}" data-law-sel="${s.name}"><span class="lad-ico red">${ic('doc',15)}</span><div class="t"><b>${esc(s.title)}</b><small>${s.steps.length} langkah${s.drift?' · diubah agent':''}</small></div><span class="chip ${s.enabled?'green':''}">${s.enabled?'Aktif':'Draft'}</span></button>`;
  return `<div class="grid g2 lad-gap law-grid"><div class="grid" style="align-content:start"><div class="card"><div class="card-h"><h3>Daftar SOP</h3><p>${w.sops.length} prosedur</p></div>
      ${w.sops.length?w.sops.map(row).join(''):`<div class="hint">Belum ada SOP. ${w.canEdit?'Klik Tambah SOP untuk menulis prosedur pertama.':'Admin bisa menambahkannya.'}</div>`}</div>
    <div class="card"><div class="card-h"><h3>Dipelajari agent sendiri</h3><p>${w.learned.length} skill</p></div>
      ${w.learned.length?w.learned.map(k=>`<div class="list-row"><span class="lad-ico">${ic('bot',15)}</span><div class="t"><b>${esc(k.name)}</b><small>${esc(k.description||'Tanpa deskripsi')}</small></div><span class="chip ${k.enabled?'green':''}">${k.enabled?'Aktif':'Mati'}</span></div>`).join('')+'<p class="hint" style="margin-top:10px">Matikan atau hapus lewat Akses & Tools → Atur Skill & Koneksi.</p>':'<div class="hint">Agent belum menyimpan cara kerja sendiri.</div>'}</div></div>
   <div class="card">${sel?`<div class="card-h"><div style="min-width:0"><h3 style="overflow-wrap:anywhere">${esc(sel.title)}</h3><p>${esc(sel.purpose||'Tanpa tujuan tertulis')}</p></div>${w.canEdit?`<div class="r">${sw(sel.enabled,`data-law-on="${sel.name}" aria-label="SOP aktif"`)}</div>`:''}</div>
      ${sel.drift?`<div class="lad-att" style="color:var(--amber)">Agent mengubah isi skill ini. Simpan ulang SOP untuk memulihkan versi kamu.</div>`:''}
      <ol class="law-steps">${sel.steps.map((st,i)=>`<li><i>${i+1}</i><div><b>${esc(st.title)}</b>${st.detail?`<small>${esc(st.detail)}</small>`:''}</div></li>`).join('')}</ol>
      ${sel.notes.length?`<b class="law-sub">Ketentuan</b>${sel.notes.map(n=>`<div class="law-rule">${ic('check',13)}<span>${esc(n)}</span></div>`).join('')}`:''}
      <p class="hint" style="margin-top:14px">${sel.updatedAt?'Terakhir diubah '+ladWhen(sel.updatedAt)+(sel.updatedBy?' oleh '+esc(sel.updatedBy):'')+'. ':''}Berlaku untuk percakapan baru.</p>
      ${w.canEdit?`<div class="row" style="gap:8px;margin-top:12px"><button class="btn btn-line btn-sm" data-law-edit="${sel.name}">${ic('gear',14)}Edit</button><button class="btn btn-line btn-sm" data-law-del="${sel.name}">${ic('trash',14)}Hapus</button></div>`:''}`:'<div class="hint">Pilih SOP untuk melihat langkahnya.</div>'}</div></div>`;
}
function lawRules(w){
  return `<div class="card lad-gap"><div class="card-h"><h3>Peraturan kerja</h3><p>${w.rules.length} peraturan</p></div>
    ${w.rulesEditable?`<div class="field"><label for="lawRules">Satu peraturan per baris, maksimal 15</label><textarea class="inp" id="lawRules" rows="8" placeholder="Minta persetujuan sebelum mengirim penawaran harga.\nGunakan template standar perusahaan.">${esc(w.rules.join('\n'))}</textarea></div>
      <button class="btn btn-red btn-sm" id="lawRulesSave">${ic('check',14)}Simpan peraturan</button><p class="hint" style="margin-top:10px">Peraturan ditulis ke instruksi agent dan berlaku untuk percakapan baru. Ini instruksi, bukan pengunci: untuk benar-benar mencegah sebuah aksi, matikan kemampuannya di Akses & Tools.</p>`
    :(w.rules.length?w.rules.map(r=>`<div class="law-rule">${ic('check',13)}<span>${esc(r)}</span></div>`).join(''):`<div class="hint">${LAD.id==='main'?'Peraturan agent utama tim diatur di server.':'Belum ada peraturan kerja.'}</div>`)}</div>`;
}
function lawSoul(w){
  return `<div class="card lad-gap"><div class="card-h"><div><h3>Operating Instruction</h3><p>${w.soul?'Terakhir diperbarui '+ladWhen(w.soul.updatedAt):'Tidak tersedia'}</p></div></div>
    ${w.soul?`<div class="lad-pre" style="max-height:520px">${esc(w.soul.text)}</div><p class="hint" style="margin-top:10px">Ini instruksi lengkap yang dibaca agent: profil, peraturan kerja, dan aturan tetap Reddie. Ubah lewat Profil & Peran atau Peraturan Kerja.</p>`:'<div class="hint">Instruksi agent tidak bisa dibaca di server ini.</div>'}</div>`;
}
function ladCara(d){
  const w=LAW.id===LAD.id?LAW.data:null,subs=[['sop','SOP'],['rules','Peraturan Kerja'],['soul','Operating Instruction']];
  const head=ladHead('Cara Kerja','SOP, peraturan kerja, dan instruksi '+esc(d.agent.name)+'.',w&&w.canEdit&&!w.error&&LAW.sub==='sop'?`<button class="btn btn-red" id="lawAdd">${ic('plus',15)}Tambah SOP</button>`:'');
  if(!w)return head+'<div class="card empty">Memuat cara kerja…</div>';
  if(w.error)return head+`<div class="card"><div class="hint">Cara Kerja tidak tersedia untuk agent ini: ${esc(w.error)}</div></div>`;
  return head+`<div class="tabs law-tabs">${subs.map(([id,t])=>`<button class="${LAW.sub===id?'on':''}" data-law-sub="${id}">${t}</button>`).join('')}</div>`+({sop:lawSop,rules:lawRules,soul:lawSoul}[LAW.sub])(w);
}
function lawEditor(sop){
  const s=sop||{title:'',purpose:'',steps:[{title:'',detail:''}],notes:[]};
  const step=(st,i)=>`<div class="law-step"><i>${i+1}</i><div><input class="inp" data-st-t maxlength="80" placeholder="Judul langkah" value="${esc(st.title)}" aria-label="Judul langkah ${i+1}"><input class="inp" data-st-d maxlength="400" placeholder="Keterangan (opsional)" value="${esc(st.detail||'')}" aria-label="Keterangan langkah ${i+1}"></div><button class="btn btn-ghost btn-sm" data-st-x aria-label="Hapus langkah ${i+1}">${ic('x',14)}</button></div>`;
  modal(`<h3>${sop?'Edit SOP':'SOP baru'}</h3><p class="sub">SOP disimpan sebagai skill agent, jadi agent mengikutinya saat tugas ini diminta.</p>
    <div class="field"><label for="lawT">Judul</label><input class="inp" id="lawT" maxlength="80" placeholder="Follow-up pekerjaan tim" value="${esc(s.title)}"></div>
    <div class="field"><label for="lawP">Tujuan</label><input class="inp" id="lawP" maxlength="240" placeholder="Memastikan tugas tim selesai tepat waktu" value="${esc(s.purpose||'')}"></div>
    <div class="field"><label>Langkah</label><div id="lawSteps">${s.steps.map(step).join('')}</div><button class="btn btn-line btn-sm" id="lawStepAdd" type="button">${ic('plus',14)}Tambah langkah</button></div>
    <div class="field"><label for="lawN">Ketentuan (satu per baris, opsional)</label><textarea class="inp" id="lawN" rows="3" placeholder="Laporkan ke CEO jika ada tugas berisiko terlambat.">${esc((s.notes||[]).join('\n'))}</textarea></div>
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lawSave">${ic('check',15)}Simpan</button></div>`);
  const read=()=>[...document.querySelectorAll('#lawSteps .law-step')].map(r=>({title:r.querySelector('[data-st-t]').value,detail:r.querySelector('[data-st-d]').value}));
  const redraw=list=>{$('#lawSteps').innerHTML=list.map(step).join('');bind()};
  const bind=()=>document.querySelectorAll('#lawSteps [data-st-x]').forEach((b,i)=>b.onclick=()=>{const l=read();if(l.length<2){toast('SOP butuh minimal satu langkah');return}l.splice(i,1);redraw(l)});
  bind();
  $('#lawStepAdd').onclick=()=>{const l=read();if(l.length>=15){toast('Maksimal 15 langkah');return}l.push({title:'',detail:''});redraw(l);const a=document.querySelectorAll('#lawSteps [data-st-t]');a[a.length-1].focus()};
  $('#lawSave').onclick=async()=>{const b=$('#lawSave');b.disabled=true;
    const body={title:$('#lawT').value,purpose:$('#lawP').value,steps:read().filter(x=>x.title.trim()||x.detail.trim()),notes:$('#lawN').value.split('\n').map(x=>x.trim()).filter(Boolean)};
    try{const base='/api/console-agents/work/'+encodeURIComponent(LAD.id)+'/sops';const r=sop?await liveApi('PUT',base+'/'+sop.name,body):await liveApi('POST',base,body);
      LAW.data=r;LAW.sel=r.sop.name;closeModal();toast('SOP disimpan. Berlaku untuk percakapan baru.');ladPaint()}
    catch(e){toast(e.message);b.disabled=false}};
}
function lawBind(){
  const all=s=>document.querySelectorAll(s),w=LAW.data;if(!w||w.error)return;
  all('[data-law-sub]').forEach(b=>b.onclick=()=>{LAW.sub=b.dataset.lawSub;ladPaint()});
  all('[data-law-sel]').forEach(b=>b.onclick=()=>{LAW.sel=b.dataset.lawSel;ladPaint()});
  const add=$('#lawAdd');if(add)add.onclick=()=>lawEditor(null);
  all('[data-law-edit]').forEach(b=>b.onclick=()=>lawEditor(w.sops.find(s=>s.name===b.dataset.lawEdit)));
  all('[data-law-del]').forEach(b=>b.onclick=()=>{const s=w.sops.find(x=>x.name===b.dataset.lawDel);if(!s)return;
    modal(`<h3>Hapus SOP "${esc(s.title)}"?</h3><p class="sub">Agent berhenti memakai prosedur ini. File-nya dipindah ke folder skills-removed di server, tidak hilang permanen.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lawDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#lawDelGo').onclick=async()=>{closeModal();try{LAW.data=await liveApi('DELETE','/api/console-agents/work/'+encodeURIComponent(LAD.id)+'/sops/'+s.name);LAW.sel=null;toast('SOP dihapus')}catch(e){toast(e.message)}ladPaint()}});
  all('[data-law-on]').forEach(el=>el.onchange=async()=>{
    try{await liveApi('PUT','/api/console-agents/capabilities/'+encodeURIComponent(LAD.id)+'/skills',{name:el.dataset.lawOn,enabled:el.checked});toast(el.checked?'SOP diaktifkan':'SOP dijadikan draft')}catch(e){toast(e.message)}
    lawLoad()});
  const rs=$('#lawRulesSave');if(rs)rs.onclick=async()=>{rs.disabled=true;
    try{await liveApi('PATCH','/api/console-agents/'+LAD.id,{rules:$('#lawRules').value.split('\n').map(x=>x.trim()).filter(Boolean)});toast('Peraturan kerja disimpan')}catch(e){toast(e.message)}
    lawLoad()};
}
function ladPage(){
  const d=LAD.data;
  const known=LAD.id==='main'?{id:'main',name:S.agent.name,role:'Agent utama tim',enabled:true}:(LMA.agents.find(x=>x.id===LAD.id)||{id:LAD.id,name:'Agent',enabled:true});
  const a=d?d.agent:known;
  const body=!d?'<div class="card empty">Memuat data agent…</div>':({overview:ladOverview,profil:ladProfil,jadwal:ladJadwal,pekerjaan:ladPekerjaan,pengetahuan:ladPengetahuan,cara:ladCara,akses:ladAkses,kinerja:ladKinerja}[LAD.tab]||ladOverview)(d);
  return `<div class="lad-crumb"><button class="btn btn-ghost btn-sm" data-lad-back aria-label="Kembali ke Multi Agent">${ic('arrow',14)}Multi Agent</button><span>/</span><b>${esc(a.name)}</b></div>
  <div class="lad">${ladSide(a)}<div class="lad-main">${body}</div></div>`;
}
function ladBind(){
  const all=s=>document.querySelectorAll(s),d=LAD.data,a=d&&d.agent;
  all('[data-lad-back]').forEach(b=>b.onclick=ladClose);
  if(LAD.tab==='cara')lawBind();
  if(LAD.tab==='pekerjaan')lajBind();
  if(LAD.tab==='akses')lauBind();
  if(LAD.tab==='jadwal'&&LAS.id===LAD.id&&LAS.rows)lasBind();
  if(LAD.tab==='pengetahuan'&&LAK.id===LAD.id&&LAK.files&&a&&a.folder)lakBind();
  if(LAD.tab==='overview'&&d){laqBind();ladWaitBind()}
  all('[data-lad-tab]').forEach(b=>{const f=()=>{LAD.tab=b.dataset.ladTab;if(LAD.tab==='cara')lawLoad();if(LAD.tab==='pekerjaan')lajLoad();if(LAD.tab==='akses')lauLoad();if(LAD.tab==='jadwal')lasLoad();if(LAD.tab==='pengetahuan')lakLoad();ladPaint();$('#content').scrollTop=0};b.onclick=f;if(b.getAttribute('role')==='button')b.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();f()}}});
  all('[data-lad-go]').forEach(b=>b.onclick=()=>{const p=b.dataset.ladGo;LAD.id=null;go(p)});
  all('[data-lad-days]').forEach(b=>b.onclick=()=>{LAD.days=Number(b.dataset.ladDays);ladLoad()});
  all('[data-lad-chat]').forEach(b=>b.onclick=()=>livePick(LAD.id==='main'?'':LAD.id));
  all('[data-lad-edit]').forEach(b=>b.onclick=()=>{const x=LMA.agents.find(y=>y.id===LAD.id);if(x)forgeOpen(x)});
  all('[data-lad-skills]').forEach(b=>b.onclick=()=>lmaSkills(LAD.id,a.name));
  const dec=async(id,ok)=>{const r=d.requests.find(x=>x.id===id);if(!r)return;const perm=r.kind==='pc'?r.option.split(':')[2]:null;
    if(ok&&perm&&LMR_WARN[perm]&&!confirm(r.title+'\n\n'+LMR_WARN[perm]+'\n\nSetujui?'))return;
    try{const o=await liveApi('POST','/api/capability-requests/'+id+'/'+(ok?'approve':'reject'));toast(ok?(o.request.note||'Disetujui')+' Minta agent mencoba lagi.':'Permintaan ditolak')}catch(e){toast(e.message)}
    lmrLoad();lmaCapsLoad();ladLoad()};
  all('[data-lad-ok]').forEach(b=>b.onclick=()=>dec(b.dataset.ladOk,true));
  all('[data-lad-no]').forEach(b=>b.onclick=()=>dec(b.dataset.ladNo,false));
  const sv=$('#ladInfoSave');if(sv)sv.onclick=async()=>{sv.disabled=true;
    try{await liveApi('PATCH','/api/console-agents/'+LAD.id,{supervisor:$('#ladSup').value,department:$('#ladDep').value});toast('Informasi agent disimpan')}catch(e){toast(e.message)}
    ladLoad()};
}

function ladWaitBind(){
  const it=b=>LWT.items[Number(b.dataset.i!==undefined?b.dataset.i:b.dataset.ladwRead)];
  document.querySelectorAll('[data-ladw-ap]').forEach(b=>b.onclick=async()=>{const x=it(b);b.disabled=true;
    try{await liveApi('POST','/api/conversations/'+x.conversationId+'/approval',{choice:b.dataset.ladwAp});toast(b.dataset.ladwAp==='once'?'Perintah diizinkan sekali':'Perintah ditolak')}catch(e){toast(e.message)}await lwtLoad();ladPaint()});
  document.querySelectorAll('[data-ladw-read]').forEach(b=>b.onclick=async()=>{const x=it(b);if(!x)return;let d;
    try{d=await liveApi('GET','/api/conversations/'+encodeURIComponent(x.conversationId)+'/messages')}catch(e){toast(e.message);return}
    const last=[...(d.messages||[])].reverse().find(m=>m.role==='assistant'||m.role==='error');
    liveApi('POST','/api/conversations/'+encodeURIComponent(x.conversationId)+'/read').catch(()=>{});
    modal(`<h3>${esc(x.body||x.title)}</h3><p class="sub">${esc(x.title)}</p><div style="max-height:56vh;overflow:auto;font-size:13.5px;line-height:1.6;border:1px solid var(--line-2);border-radius:14px;padding:14px">${last&&last.role==='assistant'?`<div class="md">${liveMd(last.content)}</div>`:esc(last?last.content:'(belum ada jawaban)')}</div><div class="modal-foot"><button class="btn btn-line" id="ladwChat">${ic('chat',15)}Lanjutkan di chat</button><button class="btn btn-red" data-close>Tutup</button></div>`);
    $('#ladwChat').onclick=()=>{closeModal();lntGo(x)};
    lwtLoad().then(()=>{if(!document.querySelector('#modal.show'))ladPaint()})});
}

/* ── Sidebar "Agent aktif": pick an agent, land on its page ── */
async function ladPicker(){
  if(!LMA.loaded){try{await lmaLoad()}catch(e){}}
  const list=[...(TRIAL.role==='trial'?[]:[{id:'main',name:S.agent.name,role:'Agent utama tim',color:S.agent.color,enabled:true}]),...LMA.agents];
  const cur=page==='multi'&&LAD.id?LAD.id:null;
  modal(`<h3>Pilih agent</h3><p class="sub">Buka halaman agent: pekerjaan, cara kerja, akses, dan kinerjanya.</p>
    ${list.length?list.map(a=>`<button class="list-row" style="width:100%;text-align:left" data-lad-pick="${esc(a.id)}"><span style="width:40px;height:40px;display:block;flex-shrink:0">${agentFace(a,a.enabled?'happy':'sleep')}</span><div class="t"><b>${esc(a.name)}</b><small>${esc(a.role||'Agent')}${a.enabled?'':' · istirahat'}</small></div>${a.id===cur?'<span class="chip green">Dibuka</span>':ic('arrow',16)}</button>`).join(''):'<div class="hint">Belum ada agent. Buat agent pertamamu di Multi Agent.</div>'}
    <div class="modal-foot"><button class="btn btn-line" data-close>Tutup</button><button class="btn btn-red" id="ladPickAll">${ic('users',15)}Semua agent</button></div>`);
  document.querySelectorAll('[data-lad-pick]').forEach(b=>b.onclick=()=>{closeModal();LAD.next={id:b.dataset.ladPick,tab:'overview'};go('multi')});
  $('#ladPickAll').onclick=()=>{closeModal();LAD.id=null;go('multi')};
}
