/* ================= LIVE: USAGE TOUR (EPIC-049) =================
   A step-by-step tooltip tour of the console: it dims the page, rings one
   menu at a time and explains it. Offered at the end of the setup wizard and
   replayed any time from the "Tour" button in the top bar. Purely in the
   browser: nothing is stored. Uses the design's ic() and esc(). */
const LTOUR_STEPS=[
  {sel:'#nav [data-go="chat"]',title:'Chat Agent',text:'Ngobrol dan beri tugas ke agent. Kirim file, minta ringkasan, atau suruh agent membuat dokumen.'},
  {sel:'#nav [data-go="multi"]',title:'Multi Agent',text:'Buat beberapa agent dengan peran berbeda, mis. satu untuk sales dan satu untuk keuangan. Setiap agent punya memori dan folder sendiri.'},
  {sel:'#nav [data-go="schedule"]',title:'Schedule & Automation',text:'Atur tugas rutin, mis. laporan setiap pagi jam 8. Agent menjalankannya sendiri dan hasilnya masuk ke chat.'},
  {sel:'#nav [data-go="data"]',title:'Data Room',text:'Simpan file yang boleh dibaca agent. Setiap agent punya folder sendiri.'},
  {sel:'#nav [data-go="office"]',title:'Digital Virtual Office',text:'Kantor 3D tempat kamu melihat agent mana yang sedang bekerja dan apa yang sudah mereka kerjakan.'},
  {sel:'#nav [data-grp="wa"]',title:'WhatsApp',text:'Tautkan nomor WhatsApp khusus bot, hubungkan WhatsApp pribadimu, dan pilih siapa saja yang boleh dibalas.'},
  {sel:'#nav [data-go="local"]',title:'Local Connection',text:'Beri agent akses ke file di laptop atau PC kamu. Kamu memilih agent mana yang boleh memakai PC itu.'},
  {sel:'#tourBtn',title:'Ulangi tour',text:'Klik Tour di sini kapan saja untuk melihat penjelasan ini lagi.'}
];
const LTOUR={i:0,on:false,after:null};

function ltourCss(){
  if($('#ltourCss'))return;
  const st=document.createElement('style');st.id='ltourCss';
  st.textContent=`.tour-btn{height:48px;padding:0 18px 0 14px;border-radius:999px;background:var(--surface);box-shadow:var(--shadow);display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px;color:inherit;flex-shrink:0}
.tour-btn:hover{color:var(--red)}
#ltour{position:fixed;inset:0;z-index:900}
#ltour .lt-ring{position:fixed;border-radius:14px;box-shadow:0 0 0 9999px rgba(10,10,12,.58);outline:3px solid var(--red);outline-offset:2px;pointer-events:none;transition:all .22s ease}
#ltour .lt-ring.none{width:0!important;height:0!important;left:50%!important;top:40%!important;outline:none}
#ltour .lt-tip{position:fixed;width:min(340px,calc(100vw - 32px));background:var(--surface);border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.3);padding:18px 18px 14px;transition:top .22s ease,left .22s ease}
#ltour .lt-tip h3{font-size:16px;margin:0 30px 6px 0}
#ltour .lt-tip p{font-size:13.5px;line-height:1.6;color:var(--muted);margin:0}
#ltour .lt-foot{display:flex;align-items:center;gap:8px;margin-top:14px}
#ltour .lt-n{font-size:12px;color:var(--muted);margin-right:auto}
#ltour .lt-x{position:absolute;top:10px;right:10px;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;color:var(--muted)}
#ltour .lt-x:hover{background:var(--line)}
.wz-wa{display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap}
.lw-styles{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px}.lw-styles .chip{font-size:13px;padding:8px 14px;cursor:pointer}
@media (max-width:720px){.tour-btn{height:42px;padding:0 12px}.tour-btn span{display:none}}`;
  document.head.appendChild(st);
}

const ltourSeen=el=>{if(!el)return false;const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&r.right>0&&r.left<innerWidth};
// The target on screen. On a phone the sidebar is folded away: point at the
// same page in the bottom bar, or at its Menu button.
function ltourTarget(step){
  const el=document.querySelector(step.sel);if(ltourSeen(el))return {el};
  const id=(/data-(?:go|grp)="([^"]+)"/.exec(step.sel)||[])[1];
  const bn=id&&document.querySelector('#bnav [data-go="'+id+'"]');if(ltourSeen(bn))return {el:bn};
  const menu=id&&document.querySelector('#bnav [data-menu]');if(ltourSeen(menu))return {el:menu,menu:true};
  return {el:null};
}
// The page scales itself with html{zoom}: rects come back scaled, while
// left/top set on an element are scaled again. Work in the page's own units.
const ltourZoom=()=>{const h=document.documentElement;return h.currentCSSZoom||parseFloat(getComputedStyle(h).zoom)||1};
function ltourPlace(){
  const box=$('#ltour');if(!box)return;
  const step=LTOUR_STEPS[LTOUR.i],el=ltourTarget(step).el,ring=box.querySelector('.lt-ring'),tip=box.querySelector('.lt-tip');
  const z=ltourZoom(),W=innerWidth/z,H=innerHeight/z,tw=tip.offsetWidth,th=tip.offsetHeight,gap=14,pad=16;
  if(!el){ring.classList.add('none');tip.style.left=Math.max(pad,(W-tw)/2)+'px';tip.style.top=Math.max(pad,(H-th)/2)+'px';return}
  const q=el.getBoundingClientRect(),r={left:q.left/z,top:q.top/z,width:q.width/z,height:q.height/z,right:q.right/z,bottom:q.bottom/z};
  ring.classList.remove('none');
  Object.assign(ring.style,{left:r.left-4+'px',top:r.top-4+'px',width:r.width+8+'px',height:r.height+8+'px'});
  let x,y;
  if(r.right+gap+tw<=W-pad){x=r.right+gap;y=r.top+r.height/2-th/2}       // right of a sidebar item
  else if(r.bottom+gap+th<=H-pad){x=r.right-tw;y=r.bottom+gap}            // below a top-bar button
  else{x=r.left+r.width/2-tw/2;y=r.top-gap-th}                           // above
  tip.style.left=Math.min(Math.max(pad,x),W-tw-pad)+'px';
  tip.style.top=Math.min(Math.max(pad,y),H-th-pad)+'px';
}
function ltourShow(){
  const box=$('#ltour');if(!box)return;
  const n=LTOUR_STEPS.length,step=LTOUR_STEPS[LTOUR.i],last=LTOUR.i===n-1;
  const el=ltourTarget(step).el;if(el&&el.scrollIntoView)el.scrollIntoView({block:'nearest'});
  box.querySelector('.lt-tip').innerHTML=`<button class="lt-x" id="ltX" title="Tutup tour" aria-label="Tutup tour">${ic('x',16)}</button>
    <h3 id="ltTitle">${esc(step.title)}</h3><p>${esc(step.text)}${ltourTarget(step).menu?' Buka lewat tombol <b>Menu</b> di bawah.':''}</p>
    <div class="lt-foot"><span class="lt-n">${LTOUR.i+1} / ${n}</span>
    ${LTOUR.i>0?`<button class="btn btn-line btn-sm" id="ltBack">Kembali</button>`:''}
    <button class="btn btn-red btn-sm" id="ltNext">${last?'Selesai':'Lanjut'}</button></div>`;
  $('#ltX').onclick=ltourEnd;
  const b=$('#ltBack');if(b)b.onclick=()=>ltourGo(-1);
  $('#ltNext').onclick=()=>last?ltourEnd():ltourGo(1);
  ltourPlace();$('#ltNext').focus();
}
function ltourGo(d){LTOUR.i=Math.min(Math.max(0,LTOUR.i+d),LTOUR_STEPS.length-1);ltourShow()}
function ltourStart(opt){
  ltourCss();
  if(LTOUR.on)ltourEnd(true);
  LTOUR.i=0;LTOUR.on=true;LTOUR.after=(opt&&opt.after)||null;
  // The tour points at the full menu: unfold a collapsed sidebar for it.
  if(S.mini){S.mini=false;try{renderNav()}catch(e){}}
  const box=document.createElement('div');box.id='ltour';
  box.innerHTML='<div class="lt-ring"></div><div class="lt-tip" role="dialog" aria-modal="true" aria-labelledby="ltTitle" aria-live="polite"></div>';
  // A click on the dimmed page does nothing; only the tooltip's buttons move on.
  box.addEventListener('click',e=>e.stopPropagation());
  document.body.appendChild(box);
  ltourShow();
}
function ltourEnd(quiet){
  const box=$('#ltour');if(box)box.remove();
  if(!LTOUR.on)return;LTOUR.on=false;
  const after=LTOUR.after;LTOUR.after=null;
  if(quiet!==true&&after)after();
}
addEventListener('resize',()=>{if(LTOUR.on)ltourPlace()});
document.addEventListener('keydown',e=>{
  if(!LTOUR.on)return;
  if(e.key==='Escape'){e.preventDefault();ltourEnd()}
  else if(e.key==='ArrowRight'&&LTOUR.i<LTOUR_STEPS.length-1)ltourGo(1);
  else if(e.key==='ArrowLeft'&&LTOUR.i>0)ltourGo(-1);
});
// The "Tour" button sits in the top bar, left of the account chip.
document.addEventListener('DOMContentLoaded',()=>{
  if(!TRIAL.live||$('#tourBtn'))return;
  ltourCss();
  const u=$('#userBtn');if(!u)return;
  const b=document.createElement('button');b.className='tour-btn';b.id='tourBtn';b.title='Tour penggunaan console';b.setAttribute('aria-label','Tour');
  b.innerHTML=ic('spark',18)+'<span>Tour</span>';b.onclick=()=>ltourStart();
  u.parentNode.insertBefore(b,u);
});
