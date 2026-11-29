/* ================= LIVE DATA ROOM (EPIC-029) =================
   Only on /console: the Data Room lists the files the agents hold (one folder
   per agent on the server), uploads into them, and hands a file to the agent
   in the Console chat. Uses liveApi and liveAsk from live-chat.js.
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const LDR={files:[],agents:[],loaded:false,folder:'Semua',busy:0};
const ldrName=id=>String(id).charAt(0).toUpperCase()+String(id).slice(1);
const ldrExt=n=>{const e=(String(n).split('.').pop()||'').toUpperCase();return e.startsWith('XLS')?'XLS':e.startsWith('DOC')?'DOC':e.startsWith('PPT')?'PPT':['PNG','JPG','JPEG','WEBP','GIF','BMP'].includes(e)?'IMG':['PDF','CSV'].includes(e)?e:'TXT'};
const ldrSize=b=>b>=1e9?(b/1e9).toFixed(1)+' GB':b>=1e6?(b/1e6).toFixed(1)+' MB':Math.max(1,Math.round(b/1e3))+' KB';
const ldrDate=ms=>new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short'}).format(ms);
const ldrTarget=()=>LDR.folder==='Semua'?TRIAL.agentId:LDR.folder;
function liveDataPage(){
  const list=LDR.files.filter(f=>LDR.folder==='Semua'||f.agentId===LDR.folder).sort((a,b)=>b.modified-a.modified);
  const total=LDR.files.reduce((s,f)=>s+f.size,0);
  const maxMb=Math.round((TRIAL.maxUpload||10485760)/1048576);
  const rows=!LDR.loaded?'<tr><td colspan="8" class="empty">Memuat file…</td></tr>'
    :list.length?list.map(f=>`<tr><td><div class="row"><span class="ftype" style="background:${FT[ldrExt(f.originalName)]||'#52525b'}">${ldrExt(f.originalName)}</span><b style="font-weight:600;word-break:break-all">${esc(f.originalName)}</b></div></td><td>${esc(ldrName(f.agentId))}</td><td><span class="chip">${ic(f.source==='agent'?'bot':'upload',12)}${f.source==='agent'?'Dibuat agent':'Upload'}</span></td><td>${esc(f.owner?f.owner.displayName:'—')}</td><td class="hint">${ldrSize(f.size)}</td><td>${f.private?'<span class="chip amber">'+ic('lock',12)+'Privat</span>':'<span class="chip green">Tim</span>'}</td><td class="hint">${ldrDate(f.modified)}</td><td style="text-align:right;white-space:nowrap"><a class="btn btn-line btn-sm" href="/api/agents/${encodeURIComponent(f.agentId)}/files/${encodeURIComponent(f.name)}?download=1" title="Unduh">${ic('download',13)}</a> <button class="btn btn-line btn-sm" data-ldr-ask="${esc(f.agentId)}/${esc(f.name)}">${ic('chat',13)}Tanya agent</button>${f.canDelete?` <button class="btn btn-line btn-sm" data-ldr-del="${esc(f.agentId)}/${esc(f.name)}" title="Hapus">${ic('trash',13)}</button>`:''}</td></tr>`).join('')
    :`<tr><td colspan="8" class="empty">${LDR.folder==='Semua'?'Belum ada file. Unggah file pertama di kotak di atas.':'Folder '+esc(ldrName(LDR.folder))+' masih kosong.'}</td></tr>`;
  return `<div class="page-h"><div><h2>Data Room</h2><p>File kerja yang bisa dibaca dan dibuat agent. Satu folder per agent; file privat hanya terlihat oleh pemiliknya.</p></div><div class="r"><button class="btn btn-red" id="ldrUp">${ic('upload')}Upload</button></div></div>
  <div class="grid g-main" style="margin-bottom:16px">
    <div class="card"><div class="drop" id="ldrDrop">${ic('upload')}<div><b>${LDR.busy?'Mengunggah '+LDR.busy+' file…':'Tarik & lepas file ke sini'}</b></div><div class="hint" style="margin-top:4px">Masuk ke folder ${esc(ldrName(ldrTarget()))} · PDF, DOCX, XLSX, CSV, gambar, teks · maks ${maxMb} MB per file</div></div><input type="file" id="ldrInp" multiple hidden></div>
    <div class="card"><div class="card-h"><div><h3>Penyimpanan</h3><p>Di server agenticreddie</p></div></div>
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><b style="font-size:22px">${ldrSize(total)}</b><span class="hint">terpakai</span></div>
      <div class="grid g3" style="margin-top:16px;gap:8px">${[['File',LDR.files.length],['Dibuat agent',LDR.files.filter(f=>f.source==='agent').length],['Privat',LDR.files.filter(f=>f.private).length]].map(([l,v])=>`<div style="background:var(--surface-2);border-radius:12px;padding:10px"><small class="hint">${l}</small><b style="display:block;font-size:15px">${v}</b></div>`).join('')}</div>
    </div>
  </div>
  <div class="card">
    <div class="card-h" style="flex-wrap:wrap"><div class="folder-chips">${['Semua',...LDR.agents].map(a=>`<button class="${a===LDR.folder?'on':''}" data-ldr-folder="${esc(a)}">${ic('folder')}${esc(a==='Semua'?a:ldrName(a))}</button>`).join('')}</div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Nama file</th><th>Folder</th><th>Sumber</th><th>Pemilik</th><th>Ukuran</th><th>Akses</th><th>Diubah</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
  </div>`;
}
async function ldrLoad(){
  const d=await liveApi('GET','/api/agents');
  LDR.agents=d.agents||[];
  const per=await Promise.all(LDR.agents.map(id=>liveApi('GET','/api/agents/'+encodeURIComponent(id)+'/files').then(r=>(r.files||[]).map(f=>Object.assign({agentId:id},f))).catch(()=>[])));
  LDR.files=per.flat();LDR.loaded=true;
}
function ldrPaint(){if(page==='data'){$('#content').innerHTML=liveDataPage();ldrBind()}}
async function ldrReload(){try{await ldrLoad()}catch(e){LDR.loaded=true;toast(e.message)}ldrPaint()}
async function ldrUpload(files){
  const agent=ldrTarget();let ok=0;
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
  all('[data-ldr-folder]').forEach(b=>b.onclick=()=>{LDR.folder=b.dataset.ldrFolder;ldrPaint()});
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
function liveDataAfter(){ldrBind();ldrReload()}
