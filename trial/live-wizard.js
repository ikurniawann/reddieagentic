/* ================= LIVE SETUP WIZARD (EPIC-034, design EPIC-036) =================
   Only on /console. Uses the design's wizard (#wz: dark step rail, form,
   progress bar) for real work: a trial account without a password sets one
   first, then the first agent is created on the last step (a Hermes profile
   of its own). A team admin starts at the agent step. Uses liveApi, LMA,
   lmaLoad, livePick and the design's mascot(), ic(), esc().
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const isTrialAcc=TRIAL.role==='trial';
const LWZ={step:0,steps:[],agent:{name:'',role:'Executive Assistant',persona:'',color:'#c62d22',style:'professional'},created:null,busy:false};
const LWZ_ROLES=['Executive Assistant','Customer Support','Sales Assistant','Finance Assistant','Marketing Assistant','Research Assistant'];
const LWZ_INFO={
  password:['Password','Untuk masuk lagi'],
  agent:['Identitas Agent','Nama & kepribadian'],
  brain:['AI Brain','Model yang dipakai'],
  channel:['Channel Chat','Console, WhatsApp, Telegram'],
  done:['Aktifkan','Review & aktifkan'],
  wa:['WhatsApp','Tautkan nomor bot'],
  tour:['Tour','Kenali menu console']
};
const LWZ_MIN_PW=10;

function liveWizard(){
  const t=TRIAL.trial||{};
  // A trial account created its password on /verify before logging in; only an
  // account from before that (no password yet) still gets the step here.
  LWZ.steps=[...(isTrialAcc&&!t.passwordSet?['password']:[]),'agent','brain','channel','done','wa','tour'];
  LWZ.step=0;LWZ.created=null;LWZ.busy=false;LWZ.wa=null;
  $('#wz').classList.add('show');lwzRender();
}
function lwzClose(){$('#wz').classList.remove('show');clearInterval(LWZ.waTimer)}
// The password step cannot be skipped: without it a trial account cannot log in again.
const lwzCanClose=()=>!LWZ.busy&&LWZ.steps[LWZ.step]!=='password';

function lwzPreview(){
  const a=LWZ.agent,name=($('#lwN')&&$('#lwN').value.trim())||a.name,role=($('#lwR')&&$('#lwR').value)||a.role;
  return `<span class="mas">${mascot(a.color)}</span><div><b style="font-size:18px">${esc(name||'Nama agent')}</b><div class="hint">${esc(role)} · siap bekerja</div><div style="background:var(--surface);padding:10px 14px;border-radius:14px;margin-top:10px;font-size:13px">Halo! Aku ${esc(name||'agent kamu')}, ada yang bisa dibantu? 👋</div></div>`;
}

function lwzBody(s){
  const a=LWZ.agent,lim=esc(String((TRIAL.trial||{}).dailyLimit||50));
  if(s==='password')return `<h2>Buat password dulu</h2><p class="sub">Kamu masuk lagi nanti dengan email ${esc((TRIAL.trial||{}).email||'kamu')} dan password ini.</p>
    <div class="grid g2"><div class="field"><label>Password *</label><input class="inp" type="password" id="lwP1" autocomplete="new-password" minlength="${LWZ_MIN_PW}"><span class="hint">Minimal ${LWZ_MIN_PW} karakter.</span></div>
    <div class="field"><label>Ulangi password *</label><input class="inp" type="password" id="lwP2" autocomplete="new-password"></div></div>`;
  if(s==='agent')return `<h2>Kenalan dulu dengan agent kamu</h2><p class="sub">Beri nama, peran, dan gaya bicara. Agent ini punya memori dan folder file sendiri.</p>
    <div class="grid g2"><div class="field"><label>Nama agent *</label><input class="inp" id="lwN" maxlength="40" value="${esc(a.name)}" placeholder="mis. Reddie"></div>
    <div class="field"><label>Peran</label><select class="inp" id="lwR">${LWZ_ROLES.map(r=>`<option ${r===a.role?'selected':''}>${r}</option>`).join('')}</select></div></div>
    <div class="field"><label>Kepribadian & instruksi</label><textarea class="inp" id="lwI" rows="3" maxlength="2000" placeholder="mis. Ramah, ringkas, bahasa Indonesia santai tapi profesional.">${esc(a.persona)}</textarea><span class="hint">Contoh: "Selalu pakai bahasa Indonesia, panggil saya Pak Budi, jangan kirim pesan ke klien tanpa konfirmasi."</span></div>
    <div class="field"><label>Gaya komunikasi</label><div class="lw-styles" id="lwS">${Object.entries(FORGE_STYLES).map(([k,st])=>`<button type="button" class="chip ${a.style===k?'red':''}" data-s="${k}" title="${esc(st.d)}">${ic(st.i,13)}${st.t}</button>`).join('')}</div><span class="hint" id="lwSHint">${esc((FORGE_STYLES[a.style]||{}).d||'')}</span></div>
    <div class="field"><label>Warna maskot</label><div class="colors" id="lwC">${LMA_COLORS.map(c=>`<button type="button" style="background:${c}" class="${c===a.color?'on':''}" data-c="${c}" aria-label="Warna ${c}"></button>`).join('')}</div></div>
    <div class="preview-agent" id="lwPrev">${lwzPreview()}</div>`;
  if(s==='brain')return `<h2>Otak AI agent kamu</h2><p class="sub">${isTrialAcc?'Selama trial, agent memakai model yang disediakan Reddie. Kamu tidak perlu API key.':'Agent memakai model yang dipasang di server Reddie.'}</p>
    <div class="opt-grid"><div class="opt on"><span class="lg" style="background:#c62d22">R</span><b>Reddie AI</b><small>Disediakan Reddie</small></div>
    <div class="opt" style="opacity:.55"><span class="lg" style="background:#27272a">+</span><b>Model lain</b><small>Pakai API key sendiri · segera</small></div></div>
    ${isTrialAcc?`<div class="ok-box">${ic('check')}Batas trial: ${lim} pesan per hari, maksimal ${esc(String((TRIAL.trial||{}).maxAgents||3))} agent.</div>`:''}`;
  if(s==='channel')return `<h2>Ngobrol lewat mana?</h2><p class="sub">Agent langsung bisa diajak ngobrol lewat Console. WhatsApp bisa kamu tautkan tepat setelah agent aktif. Telegram menyusul dari menunya.</p>
    <div class="ch-card on" style="margin-bottom:14px"><div class="row"><div class="ico-box green">${ic('chat')}</div><div style="flex:1"><b>Console</b><div class="hint">Chat, kirim file, dan beri tugas langsung dari sini</div></div><span class="chip green">${ic('check',12)}Aktif</span></div></div>
    <div class="ch-card" style="margin-bottom:14px"><div class="row"><div class="ico-box">${ic('wa')}</div><div style="flex:1"><b>WhatsApp</b><div class="hint">Tautkan nomor khusus bot sebagai perangkat (seperti WhatsApp Web). Langkah ini muncul setelah agent aktif.</div></div><span class="chip">Berikutnya</span></div></div>
    <div class="ch-card"><div class="row"><div class="ico-box">${ic('tg')}</div><div style="flex:1"><b>Telegram</b><div class="hint">Pakai bot dari @BotFather. Hubungkan di menu Telegram Integrations setelah agent aktif.</div></div><span class="chip">Nanti</span></div></div>`;
  if(s==='wa')return lwzWaBody();
  if(s==='tour')return `<h2>Mau keliling sebentar?</h2><p class="sub">Tour singkat menunjukkan menu utama console satu per satu. Kamu bisa mengulangnya kapan saja lewat tombol <b>Tour</b> di kanan atas.</p>
    <div class="preview-agent"><span class="mas">${mascot(a.color)}</span><div><b style="font-size:18px">${esc(a.name)} siap bekerja</b><div class="hint">${LTOUR_STEPS.length} langkah · sekitar satu menit</div></div></div>`;
  // done
  if(LWZ.created)return `<h2>${esc(a.name)} sudah aktif 🎉</h2><p class="sub">Berikutnya: tautkan WhatsApp supaya ${esc(a.name)} juga bisa diajak ngobrol dari HP.</p>
    <div class="preview-agent"><span class="mas">${mascot(a.color)}</span><div><b style="font-size:20px">${esc(a.name)}</b><div class="hint">${esc(a.role)} · siap bekerja</div></div></div>`;
  return `<h2>Siap diaktifkan 🎉</h2><p class="sub">Cek lagi ringkasannya. Setelah aktif, ${esc(a.name)} langsung bisa diajak ngobrol di Console.</p>
    <div class="preview-agent" style="margin-bottom:12px"><span class="mas">${mascot(a.color)}</span><div><b style="font-size:20px">${esc(a.name)}</b><div class="hint">${esc(a.role)}</div>${a.persona?`<div class="hint" style="margin-top:4px;max-width:480px">${esc(a.persona)}</div>`:''}</div></div>
    ${[['spark','AI Brain','Reddie AI · disediakan Reddie',true],['folder','Folder Data Room','Folder "'+a.name+'" dibuat otomatis',true],['chat','Console','Aktif',true],['wa','WhatsApp','Ditautkan di langkah berikutnya',false],['tg','Telegram','Hubungkan di menu Telegram Integrations',false]].map(([i,t,sub,ok])=>`<div class="sum-row"><div class="ico-box ${ok?'green':'amber'}">${ic(i,18)}</div><div class="t"><b>${t}</b><small>${esc(sub)}</small></div>${ok?`<span class="chip green">${ic('check',12)}OK</span>`:`<span class="chip">${i==='wa'?'Berikutnya':'Nanti'}</span>`}</div>`).join('')}`;
}

/* WhatsApp step (EPIC-049): the same pairing as the WA Integrations page
   (/api/whatsapp), with the new agent as the one that answers. */
function lwzWaBody(){
  const D=LWZ.wa,a=LWZ.agent;
  const h=`<h2>Tautkan WhatsApp</h2><p class="sub">Hubungkan nomor WhatsApp khusus bot supaya ${esc(a.name||'agent')} bisa diajak ngobrol dari HP. Kamu bisa melewati langkah ini dan menautkannya nanti di menu WA Integrations.</p>`;
  if(!D)return h+'<div class="empty">Memuat status WhatsApp…</div>';
  if(!D.available)return h+`<div class="empty">${esc(D.error||'WhatsApp belum diaktifkan di server ini.')}</div>`;
  if(D.linked){const b=D.bot||{};return h+`<div class="ok-box">${ic('check')}Nomor ${esc(lwaPhone(b.phone)||'bot')} sudah tertaut.</div>
    <div class="hint" style="margin-top:12px;line-height:1.7">Bot hanya membalas kamu dan nomor yang kamu izinkan. Buka menu <b>WA Integrations</b> untuk menghubungkan WhatsApp pribadimu dan menambah nomor.</div>`}
  if(D.state==='pairing'||D.state==='linked')return h+`<div class="wz-wa">
    <div style="display:grid;place-items:center;padding:12px;background:#fff;border-radius:16px;border:1px solid var(--line);width:240px;flex-shrink:0">${D.qr?`<img src="${esc(D.qr)}" alt="QR WhatsApp" style="width:100%;image-rendering:pixelated">`:`<div class="empty" style="padding:60px 10px">${D.state==='linked'?'Tertaut, menyiapkan…':'Menyiapkan QR…'}</div>`}</div>
    <div><b>Scan dari WhatsApp nomor bot</b><ol style="margin:10px 0 12px 18px;color:var(--muted);line-height:1.9;font-size:13.5px"><li>Buka WhatsApp di HP nomor bot</li><li>Ketuk <b>⋮ / Setelan → Perangkat tertaut → Tautkan perangkat</b></li><li>Arahkan kamera ke QR</li></ol>
    <div class="hint">QR berganti sendiri dan berlaku 3 menit.</div><button class="btn btn-line btn-sm" id="lwWaCancel" style="margin-top:12px">Batal</button></div></div>
    ${D.error?`<div class="hint" style="margin-top:12px;color:var(--red)">${esc(D.error)}</div>`:''}`;
  return h+`<div class="hint" style="margin-bottom:14px;line-height:1.7">Pakai <b>nomor khusus untuk bot</b>, bukan nomor pribadi. Penautan memakai fitur perangkat tertaut (seperti WhatsApp Web) lewat library tidak resmi, jadi WhatsApp bisa memblokir nomor yang terlihat seperti bot.</div>
    <button class="btn btn-red" id="lwWaPair">${ic('wa')}Tampilkan QR</button>
    ${D.error?`<div class="hint" style="margin-top:12px;color:var(--red)">${esc(D.error)}</div>`:''}`;
}
async function lwzWaLoad(){await lwaLoad();LWZ.wa=LWA.d}
function lwzWaBind(){
  const redo=()=>{if(LWZ.steps[LWZ.step]==='wa'&&$('#wz').classList.contains('show'))lwzRender()};
  if(!LWZ.wa){lwzWaLoad().then(redo);return}
  const p=$('#lwWaPair');if(p)p.onclick=async()=>{p.disabled=true;try{LWZ.wa=LWA.d=await liveApi('POST','/api/whatsapp/pair',{personaId:LWZ.created?LWZ.created.id:null});lwaSync()}catch(e){toast(e.message)}redo()};
  const c=$('#lwWaCancel');if(c)c.onclick=async()=>{try{LWZ.wa=LWA.d=await liveApi('DELETE','/api/whatsapp',{});lwaSync()}catch(e){toast(e.message)}redo()};
  clearInterval(LWZ.waTimer);
  const st=LWZ.wa.state;
  if(LWZ.wa.available&&!LWZ.wa.linked&&(st==='pairing'||st==='linked'))LWZ.waTimer=setInterval(async()=>{
    if(LWZ.steps[LWZ.step]!=='wa'||!$('#wz').classList.contains('show')){clearInterval(LWZ.waTimer);return}
    const was=LWZ.wa;await lwzWaLoad();
    if(!was.linked&&LWZ.wa.linked){toast('Nomor WhatsApp tertaut');try{renderNav()}catch(e){}}
    if(LWZ.wa.linked||LWZ.wa.qr!==was.qr||LWZ.wa.state!==was.state)redo();
  },2500);
}
// Leaves the wizard without the tour: straight to a chat with the new agent.
function lwzFinish(){lwzClose();if(LWZ.created)livePick(LWZ.created.id)}

function lwzRender(){
  const s=LWZ.steps[LWZ.step],n=LWZ.steps.length,a=LWZ.agent,done=s==='done';
  if(s!=='wa')clearInterval(LWZ.waTimer);
  const prev=LWZ.steps[LWZ.step-1];
  // No way back into the password step once it is saved, nor out of a created agent.
  const canBack=LWZ.step>0&&prev!=='password'&&!LWZ.created&&!LWZ.busy;
  const waOk=!!(LWZ.wa&&LWZ.wa.linked);
  const next=s==='password'?'Simpan password'+ic('chevR',16):done&&!LWZ.created?ic('power')+'Aktifkan Agent'
    :s==='wa'&&!waOk?'Lewati, nanti saja'+ic('chevR',16):s==='tour'?ic('spark')+'Mulai tour':'Lanjut'+ic('chevR',16);
  $('#wz').innerHTML=`<div class="wz-box" role="dialog" aria-modal="true" aria-label="Setup agent">
    <div class="wz-rail">
      <div class="row" style="position:relative;z-index:1"><span id="lwMas" style="width:40px;height:40px;display:block">${mascot(a.color)}</span><div><b style="font-size:19px;font-weight:800">Reddie Setup</b><div style="font-size:12px;color:#8b8b92">AI Agent Wizard</div></div></div>
      <p class="rail-desc" style="color:#9b9ba0;font-size:13px;line-height:1.6;margin-top:18px;position:relative;z-index:1">${n} langkah singkat untuk menyiapkan agent AI kamu. Agent bekerja di server Reddie dan bisa langsung diajak chat.</p>
      <div class="wz-steps">${LWZ.steps.map((k,i)=>{const on=i===LWZ.step,ok=i<LWZ.step||(done&&LWZ.created&&i===LWZ.step);return `<div class="wz-step ${on&&!ok?'on':ok?'done':''}"><span class="n">${ok?ic('check',16):i+1}</span><div><b>${LWZ_INFO[k][0]}</b><small>${LWZ_INFO[k][1]}</small></div></div>`}).join('')}</div>
      <div class="rail-foot" style="margin-top:auto;position:relative;z-index:1;font-size:12px;color:#76767c;display:flex;gap:8px;align-items:center">${ic('lock',15)}${isTrialAcc?'Agent dan file kamu terpisah dari akun lain':'Setiap agent punya memori dan folder sendiri'}</div>
    </div>
    <div class="wz-main">
      <div class="wz-body">${lwzBody(s)}</div>
      <div class="wz-foot">
        <div class="prog"><i style="width:${(LWZ.step+1)/n*100}%"></i></div>
        ${lwzCanClose()&&!LWZ.created?`<button class="btn btn-line" id="lwClose">Tutup</button>`:''}
        ${s==='tour'?`<button class="btn btn-line" id="lwSkipTour">Lewati tour</button>`:''}
        <span style="flex:1"></span>
        ${canBack?`<button class="btn btn-line" id="lwBack">${ic('chevL',16)}Kembali</button>`:''}
        <button class="btn btn-red" id="lwNext">${next}</button>
      </div>
    </div></div>`;
  lwzBind(s);
}

function lwzCollect(){
  if(!$('#lwN'))return;
  LWZ.agent.name=$('#lwN').value.trim();LWZ.agent.role=$('#lwR').value;LWZ.agent.persona=$('#lwI').value.trim();
}
function lwzBind(s){
  const cl=$('#lwClose');if(cl)cl.onclick=lwzClose;
  const bk=$('#lwBack');if(bk)bk.onclick=()=>{lwzCollect();LWZ.step--;lwzRender()};
  $('#lwNext').onclick=lwzNext;
  const sk=$('#lwSkipTour');if(sk)sk.onclick=lwzFinish;
  if(s==='wa')lwzWaBind();
  if(s==='password'){$('#lwP1').focus();$('#lwP1').onkeydown=e=>{if(e.key==='Enter')$('#lwP2').focus()};$('#lwP2').onkeydown=e=>{if(e.key==='Enter')lwzNext()}}
  if(s==='agent'){
    const upd=()=>{$('#lwPrev').innerHTML=lwzPreview()};
    $('#lwN').oninput=upd;$('#lwR').onchange=upd;
    document.querySelectorAll('#lwS button').forEach(b=>b.onclick=()=>{LWZ.agent.style=b.dataset.s;document.querySelectorAll('#lwS button').forEach(x=>x.classList.toggle('red',x===b));$('#lwSHint').textContent=FORGE_STYLES[b.dataset.s].d});
    document.querySelectorAll('#lwC button').forEach(b=>b.onclick=()=>{LWZ.agent.color=b.dataset.c;document.querySelectorAll('#lwC button').forEach(x=>x.classList.toggle('on',x===b));upd();$('#lwMas').innerHTML=mascot(LWZ.agent.color)});
    $('#lwN').focus();
  }
}

async function lwzNext(){
  const s=LWZ.steps[LWZ.step],btn=$('#lwNext');
  if(LWZ.busy)return;
  if(s==='password'){
    const p1=$('#lwP1').value,p2=$('#lwP2').value;
    if(p1.length<LWZ_MIN_PW){toast('Password minimal '+LWZ_MIN_PW+' karakter');$('#lwP1').focus();return}
    if(p1!==p2){toast('Password tidak sama');$('#lwP2').focus();return}
    LWZ.busy=true;btn.disabled=true;btn.textContent='Menyimpan…';
    let r;
    try{r=await liveApi('POST','/api/trial/password',{password:p1})}
    catch(e){toast(e.message);LWZ.busy=false;lwzRender();return}
    // The session ends with the new password: log in with it, then the wizard
    // opens again at the agent step.
    btn.textContent='Membuka halaman login…';
    location.href='/login?sandi=dibuat&email='+encodeURIComponent((r&&r.email)||(TRIAL.trial||{}).email||'');
    return;
  }else if(s==='agent'){
    lwzCollect();if(!LWZ.agent.name){toast('Nama agent belum diisi');$('#lwN').focus();return}
  }else if(s==='wa'){
    // Skipping while a QR is up cancels that pairing; a linked number stays.
    clearInterval(LWZ.waTimer);
    if(LWZ.wa&&LWZ.wa.available&&!LWZ.wa.linked&&LWZ.wa.state==='pairing'){try{await liveApi('DELETE','/api/whatsapp',{})}catch(e){}}
    try{await lwaLoad();renderNav()}catch(e){}
  }else if(s==='tour'){
    lwzClose();ltourStart({after:()=>{if(LWZ.created)livePick(LWZ.created.id)}});return;
  }else if(s==='done'){
    if(LWZ.created){LWZ.step++;lwzRender();return}
    LWZ.busy=true;btn.disabled=true;btn.textContent='Mengaktifkan…';
    try{const d=await liveApi('POST','/api/console-agents',LWZ.agent);LWZ.created=d.agent}
    catch(e){toast(e.message);LWZ.busy=false;lwzRender();return}
    LWZ.busy=false;
    try{await lmaLoad()}catch(e){}
    lwzRender();return;
  }
  LWZ.step++;lwzRender();
}
// Escape closes it, except on the password step and while saving.
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#wz').classList.contains('show')&&lwzCanClose())lwzClose()});
// Opens by itself for a trial account that still needs a password or an agent.
async function lwzAutoOpen(){
  if(!isTrialAcc||lwzAutoOpen.done)return;lwzAutoOpen.done=true;
  try{if(!LMA.loaded)await lmaLoad()}catch(e){}
  if(!(TRIAL.trial&&TRIAL.trial.passwordSet)||!LMA.agents.length)liveWizard();
}
