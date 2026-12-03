/* ================= LIVE SCHEDULE (EPIC-028) =================
   Only on /console: the Schedule page lists the server's routines (an agent
   run on a schedule, saved as a report). Uses liveApi from live-chat.js.
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const LSCH={rows:[],agents:[],loaded:false,t:0};
const LSCH_FREQ=[['0123456','Setiap hari'],['12345','Senin–Jumat'],['1','Setiap Senin'],['3','Setiap Rabu'],['5','Setiap Jumat']];
// Next run as text. Routines run on WIB wall-clock time whatever the browser's zone.
function lschNext(r){
  if(!r.enabled)return '—';
  const WIB=7*3600e3,now=Date.now(),hh=Number(r.time.slice(0,2)),mm=Number(r.time.slice(3));
  for(let i=0;i<8;i++){
    const d=new Date(now+WIB+i*864e5);
    if(!r.days.includes(String(d.getUTCDay())))continue;
    const at=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),hh,mm)-WIB;
    if(at<=now)continue;
    const lbl=i===0?'Hari ini':i===1?'Besok':new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',weekday:'short',day:'numeric',month:'short'}).format(at);
    return lbl+' '+r.time.replace(':','.');
  }
  return '—';
}
const lschState=r=>r.running?'running':r.lastReport?r.lastReport.status:'';
function lschChip(r){
  const s=lschState(r);
  if(s==='running')return '<span class="chip amber"><i class="dot warn"></i>Berjalan…</span>';
  if(s==='done')return '<span class="chip green">Selesai</span>';
  if(s==='error')return '<span class="chip red">Gagal</span>';
  return '<span class="hint">Belum pernah</span>';
}
function liveSchedulePage(){
  if(TRIAL.role==='trial')return lsctPage();
  const rows=LSCH.rows;
  const tiles=[['cal','Jadwal aktif',rows.filter(r=>r.enabled).length,'red'],['clock','Total jadwal',rows.length,'blue'],['check','Berhasil terakhir',rows.filter(r=>lschState(r)==='done').length,'green'],['x','Gagal terakhir',rows.filter(r=>lschState(r)==='error').length,'amber']];
  const body=!LSCH.loaded?'<tr><td colspan="7" class="empty">Memuat jadwal…</td></tr>'
    :rows.length?rows.map(r=>{const a=S.agents.find(x=>x.name.toLowerCase()===r.agentName.toLowerCase());
      return `<tr><td><b>${esc(r.title)}</b></td><td><div class="row" style="gap:8px"><span style="width:26px;height:26px;display:block">${agentFace(LMA.agents.find(x=>x.name.toLowerCase()===r.agentName.toLowerCase())||a||{color:'#c62d22'})}</span>${esc(r.agentName)}</div></td><td>${esc(r.schedule)}</td><td class="hint">${esc(lschNext(r))}</td><td>${lschChip(r)}</td><td>${sw(r.enabled,`data-lsch-on="${r.id}"`)}</td><td style="text-align:right;white-space:nowrap">${r.lastReport?`<button class="btn btn-line btn-sm" data-lsch-res="${r.lastReport.id}">${ic('doc',13)}Hasil</button> `:''}<button class="btn btn-line btn-sm" data-lsch-run="${r.id}" ${r.running?'disabled':''}>${ic('play',13)}Jalankan</button> <button class="btn btn-line btn-sm" data-lsch-del="${r.id}" title="Hapus">${ic('trash',13)}</button></td></tr>`}).join('')
    :'<tr><td colspan="7" class="empty">Belum ada jadwal. Buat yang pertama dengan tombol "Jadwal baru".</td></tr>';
  return `<div class="page-h"><div><h2>Schedule & Automation</h2><p>Tugas yang dijalankan agent pada jadwalnya. Hasilnya tersimpan sebagai laporan dan bisa dibuka dari tombol Hasil.</p></div><div class="r"><button class="btn btn-red" id="lschAdd">${ic('plus')}Jadwal baru</button></div></div>
  <div class="grid g4 keep" style="margin-bottom:16px">${tiles.map(([i,l,v,c])=>`<div class="card stat"><div class="top"><div class="ico-box ${c}">${ic(i)}</div></div><div><div class="v">${v}</div><div class="l">${l}</div></div></div>`).join('')}</div>
  <div class="card" style="margin-bottom:16px">
    <div class="card-h"><div><h3>Jadwal</h3><p>Jam mengikuti WIB. Agent bekerja tanpa akses internet.</p></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Nama</th><th>Agent</th><th>Waktu</th><th>Berikutnya</th><th>Terakhir</th><th>Aktif</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
  </div>
  <div class="card"><div class="card-h"><div><h3>Aturan otomatis</h3><p>Pemicu dari WhatsApp, Telegram, atau file di PC lokal</p></div></div>
    <div class="empty">Belum tersedia. Aturan otomatis butuh WhatsApp, Telegram, atau PC lokal yang tersambung.</div>
  </div>`;
}
async function lschLoad(){
  const d=await liveApi('GET','/api/agent-config');
  LSCH.agents=(d.agents||[]).map(a=>({id:a.id,name:a.name}));
  LSCH.rows=(d.agents||[]).flatMap(a=>(a.routines||[]).map(r=>Object.assign({agentName:a.name},r)));
  LSCH.loaded=true;
}
function lschPaint(){
  if(page!=='schedule')return;
  $('#content').innerHTML=liveSchedulePage();lschBind();
  // A run takes a while: keep looking until nothing is running.
  clearTimeout(LSCH.t);
  if(LSCH.rows.some(r=>r.running))LSCH.t=setTimeout(lschReload,3000);
}
async function lschReload(){
  try{await lschLoad()}catch(e){LSCH.loaded=true;toast(e.message)}
  lschPaint();
}
// One change on the server, then the fresh list.
async function lschDo(fn){try{await fn()}catch(e){toast(e.message)}await lschReload()}
function lschBind(){
  const all=s=>document.querySelectorAll(s);
  all('[data-lsch-on]').forEach(el=>el.onchange=()=>lschDo(()=>liveApi('PATCH','/api/routines/'+el.dataset.lschOn,{enabled:el.checked})));
  all('[data-lsch-run]').forEach(b=>b.onclick=()=>{b.disabled=true;lschDo(async()=>{await liveApi('POST','/api/routines/'+b.dataset.lschRun+'/run');toast('Tugas dijalankan. Hasilnya muncul di tombol Hasil.')})});
  all('[data-lsch-del]').forEach(b=>b.onclick=()=>{const r=LSCH.rows.find(x=>x.id==b.dataset.lschDel);
    modal(`<h3>Hapus jadwal?</h3><p class="sub">"${esc(r?r.title:'')}" tidak akan dijalankan lagi. Laporan yang sudah ada tetap tersimpan.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lschDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#lschDelGo').onclick=()=>{closeModal();lschDo(async()=>{await liveApi('DELETE','/api/routines/'+b.dataset.lschDel);toast('Jadwal dihapus')})}});
  all('[data-lsch-res]').forEach(b=>b.onclick=async()=>{
    let r;try{r=(await liveApi('GET','/api/reports/'+b.dataset.lschRes)).report}catch(e){toast(e.message);return}
    const text=r.status==='running'?'Agent masih mengerjakan tugas ini. Coba buka lagi sebentar lagi.':r.status==='error'?'Gagal: '+(r.error||'tanpa keterangan'):(r.body||'(kosong)');
    modal(`<h3>${esc(r.title)}</h3><p class="sub">${esc(r.subtitle||'')}</p><div style="max-height:56vh;overflow:auto;font-size:13.5px;line-height:1.6;border:1px solid var(--line-2);border-radius:14px;padding:14px">${r.status==='done'?liveMd(text):esc(text)}</div><div class="modal-foot"><button class="btn btn-line" id="lschCopy">${ic('copy',15)}Salin</button><button class="btn btn-red" data-close>Tutup</button></div>`);
    $('#lschCopy').onclick=()=>copyText(text)});
  const add=$('#lschAdd');if(add)add.onclick=()=>{
    modal(`<h3>Jadwal baru</h3><p class="sub">Agent menjalankan tugas ini pada jadwalnya dan menyimpan hasilnya sebagai laporan.</p>
    <div class="field"><label>Nama</label><input class="inp" id="lsN" maxlength="100" placeholder="mis. Rencana kerja mingguan"></div>
    <div class="field"><label>Tugas untuk agent</label><textarea class="inp" id="lsI" maxlength="4000" placeholder="mis. Susun daftar prioritas minggu ini dari catatan berikut: …"></textarea></div>
    <div class="grid g2"><div class="field"><label>Frekuensi</label><select class="inp" id="lsF">${LSCH_FREQ.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div><div class="field"><label>Jam (WIB)</label><input class="inp" type="time" id="lsT" value="08:00"></div></div>
    <div class="field"><label>Agent</label><select class="inp" id="lsA">${LSCH.agents.map(a=>`<option value="${esc(a.id)}" ${a.id===TRIAL.agentId?'selected':''}>${esc(a.name)}</option>`).join('')}</select></div>
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lsSave">Simpan jadwal</button></div>`);
    $('#lsSave').onclick=async()=>{
      const title=$('#lsN').value.trim(),instruction=$('#lsI').value.trim();
      if(!title){$('#lsN').focus();return}
      if(!instruction){$('#lsI').focus();return}
      try{await liveApi('POST','/api/agent-config/'+encodeURIComponent($('#lsA').value)+'/routines',{title,instruction,time:$('#lsT').value,days:$('#lsF').value,enabled:true})}
      catch(e){toast(e.message);return}
      closeModal();toast('Jadwal dibuat');lschReload();
    }};
}
function liveScheduleAfter(){if(TRIAL.role==='trial'){lsctBind();lsctReload();return}lschBind();lschReload()}

/* ── Trial accounts: schedules for their own agents (EPIC-045) ──
   /api/schedules. The answer lands in the schedule's own conversation
   ("Jadwal: <nama>") with the agent, so it also shows in Chat. */
const LSCT={rows:[],agents:[],max:3,loaded:false,t:0};
const LSCT_IDEAS=[
  ['Ringkasan pagi','0123456','07:30','Buat ringkasan singkat untuk memulai hari: 3 prioritas yang sebaiknya aku kerjakan hari ini, satu pengingat penting, dan satu kalimat penyemangat.'],
  ['Rencana kerja mingguan','1','08:00','Susun rencana kerja minggu ini dalam bentuk daftar: target utama, tugas per hari Senin sampai Jumat, dan risiko yang perlu diwaspadai.'],
  ['Ide konten harian','12345','09:00','Berikan 3 ide konten media sosial untuk hari ini lengkap dengan judul, poin isi, dan ajakan di akhir.']
];
const lsctWhen=ms=>ms?new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(ms).replace(/\./g,':'):'—';
function lsctChip(r){
  if(r.running)return '<span class="chip amber"><i class="dot warn"></i>Berjalan…</span>';
  if(!r.last)return '<span class="hint">Belum pernah</span>';
  return r.last.status==='done'?'<span class="chip green">Selesai</span>':`<span class="chip red" title="${esc(r.last.error||'')}">Gagal</span>`;
}
function lsctPage(){
  const rows=LSCT.rows,hasAgent=LSCT.agents.length>0;
  const tiles=[['cal','Jadwal aktif',rows.filter(r=>r.enabled).length,'red'],['clock','Kuota jadwal',`${rows.length}/${LSCT.max}`,'blue'],['check','Berhasil terakhir',rows.filter(r=>r.last&&r.last.status==='done').length,'green'],['x','Gagal terakhir',rows.filter(r=>r.last&&r.last.status==='error').length,'amber']];
  const body=!LSCT.loaded?'<tr><td colspan="7" class="empty">Memuat jadwal…</td></tr>'
    :rows.length?rows.map(r=>{const a=LMA.agents.find(x=>x.id===r.personaId);
      return `<tr><td><b>${esc(r.title)}</b></td><td><div class="row" style="gap:8px"><span style="width:26px;height:26px;display:block">${agentFace(LMA.agents.find(x=>x.name.toLowerCase()===r.agentName.toLowerCase())||a||{color:'#c62d22'})}</span>${esc(r.agentName)}</div></td><td>${esc(r.schedule)}</td><td class="hint">${esc(lsctWhen(r.next))}</td><td>${lsctChip(r)}</td><td>${sw(r.enabled,`data-lsct-on="${r.id}"`)}</td><td style="text-align:right;white-space:nowrap">${r.conversationId?`<button class="btn btn-line btn-sm" data-lsct-res="${r.id}">${ic('doc',13)}Hasil</button> `:''}<button class="btn btn-line btn-sm" data-lsct-run="${r.id}" ${r.running?'disabled':''}>${ic('play',13)}Jalankan</button> <button class="btn btn-line btn-sm" data-lsct-del="${r.id}" title="Hapus">${ic('trash',13)}</button></td></tr>`}).join('')
    :`<tr><td colspan="7" class="empty">${hasAgent?'Belum ada jadwal. Pilih contoh di bawah atau buat sendiri.':'Buat agent dulu, lalu beri dia jadwal.'}</td></tr>`;
  const full=rows.length>=LSCT.max;
  return `<div class="page-h"><div><h2>Schedule & Automation</h2><p>Agent mengerjakan tugas pada jam yang kamu tentukan. Hasilnya masuk ke Chat sebagai percakapan "Jadwal: nama".</p></div><div class="r"><button class="btn btn-red" id="lsctAdd" ${!hasAgent||full?'disabled':''}>${ic('plus')}Jadwal baru</button></div></div>
  <div class="grid g4 keep" style="margin-bottom:16px">${tiles.map(([i,l,v,c])=>`<div class="card stat"><div class="top"><div class="ico-box ${c}">${ic(i)}</div></div><div><div class="v">${v}</div><div class="l">${l}</div></div></div>`).join('')}</div>
  <div class="card" style="margin-bottom:16px">
    <div class="card-h"><div><h3>Jadwal</h3><p>Jam mengikuti WIB. Setiap jalan dihitung sebagai satu pesan dari kuota harian trial.</p></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Nama</th><th>Agent</th><th>Waktu</th><th>Berikutnya</th><th>Terakhir</th><th>Aktif</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
  </div>
  ${hasAgent&&!full?`<div class="card"><div class="card-h"><div><h3>Mulai dari contoh</h3><p>Klik salah satu, lalu ubah sesukamu sebelum disimpan.</p></div></div>
    <div class="grid g3">${LSCT_IDEAS.map(([t,d,h,ins],i)=>`<button class="card" data-lsct-idea="${i}" style="text-align:left;cursor:pointer;border:1px solid var(--line)"><div class="row" style="gap:10px;margin-bottom:6px"><div class="ico-box red" style="width:34px;height:34px">${ic('clock',16)}</div><b>${esc(t)}</b></div><small class="hint">${esc((LSCH_FREQ.find(f=>f[0]===d)||[0,''])[1])} · ${h.replace(':','.')} WIB</small><p class="hint" style="margin-top:6px;line-height:1.5">${esc(ins.slice(0,110))}…</p></button>`).join('')}</div></div>`:''}`;
}
async function lsctLoad(){const d=await liveApi('GET','/api/schedules');LSCT.rows=d.schedules||[];LSCT.agents=d.agents||[];LSCT.max=d.max||3;LSCT.loaded=true}
function lsctPaint(){
  if(page!=='schedule')return;
  $('#content').innerHTML=lsctPage();lsctBind();
  clearTimeout(LSCT.t);
  if(LSCT.rows.some(r=>r.running))LSCT.t=setTimeout(lsctReload,3000);
}
async function lsctReload(){try{await lsctLoad()}catch(e){LSCT.loaded=true;toast(e.message)}lsctPaint()}
async function lsctDo(fn,ok){try{const d=await fn();if(d&&d.schedules){LSCT.rows=d.schedules;LSCT.agents=d.agents||LSCT.agents}if(ok)toast(ok)}catch(e){toast(e.message)}lsctPaint()}
function lsctForm(pre){
  const p=pre||{};
  modal(`<h3>${p.id?'Ubah jadwal':'Jadwal baru'}</h3><p class="sub">Agent menjalankan tugas ini pada jadwalnya. Hasilnya muncul di Chat.</p>
    <div class="field"><label>Nama</label><input class="inp" id="lcN" maxlength="100" value="${esc(p.title||'')}" placeholder="mis. Ringkasan pagi"></div>
    <div class="field"><label>Tugas untuk agent</label><textarea class="inp" id="lcI" maxlength="4000" placeholder="mis. Buat 3 prioritas kerja hari ini">${esc(p.instruction||'')}</textarea></div>
    <div class="grid g2"><div class="field"><label>Frekuensi</label><select class="inp" id="lcF">${LSCH_FREQ.map(([v,t])=>`<option value="${v}" ${v===(p.days||'0123456')?'selected':''}>${t}</option>`).join('')}</select></div><div class="field"><label>Jam (WIB)</label><input class="inp" type="time" id="lcT" value="${esc(p.time||'08:00')}"></div></div>
    <div class="field"><label>Agent</label><select class="inp" id="lcA">${LSCT.agents.map(a=>`<option value="${esc(a.personaId||'')}">${esc(a.name)}</option>`).join('')}</select></div>
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lcSave">Simpan jadwal</button></div>`);
  $('#lcSave').onclick=async()=>{
    const title=$('#lcN').value.trim(),instruction=$('#lcI').value.trim();
    if(!title){$('#lcN').focus();return}
    if(!instruction){$('#lcI').focus();return}
    const btn=$('#lcSave');btn.disabled=true;
    try{const d=await liveApi('POST','/api/schedules',{title,instruction,time:$('#lcT').value,days:$('#lcF').value,personaId:$('#lcA').value||null,enabled:true});LSCT.rows=d.schedules}
    catch(e){toast(e.message);btn.disabled=false;return}
    closeModal();toast('Jadwal dibuat');lsctPaint();
  };
}
function lsctBind(){
  const all=s=>document.querySelectorAll(s);
  all('[data-lsct-on]').forEach(el=>el.onchange=()=>lsctDo(()=>liveApi('PATCH','/api/schedules/'+el.dataset.lsctOn,{enabled:el.checked}),el.checked?'Jadwal dinyalakan':'Jadwal dimatikan'));
  all('[data-lsct-run]').forEach(b=>b.onclick=()=>{b.disabled=true;lsctDo(()=>liveApi('POST','/api/schedules/'+b.dataset.lsctRun+'/run'),'Dijalankan. Hasilnya muncul di tombol Hasil dan di Chat.')});
  all('[data-lsct-del]').forEach(b=>b.onclick=()=>{const r=LSCT.rows.find(x=>x.id==b.dataset.lsctDel);
    modal(`<h3>Hapus jadwal?</h3><p class="sub">"${esc(r?r.title:'')}" tidak akan dijalankan lagi. Percakapan hasilnya tetap ada di Chat.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lsctDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#lsctDelGo').onclick=()=>{closeModal();lsctDo(()=>liveApi('DELETE','/api/schedules/'+b.dataset.lsctDel),'Jadwal dihapus')}});
  all('[data-lsct-res]').forEach(b=>b.onclick=async()=>{
    const r=LSCT.rows.find(x=>x.id==b.dataset.lsctRes);if(!r)return;
    let d;try{d=await liveApi('GET','/api/conversations/'+encodeURIComponent(r.conversationId)+'/messages')}catch(e){toast(e.message);return}
    const last=[...(d.messages||[])].reverse().find(m=>m.role==='assistant'||m.role==='error');
    const text=d.pending?'Agent masih mengerjakan tugas ini. Coba buka lagi sebentar lagi.':last?last.content:'(belum ada hasil)';
    modal(`<h3>${esc(r.title)}</h3><p class="sub">${esc(r.agentName)} · ${last?esc(lsctWhen(last.createdAt||last.created_at)):''}</p><div style="max-height:56vh;overflow:auto;font-size:13.5px;line-height:1.6;border:1px solid var(--line-2);border-radius:14px;padding:14px">${last&&last.role==='assistant'?liveMd(text):esc(text)}</div><div class="modal-foot"><button class="btn btn-line" id="lsctCopy">${ic('copy',15)}Salin</button><button class="btn btn-line" id="lsctChat">${ic('chat',15)}Buka di Chat</button><button class="btn btn-red" data-close>Tutup</button></div>`);
    $('#lsctCopy').onclick=()=>copyText(text);
    $('#lsctChat').onclick=()=>{closeModal();livePick(r.personaId||'')}});
  all('[data-lsct-idea]').forEach(b=>b.onclick=()=>{const [t,d,h,ins]=LSCT_IDEAS[Number(b.dataset.lsctIdea)];lsctForm({title:t,days:d,time:h,instruction:ins})});
  const add=$('#lsctAdd');if(add)add.onclick=()=>lsctForm();
}
