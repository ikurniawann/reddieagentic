/* ================= LIVE: REDDIE ERP UPGRADE DIALOG (EPIC-056) =================
   "Upgrade ke Reddie ERP" opens the owner's ERP setup wizard (/erp-wizard,
   trial/erp-wizard.html) in a frame over the console: only the wizard's window
   shows (EPIC-057), the console stays dimmed behind it. The wizard tells this page
   when to close (Exit Setup, Esc, or its final button) by postMessage. */
function erpWizardOpen(){
  if(!$('#erpWzCss')){const st=document.createElement('style');st.id='erpWzCss';
    st.textContent=`/* The console scales itself with html{zoom}; undo it here so the wizard shows at its own size and clicks land where they look. */
.erpwz{position:fixed;left:0;top:0;zoom:calc(1 / var(--z,1));width:100vw;height:100vh;z-index:950;background:rgba(10,10,11,.55);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:flex;animation:erpwzIn .25s ease}
@keyframes erpwzIn{from{opacity:0}to{opacity:1}}
.erpwz iframe{flex:1;border:0;width:100%;height:100%;background:transparent;color-scheme:normal}
.erpwz-x{position:absolute;top:14px;right:14px;z-index:2;width:38px;height:38px;border-radius:50%;background:rgba(14,14,16,.72);color:#fff;display:grid;place-items:center;box-shadow:0 6px 18px rgba(0,0,0,.35);backdrop-filter:blur(6px)}
.erpwz-x:hover{background:var(--red)}
/* On a phone the wizard fills the screen and its own Exit Setup sits here. */
@media (max-width:760px){.erpwz-x{display:none}}`;
    document.head.appendChild(st)}
  erpWizardClose();
  const box=document.createElement('div');box.className='erpwz';box.id='erpWz';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','Upgrade ke Reddie ERP');
  box.innerHTML=`<button class="erpwz-x" id="erpWzX" title="Tutup" aria-label="Tutup">${ic('x',18)}</button><iframe src="/erp-wizard" title="Setup Reddie ERP"></iframe>`;
  document.body.appendChild(box);
  $('#erpWzX').onclick=erpWizardClose;
  const f=box.querySelector('iframe');f.onload=()=>{try{f.contentWindow.focus()}catch(e){}};
}
function erpWizardClose(){const b=$('#erpWz');if(b)b.remove()}
// An account that already made its Reddie ERP has nothing to upgrade to: the
// sidebar's "Upgrade ke Reddie ERP" card hides. Checked on load and after the wizard.
function erpUpgradeSync(){if(!TRIAL.live)return;
  fetch('/api/erp-setup',{credentials:'same-origin'}).then(r=>r.ok?r.json():null).then(d=>{
    const has=!!(d&&d.erp&&d.erp.tenant);document.querySelectorAll('.sb-up').forEach(el=>{el.style.display=has?'none':''})}).catch(()=>{})}
erpUpgradeSync();
window.addEventListener('message',e=>{
  if(e.origin!==location.origin||!e.data||e.data.type!=='reddie-erp-wizard'||!$('#erpWz'))return;
  erpWizardClose();erpUpgradeSync();
  if(e.data.action==='done')toast('Konfigurasi Reddie ERP tersimpan. ERP segera hadir.');
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#erpWz'))erpWizardClose()});
// From /erp/open: this account has no Reddie ERP yet, so its wizard opens first.
(function(){try{const q=new URLSearchParams(location.search);if(q.get('erp')!=='setup')return;
  history.replaceState(null,'',location.pathname+location.hash);
  setTimeout(()=>{erpWizardOpen();toast('Akun ini belum punya Reddie ERP. Buat dulu lewat wizard ini.')},400)}catch(e){}})();
