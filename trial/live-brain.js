/* ================= LIVE: SECOND BRAIN (EPIC-055) =================
   A knowledge graph of the account's agents: each agent, its SOUL.md, its
   skills (SKILL.md, by category) and the Markdown files in its Data Room,
   linked by [[...]] and related skills. Data: GET /api/brain (graph) and
   GET /api/brain/note?id= (one note's text). The 3D "brain" engine follows
   the owner's graph-view.html design; everything lives in this closure so
   nothing clashes with the console's own globals. */
const BRN=(()=>{
  const S0={data:null,loading:false,all:false,off:new Set(),query:'',error:null};
  const opt={d3:true,spin:true,tags:false,ghost:true,label:false,rep:260,len:90,grav:20,size:4};
  let notes=new Map(),nodes=[],links=[],nodeById=new Map(),adj=new Map(),byName=new Map(),hubs=new Set();
  let cam={x:0,y:0,k:1},rot={y:0.4,x:-0.22},sphereR=300,frame=0,alpha=1,particles=[];
  let hover=null,selected=null,dragNode=null,rotating=false,panning=false,last=null,moved=0;
  let cv=null,ctx=null,W=0,H=0,running=false,ro=null;
  const FOV=1100,DPR=window.devicePixelRatio||1;
  const q=s=>document.querySelector(s);
  const h=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const COL={agent:'#e5242b',soul:'#fbbf24',skill:'#f87171',category:'#f4f4f5',file:'#60a5fa',tag:'#a1a1aa',ghost:'#71717a'};
  const TYPE={agent:'Agent',soul:'SOUL',skill:'Skill',category:'Kategori',file:'File .md',tag:'Tag',ghost:'Belum ada'};
  const norm=s=>String(s).toLowerCase().replace(/[\s_-]+/g,' ').trim();
  const avatars=new Map();
  const avatarImg=src=>{if(!src)return null;if(!avatars.has(src)){const i=new Image();i.src=src;avatars.set(src,i)}const i=avatars.get(src);return i.complete&&i.naturalWidth?i:null};

  /* ---------- page ---------- */
  /* Layout v2 (owner's graph-view-v2.html): the graph fills the stage; a
     glass top bar, a floating side panel (☰ or P) and a floating reader card. */
  function pageHtml(){
    return `<div class="brn" id="brnApp">
      <main class="brn-main" id="brnMain"><canvas id="brnCv"></canvas>
        <div id="brnTip" class="brn-tip"></div>
        <div id="brnEmpty" class="brn-empty"><div><h3>Memuat otak agent…</h3></div></div>
        <div class="brn-legend">${['agent','soul','skill','category','file'].map(t=>`<span><i style="background:${COL[t]}"></i>${TYPE[t]}</span>`).join('')}</div>
        <div class="brn-hint">drag: putar · shift+drag: geser · scroll: zoom · P: panel</div>
      </main>
      <div class="brn-top">
        <button class="brn-tbtn" id="brnSide" title="Panel (P)" aria-label="Buka panel">☰</button>
        <div class="brn-tbrand"><span class="brn-logo">${ic('cpu',14)}</span><b>Reddie Neural</b><span class="brn-pill" id="brnPill">0 note</span></div>
        <div class="brn-tsearch"><span>⌕</span><input type="search" id="brnQ" placeholder="Cari note…" value="${h(S0.query)}"></div>
        <span class="brn-sp"></span>
        <div class="brn-hud"><button id="brnZIn" title="Perbesar">+</button><button id="brnZOut" title="Perkecil">−</button><button id="brnZFit" title="Pas">⤢</button><button id="brnZShake" title="Acak ulang">↻</button><button id="brnFull" title="Layar penuh">⛶</button></div>
      </div>
      <aside class="brn-side">
        <div class="brn-brand"><span class="brn-logo">${ic('cpu',16)}</span><div><b>Reddie Brain</b><small>Skill & catatan tiap agent</small></div><button class="brn-x" id="brnSideX" title="Tutup" aria-label="Tutup panel">×</button></div>
        <div class="brn-sec"><h4>Agent</h4><div id="brnAgents" class="brn-agents"></div></div>
        <div class="brn-sec"><h4>Tampilan</h4>
          <label class="brn-tg">Mode 3D otak bulat <input type="checkbox" id="brnO3d" ${opt.d3?'checked':''}></label>
          <label class="brn-tg">Putar otomatis <input type="checkbox" id="brnOSpin" ${opt.spin?'checked':''}></label>
          <label class="brn-tg">Semua skill bawaan <input type="checkbox" id="brnOAll" ${S0.all?'checked':''}></label>
          <label class="brn-tg">Tampilkan #tag <input type="checkbox" id="brnOTags" ${opt.tags?'checked':''}></label>
          <label class="brn-tg">Link ke note yang belum ada <input type="checkbox" id="brnOGhost" ${opt.ghost?'checked':''}></label>
          <label class="brn-tg">Label selalu tampil <input type="checkbox" id="brnOLabel" ${opt.label?'checked':''}></label></div>
        <div class="brn-sec"><h4>Gaya tarik</h4>
          ${[['Rep','rep','Tolak',20,600],['Len','len','Panjang link',20,250],['Grav','grav','Gravitasi',0,100],['Size','size','Ukuran node',2,14]].map(([k,o,t,a,b])=>`<div class="brn-rng"><span>${t} <em id="brnV${k}">${opt[o]}</em></span><input type="range" id="brnF${k}" min="${a}" max="${b}" value="${opt[o]}"></div>`).join('')}</div>
        <div class="brn-sec"><div class="brn-stats"><div><b id="brnSN">0</b><small>note</small></div><div><b id="brnSL">0</b><small>link</small></div><div><b id="brnST">0</b><small>tag</small></div></div></div>
        <div class="brn-sec" style="padding-bottom:4px"><h4>Note</h4></div>
        <div id="brnList" class="brn-list"></div>
      </aside>
      <section class="brn-reader" id="brnReader">
        <header><h3 id="brnRTitle">—</h3><button id="brnRFocus" title="Fokus di graph">◎</button><button id="brnRClose" title="Tutup">×</button></header>
        <div id="brnRBody" class="brn-md"></div>
        <div id="brnRLinks" class="brn-rlinks"></div>
      </section>
    </div>`;
  }
  function toggleSide(force){const app=q('#brnApp');if(!app)return;const on=app.classList.toggle('side',force);const b=q('#brnSide');if(b)b.classList.toggle('on',on)}

  /* ---------- data ---------- */
  async function load(){
    S0.loading=true;S0.error=null;
    try{S0.data=await liveApi('GET','/api/brain'+(S0.all?'?all=1':''))}catch(e){S0.error=e.message;S0.data={notes:[],ghosts:[]}}
    S0.loading=false;
    if(page_on())rebuild(true);
  }
  const page_on=()=>!!(cv&&cv.isConnected);
  // EPIC-066: the brain lives in a tab of Multi Agent.
  const here=()=>page==='multi'&&typeof LMA!=='undefined'&&LMA.tab==='brain';
  const agentsOf=()=>(S0.data?S0.data.notes:[]).filter(n=>n.type==='agent');
  function visibleNote(n){return n.agents.some(a=>!S0.off.has(a))}

  function rebuild(fresh){
    const prev=new Map(nodes.map(n=>[n.id,n]));
    notes=new Map();byName=new Map();
    for(const n of (S0.data?S0.data.notes:[]))if(visibleNote(n)){notes.set(n.id,n);byName.set(norm(n.name),n.id)}
    const N=[],L=[],seen=new Set();
    const add=(id,type,label,src)=>{
      if(seen.has(id))return;seen.add(id);const p=prev.get(id),r=150+Math.random()*150;
      N.push({id,type,label,src,x:p?p.x:(Math.random()-.5)*(fresh?24:r),y:p?p.y:(Math.random()-.5)*(fresh?24:r),z:p?p.z:(opt.d3?(Math.random()-.5)*(fresh?24:r):0),vx:0,vy:0,vz:0,deg:0});
    };
    for(const n of notes.values())add(n.id,n.type,n.name,n);
    for(const n of notes.values()){
      for(const t of n.links)if(notes.has(t))L.push({s:n.id,t});
      if(opt.tags)for(const tg of n.tags){add('tag:'+tg,'tag','#'+tg);L.push({s:n.id,t:'tag:'+tg})}
    }
    if(opt.ghost)for(const [from,name,why] of (S0.data?S0.data.ghosts:[])){if(!notes.has(from))continue;const id='ghost:'+norm(name);add(id,'ghost',name,why?{why,tags:[],sub:'Skill nonaktif'}:null);L.push({s:from,t:id})}
    const lk=new Set();links=L.filter(l=>{const id=[l.s,l.t].sort().join('|');if(lk.has(id))return false;lk.add(id);return true});
    nodeById=new Map(N.map(n=>[n.id,n]));adj=new Map(N.map(n=>[n.id,new Set()]));
    for(const l of links){l.source=nodeById.get(l.s);l.target=nodeById.get(l.t);l.source.deg++;l.target.deg++;adj.get(l.s).add(l.t);adj.get(l.t).add(l.s)}
    nodes=N;
    const tags=new Set();notes.forEach(n=>n.tags.forEach(t=>tags.add(t)));
    const set=(id,v)=>{const e=q(id);if(e)e.textContent=v};
    set('#brnSN',notes.size);set('#brnPill',notes.size+' note');set('#brnSL',links.length);set('#brnST',tags.size);
    const em=q('#brnEmpty');
    if(em){em.style.display=notes.size?'none':'grid';em.innerHTML=`<div><h3>${S0.loading?'Memuat otak agent…':h(S0.error||'Belum ada isi')}</h3>${!S0.loading&&!S0.error?'<p>Buat agent di Multi Agent, aktifkan skill-nya, atau unggah file .md ke Data Room.</p>':''}</div>`}
    renderAgents();renderList();
    alpha=1;seedParticles();
    hubs=new Set([...nodes].sort((p,q2)=>q2.deg-p.deg).slice(0,10));
    if(selected&&!nodeById.has(selected.id))closeReader();
    if(fresh)fitLoop();
  }

  /* ---------- 3D simulation (graph-view.html) ---------- */
  function tick(){
    if(alpha<0.003&&!dragNode)return;
    const rep=opt.rep*40,len=opt.len,grav=opt.grav/2000,ns=nodes,n=ns.length,is3=opt.d3;
    for(let i=0;i<n;i++){const a=ns[i];for(let j=i+1;j<n;j++){const b=ns[j];let x=a.x-b.x,y=a.y-b.y,z=is3?a.z-b.z:0,d2=x*x+y*y+z*z;
      if(d2<0.01){x=Math.random()-.5;y=Math.random()-.5;d2=0.5}const d=Math.sqrt(d2),f=rep/d2*alpha,fx=x/d*f,fy=y/d*f,fz=z/d*f;
      a.vx+=fx;a.vy+=fy;a.vz+=fz;b.vx-=fx;b.vy-=fy;b.vz-=fz}}
    for(const l of links){const a=l.source,b=l.target,x=b.x-a.x,y=b.y-a.y,z=is3?b.z-a.z:0,d=Math.sqrt(x*x+y*y+z*z)||0.01,f=(d-len)*0.05*alpha,fx=x/d*f,fy=y/d*f,fz=z/d*f;
      a.vx+=fx;a.vy+=fy;a.vz+=fz;b.vx-=fx;b.vy-=fy;b.vz-=fz}
    const rs=[];
    for(const a of ns){
      a.vx-=a.x*grav*alpha*3;a.vy-=a.y*grav*alpha*3.8;a.vz-=a.z*grav*alpha*3.3;
      if(is3)a.vx+=Math.sign(a.x||1)*9*alpha/(1+Math.abs(a.x)/25);
      if(a===dragNode){a.vx=a.vy=a.vz=0;continue}
      a.vx*=0.6;a.vy*=0.6;a.vz*=0.6;const c=v=>Math.max(-40,Math.min(40,v));
      a.x+=c(a.vx);a.y+=c(a.vy);a.z=is3?a.z+c(a.vz):0;rs.push(Math.sqrt(a.x*a.x+a.y*a.y+a.z*a.z));
    }
    if(rs.length){rs.sort((p,q2)=>p-q2);sphereR=rs[Math.floor(rs.length*0.92)]||300}
    alpha*=0.99;
  }

  /* ---------- render ---------- */
  function resize(){if(!cv)return;const r=cv.getBoundingClientRect();W=r.width;H=r.height;cv.width=Math.max(1,W*DPR);cv.height=Math.max(1,H*DPR)}
  const radius=n=>(n.type==='agent'?opt.size*2.6:n.type==='category'?opt.size*1.3:n.type==='tag'?opt.size*0.8:opt.size)+Math.sqrt(n.deg)*opt.size*0.45;
  const matches=n=>S0.query&&n.label.toLowerCase().includes(S0.query);
  const glow=(()=>{const g=document.createElement('canvas');g.width=g.height=128;const c=g.getContext('2d');const gr=c.createRadialGradient(64,64,0,64,64,64);
    gr.addColorStop(0,'rgba(255,70,76,.75)');gr.addColorStop(.35,'rgba(229,36,43,.25)');gr.addColorStop(1,'rgba(229,36,43,0)');c.fillStyle=gr;c.fillRect(0,0,128,128);return g})();
  function project(n){
    const cy=Math.cos(rot.y),sy=Math.sin(rot.y),cx=Math.cos(rot.x),sx=Math.sin(rot.x);
    const x1=n.x*cy-n.z*sy,z1=n.x*sy+n.z*cy,y2=n.y*cx-z1*sx,z2=n.y*sx+z1*cx,f=FOV/(FOV+z2);
    n.px=x1;n.py=y2;n.depth=z2;n.f=f;n.sx=W/2+cam.x+x1*f*cam.k;n.sy=H/2+cam.y+y2*f*cam.k;
    n.sr=Math.max(1.2,radius(n)*f*Math.min(1.25,Math.max(0.5,Math.sqrt(cam.k))));
  }
  function seedParticles(){particles=[];const m=Math.min(90,links.length);for(let i=0;i<m;i++)particles.push({l:links[(Math.random()*links.length)|0],t:Math.random(),v:0.004+Math.random()*0.008})}
  function hudRings(cx,cy,R,t){
    ctx.save();ctx.translate(cx,cy);ctx.strokeStyle='rgba(229,36,43,.22)';ctx.lineWidth=1;ctx.beginPath();ctx.arc(0,0,R,0,7);ctx.stroke();
    ctx.setLineDash([2,6]);ctx.lineDashOffset=-t*12;ctx.strokeStyle='rgba(229,36,43,.35)';ctx.beginPath();ctx.arc(0,0,R*1.1,0,7);ctx.stroke();ctx.setLineDash([]);
    for(let i=0;i<120;i++){const a=i/120*Math.PI*2+t*0.05,long=i%10===0,r1=R*1.18,r2=r1+(long?10:4);ctx.strokeStyle=long?'rgba(255,90,95,.55)':'rgba(229,36,43,.22)';
      ctx.beginPath();ctx.moveTo(Math.cos(a)*r1,Math.sin(a)*r1);ctx.lineTo(Math.cos(a)*r2,Math.sin(a)*r2);ctx.stroke()}
    ctx.lineWidth=3;ctx.strokeStyle='rgba(229,36,43,.6)';for(let k=0;k<3;k++){const a=-t*0.35+k*Math.PI*2/3;ctx.beginPath();ctx.arc(0,0,R*1.3,a,a+0.55);ctx.stroke()}
    ctx.lineWidth=1.5;ctx.strokeStyle='rgba(255,255,255,.18)';for(let k=0;k<2;k++){const a=t*0.22+k*Math.PI;ctx.beginPath();ctx.arc(0,0,R*1.36,a,a+1.1);ctx.stroke()}
    if(ctx.createConicGradient){const g=ctx.createConicGradient(t*0.6,0,0);g.addColorStop(0,'rgba(229,36,43,.16)');g.addColorStop(.08,'rgba(229,36,43,0)');g.addColorStop(1,'rgba(229,36,43,0)');ctx.fillStyle=g;ctx.beginPath();ctx.arc(0,0,R*1.1,0,7);ctx.fill()}
    ctx.fillStyle='rgba(255,120,124,.75)';ctx.font='600 10px ui-monospace,Menlo,monospace';ctx.textAlign='center';
    ctx.fillText('R E D D I E   ·   S E C O N D   B R A I N',0,-R*1.3-18);
    ctx.fillStyle='rgba(255,255,255,.45)';ctx.fillText(`NODES ${nodes.length}  ·  LINKS ${links.length}  ·  SYNC ${(frame%60<30)?'●':'○'}  ·  ${opt.d3?'3D':'2D'}`,0,R*1.3+26);
    ctx.restore();
  }
  function draw(){
    frame++;const t=frame/60;
    if(opt.d3&&opt.spin&&!dragNode&&!hover&&!selected&&!rotating)rot.y+=0.0022;
    ctx.setTransform(DPR,0,0,DPR,0,0);
    const bg=ctx.createRadialGradient(W/2+cam.x,H/2+cam.y,0,W/2+cam.x,H/2+cam.y,Math.max(W,H)*0.75);
    bg.addColorStop(0,'#1d0a0c');bg.addColorStop(.55,'#0c0a0b');bg.addColorStop(1,'#060606');ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
    for(const n of nodes)project(n);
    if(nodes.length)hudRings(W/2+cam.x,H/2+cam.y,Math.max(60,sphereR*cam.k*1.02),t);
    const focus=hover||selected,nb=focus?adj.get(focus.id):null;
    const dim=n=>(focus&&n!==focus&&!(nb&&nb.has(n.id)))||(S0.query&&!matches(n));
    const depthA=n=>Math.max(0.12,Math.min(1,(n.f-0.72)/0.5));
    ctx.lineCap='round';
    for(const l of links){const a=l.source,b=l.target,hot=focus&&(a===focus||b===focus),da=(depthA(a)+depthA(b))/2;
      ctx.strokeStyle=hot?'rgba(255,90,95,.95)':`rgba(229,36,43,${(focus||S0.query)?0.05:0.06+da*0.2})`;ctx.lineWidth=hot?1.6:0.7;
      ctx.beginPath();ctx.moveTo(a.sx,a.sy);ctx.lineTo(b.sx,b.sy);ctx.stroke()}
    if(!focus&&!S0.query)for(const p of particles){
      if(!p.l){p.l=links[(Math.random()*links.length)|0];continue}
      p.t+=p.v;if(p.t>1){p.t=0;p.l=links[(Math.random()*links.length)|0];continue}
      const a=p.l.source,b=p.l.target,x=a.sx+(b.sx-a.sx)*p.t,y=a.sy+(b.sy-a.sy)*p.t;
      ctx.globalAlpha=depthA(a);ctx.drawImage(glow,x-7,y-7,14,14);ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x,y,1.1,0,7);ctx.fill()}
    const order=[...nodes].sort((p,q2)=>q2.depth-p.depth);
    for(const n of order){
      const d=dim(n),da=depthA(n);ctx.globalAlpha=d?0.08:da;
      let c=n.type==='agent'?((n.src&&n.src.color)||COL.agent):COL[n.type]||COL.skill;
      if(S0.query&&matches(n))c='#fbbf24';
      if(n===focus||n===selected)c='#ffffff';
      if(!d&&(n.deg>5||n===focus||n===selected||n.type==='agent')&&n.type!=='ghost'){const g=n.sr*(n===focus||n===selected?9:6);ctx.drawImage(glow,n.sx-g/2,n.sy-g/2,g,g)}
      ctx.fillStyle=c;ctx.beginPath();ctx.arc(n.sx,n.sy,n.sr,0,7);ctx.fill();
      const img=n.type==='agent'&&n.src?avatarImg(n.src.avatar):null;
      if(img&&n.sr>4){ctx.save();ctx.beginPath();ctx.arc(n.sx,n.sy,n.sr*0.86,0,7);ctx.clip();ctx.drawImage(img,n.sx-n.sr*0.86,n.sy-n.sr*0.86,n.sr*1.72,n.sr*1.72);ctx.restore()}
      if(n.type==='ghost'||n.type==='category'){ctx.fillStyle='#0c0a0b';ctx.beginPath();ctx.arc(n.sx,n.sy,n.sr*0.55,0,7);ctx.fill()}
      if(n===selected){ctx.strokeStyle='rgba(255,255,255,.7)';ctx.lineWidth=1;ctx.beginPath();ctx.arc(n.sx,n.sy,n.sr+6+Math.sin(t*4)*2,0,7);ctx.stroke()}
    }
    ctx.textAlign='center';ctx.textBaseline='top';
    for(const n of order){
      const near=nb&&nb.has(n.id);
      const show=opt.label||n===focus||near||matches(n)||n.type==='agent'||(hubs.has(n)&&n.f>1.0)||(cam.k*n.f>2.4);
      if(!show)continue;
      const d=dim(n);ctx.globalAlpha=d?0.1:(n===focus||near||matches(n)||n.type==='agent')?1:depthA(n)*0.9;
      const fs=Math.max(9,Math.min(15,11*Math.sqrt(n.f*Math.max(cam.k,0.7))));
      ctx.font=`${n===focus||n.type==='agent'||n.deg>14?600:400} ${fs}px Inter,-apple-system,Segoe UI,sans-serif`;
      ctx.fillStyle=n===focus?'#fff':'#d4d4d8';
      ctx.fillText(n.label.length>30?n.label.slice(0,28)+'…':n.label,n.sx,n.sy+n.sr+3);
    }
    ctx.globalAlpha=1;
  }
  function loop(){if(!page_on()||!here()){running=false;return}tick();draw();requestAnimationFrame(loop)}

  /* ---------- interaction ---------- */
  const pt=e=>{const r=cv.getBoundingClientRect();return {sx:e.clientX-r.left,sy:e.clientY-r.top}};
  function pick(sx,sy){let best=null,bd=Infinity;for(const n of nodes){const d=Math.hypot(n.sx-sx,n.sy-sy);if(d<n.sr+6&&n.depth<bd){bd=n.depth;best=n}}return best}
  function unproject(n,sx,sy){
    const x1=(sx-W/2-cam.x)/(n.f*cam.k),y2=(sy-H/2-cam.y)/(n.f*cam.k),z2=n.depth;
    const cy=Math.cos(rot.y),syy=Math.sin(rot.y),cx=Math.cos(rot.x),sxx=Math.sin(rot.x),y=y2*cx+z2*sxx,z1=-y2*sxx+z2*cx;
    n.x=x1*cy+z1*syy;n.y=y;n.z=opt.d3?-x1*syy+z1*cy:0;
  }
  function onDown(e){
    if(!page_on())return;const {sx,sy}=pt(e),n=pick(sx,sy);moved=0;last={x:e.clientX,y:e.clientY};
    try{cv.setPointerCapture(e.pointerId)}catch(_){}
    if(n){dragNode=n;alpha=Math.max(alpha,0.2)}else if(opt.d3&&e.button===0&&!e.shiftKey)rotating=true;else panning=true;
    cv.classList.add('drag');
  }
  function onMove(e){
    if(!page_on())return;const {sx,sy}=pt(e);
    if(dragNode){unproject(dragNode,sx,sy);alpha=Math.max(alpha,0.2);moved++;return}
    if(rotating){rot.y+=(e.clientX-last.x)*0.006;rot.x=Math.max(-1.4,Math.min(1.4,rot.x+(e.clientY-last.y)*0.006));last={x:e.clientX,y:e.clientY};moved++;return}
    if(panning){cam.x+=e.clientX-last.x;cam.y+=e.clientY-last.y;last={x:e.clientX,y:e.clientY};moved++;return}
    if(e.pointerType==='touch')return;
    hover=pick(sx,sy);const tip=q('#brnTip');if(!tip)return;
    if(hover){tip.innerHTML=`<b>${h(hover.label)}</b><small>${TYPE[hover.type]||''}${hover.src&&hover.src.sub?' · '+h(hover.src.sub):''} · ${hover.deg} koneksi</small>`;
      tip.style.display='block';tip.style.left=(sx+14)+'px';tip.style.top=(sy+14)+'px';cv.style.cursor='pointer'}
    else{tip.style.display='none';cv.style.cursor=''}
  }
  function onUp(){
    if(dragNode&&moved<3)openNode(dragNode);
    else if((panning||rotating)&&moved<3&&selected)closeReader();
    dragNode=null;panning=false;rotating=false;if(cv)cv.classList.remove('drag');
  }
  function zoomBy(f){cam.x*=f;cam.y*=f;cam.k=Math.min(8,Math.max(0.08,cam.k*f))}
  function fit(){if(!nodes.length)return;animateCam(0,0,Math.min(2.2,0.29*Math.min(W,H)/Math.max(sphereR,40)))}
  function fitLoop(){let c=0;const iv=setInterval(()=>{if(!page_on()){clearInterval(iv);return}const k=Math.min(2.2,0.29*Math.min(W,H)/Math.max(sphereR,40));cam.k+=(k-cam.k)*0.12;cam.x*=0.88;cam.y*=0.88;if(++c>140)clearInterval(iv)},16)}
  function centerOn(n,k=Math.max(cam.k,1.4)){project(n);const app=q('#brnApp'),wide=W>700,ox=wide&&app?((app.classList.contains('side')?148:0)-((app.classList.contains('reader')||selected)?228:0)):0;animateCam(-n.px*n.f*k+ox,-n.py*n.f*k,k)}
  function animateCam(x,y,k){const s={...cam},t0=performance.now();(function step(t){const p=Math.min(1,(t-t0)/500),e=1-Math.pow(1-p,3);cam.x=s.x+(x-s.x)*e;cam.y=s.y+(y-s.y)*e;cam.k=s.k+(k-s.k)*e;if(p<1)requestAnimationFrame(step)})(t0)}
  function bigBang(){nodes.forEach(n=>{n.x=(Math.random()-.5)*20;n.y=(Math.random()-.5)*20;n.z=opt.d3?(Math.random()-.5)*20:0;n.vx=n.vy=n.vz=0});alpha=1;fitLoop()}

  /* ---------- sidebar ---------- */
  function renderAgents(){
    const el=q('#brnAgents');if(!el)return;
    const ags=agentsOf();
    el.innerHTML=ags.length?ags.map(a=>{const key=a.agents[0],on=!S0.off.has(key);
      return `<button type="button" class="brn-ag ${on?'on':''}" data-brn-ag="${h(key)}" aria-pressed="${on}"><span class="mas">${agentFace({id:key,color:a.color,avatar:a.avatar},on?'happy':'sleep')}</span>${h(a.name)}</button>`}).join(''):'<small class="brn-muted">Belum ada agent</small>';
    el.querySelectorAll('[data-brn-ag]').forEach(b=>b.onclick=()=>{const k=b.dataset.brnAg;S0.off.has(k)?S0.off.delete(k):S0.off.add(k);rebuild(false)});
  }
  function renderList(){
    const fl=q('#brnList');if(!fl)return;
    const arr=[...notes.values()].filter(n=>n.type!=='agent').sort((a,b)=>a.type.localeCompare(b.type)||a.name.localeCompare(b.name));
    fl.innerHTML=arr.filter(n=>!S0.query||n.name.toLowerCase().includes(S0.query)).slice(0,400).map(n=>{
      const d=(nodeById.get(n.id)||{}).deg||0;
      return `<div class="brn-f ${selected&&selected.id===n.id?'on':''}" data-brn-id="${h(n.id)}"><i class="brn-dot" style="background:${COL[n.type]}"></i><span>${h(n.name)}</span><em>${d}</em></div>`}).join('')||'<div class="brn-muted" style="padding:8px">Tidak ada note.</div>';
    fl.querySelectorAll('[data-brn-id]').forEach(el=>el.onclick=()=>{const n=nodeById.get(el.dataset.brnId);if(n){openNode(n);centerOn(n)}});
  }

  /* ---------- reader ---------- */
  async function openNode(n){
    selected=n;renderList();
    const app=q('#brnApp');if(!app)return;app.classList.add('reader');
    q('#brnRTitle').textContent=n.label;
    const body=q('#brnRBody');
    const out=[...(adj.get(n.id)||[])].map(id=>nodeById.get(id)).filter(Boolean).sort((a,b)=>a.type.localeCompare(b.type)||a.label.localeCompare(b.label));
    const tags=n.src?n.src.tags:[];
    q('#brnRLinks').innerHTML=`<h5>Terhubung (${out.length})</h5>`+(out.slice(0,200).map(o=>`<a data-brn-go="${h(o.id)}"><i class="brn-dot" style="background:${COL[o.type]}"></i>${h(o.label)} <small>${o.src&&o.src.why==='skill-off'?'Skill nonaktif':TYPE[o.type]||''}</small></a>`).join('')||'<small class="brn-muted">—</small>')+
      (tags&&tags.length?'<h5>Tag</h5>'+tags.map(t=>`<a data-brn-tag="${h(t)}">#${h(t)}</a>`).join(''):'');
    wire(q('#brnRLinks'));
    if(n.type==='tag'){const t=n.label.slice(1);const list=[...notes.values()].filter(x=>x.tags.includes(t));
      body.innerHTML=`<p class="brn-muted">${list.length} note dengan tag ini.</p>`;return}
    if(n.type==='ghost'){body.innerHTML=n.src&&n.src.why==='skill-off'?`<p class="brn-muted">Skill <b>${h(n.label)}</b> ada, tapi belum aktif untuk agent ini. Nyalakan <b>Semua skill bawaan</b> untuk melihatnya, atau aktifkan di Multi Agent → Skill & Koneksi.</p>`:`<p class="brn-muted">Note <b>${h(n.label)}</b> belum ada. Note lain sudah menautkannya dengan [[${h(n.label)}]].</p>`;return}
    if(n.type==='agent'){const c=t=>out.filter(o=>o.type===t).length;
      body.innerHTML=`<div class="brn-agent"><span class="mas">${agentFace({color:n.src.color,avatar:n.src.avatar})}</span><div><b>${h(n.label)}</b><small>${c('skill')} skill · ${c('file')} catatan .md</small></div></div><p class="brn-muted">Klik SOUL untuk melihat kepribadian dan instruksi agent ini, atau klik skill dan catatannya di daftar bawah.</p>`;return}
    if(n.type==='category'){body.innerHTML=`<p class="brn-muted">Kategori skill <b>${h(n.label)}</b>. Skill di kategori ini ada di daftar bawah.</p>`;return}
    body.innerHTML='<p class="brn-muted">Memuat…</p>';
    let d;try{d=await liveApi('GET','/api/brain/note?id='+encodeURIComponent(n.id))}catch(e){if(selected===n)body.innerHTML=`<p class="brn-muted">${h(e.message)}</p>`;return}
    if(selected!==n)return;
    const text=String((d&&d.text)||''),fm=text.match(/^---\n([\s\S]*?)\n---/);
    body.innerHTML=(n.src&&n.src.sub?`<p class="brn-sub">${h(n.src.sub)}</p>`:'')+(fm?`<div class="brn-fm">${h(fm[1])}</div>`:'')+md(text.replace(/^---[\s\S]*?\n---\n?/,''));
    wire(body);
  }
  function wire(root){
    root.querySelectorAll('[data-brn-go]').forEach(a=>a.onclick=()=>{const n=nodeById.get(a.dataset.brnGo);if(n){openNode(n);centerOn(n)}});
    root.querySelectorAll('[data-brn-name]').forEach(a=>a.onclick=()=>{const id=byName.get(a.dataset.brnName)||'ghost:'+a.dataset.brnName;const n=nodeById.get(id);if(n){openNode(n);centerOn(n)}});
    root.querySelectorAll('[data-brn-tag]').forEach(a=>a.onclick=()=>{if(!opt.tags){opt.tags=true;const c=q('#brnOTags');if(c)c.checked=true;rebuild(false)}const n=nodeById.get('tag:'+a.dataset.brnTag);if(n){openNode(n);centerOn(n)}});
  }
  function closeReader(){const app=q('#brnApp');if(app)app.classList.remove('reader');selected=null;renderList()}

  /* ---------- mini Markdown: [[note]] links, and only http(s)/mailto web links ---------- */
  function inline(s){
    const codes=[];
    s=s.replace(/`([^`]+)`/g,(_,c)=>{codes.push(c);return `\u0000${codes.length-1}\u0000`});
    s=h(s);
    s=s.replace(/!\[\[([^\]]+)\]\]/g,(_,t)=>`<em class="brn-muted">📎 ${t}</em>`);
    s=s.replace(/\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]/g,(_,t,hh,a)=>{const k=norm(t.replace(/&amp;/g,'&'));return `<a class="wl ${byName.has(k)?'':'ghost'}" data-brn-name="${h(k)}">${a||t}</a>`});
    s=s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g,(_,alt)=>`<em class="brn-muted">🖼 ${alt||'gambar'}</em>`);
    s=s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,(_,t,u)=>{
      const raw=u.replace(/&amp;/g,'&');
      if(/\.md(#.*)?$/i.test(raw)&&!/^[a-z]+:/i.test(raw)){let k='';try{k=norm(decodeURIComponent(raw.replace(/#.*$/,'')).split('/').pop().replace(/\.md$/i,''))}catch(e){k=''}return `<a class="wl ${byName.has(k)?'':'ghost'}" data-brn-name="${h(k)}">${t}</a>`}
      return /^(https?:|mailto:)/i.test(raw)?`<a href="${h(raw)}" target="_blank" rel="noopener noreferrer">${t}</a>`:t});
    s=s.replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/__([^_]+)__/g,'<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g,'$1<i>$2</i>').replace(/~~([^~]+)~~/g,'<s>$1</s>').replace(/==([^=]+)==/g,'<mark>$1</mark>');
    s=s.replace(/(^|\s)#([A-Za-zÀ-￿][\w\-\/À-￿]*)/g,(_,p,t)=>`${p}<span class="brn-tag" data-brn-tag="${t.toLowerCase()}">#${t}</span>`);
    return s.replace(/\u0000(\d+)\u0000/g,(_,i)=>`<code>${h(codes[i])}</code>`);
  }
  function md(src){
    const lines=src.replace(/\r/g,'').split('\n');let out='',i=0;
    while(i<lines.length){
      const l=lines[i];let m;
      if(/^```/.test(l)){const buf=[];i++;while(i<lines.length&&!/^```/.test(lines[i]))buf.push(lines[i++]);i++;out+=`<pre><code>${h(buf.join('\n'))}</code></pre>`;continue}
      if((m=l.match(/^(#{1,6})\s+(.*)/))){out+=`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`;i++;continue}
      if(/^\s*(---|\*\*\*|___)\s*$/.test(l)){out+='<hr>';i++;continue}
      if(/^>\s?/.test(l)){const buf=[];while(i<lines.length&&/^>\s?/.test(lines[i]))buf.push(lines[i++].replace(/^>\s?/,''));out+=`<blockquote>${md(buf.join('\n'))}</blockquote>`;continue}
      if(/^\s*\|.*\|\s*$/.test(l)&&/^\s*\|?[\s:-]+\|/.test(lines[i+1]||'')){const row=r=>r.trim().replace(/^\||\|$/g,'').split('|').map(c=>inline(c.trim()));
        out+='<table><tr>'+row(l).map(c=>`<th>${c}</th>`).join('')+'</tr>';i+=2;while(i<lines.length&&/^\s*\|/.test(lines[i]))out+='<tr>'+row(lines[i++]).map(c=>`<td>${c}</td>`).join('')+'</tr>';out+='</table>';continue}
      if(/^\s*([-*+]|\d+\.)\s+/.test(l)){const ord=/^\s*\d+\./.test(l);let buf='';while(i<lines.length&&/^\s*([-*+]|\d+\.)\s+/.test(lines[i])){let t=lines[i++].replace(/^\s*([-*+]|\d+\.)\s+/,'');t=t.replace(/^\[ \]\s*/,'☐ ').replace(/^\[x\]\s*/i,'☑ ');buf+=`<li>${inline(t)}</li>`}out+=ord?`<ol>${buf}</ol>`:`<ul>${buf}</ul>`;continue}
      if(!l.trim()){i++;continue}
      const buf=[];while(i<lines.length&&lines[i].trim()&&!/^(#{1,6}\s|```|>|\s*([-*+]|\d+\.)\s)/.test(lines[i]))buf.push(lines[i++]);
      out+=`<p>${buf.map(inline).join('<br>')}</p>`;
    }
    return out;
  }

  /* ---------- mount ---------- */
  let wired=false;
  function mount(){
    css();
    cv=q('#brnCv');if(!cv)return;ctx=cv.getContext('2d');
    if(ro)ro.disconnect();ro=new ResizeObserver(resize);ro.observe(cv);resize();
    selected=null;hover=null;
    cv.addEventListener('pointerdown',onDown);
    cv.addEventListener('pointermove',onMove);
    cv.addEventListener('pointerup',onUp);cv.addEventListener('pointercancel',onUp);
    cv.addEventListener('pointerleave',()=>{hover=null;const t=q('#brnTip');if(t)t.style.display='none'});
    cv.addEventListener('contextmenu',e=>e.preventDefault());
    cv.addEventListener('wheel',e=>{e.preventDefault();const r=cv.getBoundingClientRect(),sx=e.clientX-r.left-W/2,sy=e.clientY-r.top-H/2;
      const k=Math.min(8,Math.max(0.08,cam.k*Math.exp(-e.deltaY*0.0015)));cam.x=sx-(sx-cam.x)*k/cam.k;cam.y=sy-(sy-cam.y)*k/cam.k;cam.k=k},{passive:false});
    cv.addEventListener('dblclick',e=>{const {sx,sy}=pt(e),n=pick(sx,sy);if(n)centerOn(n,2.2)});
    q('#brnZIn').onclick=()=>zoomBy(1.3);q('#brnZOut').onclick=()=>zoomBy(1/1.3);q('#brnZFit').onclick=fit;q('#brnZShake').onclick=bigBang;
    q('#brnSide').onclick=()=>toggleSide();q('#brnSideX').onclick=()=>toggleSide(false);
    q('#brnFull').onclick=()=>{const el=q('#brnApp');try{document.fullscreenElement?document.exitFullscreen():el.requestFullscreen()}catch(e){}};
    cv.addEventListener('pointerdown',()=>{if(W<700)toggleSide(false)});
    q('#brnRClose').onclick=closeReader;q('#brnRFocus').onclick=()=>selected&&centerOn(selected,1.8);
    q('#brnQ').oninput=e=>{S0.query=e.target.value.trim().toLowerCase();renderList()};
    q('#brnQ').onkeydown=e=>{if(e.key==='Enter'){const n=nodes.find(matches);if(n){openNode(n);centerOn(n)}}};
    const tg=(id,key,re)=>{q(id).onchange=e=>{opt[key]=e.target.checked;alpha=Math.max(alpha,0.5);if(re)rebuild(false)}};
    tg('#brnOSpin','spin');tg('#brnOTags','tags',true);tg('#brnOGhost','ghost',true);tg('#brnOLabel','label');
    q('#brnO3d').onchange=e=>{opt.d3=e.target.checked;if(!opt.d3){rot={x:0,y:0};nodes.forEach(n=>n.z=0)}else{rot={y:0.4,x:-0.22};nodes.forEach(n=>n.z=(Math.random()-.5)*200)}alpha=1;fitLoop()};
    q('#brnOAll').onchange=e=>{S0.all=e.target.checked;load()};
    [['Rep','rep'],['Len','len'],['Grav','grav'],['Size','size']].forEach(([k,o])=>{q('#brnF'+k).oninput=e=>{opt[o]=+e.target.value;q('#brnV'+k).textContent=e.target.value;alpha=Math.max(alpha,0.5)}});
    if(!wired){wired=true;window.addEventListener('keydown',e=>{if(!here()||!q('#brnApp'))return;
      if(e.key==='Escape'){if(q('#brnApp.reader'))closeReader();else toggleSide(false)}
      else if((e.key==='p'||e.key==='P')&&!/INPUT|TEXTAREA|SELECT/.test((document.activeElement||{}).tagName||''))toggleSide()})}
    nodes=[];links=[];
    if(S0.data)rebuild(true);
    load();
    if(!running){running=true;requestAnimationFrame(loop)}
  }

  function css(){
    if(q('#brnCss'))return;
    const st=document.createElement('style');st.id='brnCss';
    st.textContent=`.brn{position:relative;height:max(560px,calc(var(--vh,100vh) - 130px));border-radius:22px;overflow:hidden;background:#060606;color:#e4e4e7}
.brn:fullscreen{border-radius:0;height:100vh}
.brn-main{position:absolute;inset:0}
.brn-main canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}.brn-main canvas.drag{cursor:grabbing}
.brn-glass,.brn-top>div,.brn-tbtn,.brn-hud button{background:rgba(14,14,16,.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.08)}
.brn-top{position:absolute;top:16px;left:16px;right:16px;z-index:12;display:flex;align-items:center;gap:10px;pointer-events:none}
.brn-top>*{pointer-events:auto}
.brn-tbtn,.brn-hud button{width:38px;height:38px;border-radius:12px;color:#e4e4e7;font-size:15px;display:grid;place-items:center;transition:.15s}
.brn-tbtn:hover,.brn-hud button:hover{border-color:var(--red);color:#fff;background:rgba(229,36,43,.18)}
.brn-tbtn.on{background:var(--red);border-color:var(--red);color:#fff}
.brn-tbrand{display:flex;align-items:center;gap:9px;height:38px;padding:0 14px 0 6px;border-radius:12px;color:#fff}
.brn-tbrand b{font-size:13px;letter-spacing:.02em}.brn-tbrand .brn-logo{width:28px;height:28px;border-radius:9px}
.brn-pill{font-size:11px;font-weight:600;color:#ff8a8e;background:rgba(229,36,43,.16);padding:3px 9px;border-radius:999px;white-space:nowrap}
.brn-tsearch{display:flex;align-items:center;gap:8px;height:38px;width:min(360px,34vw);padding:0 12px;border-radius:12px;color:#71717a}
.brn-tsearch:focus-within{border-color:var(--red)}
.brn-tsearch input{border:none;background:transparent;height:100%;color:#fff;outline:none;font-size:12.5px;flex:1;min-width:0}
.brn-sp{flex:1}.brn-top .brn-hud{background:none;border:none;backdrop-filter:none;display:flex;gap:6px}
.brn-logo{width:32px;height:32px;border-radius:10px;background:var(--red);display:grid;place-items:center;color:#fff;box-shadow:0 6px 16px rgba(229,36,43,.45);flex-shrink:0}
.brn-side{position:absolute;z-index:11;top:70px;left:16px;bottom:16px;width:280px;border-radius:18px;display:flex;flex-direction:column;overflow:hidden;
  background:rgba(14,14,16,.74);backdrop-filter:blur(18px) saturate(140%);-webkit-backdrop-filter:blur(18px) saturate(140%);border:1px solid rgba(255,255,255,.08);box-shadow:0 24px 60px rgba(0,0,0,.55);
  opacity:0;transform:translateX(-24px) scale(.98);pointer-events:none;transition:opacity .22s,transform .25s cubic-bezier(.2,.8,.2,1)}
.brn.side .brn-side{opacity:1;transform:none;pointer-events:auto}
.brn-brand{padding:14px 12px 12px 16px;display:flex;align-items:center;gap:10px}.brn-brand b{font-size:14px;color:#fff;display:block}.brn-brand small{color:#8b8b93;font-size:11px}
.brn-x{margin-left:auto;color:#71717a;font-size:18px;width:28px;height:28px;border-radius:8px}.brn-x:hover{background:rgba(229,36,43,.2);color:#fff}
.brn-sec{padding:10px 14px;border-top:1px solid rgba(255,255,255,.06)}
.brn-sec h4{font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;color:#77777f;margin:0 0 8px;font-weight:600}
.brn-tg{display:flex;align-items:center;justify-content:space-between;padding:3px 0;cursor:pointer;color:#d6d6da;font-size:12.5px}.brn-tg input{accent-color:var(--red)}
.brn-rng{display:flex;flex-direction:column;gap:2px;margin:5px 0}.brn-rng span{display:flex;justify-content:space-between;color:#8b8b93;font-size:11.5px}.brn-rng em{font-style:normal}
.brn-rng input{width:100%;accent-color:var(--red)}
.brn-agents{display:flex;flex-wrap:wrap;gap:6px}
.brn-ag{display:flex;align-items:center;gap:6px;padding:4px 10px 4px 4px;border-radius:999px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04);color:#8b8b93;font-size:12px}
.brn-ag .mas{width:22px;height:22px;display:block}.brn-ag.on{color:#fff;border-color:var(--red)}
.brn-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.brn-stats div{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:9px;padding:6px;text-align:center}
.brn-stats b{display:block;font-size:15px;color:#fff}.brn-stats small{color:#8b8b93;font-size:10.5px}
.brn-list{flex:1;overflow:auto;padding:4px 8px 12px;min-height:0}
.brn-f{padding:6px 9px;border-radius:8px;cursor:pointer;color:#c9c9ce;display:flex;align-items:center;gap:8px;font-size:12.5px}
.brn-f span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.brn-f em{font-style:normal;color:#66666e;font-size:11px}
.brn-f:hover{background:rgba(255,255,255,.05)}.brn-f.on{background:var(--red);color:#fff}.brn-f.on em{color:#ffd5d6}
.brn-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex-shrink:0}
.brn-tip{position:absolute;z-index:13;pointer-events:none;background:rgba(14,14,16,.95);border:1px solid rgba(229,36,43,.5);color:#fff;padding:6px 10px;border-radius:8px;font-size:12px;display:none;max-width:280px}
.brn-tip small{color:#a1a1a8;display:block}
.brn-legend{position:absolute;left:16px;bottom:16px;display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;color:#a1a1aa;background:rgba(14,14,16,.72);backdrop-filter:blur(14px);padding:6px 11px;border-radius:10px;border:1px solid rgba(255,255,255,.08);transition:opacity .2s}
.brn.side .brn-legend{opacity:0}
.brn-legend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:-1px}
.brn-hint{position:absolute;left:50%;transform:translateX(-50%);bottom:18px;font-size:11px;color:#71717a;font-family:ui-monospace,Menlo,monospace;white-space:nowrap;transition:opacity .2s}
.brn.reader .brn-hint{opacity:0}
.brn-empty{position:absolute;inset:0;z-index:1;display:grid;place-items:center;pointer-events:none;text-align:center;color:#a1a1aa;padding:20px}
.brn-empty h3{color:#fff;font-size:19px;margin-bottom:6px}
.brn-reader{position:absolute;z-index:11;top:70px;right:16px;bottom:16px;width:min(440px,calc(100% - 32px));border-radius:18px;display:flex;flex-direction:column;overflow:hidden;
  background:rgba(14,14,16,.78);backdrop-filter:blur(18px) saturate(140%);-webkit-backdrop-filter:blur(18px) saturate(140%);border:1px solid rgba(229,36,43,.28);
  box-shadow:0 24px 60px rgba(0,0,0,.6),0 0 40px rgba(229,36,43,.08);opacity:0;transform:translateX(28px) scale(.98);pointer-events:none;transition:opacity .22s,transform .28s cubic-bezier(.2,.8,.2,1)}
.brn.reader .brn-reader{opacity:1;transform:none;pointer-events:auto}
.brn-reader:before{content:"";position:absolute;left:18px;right:18px;top:0;height:2px;background:linear-gradient(90deg,transparent,var(--red),transparent);border-radius:2px}
.brn-reader header{padding:12px 14px 12px 18px;border-bottom:1px solid rgba(255,255,255,.07);display:flex;align-items:center;gap:6px}
.brn-reader header h3{flex:1;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0;color:#fff}
.brn-reader header button{color:#71717a;font-size:17px;width:28px;height:28px;border-radius:7px}
.brn-reader header button:hover{background:rgba(229,36,43,.2);color:#fff}
.brn-md{flex:1;overflow:auto;padding:18px 22px 30px;font-size:14px;line-height:1.7;color:#c4c4cc}
.brn-md h1,.brn-md h2,.brn-md h3,.brn-md h4{margin:1em 0 .4em;line-height:1.3;color:#fff}.brn-md h1{font-size:1.5em}.brn-md h2{font-size:1.25em}.brn-md h3{font-size:1.1em}
.brn-md p{margin:.6em 0}.brn-md ul,.brn-md ol{margin:.5em 0 .5em 1.4em}
.brn-md code{background:rgba(255,255,255,.06);padding:1px 5px;border-radius:4px;font-size:.88em;color:#ff8a8e}
.brn-md pre{background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.06);padding:12px 14px;border-radius:10px;overflow:auto;margin:.8em 0}.brn-md pre code{background:none;padding:0;color:#e8e8ea}
.brn-md blockquote{border-left:3px solid var(--red);padding-left:12px;color:#a1a1aa;margin:.7em 0}
.brn-md a{color:#ff6b70;cursor:pointer}.brn-md a.ghost{color:#8b8b93;text-decoration:underline dotted}
.brn-md table{border-collapse:collapse;margin:.8em 0;font-size:.92em}.brn-md td,.brn-md th{border:1px solid rgba(255,255,255,.1);padding:4px 8px}
.brn-md mark{background:rgba(229,36,43,.25);color:#fff;padding:0 3px;border-radius:3px}.brn-md hr{border:none;border-top:1px solid rgba(255,255,255,.1);margin:1.2em 0}
.brn-tag{background:rgba(229,36,43,.18);color:#ffb3b5;padding:1px 8px;border-radius:10px;font-size:.82em;cursor:pointer}
.brn-fm{background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.07);border-radius:9px;padding:8px 10px;font-size:12px;color:#a1a1aa;margin-bottom:12px;white-space:pre-wrap;font-family:ui-monospace,Menlo,monospace}
.brn-sub{color:#8b8b93;font-size:12.5px;margin:0 0 10px}
.brn-rlinks{background:rgba(0,0,0,.25);border-top:1px solid rgba(255,255,255,.07);padding:10px 18px;max-height:38%;overflow:auto}
.brn-rlinks h5{font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:#8b8b93;margin:6px 0}
.brn-rlinks a{display:flex;align-items:center;gap:7px;padding:3px 0;color:#ff6b70;cursor:pointer;font-size:13px}.brn-rlinks a small{color:#8b8b93}
.brn-rlinks a:hover{text-decoration:underline}
.brn-agent{display:flex;gap:12px;align-items:center;margin-bottom:10px}.brn-agent .mas{width:52px;height:52px;display:block}.brn-agent b{display:block;font-size:16px;color:#fff}.brn-agent small{color:#8b8b93}
.brn-muted{color:#8b8b93}
.brn ::-webkit-scrollbar-thumb{background:rgba(255,255,255,.12)}
@media (max-width:900px){.brn{height:max(520px,calc(var(--vh,100vh) - 190px))}
  .brn-side{top:auto;left:8px;right:8px;bottom:8px;width:auto;height:62%}
  .brn-reader{top:auto;left:8px;right:8px;bottom:8px;width:auto;height:66%}
  .brn-top{top:8px;left:8px;right:8px;gap:6px}.brn-tsearch{width:auto;flex:1;min-width:0}.brn-tbrand,.brn-hud #brnZShake,.brn-hud #brnFull,.brn-sp{display:none}.brn-hint{display:none}
  .brn-tbtn,.brn-hud button{width:34px;height:34px}.brn-tsearch{height:34px}}`;
    document.head.appendChild(st);
  }

  return {pageHtml,mount};
})();
function brainPage(){return BRN.pageHtml()}
function brainAfter(){BRN.mount()}
