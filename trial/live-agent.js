/* ================= LIVE AGENT PAGE (EPIC-061) =================
   One agent, in depth: opened from a card on the Multi Agent page. A side
   menu (Overview, Profil & Peran, Jadwal, Pengetahuan, Akses & Tools, Kinerja)
   over GET /api/console-agents/detail/:id. Every number is counted by the
   server from recorded chats, schedule runs and files; nothing is estimated.
   Uses LMA, liveApi, livePick, forgeOpen and lmaSkills.
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const LAD={id:null,tab:'overview',days:7,data:null,seq:0,next:null};
const LAD_TABS=[['overview','grid','Overview'],['profil','users','Profil & Peran'],['jadwal','clock','Jadwal'],['pengetahuan','book','Pengetahuan'],['akses','key','Akses & Tools'],['kinerja','zap','Kinerja']];
const LAD_DAYS='MSSRKJS';
function ladOpen(id){LAD.id=id||'main';LAD.tab='overview';LAD.data=null;ladPaint();ladLoad()}
function ladClose(){LAD.id=null;LAD.data=null;lmaPaint()}
async function ladLoad(){
  const seq=++LAD.seq,id=LAD.id;if(!id)return;
  try{const d=await liveApi('GET','/api/console-agents/detail/'+encodeURIComponent(id)+'?days='+LAD.days);if(seq!==LAD.seq||LAD.id!==id)return;LAD.data=d}
  catch(e){if(seq!==LAD.seq)return;toast(e.message);if(!LAD.data){ladClose();return}}
  ladPaint();
}
function ladPaint(){if(page==='multi'&&LAD.id){$('#content').innerHTML=ladPage();ladBind()}}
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
  const state={done:['green','Selesai'],error:['red','Gagal'],scheduled:['blue','Terjadwal'],waiting:['amber','Menunggu']};
  return `<div class="page-h"><div><h2>Overview</h2><p>Ringkasan pekerjaan, status, dan aktivitas ${esc(a.name)}.</p></div><div class="r"><span class="chip">${ic('clock',13)}${new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'short',year:'numeric'})}</span></div></div>
  <div class="card lad-hero"><div><h3>${ic('spark',20)} ${greet}, ${esc(TRIAL.first)}.</h3><p>${esc(say)}</p></div><div class="lad-hero-face">${agentFace(a,a.enabled?'happy':'sleep')}</div></div>
  ${left?`<button class="lad-setupline" data-lad-tab="${(c.items.find(i=>!i.done&&i.tab)||{}).tab||'profil'}"><span class="lad-prog"><i style="width:${c.percent}%"></i></span><b>${c.percent}%</b><span>Siapkan ${esc(a.name)}: ${esc((c.items.find(i=>!i.done)||{}).label||'')}${left>1?` dan ${left-1} lainnya`:''}</span>${ic('arrow',14)}</button>`:''}
  <div class="lad-stats lad-gap">${st('doc','red',d.today.length,'Tugas hari ini','jadwal')}${st('check','green',done,'Selesai','jadwal')}${st('shield','amber',pend,'Butuh persetujuan','akses')}${st('clock','red',d.stats.schedules,'Tugas rutin aktif','jadwal')}</div>
  <div class="grid g-main lad-gap"><div class="card"><div class="card-h"><h3>Pekerjaan hari ini</h3><div class="r"><button class="btn btn-ghost btn-sm" data-lad-tab="jadwal">Lihat semua</button></div></div>
    ${d.today.length?d.today.map(t=>`<div class="list-row"><span class="lad-check ${t.state}">${t.state==='done'?ic('check',13):t.state==='error'?ic('x',13):''}</span><div class="t"><b class="${t.state==='done'?'lad-done':''}">${esc(t.title)}</b><small>${esc(t.time.replace(':','.'))} · ${state[t.state][1]}${t.error?' · '+esc(t.error):''}</small></div>${t.state==='done'?'':`<span class="chip ${state[t.state][0]}">${state[t.state][1]}</span>`}</div>`).join(''):`<div class="hint">${d.schedulesAvailable?'Tidak ada jadwal untuk hari ini.':'Workspace tim belum punya jadwal per agent.'}</div>`}</div>
   <div class="grid" style="align-content:start"><div class="card"><div class="card-h"><h3>Aktivitas terbaru</h3><div class="r"><button class="btn btn-ghost btn-sm" data-lad-tab="kinerja">Lihat semua</button></div></div>
      ${d.activity.length?d.activity.slice(0,4).map(ladActRow).join(''):'<div class="hint">Belum ada aktivitas tercatat.</div>'}</div>
    <div class="card lad-ask"><b>${ic('spark',16)} Ingin mendelegasikan pekerjaan?</b><p class="hint">Cukup beri tahu ${esc(a.name)} lewat chat, misalnya:</p>
      <form class="lad-askbox" id="ladAsk"><input class="inp" id="ladAskInp" maxlength="300" placeholder="Setiap Jumat, buat laporan penjualan mingguan." ${a.enabled?'':'disabled'} aria-label="Pesan untuk ${esc(a.name)}"><button class="btn btn-red" type="submit" aria-label="Buka chat" ${a.enabled?'':'disabled'}>${ic('arrow',16)}</button></form></div></div></div>`;
}
function ladProfil(d){
  const a=d.agent;
  return ladHead('Profil & Peran','Nama, peran, dan instruksi kerja '+esc(a.name)+'.',a.editable?`<button class="btn btn-red" data-lad-edit>${ic('gear',15)}Ubah profil</button>`:'')+
  `<div class="grid g2 lad-gap"><div class="card"><div class="card-h"><h3>Identitas</h3></div><div class="lad-kv"><span>Nama</span><b>${esc(a.name)}</b><span>Peran</span><b>${esc(a.role||'Agent')}</b><span>Status</span><b>${a.enabled?'Aktif':'Istirahat'}</b></div></div>
   <div class="card"><div class="card-h"><h3>Struktur</h3></div>${a.editable?`<div class="field"><label>Atasan langsung</label><input class="inp" id="ladSup" maxlength="60" value="${esc(a.supervisor||'')}" placeholder="Misalnya CEO"></div><div class="field"><label>Departemen</label><input class="inp" id="ladDep" maxlength="60" value="${esc(a.department||'')}" placeholder="Misalnya Executive Office"></div><button class="btn btn-line btn-sm" id="ladInfoSave">${ic('check',14)}Simpan</button>`:`<div class="hint">${a.id==='main'?'Agent utama tim diatur oleh admin server.':'Hanya admin yang bisa mengubah agent ini.'}</div>`}</div></div>
  <div class="card lad-gap"><div class="card-h"><h3>Instruksi kerja</h3></div>${a.persona?`<div class="lad-pre">${esc(a.persona)}</div>`:`<div class="hint">${a.id==='main'?'Instruksi agent utama tersimpan di server.':'Belum ada instruksi. Klik Ubah profil untuk menulisnya.'}</div>`}</div>`;
}
function ladJadwal(d){
  return ladHead('Jadwal','Tugas rutin yang dijalankan '+esc(d.agent.name)+' sendiri.',d.schedulesAvailable?`<button class="btn btn-red" data-lad-go="schedule">${ic('clock',15)}Kelola jadwal</button>`:'')+
  `<div class="card">${d.schedules.length?d.schedules.map(s=>`<div class="list-row"><span class="chip">${esc(s.time.replace(':','.'))}</span><div class="t"><b>${esc(s.title)}</b><small>${ladSchedDays(s.days)}${s.last?' · terakhir '+ladWhen(s.last.at):''}${s.last&&s.last.status==='error'&&s.last.error?' · '+esc(s.last.error):''}</small></div><span class="chip ${!s.enabled?'':s.last&&s.last.status==='error'?'red':'green'}">${!s.enabled?'Mati':s.last&&s.last.status==='error'?'Gagal':'Aktif'}</span></div>`).join(''):`<div class="hint">${d.schedulesAvailable?'Belum ada jadwal untuk agent ini.':'Workspace tim belum punya jadwal per agent. Jadwal tim ada di halaman Schedule & Automation.'}</div>`}</div>`;
}
function ladPengetahuan(d){
  const kb=n=>n>1e6?(n/1e6).toFixed(1)+' MB':Math.max(1,Math.round(n/1e3))+' KB';
  return ladHead('Pengetahuan','File di Data Room yang bisa dibaca '+esc(d.agent.name)+'.',`<button class="btn btn-red" data-lad-go="data">${ic('folder',15)}Buka Data Room</button>`)+
  `<div class="card"><div class="card-h"><h3>${d.stats.knowledge} file</h3><p>${d.knowledge.length<d.stats.knowledge?'Menampilkan '+d.knowledge.length+' terbaru':''}</p></div>
  ${d.knowledge.length?d.knowledge.map(f=>`<div class="list-row"><span class="lad-ico">${ic(f.source==='agent'?'bot':'doc',15)}</span><div class="t"><b>${esc(f.originalName)}</b><small>${f.source==='agent'?'Dibuat agent':'Diunggah'} · ${kb(f.size)}</small></div><span class="hint" style="white-space:nowrap">${ladWhen(f.at)}</span></div>`).join(''):'<div class="hint">Belum ada file. Unggah dokumen di Data Room supaya agent bisa membacanya.</div>'}</div>`;
}
function ladAkses(d){
  const a=d.agent,pend=d.requests.filter(r=>r.status==='pending');
  return ladHead('Akses & Tools','Kemampuan yang menyala untuk '+esc(a.name)+'.',`<button class="btn btn-red" data-lad-skills>${ic('spark',15)}Atur Skill & Koneksi</button>`)+
  (pend.length?`<div class="card lad-gap lad-warn"><div class="card-h"><h3>Permintaan dari agent</h3></div>${pend.map(r=>`<div class="list-row lmr-row"><div class="t"><b>${esc(r.title)}</b>${r.asked?`<small class="lmr-q">“${esc(r.asked)}”</small>`:''}${r.reason?`<small>${esc(r.reason)}</small>`:''}</div>${r.canApprove?`<div class="lmr-act"><button class="btn btn-red btn-sm" data-lad-ok="${r.id}">Setujui</button><button class="btn btn-line btn-sm" data-lad-no="${r.id}">Tolak</button></div>`:'<span class="chip amber">Menunggu admin</span>'}</div>`).join('')}</div>`:'')+
  `<div class="card"><div class="card-h"><h3>Kemampuan</h3><p>${d.options.filter(o=>o.on).length} dari ${d.options.length} menyala</p></div>
  ${d.options.length?d.options.map(o=>`<div class="list-row"><span class="lad-ico">${ic(o.id==='web'?'globe':o.id.startsWith('pc:')?'monitor':o.id.startsWith('skill:')?'spark':'link',15)}</span><div class="t"><b>${esc(o.name)}</b><small>${esc(o.desc||'')}</small></div><span class="chip ${o.on?'green':''}">${o.on?'Nyala':'Mati'}</span></div>`).join(''):'<div class="hint">Daftar kemampuan tidak tersedia di server ini.</div>'}</div>`;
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
    ${tile('clock','blue','Jadwal dijalankan',t.runsOk+' / '+t.runs,t.runsFail?t.runsFail+' gagal':'Tanpa kegagalan')}
    ${tile('doc','blue','Output dihasilkan',t.outputs,'File buatan agent')}
    ${tile('shield','amber','Butuh tindakan',t.pending,'Menunggu persetujuan')}</div>
  <div class="card lad-gap"><div class="card-h"><h3>Aktivitas per hari</h3><div class="r lad-legend"><span><i style="background:var(--red)"></i>Pesan dijawab</span><span><i style="background:var(--red-soft);border:1px solid var(--red)"></i>Jadwal dijalankan</span></div></div>
    <div class="lad-chart ${dense?'dense':''}">${p.series.map((s,i)=>`<div class="lad-col" title="${s.date}: ${s.answers} pesan, ${s.runsOk+s.runsFail} jadwal"><div class="lad-bars"><i class="a" style="height:${Math.round(s.answers/max*100)}%">${!dense&&s.answers?`<em>${s.answers}</em>`:''}</i><i class="r" style="height:${Math.round((s.runsOk+s.runsFail)/max*100)}%">${!dense&&s.runsOk+s.runsFail?`<em>${s.runsOk+s.runsFail}</em>`:''}</i></div><span>${dense?(i%5===0||i===p.series.length-1?Number(s.date.slice(8)):''):s.day}</span></div>`).join('')}</div></div>
  <div class="grid g2 lad-gap"><div class="card"><div class="card-h"><h3>Hasil pekerjaan terbaru</h3><div class="r"><button class="btn btn-ghost btn-sm" data-lad-go="data">Lihat semua</button></div></div>
      ${d.outputs.length?d.outputs.map(f=>`<div class="list-row"><span class="lad-ico red">${ic('doc',15)}</span><div class="t"><b>${esc(f.originalName)}</b><small>${ladWhen(f.at)}</small></div></div>`).join(''):'<div class="hint">Agent belum membuat file.</div>'}</div>
    <div class="card"><div class="card-h"><h3>Log aktivitas</h3></div>${d.activity.length?`<div class="lad-log">${d.activity.map(ladActRow).join('')}</div>`:'<div class="hint">Belum ada aktivitas tercatat.</div>'}</div></div>
  <p class="hint" style="margin-top:14px">Reddie belum mengukur waktu yang dihemat atau ketepatan waktu, jadi angka itu tidak ditampilkan.</p>`;
}
function ladPage(){
  const d=LAD.data;
  const known=LAD.id==='main'?{id:'main',name:S.agent.name,role:'Agent utama tim',enabled:true}:(LMA.agents.find(x=>x.id===LAD.id)||{id:LAD.id,name:'Agent',enabled:true});
  const a=d?d.agent:known;
  const body=!d?'<div class="card empty">Memuat data agent…</div>':({overview:ladOverview,profil:ladProfil,jadwal:ladJadwal,pengetahuan:ladPengetahuan,akses:ladAkses,kinerja:ladKinerja}[LAD.tab]||ladOverview)(d);
  return `<div class="lad-crumb"><button class="btn btn-ghost btn-sm" data-lad-back aria-label="Kembali ke Multi Agent">${ic('arrow',14)}Multi Agent</button><span>/</span><b>${esc(a.name)}</b></div>
  <div class="lad">${ladSide(a)}<div class="lad-main">${body}</div></div>`;
}
function ladBind(){
  const all=s=>document.querySelectorAll(s),d=LAD.data,a=d&&d.agent;
  all('[data-lad-back]').forEach(b=>b.onclick=ladClose);
  all('[data-lad-tab]').forEach(b=>{const f=()=>{LAD.tab=b.dataset.ladTab;ladPaint();$('#content').scrollTop=0};b.onclick=f;if(b.getAttribute('role')==='button')b.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();f()}}});
  all('[data-lad-go]').forEach(b=>b.onclick=()=>{const p=b.dataset.ladGo;LAD.id=null;go(p)});
  all('[data-lad-days]').forEach(b=>b.onclick=()=>{LAD.days=Number(b.dataset.ladDays);ladLoad()});
  all('[data-lad-chat]').forEach(b=>b.onclick=()=>livePick(LAD.id==='main'?'':LAD.id));
  const ask=$('#ladAsk');if(ask)ask.onsubmit=e=>{e.preventDefault();const v=$('#ladAskInp').value.trim();livePick(LAD.id==='main'?'':LAD.id);
    if(v)setTimeout(()=>{const i=$('#chatInp');if(i){i.value=v;i.focus()}},60)};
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
