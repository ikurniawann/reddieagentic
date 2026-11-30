/* ================= LIVE DATA ROOM (EPIC-029) =================
   Only on /console: the Data Room lists the files the agents hold (one folder
   per agent on the server), uploads into them, and hands a file to the agent
   in the Console chat. Uses liveApi and liveAsk from live-chat.js.
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const LDR={files:[],folders:[],loaded:false,folder:'Semua',busy:0};
// Folder name from the server's list (EPIC-032); an unknown id falls back to the id itself.
const ldrName=id=>{const f=LDR.folders.find(x=>x.id===id);return f?f.name:String(id).charAt(0).toUpperCase()+String(id).slice(1)};
const ldrExt=n=>{const e=(String(n).split('.').pop()||'').toUpperCase();return e.startsWith('XLS')?'XLS':e.startsWith('DOC')?'DOC':e.startsWith('PPT')?'PPT':['PNG','JPG','JPEG','WEBP','GIF','BMP'].includes(e)?'IMG':['PDF','CSV'].includes(e)?e:'TXT'};
const ldrSize=b=>b>=1e9?(b/1e9).toFixed(1)+' GB':b>=1e6?(b/1e6).toFixed(1)+' MB':Math.max(1,Math.round(b/1e3))+' KB';
const ldrDate=ms=>new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short'}).format(ms);
// Team: the console agent's folder. Trial: its first own folder (EPIC-034).
const ldrTarget=()=>LDR.folder!=='Semua'?LDR.folder:TRIAL.role==='trial'?((LDR.folders[0]||{}).id||null):TRIAL.agentId;
function liveDataPage(){
  ldrDriveCss();
  if(LDR.folder===LDR_PC)return ldrPcPage();
  if(ldrMobile())return ldrDrivePage();
  const list=LDR.files.filter(f=>LDR.folder==='Semua'||f.agentId===LDR.folder).sort((a,b)=>b.modified-a.modified);
  const total=LDR.files.reduce((s,f)=>s+f.size,0);
  const maxMb=Math.round((TRIAL.maxUpload||10485760)/1048576);
  const rows=!LDR.loaded?'<tr><td colspan="8" class="empty">Memuat file…</td></tr>'
    :list.length?list.map(f=>`<tr><td><div class="row"><span class="ftype" style="background:${FT[ldrExt(f.originalName)]||'#52525b'}">${ldrExt(f.originalName)}</span><b style="font-weight:600;word-break:break-all">${esc(f.originalName)}</b></div></td><td>${esc(ldrName(f.agentId))}</td><td><span class="chip">${ic(f.source==='agent'?'bot':'upload',12)}${f.source==='agent'?'Dibuat agent':'Upload'}</span></td><td>${esc(f.owner?f.owner.displayName:'—')}</td><td class="hint">${ldrSize(f.size)}</td><td>${f.private?'<span class="chip amber">'+ic('lock',12)+'Privat</span>':'<span class="chip green">Tim</span>'}</td><td class="hint">${ldrDate(f.modified)}</td><td style="text-align:right;white-space:nowrap"><a class="btn btn-line btn-sm" href="/api/agents/${encodeURIComponent(f.agentId)}/files/${encodeURIComponent(f.name)}?download=1" title="Unduh">${ic('download',13)}</a> <button class="btn btn-line btn-sm" data-ldr-ask="${esc(f.agentId)}/${esc(f.name)}">${ic('chat',13)}Tanya agent</button>${f.canDelete?` <button class="btn btn-line btn-sm" data-ldr-del="${esc(f.agentId)}/${esc(f.name)}" title="Hapus">${ic('trash',13)}</button>`:''}</td></tr>`).join('')
    :`<tr><td colspan="8" class="empty">${LDR.folder==='Semua'?'Belum ada file. Unggah file pertama di kotak di atas.':'Folder '+esc(ldrName(LDR.folder))+' masih kosong.'}</td></tr>`;
  return `<div class="page-h"><div><h2>Data Room</h2><p>File kerja yang bisa dibaca dan dibuat agent. Satu folder per agent; file privat hanya terlihat oleh pemiliknya.</p></div><div class="r"><button class="btn btn-red" id="ldrUp">${ic('upload')}Upload</button></div></div>
  <div class="grid g-main" style="margin-bottom:16px">
    <div class="card"><div class="drop" id="ldrDrop">${ic('upload')}<div><b>${LDR.busy?'Mengunggah '+LDR.busy+' file…':'Tarik & lepas file ke sini'}</b></div><div class="hint" style="margin-top:4px">Masuk ke folder ${esc(ldrTarget()?ldrName(ldrTarget()):'(buat folder dulu)')} · PDF, DOCX, XLSX, CSV, gambar, teks · maks ${maxMb} MB per file</div></div><input type="file" id="ldrInp" multiple hidden></div>
    <div class="card"><div class="card-h"><div><h3>Penyimpanan</h3><p>Di server agenticreddie</p></div></div>
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><b style="font-size:22px">${ldrSize(total)}</b><span class="hint">terpakai</span></div>
      <div class="grid g3" style="margin-top:16px;gap:8px">${[['File',LDR.files.length],['Dibuat agent',LDR.files.filter(f=>f.source==='agent').length],['Privat',LDR.files.filter(f=>f.private).length]].map(([l,v])=>`<div style="background:var(--surface-2);border-radius:12px;padding:10px"><small class="hint">${l}</small><b style="display:block;font-size:15px">${v}</b></div>`).join('')}</div>
    </div>
  </div>
  <div class="card">
    <div class="card-h" style="flex-wrap:wrap;gap:10px"><div class="folder-chips">${[{id:'Semua',name:'Semua'},...LDR.folders].map(f=>`<button class="${f.id===LDR.folder?'on':''}" data-ldr-folder="${esc(f.id)}" title="${f.kind==='agent'?'Folder agent':f.kind==='team'?'Folder agent tim':f.kind==='custom'?'Folder buatan tim':''}">${ic(f.kind==='agent'||f.kind==='team'?'bot':'folder')}${esc(f.name)}</button>`).join('')}${ldrPcChip()}<button data-ldr-newfolder="1">${ic('plus')}Folder baru</button></div>
    ${(()=>{const f=LDR.folders.find(x=>x.id===LDR.folder);return f&&f.canEdit?`<div class="r" style="margin-left:auto;display:flex;gap:6px"><button class="btn btn-line btn-sm" id="ldrRen">${ic('gear',13)}Ubah nama</button><button class="btn btn-line btn-sm" id="ldrRm">${ic('trash',13)}Hapus folder</button></div>`:''})()}</div>
    <div class="tbl-wrap"><table><thead><tr><th>Nama file</th><th>Folder</th><th>Sumber</th><th>Pemilik</th><th>Ukuran</th><th>Akses</th><th>Diubah</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
  </div>`;
}
async function ldrLoad(){
  const d=await liveApi('GET','/api/dataroom/folders');
  LDR.folders=d.folders||[];
  if(LDR.folder!=='Semua'&&LDR.folder!=='__pc'&&!LDR.folders.some(f=>f.id===LDR.folder))LDR.folder='Semua';
  const per=await Promise.all(LDR.folders.map(f=>liveApi('GET','/api/agents/'+encodeURIComponent(f.id)+'/files').then(r=>(r.files||[]).map(x=>Object.assign({agentId:f.id},x))).catch(()=>[])));
  LDR.files=per.flat();LDR.loaded=true;
}
function ldrPaint(){if(page==='data'){$('#content').innerHTML=liveDataPage();ldrBind()}}
async function ldrReload(){try{await ldrLoad()}catch(e){LDR.loaded=true;toast(e.message)}ldrPaint()}
async function ldrUpload(files){
  const agent=ldrTarget();let ok=0;
  if(!agent){toast('Buat folder atau agent dulu, lalu unggah ke sana.');return}
  LDR.busy=files.length;ldrPaint();
  for(const f of files){
    try{
      const r=await fetch('/upload',{method:'POST',credentials:'same-origin',headers:{'X-Upload-Name':encodeURIComponent(f.name),'X-Upload-Agent':agent,'Content-Type':f.type||'application/octet-stream'},body:f});
      const d=await r.json().catch(()=>({}));
      if(r.status===401){location.href='/login';return}
      if(!r.ok||!d.path)throw new Error(d.error||(r.status===413?'File terlalu besar':'Upload gagal'));
      ok++;
    }catch(e){toast(f.name+': '+e.message)}
    LDR.busy--;
  }
  if(ok)toast(ok+' file diunggah ke folder '+ldrName(agent));
  await ldrReload();
}
const ldrFind=key=>{const i=key.indexOf('/');return LDR.files.find(f=>f.agentId===key.slice(0,i)&&f.name===key.slice(i+1))};
function ldrBind(){
  const all=s=>document.querySelectorAll(s);
  all('[data-ldr-folder]').forEach(b=>b.onclick=()=>{LDR.folder=b.dataset.ldrFolder;ldrPaint();if(LDR.folder===LDR_PC&&!LDR.pc.data)ldrPcOpen('')});
  ldrPcBind();
  const nf=document.querySelector('[data-ldr-newfolder]');if(nf)nf.onclick=()=>ldrFolderModal(null);
  const ren=$('#ldrRen');if(ren)ren.onclick=()=>ldrFolderModal(LDR.folders.find(x=>x.id===LDR.folder));
  const rm=$('#ldrRm');if(rm)rm.onclick=()=>{const f=LDR.folders.find(x=>x.id===LDR.folder);if(!f)return;
    modal(`<h3>Hapus folder ${esc(f.name)}?</h3><p class="sub">Hanya folder kosong yang bisa dihapus. File tidak pernah ikut terhapus.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="ldrRmGo">${ic('trash',15)}Hapus folder</button></div>`);
    $('#ldrRmGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/dataroom/folders/'+encodeURIComponent(f.id));LDR.folder='Semua';toast('Folder dihapus')}catch(e){toast(e.message)}ldrReload()}};
  const inp=$('#ldrInp'),drop=$('#ldrDrop'),up=$('#ldrUp');
  if(up)up.onclick=()=>inp.click();
  if(drop){
    drop.onclick=()=>inp.click();
    drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
    drop.ondragleave=()=>drop.classList.remove('over');
    drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');if(e.dataTransfer.files.length)ldrUpload([...e.dataTransfer.files])};
  }
  if(inp)inp.onchange=()=>{if(inp.files.length)ldrUpload([...inp.files]);inp.value=''};
  all('[data-ldr-ask]').forEach(b=>b.onclick=()=>{const f=ldrFind(b.dataset.ldrAsk);if(!f)return;
    liveAsk('Baca file "'+f.originalName+'" lalu ringkas isinya dalam poin-poin singkat.',[{name:f.originalName,size:f.size,path:f.path}])});
  all('[data-ldr-del]').forEach(b=>b.onclick=()=>{const f=ldrFind(b.dataset.ldrDel);if(!f)return;
    modal(`<h3>Hapus file?</h3><p class="sub">"${esc(f.originalName)}" dihapus dari folder ${esc(ldrName(f.agentId))}. Tidak bisa dibatalkan.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="ldrDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#ldrDelGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/agents/'+encodeURIComponent(f.agentId)+'/files/'+encodeURIComponent(f.name));toast('File dihapus')}catch(e){toast(e.message)}ldrReload()}});
}
function liveDataAfter(){ldrBind();ldrReload();if(TRIAL.role!=='trial'&&!LLC.loaded)llcLoad().then(()=>{if(page==='data')ldrPaint()})}
// New folder, or rename one (EPIC-032).
function ldrFolderModal(f){
  modal(`<h3>${f?'Ubah nama folder':'Folder baru'}</h3><p class="sub">${f?'Isi folder tidak berubah.':'Folder untuk mengelompokkan file kerja. Agent bisa membaca file di folder mana pun.'}</p>
  <div class="field"><label>Nama folder</label><input class="inp" id="ldrFN" maxlength="40" value="${esc(f?f.name:'')}" placeholder="mis. Kontrak Klien"></div>
  <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="ldrFSave">${f?'Simpan':'Buat folder'}</button></div>`);
  const inp=$('#ldrFN');inp.focus();
  const save=async()=>{const name=inp.value.trim();if(!name){inp.focus();return}
    try{const r=f?await liveApi('PATCH','/api/dataroom/folders/'+encodeURIComponent(f.id),{name}):await liveApi('POST','/api/dataroom/folders',{name});LDR.folder=r.folder.id}catch(e){toast(e.message);return}
    closeModal();toast(f?'Nama folder diubah':'Folder dibuat');ldrReload()};
  $('#ldrFSave').onclick=save;inp.onkeydown=e=>{if(e.key==='Enter')save()};
}

/* ---------- PC saya (EPIC-038) ----------
   The signed-in user's own PC through Reddie Bridge: browse and search the
   allowed folders, open or download a file, copy it into a Data Room folder
   (through /upload, so masking and size limits apply), or ask the agent.
   Files stay on the PC; nothing here writes to it. Team accounts only. */
const LDR_PC='__pc';
LDR.pc={path:'',data:null,loading:false,error:null,q:'',results:null};
const ldrPcAvail=()=>TRIAL.role!=='trial'&&typeof LLC!=='undefined'&&LLC.data&&LLC.data.available&&(LLC.data.devices||[]).length>0;
function ldrPcChip(){
  if(!ldrPcAvail())return '';
  const on=(LLC.data.devices||[]).some(d=>d.online);
  return `<button class="${LDR.folder===LDR_PC?'on':''}" data-ldr-folder="${LDR_PC}" title="File di PC kamu lewat Local Connection">${ic('monitor')}PC saya${on?'':' (offline)'}</button>`;
}
const ldrPcUrl=(p,dl)=>'/api/local/file?path='+encodeURIComponent(p)+(dl?'&download=1':'');
async function ldrPcOpen(p){
  const P=LDR.pc;P.loading=true;P.error=null;P.results=null;P.q='';ldrPaint();
  try{P.data=await liveApi('GET','/api/local/browse?path='+encodeURIComponent(p));P.path=p}catch(e){P.error=e.message}
  P.loading=false;ldrPaint();
}
async function ldrPcSearch(q){
  const P=LDR.pc;if(!q){P.results=null;ldrPaint();return}
  P.loading=true;P.error=null;P.q=q;ldrPaint();
  try{P.results=await liveApi('GET','/api/local/search?q='+encodeURIComponent(q))}catch(e){P.error=e.message}
  P.loading=false;ldrPaint();
}
async function ldrPcCopy(it){
  const opts=LDR.folders;
  if(!opts.length){toast('Buat folder Data Room dulu.');return}
  modal(`<h3>Salin ke Data Room</h3><p class="sub">"${esc(it.name)}" disalin dari PC ke folder di server. File di PC tidak berubah.</p>
  <div class="field"><label>Folder tujuan</label><select class="inp" id="pcDest">${opts.map(f=>`<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select></div>
  <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="pcCopyGo">${ic('upload',15)}Salin</button></div>`);
  $('#pcCopyGo').onclick=async()=>{
    const dest=$('#pcDest').value;closeModal();toast('Menyalin '+it.name+'…');
    try{
      const r=await fetch(ldrPcUrl(it.path,1),{credentials:'same-origin'});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||'Gagal mengambil file dari PC')}
      const blob=await r.blob();
      const u=await fetch('/upload',{method:'POST',credentials:'same-origin',headers:{'X-Upload-Name':encodeURIComponent(it.name),'X-Upload-Agent':dest,'Content-Type':blob.type||'application/octet-stream'},body:blob});
      const d=await u.json().catch(()=>({}));
      if(!u.ok||!d.path)throw new Error(d.error||(u.status===413?'File terlalu besar':'Upload gagal'));
      toast(it.name+' disalin ke folder '+ldrName(dest));
      await ldrLoad();
    }catch(e){toast(e.message)}
  };
}
/* ---------- Drive-style list (mobile Data Room, and "PC saya") ---------- */
const ldrMobile=()=>window.matchMedia('(max-width:760px)').matches;
function ldrDriveCss(){
  if(!P.dots)P.dots='<circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/>';
  if(document.getElementById('drvCss'))return;
  const st=document.createElement('style');st.id='drvCss';
  st.textContent=`.drv-search{display:flex;align-items:center;gap:10px;background:var(--surface-2);border-radius:999px;padding:0 16px;height:48px;margin-bottom:12px}
.drv-search input{flex:1;border:0;background:transparent;font:inherit;font-size:15px;color:var(--text);outline:none;min-width:0}
.drv-chips{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;margin-bottom:6px;scrollbar-width:none}.drv-chips::-webkit-scrollbar{display:none}
.drv-chips button{flex-shrink:0;display:flex;gap:6px;align-items:center;padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:var(--surface);font-size:13px;font-weight:600;white-space:nowrap}
.drv-chips button.on{background:var(--sb);color:#fff;border-color:var(--sb)}
.drv-bar{display:flex;align-items:center;gap:8px;min-height:40px;margin:4px 0 2px;color:var(--muted);font-size:13px}
.drv-bar b{color:var(--text);font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.drv-row{display:flex;align-items:center;gap:14px;padding:10px 2px;border-bottom:1px solid var(--line);cursor:pointer}
.drv-row:last-child{border-bottom:0}
.drv-ic{width:40px;height:40px;border-radius:10px;flex-shrink:0;display:grid;place-items:center;color:#fff;font-size:10.5px;font-weight:800;letter-spacing:.3px}
.drv-ic.dir{background:var(--surface-2);color:var(--muted)}
.drv-t{flex:1;min-width:0}.drv-t b{display:block;font-weight:600;font-size:14.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.drv-t small{display:block;color:var(--muted);font-size:12.5px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.drv-more{width:40px;height:40px;border-radius:999px;display:grid;place-items:center;flex-shrink:0;color:var(--muted)}
.drv-more:hover{background:var(--surface-2)}
.drv-fab{position:fixed;right:20px;bottom:calc(104px + env(safe-area-inset-bottom));z-index:30;display:flex;align-items:center;gap:8px;height:56px;padding:0 20px;border-radius:18px;background:var(--red);color:#fff;font-weight:700;box-shadow:0 10px 28px rgba(198,45,34,.35)}
.drv-sheet{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}
.drv-sheet .pn{width:100%;max-width:560px;background:var(--surface);border-radius:22px 22px 0 0;padding:10px 8px calc(14px + env(safe-area-inset-bottom));max-height:80vh;overflow:auto}
.drv-sheet .grab{width:40px;height:4px;border-radius:9px;background:var(--line);margin:4px auto 10px}
.drv-sheet .hd{display:flex;align-items:center;gap:12px;padding:6px 14px 12px;border-bottom:1px solid var(--line);margin-bottom:6px}
.drv-sheet .hd b{font-size:15px;word-break:break-word}
.drv-sheet .it{display:flex;align-items:center;gap:18px;width:100%;padding:14px 16px;border-radius:12px;font-size:15px;color:var(--text);text-decoration:none;text-align:left}
.drv-sheet .it:hover{background:var(--surface-2)}.drv-sheet .it.danger{color:var(--red)}`;
  document.head.appendChild(st);
}
const ldrIcon=(name,dir)=>{if(dir)return `<span class="drv-ic dir">${ic('folder',20)}</span>`;const e=ldrExt(name);return `<span class="drv-ic" style="background:${FT[e]||'#52525b'}">${e}</span>`};
function ldrRow(i,name,sub,dir,kind){
  return `<div class="drv-row" data-drv="${kind}:${i}">${ldrIcon(name,dir)}<div class="drv-t"><b>${esc(name)}</b><small>${esc(sub)}</small></div>${dir?'':`<button class="drv-more" data-drv-more="${kind}:${i}" title="Lainnya">${ic('dots',18)}</button>`}</div>`;
}
// A bottom sheet of actions for one item (Google Drive style).
function ldrSheet(head,actions){
  const el=document.createElement('div');el.className='drv-sheet';
  el.innerHTML=`<div class="pn"><div class="grab"></div><div class="hd">${head}</div>${actions.map((a,i)=>a.href?`<a class="it${a.danger?' danger':''}" href="${a.href}" ${a.blank?'target="_blank" rel="noopener"':''} data-i="${i}">${ic(a.icon,20)}${esc(a.label)}</a>`:`<button class="it${a.danger?' danger':''}" data-i="${i}">${ic(a.icon,20)}${esc(a.label)}</button>`).join('')}</div>`;
  const close=()=>el.remove();
  el.onclick=e=>{if(e.target===el){close();return}const b=e.target.closest('[data-i]');if(!b)return;const a=actions[+b.dataset.i];close();if(a.fn)a.fn()};
  document.body.appendChild(el);
}
function ldrChipsHtml(){
  return [{id:'Semua',name:'Semua'},...LDR.folders].map(f=>`<button class="${f.id===LDR.folder?'on':''}" data-ldr-folder="${esc(f.id)}">${ic(f.kind==='agent'||f.kind==='team'?'bot':'folder',15)}${esc(f.name)}</button>`).join('')
    +(ldrPcAvail()?`<button class="${LDR.folder===LDR_PC?'on':''}" data-ldr-folder="${LDR_PC}">${ic('monitor',15)}PC saya</button>`:'')
    +`<button data-ldr-newfolder="1">${ic('plus',15)}Folder</button>`;
}

/* Data Room on a phone: Drive-like list of the server's files. */
LDR.q='';
function ldrDrivePage(){
  const q=LDR.q.toLowerCase();
  const list=LDR.files.filter(f=>(LDR.folder==='Semua'||f.agentId===LDR.folder)&&(!q||f.originalName.toLowerCase().includes(q))).sort((a,b)=>b.modified-a.modified);
  LDR.view=list;
  const rows=!LDR.loaded?'<div class="empty">Memuat file…</div>'
    :list.length?list.map((f,i)=>ldrRow(i,f.originalName,[LDR.folder==='Semua'?ldrName(f.agentId):'',ldrSize(f.size),ldrDate(f.modified),f.private?'Privat':''].filter(Boolean).join(' · '),false,'f')).join('')
    :`<div class="empty">${q?'Tidak ada file yang cocok.':LDR.folder==='Semua'?'Belum ada file. Ketuk Upload untuk menambah.':'Folder ini masih kosong.'}</div>`;
  const f=LDR.folders.find(x=>x.id===LDR.folder);
  return `<div class="drv-search">${ic('search',18)}<input id="drvQ" placeholder="Cari di Data Room" value="${esc(LDR.q)}"></div>
  <div class="drv-chips">${ldrChipsHtml()}</div>
  <div class="drv-bar"><b>${esc(LDR.folder==='Semua'?'Semua file':f?f.name:'')}</b><span style="margin-left:auto">${list.length} file</span>${f&&f.canEdit?`<button class="drv-more" id="drvFolderMore">${ic('dots',18)}</button>`:''}</div>
  <div class="card" style="padding:4px 14px">${rows}</div>
  ${LDR.busy?`<div class="hint" style="margin-top:10px">Mengunggah ${LDR.busy} file…</div>`:''}
  <button class="drv-fab" id="drvUp">${ic('plus',20)}Upload</button><input type="file" id="ldrInp" multiple hidden>`;
}

/* "PC saya": the user's own PC, Drive-style on every screen. */
function ldrPcPage(){
  const P=LDR.pc;const dev=(LLC.data&&LLC.data.devices||[]).find(d=>d.online);
  const roots=P.data&&P.data.folders;
  const items=P.results?P.results.results:P.data?(roots?roots.map(f=>({name:f.split(/[\\/]/).filter(Boolean).pop()||f,path:f,type:'folder',root:true})):P.data.items||[]):[];
  P.view=items;
  const here=P.results?`Hasil "${P.q}"`:P.path?(P.path.split(/[\\/]/).filter(Boolean).pop()||P.path):'PC saya';
  const rows=P.loading?'<div class="empty">Membaca PC…</div>':items.length?items.map((it,i)=>{
    const dir=it.type==='folder';
    const sub=it.root?it.path:P.results?it.path:dir?'Folder':[it.size!=null?ldrSize(it.size):'',it.modified?it.modified.slice(0,10):''].filter(Boolean).join(' · ');
    return ldrRow(i,it.name,sub,dir,'p')}).join(''):'<div class="empty">Kosong.</div>';
  return `${ldrMobile()?'':`<div class="page-h"><div><h2>Data Room</h2><p>PC saya: file tetap tinggal di PC kamu. Kamu dan agent bisa membacanya selama PC online; salin ke Data Room kalau perlu dipakai tim atau saat PC mati.</p></div><div class="r"><button class="btn btn-line" data-go="local">${ic('monitor')}Local Connection</button></div></div>`}
  <div class="drv-search">${ic('search',18)}<input id="pcQ" placeholder="Cari di PC saya" value="${esc(P.q)}" ${dev?'':'disabled'}>${P.results?`<button class="drv-more" id="pcQX" title="Tutup hasil">${ic('x',16)}</button>`:''}</div>
  <div class="drv-chips">${ldrChipsHtml()}</div>
  ${!dev?`<div class="card"><div class="empty">PC kamu sedang offline. Nyalakan PC dan pastikan Reddie Bridge berjalan, lalu buka tab ini lagi.<div style="margin-top:12px"><button class="btn btn-line btn-sm" data-go="local">${ic('monitor',14)}Local Connection</button></div></div></div>`:`
  <div class="drv-bar">${P.path||P.results?`<button class="drv-more" data-pc-up="1" title="Kembali">${ic('chevL',18)}</button>`:''}<b>${esc(here)}</b><span class="chip green" style="margin-left:auto;flex-shrink:0"><i class="dot"></i>${esc(dev.name)}</span></div>
  ${P.error?`<div class="hint" style="color:var(--red);margin:6px 0">${esc(P.error)}</div>`:''}
  ${P.results&&!P.results.complete?'<div class="hint" style="margin:4px 0">Pencarian dibatasi; persempit kata kuncinya.</div>':''}
  <div class="card" style="padding:4px 14px">${rows}</div>`}`;
}
function ldrPcActions(it){
  ldrSheet(`${ldrIcon(it.name,false)}<b>${esc(it.name)}</b>`,[
    {icon:'eye',label:'Lihat',href:ldrPcUrl(it.path),blank:true},
    {icon:'download',label:'Unduh',href:ldrPcUrl(it.path,1)},
    {icon:'chat',label:'Tanya agent',fn:()=>liveAsk('Baca file di PC saya: '+it.path+' lalu ringkas isinya dalam poin-poin singkat.',[])},
    {icon:'upload',label:'Salin ke Data Room',fn:()=>ldrPcCopy(it)}]);
}
function ldrFileActions(f){
  const acts=[{icon:'download',label:'Unduh',href:'/api/agents/'+encodeURIComponent(f.agentId)+'/files/'+encodeURIComponent(f.name)+'?download=1'},
    {icon:'chat',label:'Tanya agent',fn:()=>liveAsk('Baca file "'+f.originalName+'" lalu ringkas isinya dalam poin-poin singkat.',[{name:f.originalName,size:f.size,path:f.path}])}];
  if(f.canDelete)acts.push({icon:'trash',label:'Hapus',danger:true,fn:()=>{
    modal(`<h3>Hapus file?</h3><p class="sub">"${esc(f.originalName)}" dihapus dari folder ${esc(ldrName(f.agentId))}. Tidak bisa dibatalkan.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="ldrDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#ldrDelGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/agents/'+encodeURIComponent(f.agentId)+'/files/'+encodeURIComponent(f.name));toast('File dihapus')}catch(e){toast(e.message)}ldrReload()}}});
  ldrSheet(`${ldrIcon(f.originalName,false)}<div><b>${esc(f.originalName)}</b><div class="hint">${esc(ldrName(f.agentId))} · ${ldrSize(f.size)}</div></div>`,acts);
}
function ldrPcBind(){
  const all=s=>document.querySelectorAll(s);
  // Rows: tap a folder to open it, a file (or ⋮) for its actions.
  all('[data-drv]').forEach(r=>r.onclick=e=>{
    const [kind,i]=r.dataset.drv.split(':');
    if(kind==='p'){const it=LDR.pc.view[+i];if(!it)return;if(it.type==='folder')ldrPcOpen(it.path);else ldrPcActions(it)}
    if(kind==='f'){const f=LDR.view[+i];if(f)ldrFileActions(f)}
  });
  all('[data-drv-more]').forEach(b=>b.onclick=e=>{e.stopPropagation();const [kind,i]=b.dataset.drvMore.split(':');
    if(kind==='p'){const it=LDR.pc.view[+i];if(it)ldrPcActions(it)}else{const f=LDR.view[+i];if(f)ldrFileActions(f)}});
  const dq=$('#drvQ');if(dq)dq.oninput=()=>{LDR.q=dq.value;const pos=dq.selectionStart;ldrPaint();const n=$('#drvQ');if(n){n.focus();n.setSelectionRange(pos,pos)}};
  const fab=$('#drvUp');if(fab)fab.onclick=()=>$('#ldrInp').click();
  const inp=$('#ldrInp');if(inp&&fab)inp.onchange=()=>{if(inp.files.length)ldrUpload([...inp.files]);inp.value=''};
  const fm=$('#drvFolderMore');if(fm)fm.onclick=()=>{const f=LDR.folders.find(x=>x.id===LDR.folder);if(!f)return;
    ldrSheet(`<span class="drv-ic dir">${ic('folder',20)}</span><b>${esc(f.name)}</b>`,[{icon:'gear',label:'Ubah nama',fn:()=>ldrFolderModal(f)},{icon:'trash',label:'Hapus folder',danger:true,fn:()=>{const b=$('#ldrRm');if(b)b.click();else{modal(`<h3>Hapus folder ${esc(f.name)}?</h3><p class="sub">Hanya folder kosong yang bisa dihapus.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="ldrRmGo">${ic('trash',15)}Hapus folder</button></div>`);$('#ldrRmGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/dataroom/folders/'+encodeURIComponent(f.id));LDR.folder='Semua';toast('Folder dihapus')}catch(e){toast(e.message)}ldrReload()}}}}]);};
  if(LDR.folder!==LDR_PC)return;
  const P=LDR.pc;
  const up=document.querySelector('[data-pc-up]');if(up)up.onclick=()=>{
    if(P.results){P.results=null;P.q='';ldrPaint();return}
    const roots=((LLC.data.devices||[]).find(d=>d.online)||{}).folders||[];
    const parent=P.path.replace(/[\\/][^\\/]*$/,'');
    ldrPcOpen(roots.includes(P.path)||!parent?'':parent);
  };
  const q=$('#pcQ');if(q)q.onkeydown=e=>{if(e.key==='Enter')ldrPcSearch(q.value.trim())};
  const x=$('#pcQX');if(x)x.onclick=()=>{P.results=null;P.q='';ldrPaint()};
}
window.addEventListener('resize',()=>{if(page==='data'&&!document.querySelector('.drv-sheet')&&document.activeElement.tagName!=='INPUT')ldrPaint()});
