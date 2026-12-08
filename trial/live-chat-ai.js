/* ================= CHAT AGENT: AI COMPONENTS (EPIC-064) =================
   What the agent is doing while it works, and how it got to a reply:
     - loader: one line of waving text with the current state and the seconds
     - thinking: the agent's reasoning, when its model reports any
     - tools: every tool it used, with how long each took
     - approval: a reply that proposes an outward action gets Allow / Deny
   And the composer: answer mode ("/"), agent selector, voice dictation.
   Everything shown comes from the server (messages[].trace and `progress`);
   nothing here is invented. Inlined after live-chat.js. */
const LAI={progress:null,t0:0,watch:0,tick:0,open:{think:true,tools:true},mode:'',menu:null,voice:null,dirty:false};
const LAI_WORDS=['Berpikir','Memproses','Menganalisis','Menyusun jawaban'];
const LAI_MODES=[
  {id:'',t:'Jawab biasa',i:'chat',hint:'Agent menjawab dengan kemampuan yang menyala.',line:''},
  {id:'web',t:'Cari di web',i:'globe',hint:'Agent mencari di internet dan menyertakan tautan sumbernya.',line:'[Mode: cari di web. Cari informasi terbaru di internet dan sertakan tautan sumbernya.]'},
  {id:'data',t:'Dari Data Room',i:'folder',hint:'Agent menjawab dari file di Data Room miliknya.',line:'[Mode: Data Room. Jawab berdasarkan file di Data Room agent ini dan sebut nama filenya.]'}
];
// Tool name from Hermes -> what a person reads. Unknown tools show their own name.
const LAI_TOOLS=[
  [/^approval$/,'Perintah butuh izin','shield'],
  [/web_search|search_web/,'Mencari di web','search'],[/web_extract|web_fetch|browse|browser/,'Membuka halaman web','globe'],
  [/terminal|shell|execute|process/,'Menjalankan perintah','term'],[/read_file|file_read|search_files/,'Membaca file','doc'],
  [/write_file|patch|file_write|edit/,'Menulis file','doc'],[/todo/,'Menyusun daftar tugas','check'],
  [/memory|session_search/,'Mengingat catatan','book'],[/skill/,'Membuka cara kerja','book'],
  [/improve_/,'Mengecek kemampuan','key'],[/google|gmail|calendar|drive/,'Memakai Google','link'],[/notion/,'Memakai Notion','link'],
  [/local|pc_/,'Memakai PC kamu','monitor'],[/image|vision/,'Mengolah gambar','eye'],[/delegate|agent/,'Meminta bantuan agent lain','users']
];
function laiTool(t){const n=String(t.tool||'').toLowerCase();const m=LAI_TOOLS.find(x=>x[0].test(n));return m?{verb:m[1],icon:m[2]}:{verb:(t.tool||'Tool').replace(/^mcp_/,'').replace(/_/g,' '),icon:'cpu'}}
const laiSec=ms=>ms==null?'':ms<1000?'<1 dtk':Math.round(ms/1000)+' dtk';
const laiWave=s=>[...s].map((c,i)=>`<span style="animation-delay:${(i*.07).toFixed(2)}s">${c===' '?'&nbsp;':esc(c)}</span>`).join('');

/* ---------- thinking + tools (live and stored) ---------- */
function laiThink(text,live,seconds){
  if(!text)return '';
  return `<details class="lai-box lai-think" data-lai-d="think" ${live&&LAI.open.think?'open':''}><summary>${ic('spark',15)}<b class="${live?'lai-shim':''}">${live?'Berpikir':'Berpikir selama '+seconds+' dtk'}</b>${live?'<em data-lai-sec></em>':''}${ic('chevR',14)}</summary><div class="lai-think-b">${esc(text)}</div></details>`;
}
function laiTools(tools,live,seconds){
  if(!tools||!tools.length)return '';
  const run=live&&tools.some(t=>t.status==='running');
  const icons=tools.slice(0,4).map(t=>`<i>${ic(laiTool(t).icon,12)}</i>`).join('');
  const head=run?`<span class="lai-spin"></span><b class="lai-shim">Bekerja</b>`:`<span class="lai-stack">${icons}</span><b>Memakai ${tools.length} tool</b>`;
  return `<details class="lai-box lai-tools" data-lai-d="tools" ${live&&LAI.open.tools?'open':''}><summary>${head}${!live&&seconds?`<em>${seconds} dtk</em>`:''}${ic('chevR',14)}</summary><ol>${tools.map(t=>{const k=laiTool(t),r=t.status==='running',d=t.status==='denied',w=t.status==='waiting',y=t.status==='approved';
    return `<li class="${r?'run':d?'bad':''}"><i>${ic(k.icon,14)}</i><span><b class="${r?'lai-shim':''}">${esc(k.verb)}</b>${t.label?`<code>${esc(t.label)}</code>`:''}</span><em>${r?'<span class="lai-spin"></span>':d?'Ditolak':w?'Menunggu izin':y?'Diizinkan':laiSec(t.ms)}</em></li>`}).join('')}</ol></details>`;
}
// Above a stored reply: how the agent got there.
function laiTrace(m){const t=m.trace;if(!t)return '';return laiThink(t.thinking,false,t.seconds)+laiTools(t.tools,false,t.seconds)}

/* ---------- approval: the reply proposes an outward action ---------- */
// A proposal (email, calendar, Notion) is carried out only when the owner says
// so in the next message, within 30 minutes. The buttons send that message.
function laiApproval(m,last){
  if(!last||LIVE.busy||!m.trace||!m.trace.tools)return '';
  const p=m.trace.tools.filter(t=>/propose/.test(t.tool)).pop();
  if(!p||m.trace.tools.some(t=>/confirm/.test(t.tool)))return '';
  if(Date.now()-m.createdAt>30*60000)return '<div class="lai-ap old">Izin untuk tindakan ini sudah kedaluwarsa (30 menit). Minta agent mengusulkannya lagi.</div>';
  const k=laiTool(p);
  return `<div class="lai-ap"><div class="lai-ap-h"><i>${ic('shield',16)}</i><div><b>Agent meminta izin</b><small>${esc(k.verb)} · berlaku 30 menit</small></div></div>${p.label?`<code>${esc(p.label)}</code>`:''}<p>Rinciannya ada di jawaban agent di atas. Tindakan baru dijalankan setelah kamu mengizinkan.</p><div class="lai-ap-f"><button class="btn btn-line btn-sm" data-lai-ap="no">${ic('x',14)}Tolak</button><button class="btn btn-red btn-sm" data-lai-ap="yes">${ic('check',14)}Izinkan</button></div></div>`;
}

/* ---------- live block: shown while the agent works ---------- */
function laiState(){
  const p=LAI.progress;
  if(p){const r=p.tools.filter(t=>t.status==='running').pop();
    if(r)return{step:2,text:laiTool(r).verb};
    if(p.writing)return{step:3,text:'Menulis jawaban'};
    if(p.thinking||p.tools.length)return{step:1,text:'Berpikir'}}
  const age=LAI.t0?Date.now()-LAI.t0:0;
  return{step:age>1500?1:0,text:LAI_WORDS[Math.floor(age/2600)%LAI_WORDS.length]};
}
// EPIC-067: a command Hermes flagged waits for the owner. "Izinkan sekali"
// lets that one command run; there is no wider choice, and no answer in time
// counts as a refusal.
function laiCommandAsk(p){
  const a=p&&p.approval;if(!a)return '';
  const left=Math.max(0,Math.ceil((a.at+a.waitMs-Date.now())/1000));
  return `<div class="lai-ap lai-cmd" role="alertdialog" aria-label="Agent meminta izin menjalankan perintah"><div class="lai-ap-h"><i>${ic('shield',16)}</i><div><b>Agent meminta izin menjalankan perintah</b><small>Ditolak otomatis dalam <span data-lai-left="${a.at+a.waitMs}">${left}</span> dtk</small></div></div>${a.command?`<code>${esc(a.command)}</code>`:''}<p>Perintah ini ditandai berisiko oleh sistem agent. Izin berlaku untuk perintah ini saja, satu kali.</p><div class="lai-ap-f"><button class="btn btn-line btn-sm" data-lai-cmd="deny" ${LAI.cmdBusy?'disabled':''}>${ic('x',14)}Tolak</button><button class="btn btn-red btn-sm" data-lai-cmd="once" ${LAI.cmdBusy?'disabled':''}>${ic('check',14)}Izinkan sekali</button></div></div>`;
}
async function laiCommandAnswer(choice){
  if(LAI.cmdBusy||!LIVE.cid)return;LAI.cmdBusy=true;
  try{await liveApi('POST','/api/conversations/'+LIVE.cid+'/approval',{choice});if(LAI.progress)LAI.progress=Object.assign({},LAI.progress,{approval:null});toast(choice==='once'?'Diizinkan sekali':'Perintah ditolak')}catch(e){toast(e.message)}
  LAI.cmdBusy=false;LAI.dirty=true;laiPaintNow();
}
if(TRIAL.live)document.addEventListener('click',e=>{const b=e.target.closest('[data-lai-cmd]');if(b){e.preventDefault();laiCommandAnswer(b.dataset.laiCmd)}});
function laiNow(){
  const p=LAI.progress,s=laiState();
  const steps=['Diterima','Berpikir','Memakai tool','Menulis'];
  return `${p?laiThink(p.thinking,true)+laiTools(p.tools,true)+laiCommandAsk(p):''}
    <div class="lai-load" role="status" aria-label="Agent sedang bekerja"><b class="lai-wave" data-lai-word="${esc(s.text)}">${laiWave(s.text)}</b><em data-lai-sec></em></div>
    <ol class="lai-steps">${steps.map((t,i)=>`<li class="${i<s.step?'done':i===s.step?'on':''}"><i></i>${t}</li>`).join('')}</ol>`;
}
function laiSecPaint(){const t=(LAI.progress&&LAI.progress.startedAt)||LAI.t0;if(!t)return;const s=Math.max(0,Math.floor((Date.now()-t)/1000))+' dtk';document.querySelectorAll('[data-lai-sec]').forEach(e=>e.textContent=s);document.querySelectorAll('[data-lai-left]').forEach(e=>e.textContent=Math.max(0,Math.ceil((Number(e.dataset.laiLeft)-Date.now())/1000)))}
function laiBindNow(el){el.querySelectorAll('details[data-lai-d]').forEach(d=>d.ontoggle=()=>{LAI.open[d.dataset.laiD]=d.open})}
// Repaints only the live block, so open sections and the scroll stay put.
function laiPaintNow(){
  const el=document.querySelector('#laiNow');if(!el)return;
  const box=$('#msgs'),stick=box&&box.scrollHeight-box.scrollTop-box.clientHeight<80;
  const s=laiState(),w=el.querySelector('.lai-wave');
  if(w&&w.dataset.laiWord===s.text&&!LAI.dirty){laiSecPaint();return}
  LAI.dirty=false;el.innerHTML=laiNow();laiSecPaint();laiBindNow(el);
  if(stick)box.scrollTop=box.scrollHeight;
}
// While a turn runs: ask the server what the agent is doing, about once a second.
function laiStart(){
  laiStop();if(!LAI.t0)LAI.t0=Date.now();LAI.dirty=true;
  LAI.tick=setInterval(()=>{if(!LIVE.busy){laiStop();return}laiPaintNow()},500);
  const ask=async()=>{
    if(!LIVE.busy)return;
    if(LIVE.cid&&liveOnScreen()){try{const d=await liveApi('GET','/api/conversations/'+LIVE.cid+'/messages');
      if(d.pending&&d.progress&&JSON.stringify(LAI.progress)!==JSON.stringify(d.progress)){LAI.progress=d.progress;LAI.dirty=true}}catch(e){}}
    if(LIVE.busy)LAI.watch=setTimeout(ask,1200);
  };
  LAI.watch=setTimeout(ask,900);
}
function laiStop(){clearTimeout(LAI.watch);clearInterval(LAI.tick);LAI.watch=0;LAI.tick=0}
function laiAfterRender(){
  const el=$('#msgs');if(!el)return;
  el.querySelectorAll('[data-lai-ap]').forEach(b=>b.onclick=()=>liveSend(b.dataset.laiAp==='yes'?'Ya, saya izinkan. Lanjutkan.':'Tidak, batalkan. Jangan dijalankan.'));
  if(LIVE.busy){if(!LAI.tick)laiStart();laiSecPaint();const n=el.querySelector('#laiNow');if(n)laiBindNow(n)}
  else{laiStop();LAI.progress=null;LAI.t0=0;LAI.open={think:true,tools:true}}
}

/* ---------- composer: answer mode, agent selector, voice ---------- */
function laiWire(q){const m=LAI_MODES.find(x=>x.id===LAI.mode);return m&&m.line&&q?m.line+'\n'+q:q}
function laiMenuClose(){const m=document.querySelector('.lai-menu');if(m)m.remove();LAI.menu=null}
function laiMenu(kind,anchor){
  if(LAI.menu===kind){laiMenuClose();return}
  laiMenuClose();LAI.menu=kind;
  const items=kind==='mode'
    ?LAI_MODES.map(m=>`<button role="menuitemradio" aria-checked="${LAI.mode===m.id}" data-lai-mode="${m.id}"><i>${ic(m.i,16)}</i><span><b>${m.t}</b><small>${m.hint}</small></span>${LAI.mode===m.id?ic('check',14):''}</button>`).join('')
    :[...(TRIAL.role==='trial'?[]:[{id:'',name:S.agent.name,role:'Agent utama tim',color:S.agent.color}]),...LMA.agents.filter(a=>a.enabled)].map(a=>{const on=(LIVE.persona?LIVE.persona.id:'')===a.id;
      return `<button role="menuitemradio" aria-checked="${on}" data-lai-agent="${esc(a.id)}"><i class="f">${agentFace({color:a.color,avatar:a.avatar})}</i><span><b>${esc(a.name)}</b><small>${esc(a.role||'Agent')}</small></span>${on?ic('check',14):''}</button>`}).join('');
  const m=document.createElement('div');m.className='lai-menu';m.setAttribute('role','menu');
  m.innerHTML=`<h6>${kind==='mode'?'Cara menjawab':'Pilih agent'}</h6>${items||'<small style="padding:10px;display:block">Belum ada agent aktif.</small>'}`;
  anchor.closest('.composer').appendChild(m);
  m.style.left=Math.max(8,Math.min(anchor.offsetLeft,anchor.closest('.composer').clientWidth-m.offsetWidth-8))+'px';
  m.querySelectorAll('[data-lai-mode]').forEach(b=>b.onclick=()=>{LAI.mode=b.dataset.laiMode;laiMenuClose();laiBand();const i=$('#chatInp');if(i){if(i.value==='/')i.value='';i.focus()}});
  m.querySelectorAll('[data-lai-agent]').forEach(b=>b.onclick=()=>{laiMenuClose();livePick(b.dataset.laiAgent)});
  const f=m.querySelector('button');if(f)f.focus();
}
function laiBand(){
  const band=$('#laiBand');if(!band)return;
  const m=LAI_MODES.find(x=>x.id===LAI.mode)||LAI_MODES[0],who=liveWho();
  band.innerHTML=`<button class="lai-pill ${LAI.mode?'on':''}" id="laiMode" aria-haspopup="menu">${ic(m.i,14)}<span>${m.t}</span><kbd>/</kbd></button>
    <button class="lai-pill" id="laiAgent" aria-haspopup="menu"><i class="f">${agentFace({color:who.color,avatar:who.avatar})}</i><span>${esc(who.name)}</span>${ic('chevR',12)}</button>
    <small>${m.hint}</small>`;
  $('#laiMode').onclick=e=>laiMenu('mode',e.currentTarget);
  $('#laiAgent').onclick=e=>laiMenu('agent',e.currentTarget);
}
function laiComposer(){
  const box=document.querySelector('.composer .box'),inp=$('#chatInp');
  if(!box||!inp)return;
  if($('#laiBand')){laiBand();return}
  const band=document.createElement('div');band.id='laiBand';band.className='lai-band';
  box.parentNode.insertBefore(band,box);laiBand();
  const clip=box.querySelector('[title="Lampiran"]');if(clip)clip.remove();
  inp.addEventListener('input',()=>{if(inp.value==='/')laiMenu('mode',$('#laiMode'))});
  const mic=box.querySelector('[title="Suara"]');
  if(mic){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!SR)mic.remove();else{mic.id='laiMic';mic.title='Dikte dengan suara';mic.setAttribute('aria-label','Dikte dengan suara');mic.onclick=()=>LAI.voice?laiVoiceStop(true):laiVoiceStart(SR)}}
}
if(TRIAL.live){
  document.addEventListener('click',e=>{if(LAI.menu&&!e.target.closest('.lai-menu')&&!e.target.closest('.lai-pill'))laiMenuClose()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(LAI.menu)laiMenuClose();if(LAI.voice)laiVoiceStop(false)}});
}

/* ---------- voice: dictation into the message box ---------- */
// The browser turns speech into text (Web Speech API). No audio reaches this
// app's server; the text lands in the box and the person still presses send.
function laiVoiceStart(SR){
  const inp=$('#chatInp'),box=document.querySelector('.composer .box');if(!inp||!box)return;
  const v=LAI.voice={rec:new SR(),base:inp.value?inp.value.replace(/\s*$/,' '):'',t0:Date.now(),stream:null,ctx:null,raf:0,timer:0,bars:Array(40).fill(.06)};
  const strip=document.createElement('div');strip.id='laiVoice';strip.className='lai-voice';
  strip.innerHTML=`<i class="rec"></i><b id="laiVT">00:00</b><div class="lai-bars" aria-hidden="true">${v.bars.map(()=>'<i></i>').join('')}</div><small>Mendengarkan…</small><button class="btn btn-line btn-sm" id="laiVX">${ic('x',14)}Batal</button><button class="btn btn-red btn-sm" id="laiVOk">${ic('check',14)}Pakai</button>`;
  box.parentNode.insertBefore(strip,box);
  $('#laiVX').onclick=()=>laiVoiceStop(false);$('#laiVOk').onclick=()=>laiVoiceStop(true);
  const mic=$('#laiMic');if(mic)mic.classList.add('on');
  v.rec.lang='id-ID';v.rec.interimResults=true;v.rec.continuous=true;
  v.rec.onresult=e=>{let t='';for(let i=0;i<e.results.length;i++)t+=e.results[i][0].transcript;inp.value=v.base+t};
  v.rec.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed')toast('Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini.');else if(e.error!=='aborted'&&e.error!=='no-speech')toast('Dikte berhenti: '+e.error);if(LAI.voice===v)laiVoiceStop(true)};
  v.rec.onend=()=>{if(LAI.voice===v)laiVoiceStop(true)};
  try{v.rec.start()}catch(e){toast('Dikte tidak bisa dimulai.');laiVoiceStop(false);return}
  v.timer=setInterval(()=>{const s=Math.floor((Date.now()-v.t0)/1000),el=$('#laiVT');if(el)el.textContent=String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')},500);
  // The level meter is a nicety: without it the bars stay flat.
  if(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)navigator.mediaDevices.getUserMedia({audio:true}).then(st=>{
    if(LAI.voice!==v){st.getTracks().forEach(t=>t.stop());return}
    v.stream=st;v.ctx=new (window.AudioContext||window.webkitAudioContext)();const an=v.ctx.createAnalyser();an.fftSize=256;v.ctx.createMediaStreamSource(st).connect(an);
    const buf=new Uint8Array(an.fftSize);let last=0;
    const draw=ts=>{if(LAI.voice!==v)return;v.raf=requestAnimationFrame(draw);if(ts-last<70)return;last=ts;an.getByteTimeDomainData(buf);let pk=0;for(const x of buf)pk=Math.max(pk,Math.abs(x-128)/128);
      v.bars.push(Math.max(.06,Math.min(1,pk*1.8)));v.bars.shift();const els=document.querySelectorAll('#laiVoice .lai-bars i');v.bars.forEach((h,i)=>{if(els[i])els[i].style.height=Math.round(h*100)+'%'})};
    v.raf=requestAnimationFrame(draw);
  }).catch(()=>{});
}
function laiVoiceStop(keep){
  const v=LAI.voice;if(!v)return;LAI.voice=null;
  clearInterval(v.timer);cancelAnimationFrame(v.raf);
  try{v.rec.onend=null;v.rec.stop()}catch(e){}
  if(v.stream)v.stream.getTracks().forEach(t=>t.stop());
  if(v.ctx)try{v.ctx.close()}catch(e){}
  const s=$('#laiVoice');if(s)s.remove();const mic=$('#laiMic');if(mic)mic.classList.remove('on');
  const inp=$('#chatInp');if(inp){if(!keep)inp.value=v.base.replace(/\s+$/,'');inp.focus()}
}
