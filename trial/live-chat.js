/* ================= LIVE CHAT (EPIC-027) =================
   Only on /console, for logged-in accounts: the Console conversation talks to
   the real agent through this server's /api. On /trial TRIAL.live is false and
   none of this runs; the page stays a simulation.
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const LIVE={cid:null,msgs:[],busy:false,loaded:false,loading:false,t:0,ask:null,persona:null,topics:[],topicsLoaded:false,topicTab:'all',newTopic:false};
// Console agents (EPIC-030): personas the Multi Agent page adds. null = the base agent.
const LMA={agents:[],baseAnswers:0,loaded:false,tab:'agents'};
async function lmaLoad(){
  const d=await liveApi('GET','/api/console-agents?base='+encodeURIComponent(TRIAL.agentId));
  LMA.agents=d.agents||[];LMA.baseAnswers=d.baseAnswers||0;LMA.loaded=true;
  if(LIVE.persona)LIVE.persona=LMA.agents.find(a=>a.id===LIVE.persona.id)||null;
}
const liveWho=()=>LIVE.persona?{name:LIVE.persona.name,color:LIVE.persona.color,avatar:LIVE.persona.avatar}:TRIAL.role==='trial'?{name:'Agent',color:S.agent.color}:{name:S.agent.name,color:S.agent.color};
// Daftar chat (EPIC-066): the Chat menu opens on a list with one row per
// agent, showing its last message. A row opens that agent's chat; the back
// button of the chat returns here. Other ways into the chat skip the list.
// Phone only: on a wide screen the chat keeps its two panes.
const livePhone=()=>matchMedia('(max-width:900px)').matches;
if(TRIAL.live)document.addEventListener('click',e=>{const g=e.target.closest('[data-go]');if(g)LIVE.inbox=g.dataset.go==='chat'&&!g.dataset.prompt&&!!g.closest('#nav,#bnav')&&livePhone()},true);
function liveInboxHtml(){
  const tr=TRIAL.role==='trial';
  const list=[...(tr?[]:[{id:'',name:S.agent.name,role:'Agent utama',color:S.agent.color,enabled:true}]),...LMA.agents];
  const last=new Map(),n=new Map();
  for(const c of LIVE.box||[]){const k=c.personaId||'';if(c.unread)n.set(k,(n.get(k)||0)+1);const p=last.get(k);if(!p||c.updatedAt>p.updatedAt)last.set(k,c)}
  const rows=list.map((a,i)=>({a,i,c:last.get(a.id||'')})).sort((x,y)=>((y.c?y.c.updatedAt:0)-(x.c?x.c.updatedAt:0))||x.i-y.i);
  const prev=r=>{if(!r.a.enabled)return 'Sedang istirahat';if(!LIVE.box)return 'Memuat…';const c=r.c;if(!c)return 'Belum ada percakapan. Ketuk untuk mulai.';if(c.pending)return 'Sedang menjawab…';
    const m=c.lastMessage;return m?(m.role==='user'?'Kamu: ':'')+String(m.content).replace(/^\[Mode: [^\]]*\]\n/,'').replace(/[#*`|>]+/g,' ').replace(/\s+/g,' ').trim().slice(0,110):(c.title||'Topik baru')};
  const face=a=>agentFace(a,a.enabled?'happy':'sleep').replace(/ data-af="[^"]*"/,'').replace(/ title="Buka halaman agent"/,'');
  return `<div class="inbox-h"><h2>Chat</h2><span class="chip">${list.length} agent</span><label class="inbox-s">${ic('search',16)}<input id="inboxQ" placeholder="Cari agent…" aria-label="Cari agent" autocomplete="off"></label></div>
  <div class="inbox-l" id="inboxL">${!LMA.loaded?'<p class="topic-empty">Memuat agent…</p>':!rows.length?'<p class="topic-empty">Belum ada agent. Buat agent pertama di menu Multi Agent.</p>':rows.map(r=>`<button class="inbox-r" data-inbox="${esc(r.a.id||'')}" data-name="${esc((r.a.name+' '+(r.a.role||'')).toLowerCase())}" ${r.a.enabled?'':'disabled'}><span class="mas">${face(r.a)}</span><span class="t"><b><span>${esc(r.a.name)}</span>${r.a.role?`<i>${esc(r.a.role)}</i>`:''}<em>${r.c?liveAgo(r.c.updatedAt):''}</em></b><small>${esc(prev(r))}</small></span>${n.get(r.a.id||'')?`<span class="inbox-n" aria-label="${n.get(r.a.id||'')} percakapan belum dibaca">${n.get(r.a.id||'')}</span>`:''}</button>`.replace('class="inbox-r"',n.get(r.a.id||'')?'class="inbox-r new"':'class="inbox-r"')).join('')}</div>`;
}
function liveInboxShow(){
  const chat=document.querySelector('.chat');if(!chat)return;
  chat.classList.add('inboxed');
  let el=$('#liveInbox');if(!el){el=document.createElement('div');el.id='liveInbox';el.className='inbox';chat.parentNode.insertBefore(el,chat)}
  const q=$('#inboxQ'),v=q?q.value:'';
  el.innerHTML=liveInboxHtml();
  el.querySelectorAll('[data-inbox]').forEach(b=>b.onclick=()=>livePick(b.dataset.inbox));
  const i=$('#inboxQ');if(i){const f=()=>{const s=i.value.trim().toLowerCase();el.querySelectorAll('[data-inbox]').forEach(b=>b.hidden=!!s&&!b.dataset.name.includes(s))};i.oninput=f;if(v){i.value=v;f()}}
}
async function liveInboxLoad(){
  liveInboxShow();
  try{if(!LMA.loaded)await lmaLoad();const d=await liveApi('GET','/api/conversations?agent='+encodeURIComponent(TRIAL.agentId));LIVE.box=d.conversations||[]}catch(e){LIVE.box=LIVE.box||[]}
  if(LIVE.inbox&&liveOnScreen())liveInboxShow();
}
// Topics (EPIC-065): the side panel lists this agent's conversations, newest
// first. Choosing an agent moved to the selector in the message box.
const LIVE_CH={web:['chat','Console'],whatsapp:['wa','WhatsApp'],telegram:['tg','Telegram'],schedule:['clock','Jadwal'],task:['check','Tugas']};
const liveConvCount=()=>LIVE.topics.length;
function liveAgo(ms){const d=Date.now()-ms;if(d<60000)return 'baru saja';if(d<3600000)return Math.floor(d/60000)+' mnt';if(d<86400000)return Math.floor(d/3600000)+' jam';
  if(d<7*86400000)return Math.floor(d/86400000)+' hr';return new Date(ms).toLocaleDateString('id-ID',{day:'numeric',month:'short'})}
function liveConvList(f){
  f=LIVE.topicTab=f||LIVE.topicTab||'all';
  const rows=LIVE.topics.filter(c=>f==='all'||(f==='wa'&&c.channel==='whatsapp')||(f==='tg'&&c.channel==='telegram'));
  const head=`<button class="topic-new" data-live-topic-new="1">${ic('plus',15)}Topik baru</button>`;
  if(!LIVE.topicsLoaded)return head+'<p class="topic-empty">Memuat topik…</p>';
  if(!rows.length)return head+`<p class="topic-empty">${f==='all'?'Belum ada topik. Tulis pesan untuk memulai topik pertama.':'Belum ada topik dari '+(f==='wa'?'WhatsApp':'Telegram')+' untuk agent ini.'}</p>`;
  return head+rows.map(c=>{const ch=LIVE_CH[c.channel]||LIVE_CH.web,last=c.lastMessage;
    const nu=c.unread&&c.id!==LIVE.cid;
    return `<div class="topic-row"><button class="conv topic ${c.id===LIVE.cid?'on':''} ${nu?'new':''}" data-live-topic="${esc(c.id)}"><span class="tic">${ic(ch[0],15)}</span><span class="t"><b><span>${esc(c.title||'Topik tanpa judul')}</span><em>${liveAgo(c.updatedAt)}</em></b><small>${esc(last?(last.role==='user'?'Kamu: ':'')+String(last.content).replace(/^\[Mode: [^\]]*\]\n/,'').replace(/\s+/g,' ').slice(0,90):ch[1])}</small></span>${nu?'<i class="topic-dot" aria-label="Belum dibaca"></i>':''}</button><button class="topic-more" data-topic-more="${esc(c.id)}" aria-label="Opsi topik ${esc(c.title||'')}" title="Ganti nama atau hapus">⋯</button></div>`}).join('');
}
function liveTopicsPaint(){const l=$('#convList');if(l&&liveOnScreen())l.innerHTML=liveConvList();const n=$('#liveTopicN');if(n)n.textContent=LIVE.topics.length;
  const c=$('#topicCur');if(c){const t=LIVE.topics.find(x=>x.id===LIVE.cid),an=document.querySelector('.chat-head b');c.innerHTML=`<b>${esc(t?(t.title||'Topik tanpa judul'):'Topik baru')}</b><small>${esc(an?an.textContent.trim():'Agent')} · ${LIVE.topics.length} topik</small>`}}
// On a phone the topic list folds into one bar above the chat (EPIC-065): the
// bar shows the open topic, a "new" button, and a toggle for the list.
function liveTopicBar(){
  const chat=document.querySelector('.chat'),cl=document.querySelector('.chat-list');if(!chat||!cl)return;
  chat.classList.add('lc');
  if($('#topicTog'))return;
  const row=cl.querySelector('.row');if(!row)return;
  row.classList.add('topic-bar');
  row.insertAdjacentHTML('afterbegin',`<button class="topic-back" id="topicBack" aria-label="Kembali ke daftar chat" title="Daftar chat">${ic('chevL',18)}</button>`);
  $('#topicBack').onclick=()=>{clearTimeout(LIVE.t);LIVE.inbox=true;go('chat')};
  row.insertAdjacentHTML('beforeend',`<span class="topic-cur" id="topicCur" role="button" tabindex="0"></span><button class="topic-btn" data-live-topic-new="1" aria-label="Topik baru" title="Topik baru">${ic('plus',18)}</button><button class="topic-btn" id="topicTog" aria-expanded="false" aria-label="Daftar topik" title="Daftar topik">${ic('menu',18)}</button>`);
  $('#topicTog').onclick=()=>liveTopicFold(!cl.classList.contains('open'));
  $('#topicCur').onclick=()=>liveTopicFold(!cl.classList.contains('open'));$('#topicCur').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();liveTopicFold(!cl.classList.contains('open'))}};
  liveTopicsPaint();
}
function liveTopicFold(open){const cl=document.querySelector('.chat-list'),b=$('#topicTog');if(cl)cl.classList.toggle('open',!!open);if(b)b.setAttribute('aria-expanded',String(!!open))}
async function liveTopicsLoad(){
  if(TRIAL.role==='trial'&&!LIVE.persona){LIVE.topics=[];LIVE.topicsLoaded=true;liveTopicsPaint();return}
  const p=LIVE.persona?LIVE.persona.id:'none';
  try{const d=await liveApi('GET','/api/conversations?agent='+encodeURIComponent(TRIAL.agentId)+'&persona='+encodeURIComponent(p));LIVE.topics=d.conversations||[]}catch(e){}
  LIVE.topicsLoaded=true;liveTopicsPaint();
}
async function liveTopicOpen(id){
  if(LIVE.busy||id===LIVE.cid)return;
  clearTimeout(LIVE.t);LIVE.cid=id;LIVE.msgs=[];LIVE.loaded=false;liveTopicFold(false);liveTopicsPaint();liveRender();
  try{await liveRefresh()}catch(e){toast(e.message)}
  LIVE.loaded=true;if(liveOnScreen())liveRender();if(LIVE.busy)livePoll();
}
function liveTopicNew(){
  if(LIVE.busy)return;
  clearTimeout(LIVE.t);LIVE.cid=null;LIVE.msgs=[];LIVE.newTopic=true;liveTopicFold(false);liveTopicsPaint();liveRender();const i=$('#chatInp');if(i&&innerWidth>900)i.focus();
}
if(TRIAL.live)document.addEventListener('click',e=>{const t=e.target.closest('[data-live-topic]');if(t){e.preventDefault();liveTopicOpen(t.dataset.liveTopic);return}
  if(e.target.closest('[data-live-topic-new]')){e.preventDefault();liveTopicNew()}});
// Switches the Console chat to another agent and loads its latest conversation.
function livePick(id){
  clearTimeout(LIVE.t);LIVE.inbox=false;
  LIVE.persona=id?LMA.agents.find(a=>a.id===id)||null:null;
  LIVE.cid=null;LIVE.msgs=[];LIVE.busy=false;LIVE.loaded=false;LIVE.topics=[];LIVE.topicsLoaded=false;LIVE.newTopic=false;
  curConv='console';go('chat');
}
if(TRIAL.live)document.addEventListener('click',e=>{const b=e.target.closest('[data-live-persona]');if(b){e.preventDefault();livePick(b.dataset.livePersona)}});
// Attachments of a message: files the person sent, or files the agent made.
// Each opens through /api/files/<stored name>, which checks who may see it.
function liveAtt(m){
  const list=m.attachments||[];if(!list.length)return '';
  return '<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">'+list.map(a=>{
    const stored=String(a.path||'').split('/').pop();
    return `<a href="/api/files/${encodeURIComponent(stored)}?download=1" style="display:flex;align-items:center;gap:6px;font-size:12.5px;text-decoration:underline;color:inherit;word-break:break-all">${ic('clip',14)}${esc(a.name||stored)}</a>`}).join('')+'</div>';
}
const LIVE_QUICK=['Apa saja yang bisa kamu bantu?','Buatkan rencana kerja minggu ini','Draf balasan sopan untuk klien yang menagih progres','Ringkas poin penting dari teks yang akan aku kirim'];
const liveOnScreen=()=>page==='chat'&&curConv==='console';
async function liveApi(method,path,body){
  const r=await fetch(path,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  let d=null;try{d=await r.json()}catch(e){}
  if(r.status===401){location.href='/login';throw new Error('Sesi berakhir. Silakan login lagi.')}
  if(!r.ok)throw new Error((d&&d.error)||('HTTP '+r.status));
  return d;
}
const liveTime=ms=>new Date(ms).toTimeString().slice(0,5);
// Agent replies are Markdown. Everything is escaped first; only the marks
// below become HTML, and links only for http(s). (EPIC-031)
function liveMdInline(s){
  return s.replace(/`([^`\n]+)`/g,'<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g,'$1<i>$2</i>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g,'$1<i>$2</i>')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}
// Markdown of a reply. Lists keep their shape: a bullet list right under a
// numbered item is nested in it (so the numbering goes on: 1, 2, 3), an
// indented bullet nests under the bullet above, and a blank line between
// items does not end the list.
function liveMd(src){
  const parts=String(src||'').split(/^```[^\n]*\n?/m);
  let out='';
  parts.forEach((part,i)=>{
    if(i%2){out+=`<pre><code>${esc(part.replace(/\n$/,''))}</code></pre>`;return}
    const lines=esc(part).split('\n');let list=null,para=[],table=[];
    const flushPara=()=>{if(para.length){out+=`<p>${para.map(liveMdInline).join('<br>')}</p>`;para=[]}};
    const listHtml=l=>`<${l.tag}${l.tag==='ol'&&l.start>1?` start="${l.start}"`:''}>${l.items.map(x=>`<li>${liveMdInline(x.text)}${x.sub?listHtml(x.sub):''}</li>`).join('')}</${l.tag}>`;
    const flushList=()=>{if(list){out+=listHtml(list);list=null}};
    // Rows may come without the outer pipes or the |---| line. A short row (a
    // "Total" line) stretches its first cell, so its numbers stay under their columns.
    const flushTable=()=>{if(table.length){const rows=table.filter(r=>!/^\|?[\s:|-]*-{2,}[\s:|-]*$/.test(r)).map(r=>r.replace(/^\||\|$/g,'').split('|').map(c=>c.trim()));
      const n=Math.max(...rows.map(r=>r.length)),num=c=>/^[-+]?[\d.,\s]+%?$/.test(c)||c==='-';
      out+=`<div class="md-tw"><table>${rows.map((r,j)=>{const span=n-r.length+1;return `<tr>${r.map((c,x)=>{const cs=!x&&span>1?` colspan="${span}"`:'';return j?`<td${cs}${num(c)?' class="n"':''}>${liveMdInline(c)}</td>`:`<th${cs}>${liveMdInline(c)}</th>`}).join('')}</tr>`}).join('')}</table></div>`;table=[]}};
    const isRow=l=>/^\s*\|.*\|\s*$/.test(l),isLoose=l=>typeof l==='string'&&l.split('|').length>=3&&l.split('|').filter(c=>c.trim()).length>=2;
    const flush=()=>{flushPara();flushList();flushTable()};
    const item=(tag,text,indent,num)=>{
      flushPara();
      const last=list&&list.items[list.items.length-1];
      const nested=last&&(indent>=list.indent+2||(tag==='ul'&&list.tag==='ol'));
      if(nested){(last.sub=last.sub||{tag,start:num||1,items:[]}).items.push({text})}
      else{if(list&&list.tag!==tag)flushList();if(!list)list={tag,indent,start:num||1,items:[]};list.items.push({text})}
      list.gap=false;
    };
    for(let k=0;k<lines.length;k++){
      const raw=lines[k],l=raw.trimEnd();let m;
      // A row without outer pipes counts only next to another row, so one "a | b | c" sentence stays text.
      if(isRow(l)||(table.length&&l.includes('|'))||(isLoose(l)&&isLoose(lines[k+1]))){flushPara();flushList();table.push(l.trim());continue}
      flushTable();
      if(!l.trim()){flushPara();if(list)list.gap=true;continue}
      if((m=l.match(/^(#{1,6})\s+(.*)$/))){flush();out+=`<p class="md-h md-h${Math.min(3,m[1].length)}"><b>${liveMdInline(m[2])}</b></p>`;continue}
      if(/^\s*(-{3,}|\*{3,})\s*$/.test(l)){flush();out+='<hr>';continue}
      if((m=l.match(/^(\s*)(?:[-*•])\s+(.*)$/))){item('ul',m[2],m[1].length);continue}
      if((m=l.match(/^(\s*)(\d+)[.)]\s+(.*)$/))){item('ol',m[3],m[1].length,Number(m[2]));continue}
      // A wrapped line of the item above.
      if(list&&!list.gap&&/^\s{2,}\S/.test(l)){const it=list.items[list.items.length-1],t=it.sub?it.sub.items[it.sub.items.length-1]:it;t.text+=' '+l.trim();continue}
      flushList();para.push(l);
    }
    flush();
  });
  return `<div class="md">${out}</div>`;
}
if(TRIAL.live)document.head.insertAdjacentHTML('beforeend','<style>.md{white-space:normal;line-height:1.6;max-width:72ch}.md>:first-child{margin-top:0}.md>:last-child{margin-bottom:0}.md p{margin:0 0 10px}.md .md-h{margin:16px 0 6px;line-height:1.35}.md .md-h1{font-size:16.5px}.md .md-h2{font-size:15.5px}.md .md-h3{font-size:14.5px}.md ul,.md ol{margin:0 0 10px;padding-left:22px}.md li{margin:3px 0;padding-left:2px}.md li::marker{color:var(--muted)}.md ol>li::marker{font-weight:700;color:var(--text)}.md li>ul,.md li>ol{margin:4px 0 10px;padding-left:18px}.md ol>li:has(>ul),.md ol>li:has(>ol){margin-top:10px;font-weight:600}.md ol>li>ul,.md ol>li>ol{font-weight:400}.md ul{list-style:disc}.md li>ul{list-style:circle}.md code{font-family:"JetBrains Mono",monospace;font-size:12.5px;background:rgba(0,0,0,.06);padding:1px 5px;border-radius:6px}.md pre{background:rgba(0,0,0,.06);padding:10px 12px;border-radius:10px;overflow:auto;margin:0 0 10px;line-height:1.5}.md pre code{background:none;padding:0}.md .md-tw{overflow:auto;margin:0 0 10px}.md table{border-collapse:collapse;font-size:13px}.md th,.md td{border:1px solid var(--line-2);padding:5px 9px;text-align:left;vertical-align:top}.md th{background:var(--surface);font-weight:700;white-space:nowrap}.md td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.md tr:nth-child(odd) td{background:rgba(0,0,0,.025)}.md td[colspan]{font-weight:700}.md a{text-decoration:underline;color:inherit}.md hr{border:0;border-top:1px solid var(--line-2);margin:12px 0}</style>');
// EPIC-068: jempol untuk satu jawaban. Klik lagi jempol yang sama untuk menariknya.
const liveThumb=down=>`<svg class="i" viewBox="0 0 24 24" style="width:14px;height:14px${down?';transform:rotate(180deg)':''}"><path d="M7 10v11H3V10z"/><path d="M7 10l4-8a3 3 0 0 1 3 3v4h5a2 2 0 0 1 2 2.3l-1.2 7.1a2 2 0 0 1-2 1.6H7"/></svg>`;
function liveRate(m){
  if(!m.id||!LIVE.cid)return '';
  const b=(v,l)=>`<button class="rate-b${m.rating===v?' on':''}${v<0?' down':''}" data-rate="${v}" data-mid="${m.id}" aria-pressed="${m.rating===v}" aria-label="${l}" title="${l}">${liveThumb(v<0)}</button>`;
  return `<span class="rate">${b(1,'Jawaban ini membantu')}${b(-1,'Jawaban ini kurang tepat')}${m.rating===-1?`<button class="rate-n" data-rate-note="${m.id}">${m.ratingNote?'Catatan: '+esc(m.ratingNote.length>60?m.ratingNote.slice(0,59)+'…':m.ratingNote):'Tulis apa yang kurang'}</button>`:''}</span>`;
}
// EPIC-069: jempol turun bisa diberi catatan, dan catatan itu bisa dijadikan
// peraturan kerja agent supaya kesalahan yang sama tidak terulang.
function liveRateNote(mid){
  const m=LIVE.msgs.find(x=>String(x.id)===String(mid));if(!m)return;
  const a=LIVE.persona,cid=LIVE.cid;
  modal(`<h3>Apa yang kurang tepat?</h3><p class="sub">Catatanmu tersimpan bersama jawaban ini dan tampil di halaman Kinerja.</p>
    <div class="field"><label for="rnNote">Catatan</label><textarea class="inp" id="rnNote" rows="3" maxlength="300" placeholder="Jawabannya terlalu panjang dan tidak menyebut harga.">${esc(m.ratingNote||'')}</textarea></div>
    ${a?`<label class="row rn-opt"><input type="checkbox" id="rnAsRule"><span>Jadikan peraturan kerja ${esc(a.name)}</span></label>
    <div class="field" id="rnRuleBox" hidden><label for="rnRule">Peraturan untuk ${esc(a.name)}</label><input class="inp" id="rnRule" maxlength="160" placeholder="Jawab paling banyak lima kalimat dan selalu sebut harga."><p class="hint" style="margin-top:6px;line-height:1.5">Tulis sebagai perintah. ${esc(a.name)} mengikutinya mulai pesan berikutnya; kamu bisa mengubahnya di halaman agent, tab Cara Kerja.</p></div>`
      :`<p class="hint" style="line-height:1.5">Peraturan agent utama tim diatur di server, jadi catatan ini hanya tersimpan sebagai catatan.</p>`}
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="rnSave">${ic('check',15)}Simpan</button></div>`);
  const note=$('#rnNote'),box=$('#rnRuleBox'),chk=$('#rnAsRule'),rule=$('#rnRule');
  note.focus();
  if(chk)chk.onchange=()=>{box.hidden=!chk.checked;if(chk.checked){if(!rule.value)rule.value=note.value.trim().slice(0,160);rule.focus()}};
  $('#rnSave').onclick=async()=>{
    const text=note.value.trim(),want=chk&&chk.checked,r=want?rule.value.trim():'';
    if(!text){toast('Tulis catatannya dulu');note.focus();return}
    if(want&&!r){toast('Tulis peraturannya dulu');rule.focus();return}
    const b=$('#rnSave');b.disabled=true;
    try{
      const d=await liveApi('POST','/api/conversations/'+cid+'/messages/'+m.id+'/rating',{rating:-1,note:text});
      m.rating=-1;m.ratingNote=d.message.ratingNote;
      // Catatan sudah tersimpan; peraturan yang gagal tidak boleh menahan modal.
      let ruleErr='';
      if(want){
        try{
          await lmaLoad();
          const cur=(LMA.agents.find(x=>x.id===a.id)||{}).rules||[];
          if(!cur.includes(r))await liveApi('PATCH','/api/console-agents/'+a.id,{rules:[...cur,r]});
        }catch(e){ruleErr=e.message}
      }
      closeModal();toast(ruleErr?'Catatan disimpan, tapi peraturan belum tersimpan: '+ruleErr:want?'Catatan disimpan dan dijadikan peraturan '+a.name:'Catatan disimpan');
      if(LIVE.cid===cid&&page==='chat')liveRender();
    }catch(e){b.disabled=false;toast(e.message)}
  };
}
if(TRIAL.live)document.addEventListener('click',e=>{const b=e.target.closest('[data-rate-note]');if(b){e.preventDefault();liveRateNote(b.dataset.rateNote)}});
if(TRIAL.live)document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-rate]');if(!b||b.disabled)return;
  e.preventDefault();
  const m=LIVE.msgs.find(x=>String(x.id)===b.dataset.mid);if(!m)return;
  const v=Number(b.dataset.rate),next=m.rating===v?0:v,cid=LIVE.cid;
  b.disabled=true;
  try{
    await liveApi('POST','/api/conversations/'+cid+'/messages/'+m.id+'/rating',{rating:next});
    if(next)m.rating=next;else delete m.rating;
    delete m.ratingNote;
    if(LIVE.cid===cid){const box=b.closest('.rate');if(box)box.outerHTML=liveRate(m)}
    if(next===-1&&LIVE.cid===cid)liveRateNote(m.id);
  }catch(err){b.disabled=false;toast(err.message)}
});
const LIVE_TYPING='<div class="msg ai"><div class="bub typing"><i></i><i></i><i></i></div></div>';
function liveRender(){
  const el=$('#msgs');if(!el)return;
  const who=liveWho().name;
  const lastId=LIVE.msgs.length?LIVE.msgs[LIVE.msgs.length-1]:null;
  // A message sent in an answer mode starts with a "[Mode: ...]" line for the agent: show it as a chip.
  const mine=c=>{const x=/^\[Mode: ([^.\]]+)[^\]]*\]\n/.exec(c||'');return x?`<span class="lai-chip">${esc(x[1])}</span>${esc(c.slice(x[0].length))}`:esc(c)};
  let h=LIVE.msgs.map(m=>m.role==='user'
    ?`<div class="msg me"><div class="bub">${mine(m.content)}${liveAtt(m)}</div><span class="meta">Kamu · ${liveTime(m.createdAt)}</span></div>`
    :m.role==='error'
    ?`<div class="msg ai"><div class="bub" style="border:1px solid var(--red);color:var(--red)">${esc(m.content)}<button class="btn btn-line btn-sm" data-live-retry="1" style="margin-top:10px;display:flex">${ic('refresh',14)}Coba lagi</button></div><span class="meta">Gagal · ${liveTime(m.createdAt)}</span></div>`
    :`<div class="msg ai">${laiTrace(m)}<div class="bub">${liveMd(m.content)}${liveAtt(m)}</div>${laiApproval(m,m===lastId)}<span class="meta">${esc(who)} · ${liveTime(m.createdAt)}${liveRate(m)}</span></div>`).join('');
  if(!LIVE.loaded)h=LIVE_TYPING;
  else if(TRIAL.role==='trial'&&!LIVE.persona)h=`<div class="msg ai"><div class="bub">Belum ada agent. Buat agent pertamamu dulu.<button class="btn btn-red btn-sm" data-wizard="1" style="margin-top:10px;display:flex">${ic('wand',14)}Buka Setup Wizard</button></div></div>`;
  else if(!LIVE.msgs.length)h=`<div class="msg ai"><div class="bub">Halo ${esc(TRIAL.first)}! Aku ${esc(who)}. Tulis pesanmu di bawah, aku jawab langsung.</div></div>`;
  if(LIVE.busy)h+='<div class="msg ai lai-now" id="laiNow">'+laiNow()+'</div>';
  el.innerHTML=h;el.scrollTop=el.scrollHeight;laiAfterRender();
  const ch=document.querySelector('.chat');if(ch)ch.classList.toggle('has-msgs',LIVE.msgs.length>0);
  const rb=el.querySelector('[data-live-retry]');if(rb)rb.onclick=liveRetry;
}
async function liveRefresh(){
  const d=await liveApi('GET','/api/conversations/'+LIVE.cid+'/messages');
  LIVE.msgs=d.messages||[];LIVE.busy=!!d.pending;liveMarkRead();
}
// EPIC-067: an answer counts as read once it is on a screen the person looks at.
function liveMarkRead(){
  const id=LIVE.cid,m=LIVE.msgs[LIVE.msgs.length-1];
  if(!id||!m||m.role==='user'||LIVE.inbox||document.hidden||!liveOnScreen())return;
  LIVE.seen=LIVE.seen||{};if(LIVE.seen[id]>=m.createdAt)return;LIVE.seen[id]=m.createdAt;
  const t=LIVE.topics.find(x=>x.id===id);if(t&&t.unread){t.unread=false;liveTopicsPaint()}
  liveApi('POST','/api/conversations/'+id+'/read').catch(()=>{delete LIVE.seen[id]});
}
if(TRIAL.live)document.addEventListener('visibilitychange',()=>{if(!document.hidden)liveMarkRead()});
// EPIC-067: rename or delete one topic.
function liveTopicMenu(id){
  const c=LIVE.topics.find(x=>x.id===id);if(!c)return;
  modal(`<h3>Opsi topik</h3><div class="field"><label for="tpTitle">Judul topik</label><input class="inp" id="tpTitle" maxlength="80" value="${esc(c.title||'')}"></div>
    <div class="modal-foot"><button class="btn btn-line" id="tpDel" style="margin-right:auto;color:var(--red)">${ic('trash',15)}Hapus topik</button><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="tpSave">${ic('check',15)}Simpan</button></div>`);
  const inp=$('#tpTitle');inp.focus();inp.select();
  const save=async()=>{const v=inp.value.trim();if(!v){toast('Judul tidak boleh kosong');return}
    try{await liveApi('PATCH','/api/conversations/'+id,{title:v});closeModal();toast('Judul topik diganti');await liveTopicsLoad()}catch(e){toast(e.message)}};
  $('#tpSave').onclick=save;inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save()}};
  $('#tpDel').onclick=()=>{
    modal(`<h3>Hapus topik ini?</h3><p class="sub">"${esc(c.title||'Topik tanpa judul')}" dan semua pesannya dihapus permanen. Ini tidak bisa dibatalkan.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="tpDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#tpDelGo').onclick=async()=>{
      try{await liveApi('DELETE','/api/conversations/'+id);closeModal();toast('Topik dihapus');
        if(LIVE.cid===id){clearTimeout(LIVE.t);LIVE.cid=null;LIVE.msgs=[];LIVE.newTopic=false;LIVE.loaded=false;liveRender();await liveTopicsLoad();const n=LIVE.topics[0];if(n){LIVE.cid=n.id;await liveRefresh()}LIVE.loaded=true;liveTopicsPaint();liveRender()}
        else await liveTopicsLoad()}catch(e){toast(e.message)}};
  };
}
if(TRIAL.live)document.addEventListener('click',e=>{const b=e.target.closest('[data-topic-more]');if(b){e.preventDefault();e.stopPropagation();liveTopicMenu(b.dataset.topicMore)}},true);
// The agent may still be working after this page gave up waiting (a long
// turn, a reload): keep asking until the server says the turn is over.
function livePoll(){
  clearTimeout(LIVE.t);
  LIVE.t=setTimeout(async()=>{
    try{await liveRefresh()}catch(e){}
    if(liveOnScreen())liveRender();
    if(LIVE.busy)livePoll();
  },2500);
}
async function liveLoad(){
  laiComposer();liveTopicBar();
  if(LIVE.inbox&&!livePhone())LIVE.inbox=false;
  if(LIVE.inbox){liveInboxLoad();return}
  if(LIVE.loading)return;LIVE.loading=true;
  try{
    if(!LMA.loaded){try{await lmaLoad();const l=$('#convList');if(l&&liveOnScreen())l.innerHTML=liveConvList()}catch(e){}}
    if(TRIAL.role==='trial'&&!LIVE.persona){LIVE.persona=LMA.agents.find(a=>a.enabled)||null;const l=$('#convList');if(l&&liveOnScreen())l.innerHTML=liveConvList()}
    if(TRIAL.role==='trial'&&!LIVE.persona){LIVE.loaded=true;LIVE.loading=false;if(liveOnScreen())liveRender();return}
    await liveTopicsLoad();
    // Opens the newest topic, unless the person just asked for a new one.
    if(!LIVE.cid&&!LIVE.newTopic){const c=LIVE.topics[0];if(c)LIVE.cid=c.id;liveTopicsPaint()}
    if(LIVE.cid)await liveRefresh();
  }catch(e){toast(e.message)}
  LIVE.loaded=true;LIVE.loading=false;
  if(liveOnScreen())liveRender();
  if(LIVE.busy)livePoll();
  // A question handed over from another page (Data Room "Tanya agent").
  if(LIVE.ask&&!LIVE.busy){const a=LIVE.ask;LIVE.ask=null;liveSend(a.q,a.att)}
}
// Opens the Console chat and asks the agent, e.g. about a Data Room file.
function liveAsk(q,att){LIVE.inbox=false;LIVE.ask={q,att:att||[]};curConv='console';go('chat')}
// Runs one request that starts an agent turn, then shows what the server has.
async function liveTurn(start){
  let err=null;
  try{await start()}catch(e){err=e}
  try{if(LIVE.cid)await liveRefresh();else LIVE.busy=false}catch(e){LIVE.busy=false}
  // A dropped connection is not a failed turn: if the server still reports the
  // turn as running, say nothing and wait for it.
  if(err&&!LIVE.busy)toast(err.message);
  if(liveOnScreen())liveRender();
  liveTopicsLoad();
  if(LIVE.busy)livePoll();
}
function liveSend(q,attachments){
  q=(q||'').trim();attachments=attachments||[];
  if((!q&&!attachments.length)||LIVE.busy||!LIVE.loaded)return;
  LIVE.busy=true;LAI.t0=Date.now();LAI.progress=null;LIVE.msgs.push({role:'user',content:q,attachments,createdAt:Date.now()});liveRender();
  liveTurn(async()=>{
    if(!LIVE.cid){const d=await liveApi('POST','/api/conversations',{agentId:TRIAL.agentId,personaId:LIVE.persona?LIVE.persona.id:null});LIVE.cid=d.conversation.id;LIVE.newTopic=false}
    await liveApi('POST','/api/conversations/'+LIVE.cid+'/messages',{text:laiWire(q),attachments});
  });
}
function liveRetry(){
  if(LIVE.busy||!LIVE.cid)return;
  LIVE.busy=true;LAI.t0=Date.now();LAI.progress=null;liveRender();
  liveTurn(()=>liveApi('POST','/api/conversations/'+LIVE.cid+'/retry'));
}
// "Reset" starts a fresh conversation; the old one is archived, not deleted.
async function liveReset(){
  if(LIVE.busy)return;
  if(LIVE.cid){
    try{await liveApi('PATCH','/api/conversations/'+LIVE.cid,{archived:true})}catch(e){toast(e.message);return}
  }
  LIVE.cid=null;LIVE.msgs=[];LIVE.newTopic=true;liveRender();liveTopicsLoad();toast('Topik diarsipkan. Topik baru dimulai.');
}

/* ── EPIC-068: notifikasi pemilik (lonceng) ── */
const LNT={list:[],unread:0,outside:true,approveOutside:false,digest:true,digestTime:'07:00',channels:[],top:0,first:true,title:document.title,t:0};
const LNT_ICON={approval:['shield','amber'],answer:['chat','green'],job:['check','blue'],schedule:['clock','red'],delegation:['users','blue'],digest:['sun','amber']};
const lntAgo=ms=>{const s=Math.max(0,Math.round((Date.now()-ms)/1000));return s<60?'Baru saja':s<3600?Math.floor(s/60)+' mnt':s<86400?Math.floor(s/3600)+' jam':Math.floor(s/86400)+' hari'};
const lntCanPush=()=>typeof Notification!=='undefined';
function lntBadge(){
  const pip=document.querySelector('#bellBtn .pip');if(pip)pip.hidden=!LNT.unread;
  const b=$('#bellBtn');if(b)b.setAttribute('aria-label',LNT.unread?`Notifikasi, ${LNT.unread} belum dibaca`:'Notifikasi');
  document.title=(LNT.unread?`(${LNT.unread}) `:'')+LNT.title;
}
function lntTake(d){
  const fresh=LNT.first?[]:(d.notices||[]).filter(n=>n.id>LNT.top&&!n.read);
  LNT.list=d.notices||[];LNT.unread=d.unread||0;LNT.outside=d.outside!==false;LNT.approveOutside=!!d.approveOutside;LNT.digest=d.digest!==false;LNT.digestTime=d.digestTime||'07:00';LNT.channels=d.channels||[];
  LNT.top=LNT.list.reduce((m,n)=>Math.max(m,n.id),LNT.top);LNT.first=false;
  lntBadge();
  // Tab lain sedang dibuka: beri tahu lewat notifikasi browser, kalau pemilik sudah mengizinkannya.
  if(fresh.length&&document.hidden&&lntCanPush()&&Notification.permission==='granted'){
    for(const n of fresh.slice(0,3)){try{const x=new Notification(n.title,{body:n.body||'',tag:'reddie-'+n.id});x.onclick=()=>{window.focus();lntGo(n);x.close()}}catch(e){}}
  }
  if($('#notifDd')&&$('#notifDd').classList.contains('show'))lntPaint();
}
async function lntLoad(){try{lntTake(await liveApi('GET','/api/notices'))}catch(e){}}
function lntPaint(){
  const dd=$('#notifDd');if(!dd)return;
  const names={telegram:'Telegram',whatsapp:'WhatsApp'};
  const row=n=>{const[i,c]=LNT_ICON[n.kind]||['bell',''];return `<button class="list-row lnt-row${n.read?'':' new'}" data-lnt="${n.id}"${n.conversationId?'':' disabled'}><span class="ico-box ${c}" style="width:36px;height:36px">${ic(i,16)}</span><span class="t"><b>${esc(n.title)}</b>${n.body?`<small>${esc(n.body)}</small>`:''}<small class="lnt-at">${lntAgo(n.at)}</small></span></button>`};
  const out=LNT.channels.length
    ?`<label class="lnt-opt"><input type="checkbox" id="lntOut" ${LNT.outside?'checked':''}><span>Kirim juga ke ${LNT.channels.map(c=>names[c]||c).join(' dan ')} saya</span></label>`+
      (LNT.outside&&(TRIAL.role==='admin'||TRIAL.role==='trial')?`<label class="lnt-opt"><input type="checkbox" id="lntApOut" ${LNT.approveOutside?'checked':''}><span>Boleh menjawab izin perintah dari ${LNT.channels.map(c=>names[c]||c).join(' atau ')} (balas IZINKAN atau TOLAK)</span></label>`:'')
    :`<p class="hint lnt-hint">Supaya notifikasi sampai ke HP, hubungkan Telegram atau WhatsApp lalu tautkan dirimu sebagai pemilik di halaman integrasinya.</p>`;
  const push=lntCanPush()&&Notification.permission==='default'?`<button class="btn btn-line btn-sm" id="lntPush">${ic('bell',14)}Izinkan notifikasi browser</button>`
    :lntCanPush()&&Notification.permission==='denied'?`<p class="hint lnt-hint">Notifikasi browser diblokir di pengaturan browser ini.</p>`:'';
  dd.innerHTML=`<div class="lnt-h"><b>Notifikasi</b></div>
    <div class="lnt-list">${LNT.list.length?LNT.list.map(row).join(''):`<p class="hint lnt-hint">Belum ada notifikasi. Kamu diberi tahu di sini saat tugas selesai, jadwal gagal, atau agent menunggu izinmu.</p>`}</div>
    <div class="lnt-f"><div class="lnt-opt"><input type="checkbox" id="lntDig" ${LNT.digest?'checked':''} aria-label="Ringkasan pagi"><label for="lntDig">Ringkasan pagi tiap hari pukul</label><input type="time" class="inp lnt-time" id="lntDigAt" value="${esc(LNT.digestTime)}" ${LNT.digest?'':'disabled'} aria-label="Jam ringkasan pagi (WIB)"><span class="hint">WIB</span></div>${out}${push}</div>`;
}
async function lntGo(n){
  $('#notifDd').classList.remove('show');
  if(!n||!n.conversationId)return;
  try{if(!LMA.loaded)await lmaLoad()}catch(e){}
  clearTimeout(LIVE.t);LIVE.inbox=false;
  LIVE.persona=n.agent&&n.agent!=='main'?LMA.agents.find(a=>a.id===n.agent)||null:null;
  LIVE.cid=n.conversationId;LIVE.msgs=[];LIVE.busy=false;LIVE.loaded=false;curConv='console';go('chat');
}
function lntOpen(){
  const dd=$('#notifDd'),r=$('#bellBtn').getBoundingClientRect();
  dd.style.top=(r.bottom+8)+'px';dd.style.right=Math.max(12,innerWidth-r.right-60)+'px';
  if(dd.classList.toggle('show')){
    lntPaint();
    // Yang sedang tampil tetap bertanda baru; hitungan di lonceng langsung nol.
    if(LNT.unread){LNT.unread=0;lntBadge();liveApi('POST','/api/notices/read').then(d=>{LNT.list.forEach(n=>{n.read=true});LNT.unread=d.unread||0;lntBadge()}).catch(()=>{})}
  }
}
if(TRIAL.live){
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-lnt]');if(b){lntGo(LNT.list.find(n=>String(n.id)===b.dataset.lnt));return}
    if(e.target.closest('#lntPush')){Notification.requestPermission().then(p=>{toast(p==='granted'?'Notifikasi browser aktif':'Notifikasi browser tidak diizinkan');lntPaint()}).catch(()=>{})}
  });
  document.addEventListener('change',async e=>{
    if(e.target.id==='lntDig'||e.target.id==='lntDigAt'){
      const body=e.target.id==='lntDig'?{digest:e.target.checked}:{digestTime:e.target.value};
      if(body.digestTime===''){lntPaint();return}
      try{lntTake(await liveApi('PATCH','/api/notices/prefs',body));lntPaint();toast(LNT.digest?'Ringkasan pagi dikirim pukul '+LNT.digestTime+' WIB':'Ringkasan pagi dimatikan')}catch(err){toast(err.message);lntPaint()}
      return;
    }
    if(e.target.id==='lntApOut'){
      const on=e.target.checked;
      // Menyalakan berarti siapa pun yang memegang akun chat itu bisa meloloskan perintah: minta kepastian dulu.
      if(on&&!confirm('Dengan ini, balasan IZINKAN dari Telegram/WhatsApp-mu yang tertaut meloloskan satu perintah agent tanpa membuka console. Orang yang memegang HP atau akun chat itu bisa melakukan hal yang sama. Nyalakan?')){e.target.checked=false;return}
      try{lntTake(await liveApi('PATCH','/api/notices/prefs',{approveOutside:on}));lntPaint();toast(on?'Izin perintah bisa dijawab dari HP':'Izin perintah hanya bisa dijawab di console')}catch(err){toast(err.message);lntPaint()}
      return;
    }
    if(e.target.id!=='lntOut')return;
    try{lntTake(await liveApi('PATCH','/api/notices/prefs',{outside:e.target.checked}));toast(e.target.checked?'Notifikasi juga dikirim ke HP':'Notifikasi hanya di console')}catch(err){toast(err.message);lntPaint()}
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)lntLoad()});
  lntLoad();LNT.t=setInterval(lntLoad,20000);
}
