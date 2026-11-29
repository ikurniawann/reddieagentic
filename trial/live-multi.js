/* ================= LIVE MULTI AGENT (EPIC-030) =================
   Only on /console: the Multi Agent page lists the base agent and the console
   agents (personas) from /api/console-agents. Admins add, edit, rest and
   delete them; anyone opens a chat with one. Uses LMA and livePick from
   live-chat.js. Inlined into trial/console.html by scripts/build-trial-page.js. */
const LMA_COLORS=['#c62d22','#2563eb','#d4a017','#16a34a','#7c3aed','#0d9488','#db2777','#27272a'];
const lmaAdmin=()=>TRIAL.role==='admin'||TRIAL.role==='trial';
function liveMultiPage(){
  const card=(a,base)=>`<div class="card agent-card"><div class="stripe" style="background:${a.color}"></div>
    <div class="row"><span class="mas">${mascot(a.color,a.enabled?'happy':'sleep')}</span><div style="flex:1;min-width:0"><b style="font-size:16px">${esc(a.name)}</b><div class="role">${esc(a.role||'Agent')}</div></div>${base||!lmaAdmin()?'':sw(a.enabled,`data-lma-on="${a.id}"`)}</div>
    <div class="kv"><div><small>Model</small><b>DeepSeek V4 Flash</b></div><div><small>Channel</small><b>Console</b></div><div><small>Jawaban</small><b>${a.answers} pesan</b></div><div><small>Status</small><b style="color:${a.enabled?'var(--green)':'var(--muted)'}">${a.enabled?'Aktif':'Istirahat'}</b></div></div>
    <div class="row"><button class="btn btn-line btn-sm" data-lma-chat="${base?'':a.id}" style="flex:1;justify-content:center" ${a.enabled?'':'disabled'}>${ic('chat',14)}Chat</button>${base?`<span class="hint" style="flex:1;text-align:center">Agent bawaan</span>`:lmaAdmin()?`<button class="btn btn-line btn-sm" data-lma-edit="${a.id}" style="flex:1;justify-content:center">${ic('gear',14)}Atur</button>`:''}</div>
  </div>`;
  const base={id:'',name:S.agent.name,role:'Executive Assistant · agent utama',color:S.agent.color,enabled:true,answers:LMA.baseAnswers};
  const tr=TRIAL.role==='trial',baseN=tr?0:1;
  const on=LMA.agents.filter(a=>a.enabled).length+baseN;
  return `<div class="page-h"><div><h2>Multi Agent</h2><p>${LMA.agents.length+baseN} agent · ${on} aktif${tr?` · trial maks. ${(TRIAL.trial||{}).maxAgents||3} agent`:''}. Setiap agent punya nama, peran, dan instruksi sendiri.</p></div><div class="r">${lmaAdmin()?`<button class="btn btn-red" id="lmaAdd">${ic('plus')}Tambah Agent</button>`:''}</div></div>
  <div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>Cara kerja</h3><p>Setiap agent adalah agent Hermes sendiri, dengan memori dan riwayat terpisah. Kemampuannya sama dengan ${esc(S.agent.name)}: membaca dan membuat file di Data Room, tanpa terminal atau internet.</p></div></div></div>
  ${LMA.loaded?(tr&&!LMA.agents.length?`<div class="card empty">Belum ada agent. <button class="btn btn-red btn-sm" data-wizard="1">${ic('wand',14)}Buat lewat Setup Wizard</button></div>`:`<div class="grid g3">${tr?'':card(base,true)}${LMA.agents.map(a=>card(a,false)).join('')}</div>`):'<div class="card empty">Memuat agent…</div>'}`;
}
function lmaPaint(){if(page==='multi'){$('#content').innerHTML=liveMultiPage();lmaBind()}}
async function lmaReload(){try{await lmaLoad()}catch(e){LMA.loaded=true;toast(e.message)}lmaPaint()}
function lmaModal(a){
  const ed=!!a;a=a||{name:'',role:'',persona:'',color:LMA_COLORS[1]};
  modal(`<h3>${ed?'Atur agent':'Tambah agent baru'}</h3><p class="sub">${ed?'Perubahan nama, peran, atau instruksi berlaku untuk percakapan baru.':'Agent dibuat sebagai agent Hermes baru dengan memori sendiri. Butuh beberapa detik.'}</p>
  <div class="field"><label>Nama agent</label><input class="inp" id="lmN" maxlength="40" value="${esc(a.name)}" placeholder="mis. Marketie"></div>
  <div class="field"><label>Peran</label><input class="inp" id="lmR" maxlength="80" value="${esc(a.role)}" placeholder="mis. Social Media Specialist"></div>
  <div class="field"><label>Instruksi & gaya bicara</label><textarea class="inp" id="lmP" maxlength="2000" placeholder="mis. Bantu menulis caption Instagram. Gaya santai, maksimal 3 hashtag.">${esc(a.persona)}</textarea></div>
  <div class="field"><label>Warna</label><div class="colors" id="lmC">${LMA_COLORS.map(c=>`<button style="background:${c}" class="${c===a.color?'on':''}" data-c="${c}"></button>`).join('')}</div></div>
  <div class="modal-foot">${ed?`<button class="btn btn-line" id="lmDel" style="margin-right:auto;color:var(--red)">${ic('trash',15)}Hapus</button>`:''}<button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lmSave">${ed?'Simpan':'Tambah'}</button></div>`);
  let col=a.color;
  document.querySelectorAll('#lmC button').forEach(b=>b.onclick=()=>{col=b.dataset.c;document.querySelectorAll('#lmC button').forEach(x=>x.classList.toggle('on',x===b))});
  $('#lmSave').onclick=async()=>{
    const body={name:$('#lmN').value.trim(),role:$('#lmR').value.trim(),persona:$('#lmP').value.trim(),color:col};
    if(!body.name){$('#lmN').focus();return}
    const btn=$('#lmSave');btn.disabled=true;btn.textContent=ed?'Menyimpan…':'Membuat agent…';
    try{ed?await liveApi('PATCH','/api/console-agents/'+a.id,body):await liveApi('POST','/api/console-agents',body)}catch(e){toast(e.message);btn.disabled=false;btn.textContent=ed?'Simpan':'Tambah';return}
    closeModal();toast(ed?'Agent disimpan':body.name+' ditambahkan');lmaReload();
  };
  const del=$('#lmDel');if(del)del.onclick=()=>{
    modal(`<h3>Hapus ${esc(a.name)}?</h3><p class="sub">Agent Hermes-nya dihentikan dan disimpan di tempat sampah server, beserta memorinya. Percakapan dengan agent ini tetap bisa dibaca, tapi tidak bisa dilanjutkan.</p><div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="lmDelGo">${ic('trash',15)}Hapus</button></div>`);
    $('#lmDelGo').onclick=async()=>{closeModal();try{await liveApi('DELETE','/api/console-agents/'+a.id);toast('Agent dihapus')}catch(e){toast(e.message)}
      if(LIVE.persona&&LIVE.persona.id===a.id)LIVE.persona=null;lmaReload()}};
}
function lmaBind(){
  const all=s=>document.querySelectorAll(s);
  all('[data-lma-on]').forEach(el=>el.onchange=async()=>{
    try{await liveApi('PATCH','/api/console-agents/'+el.dataset.lmaOn,{enabled:el.checked});toast(el.checked?'Agent diaktifkan':'Agent diistirahatkan')}catch(e){toast(e.message)}lmaReload()});
  all('[data-lma-chat]').forEach(b=>b.onclick=()=>livePick(b.dataset.lmaChat||''));
  all('[data-lma-edit]').forEach(b=>b.onclick=()=>lmaModal(LMA.agents.find(x=>x.id===b.dataset.lmaEdit)));
  const add=$('#lmaAdd');if(add)add.onclick=()=>lmaModal(null);
}
function liveMultiAfter(){lmaBind();lmaReload()}
