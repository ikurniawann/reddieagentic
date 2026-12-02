/* ================= LIVE: DIGITAL VIRTUAL OFFICE (EPIC-048) =================
   The 3D office with the account's real agents. An agent sits at its desk
   with the real task while it answers; the feed lists what it really did.
   Data: GET /api/office, refreshed every 5 seconds while the page is open. */
const LOFF={loaded:false,agents:[],feed:[]};
function loffApply(d){
  const byKey=new Map(LOFF.agents.map(a=>[a.key,a]));
  LOFF.agents=(d.agents||[]).map(x=>{
    // Keep the same objects, so the 3D agents see the new state.
    const a=byKey.get(x.key)||{id:x.key,key:x.key,model:''};
    return Object.assign(a,x,{id:x.key,color:x.color||(S.agent&&S.agent.color)||'#c62d22'});
  });
  LOFF.feed=d.feed||[];LOFF.loaded=true;
}
async function liveOfficeLoad(){
  try{loffApply(await liveApi('GET','/api/office'))}catch(e){LOFF.agents=[];LOFF.feed=[];LOFF.loaded=true;LOFF.error=e.message}
  if(page==='office')go('office');
}
function liveOfficeLoading(){
  return `<div class="page-h"><div><h2>Digital Virtual Office</h2><p>Kantor 3D tempat agent kamu bekerja.</p></div></div><div class="card"><div class="empty">Memuat agent…</div></div>`;
}
const loffIdle=a=>a.today?`Siap · ${a.today} jawaban hari ini`:'Siap menerima tugas';
const LIVE_OFFICE=TRIAL.live?{
  live:true,
  agents:()=>LOFF.agents,
  task:a=>a.busy?a.task:loffIdle(a),
  info:a=>a.busy?'Sedang bekerja':a.on?`${a.today||0} jawaban hari ini`:'Istirahat',
  start({agents,setBubble,sendTo,pushFeed,timers}){
    const byKey=k=>LOFF.agents.find(a=>a.key===k);
    const seen=new Set();
    const feedIn=list=>list.slice().reverse().forEach(f=>{if(seen.has(f.id))return;seen.add(f.id);const a=byKey(f.agent);if(a)pushFeed(a,f.text,f.at)});
    if(!LOFF.agents.length){const feed=$('#feed');if(feed)feed.innerHTML=`<div class="empty">${esc(LOFF.error||'Belum ada agent. Buat agent di Multi Agent dulu.')}</div>`;return}
    feedIn(LOFF.feed);
    if(!LOFF.feed.length){const feed=$('#feed');if(feed&&!feed.children.length)feed.innerHTML='<div class="empty" id="loffEmpty">Belum ada aktivitas. Coba kirim pesan ke agent di Chat.</div>'}
    let was=new Map(LOFF.agents.map(a=>[a.key,a.busy+'|'+a.task+'|'+a.on]));
    const keys=()=>LOFF.agents.map(a=>a.key).join(',');
    const k0=keys();
    timers.push(setInterval(async()=>{
      if(page!=='office')return;
      let d;try{d=await liveApi('GET','/api/office')}catch(e){return}
      if(page!=='office')return;
      loffApply(d);
      if(keys()!==k0){go('office');return}   // an agent was added or removed: rebuild the office
      agents.forEach(g=>{
        const a=g.a,now=a.busy+'|'+a.task+'|'+a.on;
        if(was.get(a.key)===now)return;
        if(!a.on)setBubble(g,'💤 Istirahat');
        else{setBubble(g,a.busy?a.task:loffIdle(a));if(a.busy&&g.seat)sendTo(g,'desk')}
      });
      was=new Map(LOFF.agents.map(a=>[a.key,a.busy+'|'+a.task+'|'+a.on]));
      const e=$('#loffEmpty');if(e&&LOFF.feed.length)e.remove();
      feedIn(LOFF.feed);
    },5000));
  }
}:null;
