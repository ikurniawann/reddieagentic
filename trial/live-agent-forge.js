/* ================= LIVE: AGENT FORGE (EPIC-050) =================
   Adding or editing a console agent as a game-style character screen, in the
   wizard's look (dark stage left, choices right): pick a class (role), a
   communication style that really changes how the agent talks (it goes into
   the agent's SOUL), an aura color and a face (the mascot or an uploaded
   picture). Replaces the plain Multi Agent form. Uses liveApi, LMA, lmaReload,
   agentFace(), mascot(), ic(), esc(), toast(). */
const FORGE_CLASSES=[
  ['Executive Assistant','cal','Atur jadwal, email, dan catatan rapat'],
  ['Customer Support','chat','Jawab pertanyaan pelanggan dengan sabar'],
  ['Sales Assistant','zap','Kejar prospek, susun penawaran'],
  ['Finance Assistant','pie','Rekap biaya, faktur, dan laporan'],
  ['Marketing Assistant','spark','Caption, kampanye, dan ide konten'],
  ['Research Assistant','search','Cari, bandingkan, dan ringkas informasi']
];
// The style's effect on the stage's stat bars (0-100) and a sample answer.
const FORGE_STYLES={
  professional:{t:'Profesional',i:'shield',d:'Baku, sopan, ringkas dan terstruktur. Menyapa dengan "Anda".',ex:'Baik, Pak Budi. Berikut ringkasan laporan Q3 Anda dalam tiga poin.',stat:[92,48,62]},
  casual:{t:'Casual',i:'chat',d:'Santai dan ramah, kalimat pendek, boleh emoji. Menyapa dengan "kamu".',ex:'Siap! Ini ringkasan Q3-nya ya, singkat aja 👍',stat:[30,95,45]},
  educative:{t:'Educative',i:'book',d:'Menjelaskan alasan dan langkahnya, memberi contoh, lalu merangkum.',ex:'Kita lihat dulu angkanya, lalu kenapa naik. Pertama, penjualan…',stat:[62,70,96]}
};
const FORGE_STATS=['Formal','Ramah','Detail'];
// EPIC-052: ready-made faces, by category. Picking one uploads it as the
// agent's own avatar, so it shows everywhere an uploaded picture does.
// Owner's categories (2026-12-03): Robot, Realistis, Doodle, Cartoon. A
// category without pictures shows no tab.
const FORGE_FACE_CATS=[
  ['robot','Robot'],
  ['real','Realistis',['realistis-3','realistis-1','realistis-4','realistis-2']],
  ['doodle','Doodle',['doodle-2','doodle-1']],
  ['cartoon','Cartoon',['cartoon-1','cartoon-2','cartoon-3','cartoon-4','cartoon-5']]
].filter(c=>c[0]==='robot'||c[2].length);
// The version changes whenever preset files are replaced: file names were
// reused (doodle-1/2 once held other pictures), and browsers keep presets a day.
const FORGE_PRESET_VER='20261203c';
const forgePresetUrl=k=>'/assets/avatars/'+k+'.webp?v='+FORGE_PRESET_VER;
// scope: where the form lives ('#forge' dialog, or '#wz' for the setup wizard's agent step).
// onChange: called after every change (the wizard redraws its preview).
const FG={a:null,ed:false,face:undefined,busy:false,cat:'robot',scope:'#forge',onChange:null};   // face: undefined = keep, null = mascot, 'data:…' = new picture

function forgeCss(){
  if($('#forgeCss'))return;
  const st=document.createElement('style');st.id='forgeCss';
  st.textContent=`.fg-stage{background:var(--sb);color:#fff;padding:26px 24px;display:flex;flex-direction:column;position:relative;overflow:hidden;min-height:0}
.fg-stage::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 50% 42%,var(--aura) 0%,transparent 58%);opacity:.55}
.fg-stage>*{position:relative;z-index:1}
.fg-kick{font-size:11px;letter-spacing:.18em;color:#9b9ba0;font-weight:700}
.fg-title{font-size:20px;font-weight:800;margin-top:4px}
.fg-hero{flex:1;display:grid;place-items:center;min-height:190px;position:relative}
.fg-hero .ped{position:relative;width:190px;height:220px;display:flex;align-items:flex-start;justify-content:center}
.fg-hero .ped::after{content:"";position:absolute;bottom:4px;left:50%;width:170px;height:34px;transform:translateX(-50%);border-radius:50%;background:radial-gradient(ellipse,var(--aura),transparent 70%);opacity:.9}
.fg-hero .ped::before{content:"";position:absolute;bottom:14px;left:50%;width:120px;height:14px;transform:translateX(-50%);border-radius:50%;border:2px solid var(--aura);opacity:.8;box-shadow:0 0 22px var(--aura)}
.fg-face{width:156px;height:156px;animation:fgBob 3.2s ease-in-out infinite;filter:drop-shadow(0 14px 22px rgba(0,0,0,.45))}
.fg-face .ava-img{border:3px solid var(--aura);box-shadow:0 0 0 6px rgba(255,255,255,.06),0 0 30px var(--aura)}
@keyframes fgBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
.fg-spark{position:absolute;width:6px;height:6px;border-radius:50%;background:var(--aura);box-shadow:0 0 10px var(--aura);animation:fgRise 3.4s linear infinite;opacity:0}
@keyframes fgRise{0%{opacity:0;transform:translateY(40px)}20%{opacity:.9}100%{opacity:0;transform:translateY(-120px)}}
@media (prefers-reduced-motion:reduce){.fg-face,.fg-spark{animation:none}}
.fg-plate{text-align:center;margin-top:-4px}
.fg-plate b{font-size:22px;font-weight:800;display:block;min-height:28px;overflow-wrap:anywhere}
.fg-plate .cls{display:inline-flex;gap:6px;align-items:center;margin-top:6px;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,.08);font-size:12px;color:#d6d6da}
.fg-lv{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:6px;background:var(--aura);color:#fff;font-size:11px;font-weight:800}
.fg-stats{margin-top:18px;display:grid;gap:9px}
.fg-stat{display:grid;grid-template-columns:62px 1fr 30px;gap:10px;align-items:center;font-size:12px;color:#b9b9be}
.fg-stat .bar{height:8px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden}
.fg-stat .bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--aura),#fff);transition:width .5s cubic-bezier(.2,.9,.3,1)}
.fg-stat em{font-style:normal;text-align:right;color:#fff;font-weight:700}
.fg-main{display:flex;flex-direction:column;min-height:0}
.fg-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:28px 34px 18px}
.fg-sec{margin-bottom:22px}
.fg-sec>h4{display:flex;align-items:center;gap:10px;font-size:13px;letter-spacing:.04em;margin:0 0 10px}
.fg-sec>h4 .q{width:24px;height:24px;border-radius:8px;background:var(--red);color:#fff;display:grid;place-items:center;font-size:12px;font-weight:800}
.fg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.fg-card{text-align:left;padding:12px;border-radius:16px;border:1.5px solid var(--line);background:var(--surface);display:flex;flex-direction:column;gap:6px;transition:border-color .15s,box-shadow .15s,transform .15s;cursor:pointer;color:inherit}
.fg-card:hover{transform:translateY(-2px)}
.fg-card .ic{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:var(--bg);color:var(--muted)}
.fg-card b{font-size:13.5px}
.fg-card small{font-size:11.5px;color:var(--muted);line-height:1.45}
.fg-card.on{border-color:var(--aura);box-shadow:0 0 0 3px color-mix(in srgb,var(--aura) 25%,transparent)}
.fg-card.on .ic{background:var(--aura);color:#fff}
.fg-card .ex{font-size:12px;font-style:italic;background:var(--bg);border-radius:10px;padding:7px 9px;line-height:1.45}
.fg-styles{grid-template-columns:repeat(auto-fill,minmax(190px,1fr))}
.fg-faces-grid{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-top:10px}
.fg-face-tabs{display:inline-flex}
.fg-face-opt{width:76px;height:76px;border-radius:50%;border:2px solid var(--line);padding:4px;display:grid;place-items:center;cursor:pointer;background:var(--surface);color:var(--muted)}
.fg-face-opt.on{border-color:var(--aura);box-shadow:0 0 0 3px color-mix(in srgb,var(--aura) 25%,transparent)}
.fg-face-opt.up{border-style:dashed;font-size:11px;font-weight:600;text-align:center;line-height:1.2;align-content:center;gap:2px}
.fg-foot{display:flex;gap:10px;align-items:center;padding:16px 34px;border-top:1px solid var(--line)}
@media (max-width:820px){#forge .wz-box{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr);height:100%;border-radius:22px}
  .fg-stage{padding:14px 18px;flex-direction:row;gap:12px;align-items:center;flex-wrap:wrap}
  .fg-hero{flex:0 0 auto;min-height:0}.fg-hero .ped{width:96px;height:112px}.fg-hero .ped::after{width:90px}.fg-hero .ped::before{width:66px}
  .fg-face{width:84px;height:84px}.fg-plate{text-align:left;flex:1;min-width:140px}.fg-plate b{font-size:18px}
  .fg-stats{width:100%;margin-top:2px}.fg-kick,.fg-title{display:none}
  .fg-body{padding:18px}.fg-foot{padding:12px 18px}}`;
  document.head.appendChild(st);
}

function forgeOpen(a){
  forgeCss();
  FG.ed=!!a;FG.face=undefined;FG.busy=false;FG.cat=a&&a.avatar?'cartoon':'robot';FG.scope='#forge';FG.onChange=null;
  FG.a=Object.assign({name:'',role:FORGE_CLASSES[0][0],persona:'',color:LMA_COLORS[0],style:'professional',avatar:null},a||{});
  if(FG.ed&&!FG.a.style)FG.a.style=null;
  let box=$('#forge');
  if(!box){box=document.createElement('div');box.id='forge';box.className='wz';document.body.appendChild(box)}
  box.classList.add('show');
  box.innerHTML=`<div class="wz-box" role="dialog" aria-modal="true" aria-labelledby="fgTitle">
    <div class="fg-stage" id="fgStage"></div>
    <div class="fg-main"><div class="fg-body">${forgeForm()}</div>
      <div class="fg-foot">${FG.ed?`<button class="btn btn-line" id="fgDel" style="color:var(--red)">${ic('trash',15)}Hapus</button>`:''}<span style="flex:1"></span>
      <button class="btn btn-line" id="fgCancel">Batal</button><button class="btn btn-red" id="fgSave">${FG.ed?ic('check',16)+'Simpan':ic('plus',16)+'Rekrut Agent'}</button></div></div></div>`;
  forgeStage();forgeBind();
  setTimeout(()=>{const n=$('#fgN');if(n&&!FG.ed)n.focus()},60);
}
function forgeClose(){const b=$('#forge');if(b){b.classList.remove('show');b.innerHTML=''}}
const forgeOpenNow=()=>{const b=$('#forge');return !!(b&&b.classList.contains('show'))};

// The face on the stage: a new picture, the kept one, or the mascot.
function forgeFace(){
  const a=FG.a,src=FG.face===undefined?a.avatar:FG.face;
  return agentFace({color:a.color,avatar:src||null});
}
function forgeStage(){
  const a=FG.a,st=FORGE_STYLES[a.style]||{stat:[50,50,50]};
  const box=document.querySelector(FG.scope+' .wz-box');if(box)box.style.setProperty('--aura',a.color);
  if(FG.onChange)FG.onChange();
  const stage=$('#fgStage');if(!stage)return;
  const sparks=[18,34,52,68,82].map((x,i)=>`<i class="fg-spark" style="left:${x}%;bottom:${30+i*7}%;animation-delay:${i*.6}s"></i>`).join('');
  stage.innerHTML=`<div><div class="fg-kick">${FG.ed?'ATUR AGENT':'REKRUT AGENT BARU'}</div><div class="fg-title" id="fgTitle">${FG.ed?'Sesuaikan karakter agent':'Ciptakan karakter agent'}</div></div>
    <div class="fg-hero">${sparks}<div class="ped"><div class="fg-face" id="fgFace">${forgeFace()}</div></div></div>
    <div class="fg-plate"><b id="fgPlateName">${esc(a.name||'Nama agent')}</b>
      <span class="cls">${ic((FORGE_CLASSES.find(c=>c[0]===a.role)||[0,'gear'])[1],13)}${esc(a.role||'Agent')}<span class="fg-lv">${FG.ed?esc(String(a.answers||0))+' jawaban':'Lv 1'}</span></span></div>
    <div class="fg-stats">${FORGE_STATS.map((t,i)=>`<div class="fg-stat"><span>${t}</span><span class="bar"><i style="width:${st.stat[i]}%"></i></span><em>${a.style?st.stat[i]:'–'}</em></div>`).join('')}</div>`;
}
function forgeForm(){
  const a=FG.a,custom=!FORGE_CLASSES.some(c=>c[0]===a.role);
  return `<div class="fg-sec"><h4><span class="q">1</span>Nama agent</h4><input class="inp" id="fgN" maxlength="40" value="${esc(a.name)}" placeholder="mis. Marketie"></div>
  <div class="fg-sec"><h4><span class="q">2</span>Pilih class (peran)</h4><div class="fg-grid">${FORGE_CLASSES.map(([t,i,d])=>`<button type="button" class="fg-card ${a.role===t?'on':''}" data-fg-cls="${esc(t)}"><span class="ic">${ic(i,17)}</span><b>${esc(t)}</b><small>${esc(d)}</small></button>`).join('')}
    <button type="button" class="fg-card ${custom?'on':''}" data-fg-cls=""><span class="ic">${ic('gear',17)}</span><b>Class lain</b><small>Tulis peran sendiri</small></button></div>
    <input class="inp" id="fgRole" maxlength="80" style="margin-top:10px;${custom?'':'display:none'}" value="${custom?esc(a.role):''}" placeholder="mis. Social Media Specialist"></div>
  <div class="fg-sec"><h4><span class="q">3</span>Gaya komunikasi</h4><div class="fg-grid fg-styles">${Object.entries(FORGE_STYLES).map(([k,s])=>`<button type="button" class="fg-card ${a.style===k?'on':''}" data-fg-style="${k}"><span class="ic">${ic(s.i,17)}</span><b>${s.t}</b><small>${esc(s.d)}</small><span class="ex">"${esc(s.ex)}"</span></button>`).join('')}</div>
    <div class="hint" style="margin-top:8px">Gaya ini masuk ke instruksi agent dan berlaku di Console, WhatsApp, dan Telegram.${FG.ed&&!a.style?' Agent ini belum punya gaya: pilih satu untuk mengaturnya.':''}</div></div>
  <div class="fg-sec"><h4><span class="q">4</span>Avatar</h4><div class="fg-faces" id="fgFaces"></div>
    <input type="file" id="fgFile" accept="image/png,image/jpeg,image/webp" hidden><div class="hint" style="margin-top:8px">Pilih dari preset, atau upload PNG, JPG, atau WebP. Foto dipotong persegi dan diperkecil otomatis.</div></div>
  <div class="fg-sec"><h4><span class="q">5</span>Warna aura</h4><div class="colors" id="fgC">${LMA_COLORS.map(c=>`<button type="button" style="background:${c}" class="${c===a.color?'on':''}" data-c="${c}" aria-label="Warna ${c}"></button>`).join('')}</div></div>
  <div class="fg-sec"><h4><span class="q">6</span>Instruksi tambahan <span class="hint" style="font-weight:400;letter-spacing:0">(opsional)</span></h4><textarea class="inp" id="fgP" rows="3" maxlength="2000" placeholder="mis. Bantu menulis caption Instagram, maksimal 3 hashtag.">${esc(a.persona||'')}</textarea></div>`;
}
function forgeFaces(){
  const a=FG.a,src=FG.face===undefined?a.avatar:FG.face,el=$('#fgFaces');if(!el)return;
  const tabs=`<div class="tabs fg-face-tabs">${FORGE_FACE_CATS.map(([k,t])=>`<button type="button" class="${FG.cat===k?'on':''}" data-fg-cat="${k}">${t}</button>`).join('')}</div>`;
  const cat=FORGE_FACE_CATS.find(c=>c[0]===FG.cat)||FORGE_FACE_CATS[0];
  const opts=cat[0]==='robot'
    ?LMA_COLORS.map(c=>`<button type="button" class="fg-face-opt ${!src&&a.color===c?'on':''}" data-fg-robot="${c}" title="Robot Reddie" aria-label="Robot Reddie warna ${c}">${mascot(c)}</button>`).join('')
    :cat[2].map(k=>{const u=forgePresetUrl(k);return `<button type="button" class="fg-face-opt ${src===u?'on':''}" data-fg-preset="${k}" aria-label="Avatar ${esc(cat[1])}"><img src="${u}" alt="" draggable="false" class="ava-img" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block"></button>`}).join('');
  // An uploaded (or already saved) picture that is not one of the presets.
  const own=src&&!FORGE_FACE_CATS.some(c=>(c[2]||[]).some(k=>forgePresetUrl(k)===src));
  el.innerHTML=tabs+`<div class="fg-faces-grid">${opts}
    ${own?`<button type="button" class="fg-face-opt on" title="Foto" aria-label="Foto terpilih">${agentFace({avatar:src,color:a.color})}</button>`:''}
    <button type="button" class="fg-face-opt up" data-fg-face="up">${ic('upload',18)}<span>${own?'Ganti':'Upload'}</span></button></div>`;
  el.querySelectorAll('[data-fg-cat]').forEach(b=>b.onclick=()=>{FG.cat=b.dataset.fgCat;forgeFaces()});
  el.querySelectorAll('[data-fg-robot]').forEach(b=>b.onclick=()=>{
    a.color=b.dataset.fgRobot;FG.face=null;
    document.querySelectorAll(FG.scope+' #fgC button').forEach(x=>x.classList.toggle('on',x.dataset.c===a.color));
    forgeFaces();forgeStage();
  });
  el.querySelectorAll('[data-fg-preset]').forEach(b=>b.onclick=()=>{FG.face=forgePresetUrl(b.dataset.fgPreset);forgeFaces();forgeStage()});
  const up=el.querySelector('[data-fg-face="up"]');if(up)up.onclick=()=>$('#fgFile').click();
}
// A preset is a file on the server: read it as a data: URL to upload it.
async function forgeAsData(u){
  if(u.startsWith('data:'))return u;
  const r=await fetch(u,{credentials:'same-origin'});if(!r.ok)throw new Error('preset tidak bisa dimuat');
  const b=await r.blob();
  return await new Promise((res,rej)=>{const f=new FileReader();f.onload=()=>res(f.result);f.onerror=()=>rej(new Error('preset tidak bisa dibaca'));f.readAsDataURL(b)});
}
// A picture cropped to a centred square and shrunk to 256 px, as a data: URL.
function forgeShrink(file){return new Promise((res,rej)=>{
  if(!/^image\/(png|jpeg|webp)$/.test(file.type))return rej(new Error('Pilih gambar PNG, JPG, atau WebP'));
  if(file.size>15*1024*1024)return rej(new Error('Gambar terlalu besar (maks. 15 MB)'));
  const url=URL.createObjectURL(file),img=new Image();
  img.onload=()=>{URL.revokeObjectURL(url);const n=256,s=Math.min(img.naturalWidth,img.naturalHeight);
    const c=document.createElement('canvas');c.width=c.height=n;const g=c.getContext('2d');
    g.drawImage(img,(img.naturalWidth-s)/2,(img.naturalHeight-s)/2,s,s,0,0,n,n);
    let d=c.toDataURL('image/webp',.86);if(!d.startsWith('data:image/webp'))d=c.toDataURL('image/jpeg',.88);res(d)};
  img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('Gambar tidak bisa dibaca'))};
  img.src=url;
})}
function forgeBind(){
  const a=FG.a,all=s=>document.querySelectorAll(FG.scope+' '+s);
  $('#fgN').oninput=e=>{a.name=e.target.value.trim();const pl=$('#fgPlateName');if(pl)pl.textContent=a.name||'Nama agent';if(FG.onChange)FG.onChange()};
  $('#fgP').oninput=e=>{a.persona=e.target.value};
  all('[data-fg-cls]').forEach(b=>b.onclick=()=>{
    all('[data-fg-cls]').forEach(x=>x.classList.toggle('on',x===b));
    const r=$('#fgRole');
    if(b.dataset.fgCls){a.role=b.dataset.fgCls;r.style.display='none'}else{r.style.display='';r.focus();a.role=r.value.trim()}
    forgeStage();
  });
  $('#fgRole').oninput=e=>{a.role=e.target.value.trim();forgeStage()};
  all('[data-fg-style]').forEach(b=>b.onclick=()=>{a.style=b.dataset.fgStyle;all('[data-fg-style]').forEach(x=>x.classList.toggle('on',x===b));forgeStage()});
  all('#fgC button').forEach(b=>b.onclick=()=>{a.color=b.dataset.c;all('#fgC button').forEach(x=>x.classList.toggle('on',x===b));forgeStage();forgeFaces()});
  $('#fgFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
    try{FG.face=await forgeShrink(f);FG.cat='real';forgeFaces();forgeStage()}catch(err){toast(err.message)}};
  const cancel=$('#fgCancel');if(cancel)cancel.onclick=forgeClose;
  const save=$('#fgSave');if(save)save.onclick=forgeSave;
  const del=$('#fgDel');if(del)del.onclick=()=>{forgeClose();lmaDelete(a)};
  forgeFaces();
}
async function forgeSave(){
  if(FG.busy)return;
  const a=FG.a;a.persona=$('#fgP').value.trim();a.name=$('#fgN').value.trim();
  if(!a.name){toast('Nama agent belum diisi');$('#fgN').focus();return}
  const body={name:a.name,role:a.role,persona:a.persona,color:a.color};if(a.style)body.style=a.style;
  const btn=$('#fgSave');FG.busy=true;btn.disabled=true;btn.textContent=FG.ed?'Menyimpan…':'Membuat agent…';
  let saved;
  try{saved=(FG.ed?await liveApi('PATCH','/api/console-agents/'+a.id,body):await liveApi('POST','/api/console-agents',body)).agent}
  catch(e){toast(e.message);FG.busy=false;btn.disabled=false;btn.innerHTML=FG.ed?ic('check',16)+'Simpan':ic('plus',16)+'Rekrut Agent';return}
  // The picture after the agent exists; a failed upload keeps the agent.
  if(FG.face!==undefined&&saved){
    btn.textContent='Menyimpan avatar…';
    try{if(FG.face)await liveApi('PUT','/api/console-agents/'+saved.id+'/avatar',{data:await forgeAsData(FG.face)});else if(a.avatar)await liveApi('DELETE','/api/console-agents/'+saved.id+'/avatar')}
    catch(e){toast('Agent tersimpan, tapi avatar gagal: '+e.message)}
  }
  FG.busy=false;forgeClose();toast(FG.ed?'Agent disimpan':a.name+' bergabung ke tim');lmaReload();
  if(page==='tutorial')tutAfter();
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&forgeOpenNow()&&!FG.busy)forgeClose()});
