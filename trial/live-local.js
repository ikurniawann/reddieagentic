/* ================= LIVE LOCAL CONNECTION (EPIC-036) =================
   Only on /console, team accounts: pair a PC with Reddie Bridge, choose the
   folders the agent may read, and see what the agent did there. Uses liveApi
   from live-chat.js. Inlined into trial/console.html by
   scripts/build-trial-page.js. */
const LLC={data:null,loaded:false,code:null,codeExp:0,os:null,adding:false,timer:null,known:0};
const LLC_OS={
  mac:{n:'macOS',sh:'Terminal',cmd:(s,c)=>`curl -fsSL ${s}/local/install.sh | sh -s ${c}`},
  win:{n:'Windows',sh:'PowerShell',cmd:(s,c)=>`$env:REDDIE_CODE='${c}'; irm ${s}/local/install.ps1 | iex`},
  linux:{n:'Linux',sh:'Terminal',cmd:(s,c)=>`curl -fsSL ${s}/local/install.sh | sh -s ${c}`}
};
// EPIC-058: what agents may change on one PC, besides reading.
const LLC_PERMS=[
  ['edit','Edit & buat file','Membuat file teks baru dan mengubah isi file (txt, md, csv, json, html). Isi lama disimpan di Sampah Reddie.','doc'],
  ['move','Pindah & ganti nama','Memindahkan atau mengganti nama file dan folder di dalam folder yang diizinkan. Tidak pernah menimpa file lain.','folder'],
  ['delete','Hapus file','Memindahkan file atau folder ke Sampah Reddie di PC itu. Bisa dikembalikan selama 30 hari.','trash'],
  ['browser','Kontrol browser','Agent membuka situs di jendela Chrome/Edge khusus Reddie di PC itu, membaca, klik, mengisi form, dan screenshot. Profilnya terpisah dari browser pribadimu; password tidak pernah diisi agent.','globe']
];
const llcVer=v=>String(v||'0').split('.').map(Number);
const llcOld=(v,want)=>{const a=llcVer(v),b=llcVer(want);for(let i=0;i<3;i++){if((a[i]||0)!==(b[i]||0))return (a[i]||0)<(b[i]||0)}return false};
const llcGuessOs=()=>{const u=navigator.userAgent;return /Windows/i.test(u)?'win':/Mac|iPhone|iPad/i.test(u)?'mac':'linux'};
const llcAgo=ms=>{if(!ms)return '—';const s=Math.round((Date.now()-ms)/1000);return s<60?'baru saja':s<3600?Math.round(s/60)+' menit lalu':s<86400?Math.round(s/3600)+' jam lalu':Math.round(s/86400)+' hari lalu'};
const llcTime=ms=>new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(ms);
const LLC_TOOL={local_status:'Cek status',local_list:'Lihat folder',local_search:'Cari file',local_read:'Baca file',local_copy_to_dataroom:'Salin ke Data Room',local_write:'Edit file',local_move:'Pindah file',local_delete:'Hapus file',local_browser_open:'Buka situs',local_browser_read:'Baca halaman',local_browser_click:'Klik di browser',local_browser_type:'Isi form',local_browser_scroll:'Gulir halaman',local_browser_back:'Kembali',local_browser_screenshot:'Screenshot',local_browser_close:'Tutup browser',perms:'Izin diubah',pair:'PC dipasangkan',unpair:'PC diputuskan',folders:'Folder diubah',agents:'Agent diubah'};

function llcSync(){
  const on=LLC.data&&LLC.data.devices?LLC.data.devices.find(d=>d.online):null;
  S.local.connected=!!on;S.local.host=on?on.name:'';
}
async function llcLoad(){
  try{LLC.data=await liveApi('GET','/api/local')}catch(e){LLC.data={available:false,error:e.message}}
  LLC.loaded=true;llcSync();
}
function llcInstall(){
  const srv=(LLC.data&&LLC.data.server)||location.origin;
  const os=LLC.os||(LLC.os=llcGuessOs());
  const left=Math.max(0,Math.round((LLC.codeExp-Date.now())/60000));
  const cmd=LLC.code?LLC_OS[os].cmd(srv,LLC.code):'';
  // EPIC-047: the agent comes first; the code carries the choice to the new PC.
  const ags=(LLC.data&&LLC.data.agents)||[];
  const pick=LLC.pick;   // undefined = not chosen yet, null = every agent, [keys]
  const picked=pick===null?'Semua agent':(pick||[]).map(k=>(ags.find(a=>a.key===k)||{}).name||k).join(', ');
  const ready=!ags.length||pick===null||(pick&&pick.length);
  const n=ags.length?1:0;
  return `<div class="tabs" style="margin-bottom:16px">${Object.entries(LLC_OS).map(([k,o])=>`<button class="${os===k?'on':''}" data-llc-os="${k}">${o.n}</button>`).join('')}</div>
  ${ags.length?`<div class="row" style="gap:14px;align-items:flex-start;margin-bottom:14px"><div class="ico-box red">${ic('users')}</div><div style="flex:1"><b>1. Pilih agent untuk PC ini</b><div class="hint">${LLC.code?'Kode ini untuk: '+esc(picked)+'.':'Klik agent yang boleh membuka PC ini. Boleh lebih dari satu, dan bisa diubah nanti.'}</div>
    ${LLC.code?'':`<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${llcChip('data-llc-pick="*"',pick===null,null)}${ags.map(a=>llcChip(`data-llc-pick="${esc(a.key)}"`,pick===null||(Array.isArray(pick)&&pick.includes(a.key)),a)).join('')}</div>`}</div></div>`:''}
  <div class="row" style="gap:14px;align-items:flex-start;margin-bottom:14px"><div class="ico-box red">${ic('key')}</div><div style="flex:1"><b>${n+1}. Buat kode pairing</b><div class="hint">${ready?'Kode berlaku 10 menit dan hanya bisa dipakai sekali.':'Klik salah satu agent di langkah 1 dulu.'}</div></div>${LLC.code?`<b class="mono" style="font-size:20px;letter-spacing:2px">${esc(LLC.code)}</b>`:`<button class="btn btn-red btn-sm" id="llcCode" ${ready?'':'disabled style="opacity:.5;cursor:not-allowed"'}>${ic('key',14)}Buat kode</button>`}</div>
  <div class="row" style="gap:14px;align-items:flex-start;margin-bottom:10px"><div class="ico-box red">${ic('term')}</div><div><b>${n+2}. Buka ${LLC_OS[os].sh} di PC itu, tempel perintah ini, tekan Enter</b><div class="hint">Installer memasang Reddie Bridge di folder pengguna (tanpa admin/sudo), lalu menyala otomatis setiap PC hidup.</div></div></div>
  ${LLC.code?`<div class="cmd"><span class="p">${os==='win'?'PS&gt;':'$'}</span><code id="llcCmd" style="white-space:normal;word-break:break-all">${esc(cmd)}</code><button id="llcCp" title="Salin">${ic('copy',16)}</button></div><div class="hint" style="margin-top:6px">Kode kedaluwarsa dalam ${left} menit.</div>`:`<div class="hint" style="padding:12px;border:1px dashed var(--line);border-radius:12px">Perintah muncul di sini setelah kode dibuat.</div>`}
  <div class="row" style="gap:14px;align-items:flex-start;margin:18px 0 0"><div class="ico-box red">${ic('wifi')}</div><div><b>${n+3}. Tunggu PC tampil online</b><div class="hint">${LLC.code?'Menunggu PC terhubung… halaman ini memeriksa otomatis.':'Status berubah sendiri setelah installer selesai.'}</div></div></div>`;
}
function llcDevice(d){
  const i=d.info||{};
  const meter=(l,v,c,txt)=>`<div><div class="row" style="justify-content:space-between;margin-bottom:6px"><span class="hint">${l}</span><b>${txt}</b></div><div class="meter ${c}"><i style="width:${Math.max(0,Math.min(100,v||0))}%"></i></div></div>`;
  return `<div class="card" style="margin-bottom:16px">
    <div class="row" style="gap:16px;flex-wrap:wrap"><div class="ico-box dark" style="width:56px;height:56px;border-radius:18px">${ic('monitor',26)}</div>
      <div style="flex:1;min-width:180px"><b style="font-size:18px">${esc(d.name)}</b><div class="hint">${esc((LLC_OS[d.os]||{n:d.os}).n)}${i.version?' · Reddie Bridge '+esc(i.version):''} · ${d.online?'online':'terakhir terlihat '+llcAgo(d.lastSeen)}</div></div>
      <span class="chip ${d.online?'green':''}"><i class="dot ${d.online?'':'off'}"></i>${d.online?'Online':'Offline'}</span>
      <button class="btn btn-line btn-sm" data-llc-off="${d.id}" style="color:var(--red)">${ic('power',14)}Putuskan</button></div>
    ${d.online&&i.ram!=null?`<div class="grid g3" style="margin-top:18px;gap:14px">${meter('CPU',i.cpu,'',i.cpu==null?'—':Math.round(i.cpu)+'%')}${meter('RAM',i.ram,'green',Math.round(i.ram)+'%')}<div><div class="row" style="justify-content:space-between;margin-bottom:6px"><span class="hint">Disk kosong</span><b>${i.diskFreeGb==null?'—':Math.round(i.diskFreeGb)+' GB'}</b></div></div></div>`:''}
    ${llcAgents(d)}
    ${llcPermsBox(d)}
    <div class="field" style="margin-top:18px"><label>Folder yang boleh dipakai agent</label>
      ${(d.folders.length?d.folders:[]).map((f,k)=>`<div class="cmd" style="margin-bottom:6px;background:var(--surface-2);color:var(--text)"><code style="white-space:normal;word-break:break-all">${esc(f)}</code><button data-llc-rmf="${d.id}:${k}" title="Hapus folder">${ic('trash',15)}</button></div>`).join('')||'<div class="hint" style="margin-bottom:8px">Belum ada folder. Agent tidak bisa membaca apa pun di PC ini.</div>'}
      <div class="row" style="gap:8px;margin-top:8px"><input class="inp mono" id="llcNew${d.id}" placeholder="${d.os==='win'?'C:\\Users\\nama\\Documents\\Kantor':'/Users/nama/Documents/Kantor'}" style="flex:1;min-width:0"><button class="btn btn-line btn-sm" data-llc-addf="${d.id}">${ic('plus',14)}Tambah</button></div>
      <div class="row" style="margin-top:8px"><button class="btn btn-red btn-sm" data-llc-folder="${d.id}" style="flex:0 0 auto" ${d.online?'':'disabled'}>${ic('folder',14)}Pilih folder dari PC ini</button></div>
      <div class="hint" style="margin-top:6px">${d.online?'Jelajahi folder di PC itu lalu pilih, atau tulis path lengkapnya.':'PC ini offline, jadi foldernya belum bisa dijelajahi. Kamu tetap bisa menulis path lengkapnya.'} Seluruh disk atau folder home tidak bisa diizinkan; file tersembunyi, .env, dan kunci (.pem, .key, id_rsa) selalu ditolak.</div></div>
  </div>`;
}
// An agent chip: its avatar in color when chosen, grey when not; "Semua agent" is a shadow.
function llcChip(attr,on,a){
  const ava=a?`<span class="mas">${agentFace({...a,color:a.color||(S.agent&&S.agent.color)||'#c62d22'},on?'happy':'sleep')}</span>`:`<span class="mas llc-shadow"><img src="${LOGO}" alt="" draggable="false"></span>`;
  return `<button type="button" class="chip llc-ag ${on?'green':''}" aria-pressed="${on?'true':'false'}" ${attr}>${ava}${esc(a?a.name:'Semua agent')}<span class="llc-tick" aria-hidden="true">${ic('check',10)}</span></button>`;
}
// EPIC-047: which agents may use this PC. null = every agent.
function llcAgents(d){
  const all=(LLC.data&&LLC.data.agents)||[];
  if(!all.length)return '';
  const on=k=>!d.agents||d.agents.includes(k);
  const names=d.agents?all.filter(a=>d.agents.includes(a.key)).map(a=>a.name):[];
  const note=!d.agents?'Semua agent kamu bisa memakai PC ini, termasuk agent yang nanti dibuat.':names.length?'Hanya '+names.join(', ')+' yang bisa membuka PC ini. Agent lain tidak tahu PC ini ada.':'Belum ada agent yang boleh membuka PC ini. Kamu tetap bisa membukanya dari Data Room.';
  return `<div class="field" style="margin-top:18px"><label>Agent yang boleh memakai PC ini</label>
    <div class="row" style="gap:6px;flex-wrap:wrap">
      ${llcChip(`data-llc-agall="${d.id}"`,!d.agents,null)}
      ${all.map(a=>llcChip(`data-llc-ag="${d.id}" data-k="${esc(a.key)}"`,!d.agents||on(a.key),a)).join('')}
    </div>
    <div class="hint" style="margin-top:6px">${esc(note)}</div></div>`;
}
// EPIC-058: read is always on; edit, move, delete are switched per PC.
function llcPermsBox(d){
  const p=d.perms||{},i=d.info||{},want=(LLC.data&&LLC.data.bridgeVersion)||'1.2.0',pv=(LLC.data&&LLC.data.permVersions)||{};
  // Update when a switched-on permission needs a newer bridge than this PC runs.
  const old=!!i.version&&LLC_PERMS.some(([k])=>p[k]&&llcOld(i.version,pv[k]||want));
  const srv=(LLC.data&&LLC.data.server)||location.origin;
  const upd=(LLC_OS[d.os]||LLC_OS.linux).cmd(srv,'update');
  return `<div class="field" style="margin-top:18px"><label>Yang boleh dilakukan agent di PC ini</label>
    <div class="list-row"><div class="ico-box">${ic('eye',18)}</div><div class="t"><b>Cari & baca file</b><small>Selalu aktif, hanya di folder yang diizinkan</small></div><span class="chip green">${ic('check',12)}Aktif</span></div>
    ${LLC_PERMS.map(([k,t,sub,ico])=>`<div class="list-row"><div class="ico-box">${ic(ico,18)}</div><div class="t"><b>${t}</b><small>${sub}</small></div><button type="button" class="llc-sw ${p[k]?'on':''}" role="switch" aria-checked="${p[k]?'true':'false'}" aria-label="${t}" data-llc-perm="${d.id}" data-k="${k}"><i></i></button></div>`).join('')}
    <div class="hint" style="margin-top:6px">Hanya berlaku saat kamu sendiri yang chat. Orang lain di Telegram atau WhatsApp tetap hanya bisa membaca. Semua aksi tercatat di Aktivitas.</div>
    ${old?`<div class="llc-warn">${ic('shield',16)}Reddie Bridge di PC ini versi ${esc(i.version)}. Perbarui ke ${esc(want)} supaya izin ini berfungsi:</div><div class="cmd" style="margin-top:8px"><span class="p">${d.os==='win'?'PS&gt;':'$'}</span><code style="white-space:normal;word-break:break-all" id="llcUpd${d.id}">${esc(upd)}</code><button data-llc-cpupd="${d.id}" title="Salin">${ic('copy',16)}</button></div>`:''}
  </div>`;
}
function llcCss(){
  if($('#llcCss'))return;
  const st=document.createElement('style');st.id='llcCss';
  st.textContent=`.llc-sw{flex-shrink:0;width:44px;height:26px;border-radius:999px;background:var(--line);position:relative;cursor:pointer;border:0;transition:background .15s}
.llc-sw i{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:left .15s}
.llc-sw.on{background:#22c55e}.llc-sw.on i{left:21px}
.llc-sw:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.llc-warn{display:flex;gap:8px;align-items:center;margin-top:12px;background:var(--amber-soft,#fef3c7);color:var(--amber,#b45309);padding:10px 14px;border-radius:12px;font-weight:600;font-size:13px}`;
  document.head.appendChild(st);
}
async function llcSavePerm(id,k,on){
  try{await liveApi('PUT','/api/local/devices/'+id+'/perms',{perms:{[k]:on}});toast(on?'Izin diaktifkan':'Izin dimatikan');await llcReload()}catch(e){toast(e.message)}
}
async function llcSaveAgents(id,agents){
  try{await liveApi('PUT','/api/local/devices/'+id+'/agents',{agents});toast('Agent PC disimpan');await llcReload()}catch(e){toast(e.message)}
}
function liveLocalPage(){
  const D=LLC.data;
  const head=on=>`<div class="page-h"><div><h2>Local Connection</h2><p>Hubungkan PC kamu supaya agent bisa mencari dan membaca file kerja di folder yang kamu izinkan, saat kamu sendiri yang chat.</p></div><div class="r">${on===undefined?'':`<span class="chip ${on?'green':''}"><i class="dot ${on?'':'off'}"></i>${on?'PC online':'Belum ada PC online'}</span>`}</div></div>`;
  if(!LLC.loaded)return head()+'<div class="card"><div class="empty">Memuat…</div></div>';
  if(!D.available)return head()+`<div class="card"><div class="empty">${esc(D.error||'Local Connection belum diaktifkan di server ini.')}</div></div>`;
  const devs=D.devices||[];
  const on=devs.some(d=>d.online);
  const showInstall=!devs.length||LLC.adding;
  const anyOn=k=>devs.some(d=>d.perms&&d.perms[k]);
  const perms=[['Cari & baca file','Di folder yang diizinkan',true,'folder'],['Salin ke Data Room','Agent menyalin file yang kamu minta ke Data Room',true,'upload'],...LLC_PERMS.map(([k,t,,i])=>[t,'Diatur per PC di atas',anyOn(k),i,true]),['Terminal','Menjalankan perintah di PC',false,'term']];
  const acts=D.actions||[];
  return head(on)+`
  ${showInstall?`<div class="card" style="margin-bottom:16px;max-width:880px"><div class="card-h"><div><h3>${devs.length?'Tambah PC lain':'Pasang Reddie Bridge di PC kamu'}</h3><p>Satu kali saja. Setelah itu PC terhubung otomatis setiap menyala.</p></div>${devs.length?`<div class="r"><button class="btn btn-line btn-sm" id="llcCancel">Tutup</button></div>`:''}</div>${llcInstall()}</div>`:''}
  ${devs.map(llcDevice).join('')}
  ${devs.length&&!LLC.adding&&!(D.maxDevices&&devs.length>=D.maxDevices)?`<button class="btn btn-line" id="llcAdd" style="margin-bottom:16px">${ic('plus')}Tambah PC lain</button>`:''}
  ${D.maxDevices&&devs.length>=D.maxDevices?`<div class="hint" style="margin-bottom:16px">Akun trial bisa menghubungkan ${D.maxDevices} PC. Untuk mengganti PC, klik Putuskan pada PC yang lama.</div>`:''}
  <div class="grid g2">
    <div class="card"><div class="card-h"><div><h3>Izin akses agent</h3><p>Membaca selalu aktif. Edit, pindah, dan hapus kamu nyalakan per PC. Agent tidak pernah menjalankan program lain di PC.</p></div></div>
      ${perms.map(([t,s,o,i,sw])=>`<div class="list-row"><div class="ico-box">${ic(i,18)}</div><div class="t"><b>${t}</b><small>${s}</small></div>${o?`<span class="chip green">${ic('check',12)}Aktif</span>`:sw?'<span class="chip">Mati</span>':'<span class="chip">Segera</span>'}</div>`).join('')}
      <div class="hint" style="margin-top:12px">Coba di Chat: "Cari file proposal di laptopku", "Pindahkan semua invoice ke folder Arsip", "Buka tokopedia.com dan cari harga printer".</div>
    </div>
    <div class="card"><div class="card-h"><div><h3>Aktivitas agent di PC</h3><p>30 terakhir, termasuk yang ditolak</p></div></div>
      ${acts.length?`<div class="tbl-wrap"><table><thead><tr><th>Waktu</th><th>Aksi</th><th>Target</th><th></th></tr></thead><tbody>${acts.map(a=>`<tr><td class="hint" style="white-space:nowrap">${llcTime(a.at)}</td><td>${esc(LLC_TOOL[a.tool]||a.tool)}</td><td class="mono" style="font-size:12px;word-break:break-all">${esc(a.target||'')}</td><td>${a.ok?`<span class="chip green">OK</span>`:`<span class="chip amber" title="${esc(a.detail||'')}">Ditolak</span>`}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Belum ada aktivitas.</div>'}
    </div>
  </div>`;
}
function llcPaint(){if(page==='local'){$('#content').innerHTML=liveLocalPage();llcBind()}}
async function llcReload(){await llcLoad();llcPaint();renderNav()}
async function llcSaveFolders(id,folders){
  try{await liveApi('PUT','/api/local/devices/'+id+'/folders',{folders});toast('Folder disimpan');await llcReload()}catch(e){toast(e.message)}
}
function llcBind(){
  llcCss();
  document.querySelectorAll('[data-llc-perm]').forEach(b=>b.onclick=()=>{
    const id=Number(b.dataset.llcPerm),k=b.dataset.k,d=LLC.data.devices.find(x=>x.id===id);if(!d)return;
    const on=!(d.perms&&d.perms[k]);
    if(on&&k==='delete'&&!confirm('Izinkan agent menghapus file di '+d.name+'? File yang dihapus masuk Sampah Reddie di PC itu dan bisa dikembalikan selama 30 hari.'))return;
    if(on&&k==='browser'&&!confirm('Izinkan agent mengendalikan browser di '+d.name+'? Agent membuka jendela Chrome/Edge khusus Reddie, bukan browser pribadimu. Situs yang perlu login: kamu login sendiri di jendela itu.'))return;
    llcSavePerm(id,k,on);
  });
  document.querySelectorAll('[data-llc-cpupd]').forEach(b=>b.onclick=()=>{const c=$('#llcUpd'+b.dataset.llcCpupd);if(c)copyText(c.innerText)});
  document.querySelectorAll('[data-llc-os]').forEach(b=>b.onclick=()=>{LLC.os=b.dataset.llcOs;llcPaint()});
  document.querySelectorAll('[data-llc-pick]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.llcPick;
    if(k==='*')LLC.pick=LLC.pick===null?undefined:null;
    else{const cur=Array.isArray(LLC.pick)?LLC.pick:[];LLC.pick=cur.includes(k)?cur.filter(x=>x!==k):[...cur,k]}
    llcPaint();
  });
  const c=$('#llcCode');if(c)c.onclick=async()=>{if(c.disabled)return;c.disabled=true;const ags=(LLC.data&&LLC.data.agents)||[];try{const r=await liveApi('POST','/api/local/pair',ags.length?{agents:LLC.pick===undefined?null:LLC.pick}:{});LLC.code=r.code;LLC.codeExp=r.expiresAt;LLC.known=(LLC.data.devices||[]).length;llcPaint()}catch(e){toast(e.message);c.disabled=false}};
  const cp=$('#llcCp');if(cp)cp.onclick=()=>copyText($('#llcCmd').innerText);
  const add=$('#llcAdd');if(add)add.onclick=()=>{LLC.adding=true;LLC.code=null;LLC.pick=undefined;llcPaint()};
  const cancel=$('#llcCancel');if(cancel)cancel.onclick=()=>{LLC.adding=false;LLC.code=null;LLC.pick=undefined;llcPaint()};
  document.querySelectorAll('[data-llc-off]').forEach(b=>b.onclick=async()=>{
    const d=LLC.data.devices.find(x=>x.id===Number(b.dataset.llcOff));
    if(!d||!confirm('Putuskan '+d.name+'? Agent tidak bisa lagi membaca file di PC ini, dan Reddie Bridge di PC itu berhenti.'))return;
    try{await liveApi('DELETE','/api/local/devices/'+d.id,{});toast(d.name+' diputuskan');await llcReload()}catch(e){toast(e.message)}
  });
  document.querySelectorAll('[data-llc-agall]').forEach(b=>b.onclick=()=>{
    const d=LLC.data.devices.find(x=>x.id===Number(b.dataset.llcAgall));if(!d||!d.agents)return;
    llcSaveAgents(d.id,null);
  });
  document.querySelectorAll('[data-llc-ag]').forEach(b=>b.onclick=()=>{
    const d=LLC.data.devices.find(x=>x.id===Number(b.dataset.llcAg));if(!d)return;
    const k=b.dataset.k;
    // From "every agent", a click picks only this one; after that it toggles.
    const cur=d.agents||[];
    llcSaveAgents(d.id,!d.agents?[k]:cur.includes(k)?cur.filter(x=>x!==k):[...cur,k]);
  });
  document.querySelectorAll('[data-llc-rmf]').forEach(b=>b.onclick=()=>{
    const [id,k]=b.dataset.llcRmf.split(':').map(Number);const d=LLC.data.devices.find(x=>x.id===id);if(!d)return;
    llcSaveFolders(id,d.folders.filter((_,j)=>j!==k));
  });
  document.querySelectorAll('[data-llc-folder]').forEach(b=>b.onclick=()=>{LLP.data=null;llpOpen(Number(b.dataset.llcFolder),'')});
  document.querySelectorAll('[data-llc-addf]').forEach(b=>b.onclick=()=>{
    const id=Number(b.dataset.llcAddf);const d=LLC.data.devices.find(x=>x.id===id);const inp=$('#llcNew'+id);
    const v=inp&&inp.value.trim();if(!d||!v)return;
    llcSaveFolders(id,[...d.folders,v]);
  });
}
/* EPIC-072: pick a folder by browsing the PC (folder names inside the home folder only). */
const LLP={id:null,data:null,error:null,busy:false,seq:0};
async function llpOpen(id,p){
  const seq=++LLP.seq;LLP.id=id;LLP.busy=true;LLP.error=null;llpPaint();
  try{const d=await liveApi('GET','/api/local/devices/'+id+'/dirs?path='+encodeURIComponent(p||''));if(seq!==LLP.seq)return;LLP.data=d}
  catch(e){if(seq!==LLP.seq)return;LLP.error=e.message}
  LLP.busy=false;llpPaint();
}
function llpPaint(){
  const dev=(LLC.data&&LLC.data.devices||[]).find(x=>x.id===LLP.id);if(!dev)return;
  const d=LLP.data,srv=(LLC.data&&LLC.data.server)||location.origin;
  const has=d&&dev.folders.some(f=>f.replace(/[\\/]+$/,'').toLowerCase()===d.path.toLowerCase());
  const body=LLP.error?`<div class="lad-att" style="color:var(--amber);margin:8px 0">${esc(LLP.error)}</div>${/Perbarui/.test(LLP.error)?`<p class="hint">Jalankan perintah ini di ${esc((LLC_OS[dev.os]||LLC_OS.linux).sh)} PC itu, lalu coba lagi:</p><div class="cmd"><code>${esc((LLC_OS[dev.os]||LLC_OS.linux).cmd(srv,'update'))}</code></div>`:''}`
    :!d?'<div class="hint" style="padding:18px 0">Membaca folder di PC…</div>'
    :`<div class="llp-path"><button class="btn btn-ghost btn-sm" id="llpUp" ${d.parent?'':'disabled'} aria-label="Naik satu folder"><span style="display:inline-flex;transform:rotate(180deg)">${ic('arrow',14)}</span>Naik</button><code title="${esc(d.path)}">${esc(d.path)}</code></div>
      <div class="llp-list" ${LLP.busy?'aria-busy="true"':''}>${d.dirs.length?d.dirs.map((n,i)=>`<button class="llp-row" data-llp="${i}">${ic('folder',16)}<span>${esc(n)}</span>${ic('arrow',13)}</button>`).join(''):'<div class="hint" style="padding:14px 4px">Tidak ada folder di dalam sini.</div>'}</div>
      ${d.truncated?'<p class="hint">Hanya 500 folder pertama yang ditampilkan.</p>':''}
      <p class="hint" style="margin-top:10px">${d.home?'Folder pengguna sendiri tidak bisa diizinkan seluruhnya. Buka salah satu folder di dalamnya.':has?'Folder ini sudah diizinkan.':'Agent akan bisa mencari dan membaca file di folder ini dan semua folder di dalamnya.'}</p>`;
  modal(`<h3>Pilih folder di ${esc(dev.name)}</h3><p class="sub">Hanya nama folder yang ditampilkan. Folder tersembunyi dan folder sistem tidak muncul.</p>${body}
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="llpGo" ${d&&!d.home&&!has&&!LLP.error&&!LLP.busy?'':'disabled'}>${ic('check',15)}Izinkan folder ini</button></div>`);
  if(!d||LLP.error)return;
  const up=$('#llpUp');if(up)up.onclick=()=>llpOpen(LLP.id,d.parent);
  document.querySelectorAll('[data-llp]').forEach(b=>b.onclick=()=>llpOpen(LLP.id,d.path+(d.path.endsWith(d.sep)?'':d.sep)+d.dirs[Number(b.dataset.llp)]));
  $('#llpGo').onclick=()=>{closeModal();llcSaveFolders(LLP.id,[...dev.folders,d.path])};
}
function liveLocalAfter(){
  llcBind();
  if(!LLC.loaded)llcReload();
  clearInterval(LLC.timer);
  LLC.timer=setInterval(async()=>{
    if(page!=='local'){clearInterval(LLC.timer);return}
    if(document.activeElement&&document.activeElement.tagName==='INPUT')return;   // do not wipe a path being typed
    await llcLoad();
    const n=(LLC.data.devices||[]).length;
    if(LLC.code&&n>LLC.known){LLC.code=null;LLC.adding=false;LLC.pick=undefined;toast('PC terhubung')}
    llcPaint();renderNav();
  },LLC.code?3000:6000);
}
if(TRIAL.live)setTimeout(()=>{llcLoad().then(()=>{try{renderNav()}catch(e){}})},600);
