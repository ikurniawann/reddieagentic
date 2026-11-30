/* ================= LIVE SETUP WIZARD (EPIC-034, design EPIC-036) =================
   Only on /console. Uses the design's wizard (#wz: dark step rail, form,
   progress bar) for real work: a trial account without a password sets one
   first, then the first agent is created on the last step (a Hermes profile
   of its own). A team admin starts at the agent step. Uses liveApi, LMA,
   lmaLoad, livePick and the design's mascot(), ic(), esc().
   Inlined into trial/console.html by scripts/build-trial-page.js. */
const isTrialAcc=TRIAL.role==='trial';
const LWZ={step:0,steps:[],agent:{name:'',role:'Executive Assistant',persona:'',color:'#c62d22'},created:null,busy:false};
const LWZ_ROLES=['Executive Assistant','Customer Support','Sales Assistant','Finance Assistant','Marketing Assistant','Research Assistant'];
const LWZ_INFO={
  password:['Password','Untuk masuk lagi'],
  agent:['Identitas Agent','Nama & kepribadian'],
  brain:['AI Brain','Model yang dipakai'],
  channel:['Channel Chat','Console, WhatsApp, Telegram'],
  done:['Selesai','Review & aktifkan']
};
const LWZ_MIN_PW=10;

function liveWizard(){
  const t=TRIAL.trial||{};
  // A trial account created its password on /verify before logging in; only an
  // account from before that (no password yet) still gets the step here.
  LWZ.steps=[...(isTrialAcc&&!t.passwordSet?['password']:[]),'agent','brain','channel','done'];
  LWZ.step=0;LWZ.created=null;LWZ.busy=false;
  $('#wz').classList.add('show');lwzRender();
}
function lwzClose(){$('#wz').classList.remove('show')}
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
    <div class="field"><label>Warna maskot</label><div class="colors" id="lwC">${LMA_COLORS.map(c=>`<button type="button" style="background:${c}" class="${c===a.color?'on':''}" data-c="${c}" aria-label="Warna ${c}"></button>`).join('')}</div></div>
    <div class="preview-agent" id="lwPrev">${lwzPreview()}</div>`;
  if(s==='brain')return `<h2>Otak AI agent kamu</h2><p class="sub">${isTrialAcc?'Selama trial, agent memakai model yang disediakan Reddie. Kamu tidak perlu API key.':'Agent memakai model yang dipasang di server Reddie.'}</p>
    <div class="opt-grid"><div class="opt on"><span class="lg" style="background:#4d6bfe">DS</span><b>DeepSeek V4 Flash</b><small>Disediakan Reddie</small></div>
    <div class="opt" style="opacity:.55"><span class="lg" style="background:#27272a">+</span><b>Model lain</b><small>Pakai API key sendiri · segera</small></div></div>
    ${isTrialAcc?`<div class="ok-box">${ic('check')}Batas trial: ${lim} pesan per hari, maksimal ${esc(String((TRIAL.trial||{}).maxAgents||3))} agent.</div>`:''}`;
  if(s==='channel')return `<h2>Ngobrol lewat mana?</h2><p class="sub">Agent langsung bisa diajak ngobrol lewat Console. WhatsApp dan Telegram bisa dihubungkan setelah agent aktif.</p>
    <div class="ch-card on" style="margin-bottom:14px"><div class="row"><div class="ico-box green">${ic('chat')}</div><div style="flex:1"><b>Console</b><div class="hint">Chat, kirim file, dan beri tugas langsung dari sini</div></div><span class="chip green">${ic('check',12)}Aktif</span></div></div>
    <div class="ch-card" style="margin-bottom:14px"><div class="row"><div class="ico-box">${ic('wa')}</div><div style="flex:1"><b>WhatsApp</b><div class="hint">Tautkan nomor khusus bot sebagai perangkat (seperti WhatsApp Web) di menu WA Integrations setelah agent aktif.</div></div><span class="chip">Nanti</span></div></div>
    <div class="ch-card"><div class="row"><div class="ico-box">${ic('tg')}</div><div style="flex:1"><b>Telegram</b><div class="hint">Pakai bot dari @BotFather. Hubungkan di menu Telegram Integrations setelah agent aktif.</div></div><span class="chip">Nanti</span></div></div>`;
  // done
  if(LWZ.created)return `<h2>${esc(a.name)} sudah aktif 🎉</h2><p class="sub">Mulai ngobrol, unggah file ke Data Room, atau tambah agent lain dari Multi Agent.</p>
    <div class="preview-agent"><span class="mas">${mascot(a.color)}</span><div><b style="font-size:20px">${esc(a.name)}</b><div class="hint">${esc(a.role)} · siap bekerja</div></div></div>`;
  return `<h2>Siap diaktifkan 🎉</h2><p class="sub">Cek lagi ringkasannya. Setelah aktif, ${esc(a.name)} langsung bisa diajak ngobrol di Console.</p>
    <div class="preview-agent" style="margin-bottom:12px"><span class="mas">${mascot(a.color)}</span><div><b style="font-size:20px">${esc(a.name)}</b><div class="hint">${esc(a.role)}</div>${a.persona?`<div class="hint" style="margin-top:4px;max-width:480px">${esc(a.persona)}</div>`:''}</div></div>
    ${[['spark','AI Brain','DeepSeek V4 Flash · disediakan Reddie',true],['folder','Folder Data Room','Folder "'+a.name+'" dibuat otomatis',true],['chat','Console','Aktif',true],['wa','WhatsApp','Hubungkan di menu WA Integrations',false],['tg','Telegram','Hubungkan di menu Telegram Integrations',false]].map(([i,t,sub,ok])=>`<div class="sum-row"><div class="ico-box ${ok?'green':'amber'}">${ic(i,18)}</div><div class="t"><b>${t}</b><small>${esc(sub)}</small></div>${ok?`<span class="chip green">${ic('check',12)}OK</span>`:'<span class="chip">Nanti</span>'}</div>`).join('')}`;
}

function lwzRender(){
  const s=LWZ.steps[LWZ.step],n=LWZ.steps.length,a=LWZ.agent,done=s==='done';
  const prev=LWZ.steps[LWZ.step-1];
  // No way back into the password step once it is saved, nor out of a created agent.
  const canBack=LWZ.step>0&&prev!=='password'&&!LWZ.created&&!LWZ.busy;
  const next=s==='password'?'Simpan password'+ic('chevR',16):done?(LWZ.created?ic('chat')+'Chat dengan '+esc(a.name):ic('power')+'Aktifkan Agent'):'Lanjut'+ic('chevR',16);
  $('#wz').innerHTML=`<div class="wz-box" role="dialog" aria-modal="true" aria-label="Setup agent">
    <div class="wz-rail">
      <div class="row" style="position:relative;z-index:1"><span id="lwMas" style="width:40px;height:40px;display:block">${mascot(a.color)}</span><div><b style="font-size:19px;font-weight:800">Reddie Setup</b><div style="font-size:12px;color:#8b8b92">AI Agent Wizard</div></div></div>
      <p class="rail-desc" style="color:#9b9ba0;font-size:13px;line-height:1.6;margin-top:18px;position:relative;z-index:1">${n} langkah singkat untuk menyiapkan agent AI kamu. Agent bekerja di server Reddie dan bisa langsung diajak chat.</p>
      <div class="wz-steps">${LWZ.steps.map((k,i)=>{const on=i===LWZ.step,ok=i<LWZ.step||(done&&LWZ.created);return `<div class="wz-step ${on&&!ok?'on':ok?'done':''}"><span class="n">${ok?ic('check',16):i+1}</span><div><b>${LWZ_INFO[k][0]}</b><small>${LWZ_INFO[k][1]}</small></div></div>`}).join('')}</div>
      <div class="rail-foot" style="margin-top:auto;position:relative;z-index:1;font-size:12px;color:#76767c;display:flex;gap:8px;align-items:center">${ic('lock',15)}${isTrialAcc?'Agent dan file kamu terpisah dari akun lain':'Setiap agent punya memori dan folder sendiri'}</div>
    </div>
    <div class="wz-main">
      <div class="wz-body">${lwzBody(s)}</div>
      <div class="wz-foot">
        <div class="prog"><i style="width:${(LWZ.created?n:LWZ.step+1)/n*100}%"></i></div>
        ${lwzCanClose()&&!LWZ.created?`<button class="btn btn-line" id="lwClose">Tutup</button>`:''}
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
  if(s==='password'){$('#lwP1').focus();$('#lwP1').onkeydown=e=>{if(e.key==='Enter')$('#lwP2').focus()};$('#lwP2').onkeydown=e=>{if(e.key==='Enter')lwzNext()}}
  if(s==='agent'){
    const upd=()=>{$('#lwPrev').innerHTML=lwzPreview()};
    $('#lwN').oninput=upd;$('#lwR').onchange=upd;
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
  }else if(s==='done'){
    if(LWZ.created){lwzClose();livePick(LWZ.created.id);return}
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
