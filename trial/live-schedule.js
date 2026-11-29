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
  if(TRIAL.role==='trial')return `<div class="page-h"><div><h2>Schedule & Automation</h2><p>Tugas yang dijalankan agent pada jadwalnya.</p></div></div><div class="card" style="display:flex;gap:16px;align-items:center;padding:28px"><div class="ico-box amber" style="width:52px;height:52px;border-radius:16px">${ic('clock')}</div><div style="flex:1"><b style="font-size:16px">Segera untuk akun trial</b><p class="hint" style="margin-top:4px">Jadwal untuk agent milikmu sedang disiapkan.</p></div></div>`;
  const rows=LSCH.rows;
  const tiles=[['cal','Jadwal aktif',rows.filter(r=>r.enabled).length,'red'],['clock','Total jadwal',rows.length,'blue'],['check','Berhasil terakhir',rows.filter(r=>lschState(r)==='done').length,'green'],['x','Gagal terakhir',rows.filter(r=>lschState(r)==='error').length,'amber']];
  const body=!LSCH.loaded?'<tr><td colspan="7" class="empty">Memuat jadwal…</td></tr>'
    :rows.length?rows.map(r=>{const a=S.agents.find(x=>x.name.toLowerCase()===r.agentName.toLowerCase());
      return `<tr><td><b>${esc(r.title)}</b></td><td><div class="row" style="gap:8px"><span style="width:26px;height:26px;display:block">${mascot(a?a.color:'#c62d22')}</span>${esc(r.agentName)}</div></td><td>${esc(r.schedule)}</td><td class="hint">${esc(lschNext(r))}</td><td>${lschChip(r)}</td><td>${sw(r.enabled,`data-lsch-on="${r.id}"`)}</td><td style="text-align:right;white-space:nowrap">${r.lastReport?`<button class="btn btn-line btn-sm" data-lsch-res="${r.lastReport.id}">${ic('doc',13)}Hasil</button> `:''}<button class="btn btn-line btn-sm" data-lsch-run="${r.id}" ${r.running?'disabled':''}>${ic('play',13)}Jalankan</button> <button class="btn btn-line btn-sm" data-lsch-del="${r.id}" title="Hapus">${ic('trash',13)}</button></td></tr>`}).join('')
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
function liveScheduleAfter(){if(TRIAL.role==='trial')return;lschBind();lschReload()}
