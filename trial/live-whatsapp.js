/* ================= LIVE WHATSAPP (EPIC-039) =================
   Only on /console: link the account's dedicated WhatsApp number by QR (a
   linked device), link the owner's own WhatsApp, choose who may use it, and
   read a summary of all kept messages. Uses liveApi from live-chat.js and the
   summary helpers of live-telegram.js. Inlined into trial/console.html by
   scripts/build-trial-page.js. */
const LWA={d:null,loaded:false,link:null,sum:null,range:'today',sumBusy:false,timer:null,lastSlow:0};
const lwaPhone=p=>p?'+'+String(p).replace(/^(\d{2})(\d{3})(\d{4})(\d+)$/,'$1 $2-$3-$4'):'';
function lwaSync(){const d=LWA.d;S.wa.connected=!!(d&&d.linked);S.wa.number=d&&d.bot&&d.bot.phone?lwaPhone(d.bot.phone):''}
async function lwaLoad(){try{LWA.d=await liveApi('GET','/api/whatsapp')}catch(e){LWA.d={available:false,error:e.message}}LWA.loaded=true;lwaSync()}
function lwaPaint(){if(page==='wa'){$('#content').innerHTML=liveWaPage();lwaBind()}if(page==='wasum'){$('#content').innerHTML=liveWaSumPage();lwaSumBind()}}
async function lwaPut(body,msg){try{LWA.d=await liveApi('PUT','/api/whatsapp',body);lwaSync();lwaPaint();if(msg)toast(msg)}catch(e){toast(e.message)}}

function liveWaPage(){
  const head=chip=>`<div class="page-h"><div><h2>WhatsApp Integrasi</h2><p>Tautkan nomor WhatsApp khusus sebagai asisten. Pesan dijawab agent yang sama dengan di console, dan semua chat masuk bisa diringkas di WhatsApp Summary.</p></div><div class="r">${chip||''}</div></div>`;
  if(!LWA.loaded)return head()+'<div class="card"><div class="empty">Memuat…</div></div>';
  const D=LWA.d;
  if(!D.available)return head()+`<div class="card"><div class="empty">${esc(D.error||'WhatsApp belum diaktifkan di server ini.')}</div></div>`;
  const ag=D.agents||[];
  if(!D.linked){
    const pairing=D.state==='pairing'||D.state==='linked';
    return head(connChip(false))+`<div class="grid g-main">
      <div class="card">${pairing?`<b style="font-size:16px">Scan QR ini dari WhatsApp nomor bot</b>
        <ol style="margin:10px 0 14px 18px;color:var(--muted);line-height:1.9;font-size:13.5px"><li>Buka WhatsApp di HP nomor bot</li><li>Ketuk <b>⋮ / Setelan → Perangkat tertaut → Tautkan perangkat</b></li><li>Arahkan kamera ke QR di bawah</li></ol>
        <div style="display:grid;place-items:center;padding:14px;background:#fff;border-radius:16px;border:1px solid var(--line);max-width:300px">${D.qr?`<img src="${esc(D.qr)}" alt="QR WhatsApp" style="width:100%;max-width:260px;image-rendering:pixelated">`:`<div class="empty" style="padding:60px 10px">${D.state==='linked'?'Tertaut, menyiapkan…':'Menyiapkan QR…'}</div>`}</div>
        <div class="hint" style="margin-top:10px">QR berganti otomatis dan berlaku 3 menit. Halaman ini memeriksa sendiri.</div>
        <button class="btn btn-line btn-sm" id="lwaCancel" style="margin-top:12px">Batal</button>`
      :`<b style="font-size:16px">Tautkan nomor WhatsApp</b>
        <div class="hint" style="margin:8px 0 14px;line-height:1.7">Pakai <b>nomor khusus untuk bot</b>, bukan nomor pribadi. Penautan memakai fitur perangkat tertaut (seperti WhatsApp Web) lewat library tidak resmi, jadi WhatsApp bisa memblokir nomor yang terlihat seperti bot.</div>
        ${ag.length?`<div class="field"><label>Agent yang menjawab</label><select class="inp" id="lwaAgent">${ag.map(a=>`<option value="${esc(a.personaId||'')}">${esc(a.name)}</option>`).join('')}</select></div>`:'<div class="hint" style="margin-bottom:12px">Buat agent dulu di Multi Agent.</div>'}
        <div class="hint" style="margin-bottom:14px">Semua pesan masuk ke nomor ini disimpan untuk <b>WhatsApp Summary</b>. Bisa dimatikan kapan saja setelah tertaut.</div>
        <button class="btn btn-red" id="lwaPair" ${ag.length?'':'disabled'}>${ic('wa')}Tampilkan QR</button>`}
        ${D.error?`<div class="hint" style="margin-top:12px;color:var(--red)">${esc(D.error)}</div>`:''}</div>
      <div class="card"><div class="card-h"><div><h3>Cara kerjanya</h3></div></div><div class="hint" style="line-height:1.8">Server Reddie menautkan nomor bot sebagai perangkat, membaca pesan masuk, meneruskannya ke agent, lalu membalas dari nomor itu.<br><br>Yang dibalas: kamu sendiri (setelah menghubungkan WhatsApp pribadimu) dan nomor yang kamu izinkan. Pengirim lain mendapat satu pesan pemberitahuan per hari dan muncul di "Minta izin". Di grup, bot hanya menjawab kalau disebut atau dibalas.</div></div></div>`;
  }
  const b=D.bot;const L=LWA.link;
  const status=D.state==='connected'?connChip(true,'Tersambung'):`<span class="chip amber"><i class="dot warn"></i>${D.state==='reconnecting'?'Menyambung ulang':D.state==='logged_out'?'Keluar':'Menyiapkan'}</span>`;
  return head(status)+`<div class="grid g-main">
    <div>
      <div class="card" style="margin-bottom:16px">
        <div class="row" style="gap:16px;flex-wrap:wrap"><div class="ico-box green" style="width:56px;height:56px;border-radius:18px">${ic('wa',26)}</div><div style="flex:1;min-width:180px"><b style="font-size:18px">${esc(lwaPhone(b.phone))}</b><div class="hint">${esc(b.name||'')} · perangkat tertaut · sinkron ${ltgAgo(b.lastOk)}</div></div><a class="btn btn-line btn-sm" style="text-decoration:none;color:inherit" href="https://wa.me/${encodeURIComponent(b.phone)}" target="_blank" rel="noopener">${ic('link',14)}Buka chat</a><button class="btn btn-line btn-sm" id="lwaOff" style="color:var(--red)">${ic('power',14)}Putuskan</button></div>
        ${D.error?`<div class="hint" style="margin-top:12px;color:var(--red)">${esc(D.error)}</div>`:''}
        ${D.state==='logged_out'?`<button class="btn btn-red btn-sm" id="lwaRepair" style="margin-top:12px">${ic('refresh',14)}Tautkan ulang</button>`:''}
        <div class="field" style="margin-top:16px"><label>Agent yang menjawab</label><select class="inp" id="lwaAgentSel">${ag.map(a=>`<option value="${esc(a.personaId||'')}" ${(a.personaId||null)===(b.personaId||null)?'selected':''}>${esc(a.name)}</option>`).join('')}</select></div>
      </div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>WhatsApp kamu</h3><p>${b.ownerLinked?'Sudah terhubung sebagai pemilik':'Hubungkan WhatsApp pribadimu supaya bisa memakai bot ini'}</p></div><div class="r">${b.ownerLinked?connChip(true):''}</div></div>
        ${b.ownerLinked?`<div class="hint">Pesan dari ${esc(lwaPhone(b.ownerPhone)||'nomormu')} dihitung sebagai kamu sendiri, jadi agent juga bisa membaca file di PC kamu (Local Connection). Nomor lain yang kamu izinkan tidak bisa.</div>`
        :L?`<div class="hint" style="margin-bottom:10px">Dari WhatsApp <b>pribadimu</b>, kirim kode ini ke ${esc(lwaPhone(L.phone))}, lalu klik <b>Ini saya</b> pada permintaan atas nomormu di "Minta izin". Berlaku 10 menit. <b>Jangan bagikan kode ini</b>; untuk orang lain pakai "Bagikan bot".</div><div class="cmd"><code style="font-size:20px;letter-spacing:2px" id="lwaCode">${esc(L.code)}</code><button id="lwaCodeCp" title="Salin">${ic('copy',16)}</button></div><a class="btn btn-red" style="margin-top:12px;text-decoration:none;display:inline-flex" href="${esc(L.url)}" target="_blank" rel="noopener">${ic('wa',16)}Kirim lewat WhatsApp</a>`
        :`${D.requests&&D.requests.length?`<div class="hint" style="margin-bottom:10px">Sudah mengirim pesan ke nomor bot? Klik <b>Ini saya</b> pada daftar "Minta izin".</div>`:''}<button class="btn btn-red" id="lwaLink">${ic('link',16)}Buat kode penghubung</button><div class="hint" style="margin-top:8px">Khusus untuk WhatsApp kamu sendiri.</div>`}
      </div>
      <div class="card"><div class="card-h"><div><h3>Simpan pesan untuk WhatsApp Summary</h3><p>Semua pesan masuk ke nomor bot, termasuk grup, disimpan di server untuk diringkas.</p></div><div class="r">${sw(b.storeAll,'id="lwaStore"')}</div></div>
        <div class="hint">Mematikan ini menghentikan penyimpanan. Kamu bisa sekalian menghapus pesan yang sudah tersimpan.</div></div>
    </div>
    <div>
      ${chShareCard(b.shareUrl)}
      <div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>Nomor diizinkan</h3><p>Dibalas agent; tetap tidak bisa membuka PC kamu</p></div></div>
        <div class="row" style="margin-bottom:8px;gap:8px"><input class="inp" id="lwaNum" placeholder="0812xxxx atau 62812xxxx" inputmode="tel"><button class="btn btn-red" id="lwaNumAdd" style="height:46px">${ic('plus')}</button></div>
        ${b.allowed.length?b.allowed.map((u,i)=>`<div class="list-row" style="flex-wrap:wrap"><div class="ico-box green" style="width:34px;height:34px">${ic('users',16)}</div><div class="t"><b>${esc(lwaPhone(u))}</b>${chAccChips(b.access&&b.access[u],ag)}</div><button class="btn btn-line btn-sm" data-lwa-acc="${i}">${ic('gear',14)}Akses</button><button class="hint" data-lwa-udel="${i}" title="Hapus">${ic('x',16)}</button></div>`).join(''):'<div class="hint">Belum ada. Selain kamu, tidak ada yang dibalas agent.</div>'}
      </div>
      ${D.requests&&D.requests.length?`<div class="card"><div class="card-h"><div><h3>Minta izin</h3><p>Mengirim pesan ke nomor bot tapi belum diizinkan</p></div></div>
        ${D.requests.map((r,i)=>`<div class="list-row" style="flex-wrap:wrap"><div class="ico-box amber" style="width:34px;height:34px">${ic('users',16)}</div><div class="t"><b>${esc(r.name||'Pengguna')}</b>${r.ownerClaim?chClaimChip:''}<small>${r.phone?esc(lwaPhone(r.phone)):'nomor tersembunyi'} · ${ltgAgo(r.at)}${r.ownerClaim?' · mengirim kode penghubung pemilik':''}</small></div>${b.ownerLinked&&!r.ownerClaim?'':`<button class="btn btn-red btn-sm" data-lwa-me="${i}">Ini saya</button>`}<button class="btn ${b.ownerLinked?'btn-red':'btn-line'} btn-sm" data-lwa-allow="${i}">Izinkan</button><button class="btn btn-line btn-sm" data-lwa-dismiss="${i}">Abaikan</button></div>`).join('')}</div>`:''}
    </div>
  </div>`;
}
function lwaBind(){
  const D=LWA.d||{};
  const pair=async()=>{const sel=$('#lwaAgent');try{LWA.d=await liveApi('POST','/api/whatsapp/pair',{personaId:sel&&sel.value?sel.value:null});lwaPaint();liveWaAfter()}catch(e){toast(e.message)}};
  const p=$('#lwaPair');if(p)p.onclick=pair;
  const rp=$('#lwaRepair');if(rp)rp.onclick=async()=>{try{await liveApi('DELETE','/api/whatsapp',{});await pair()}catch(e){toast(e.message)}};
  const c=$('#lwaCancel');if(c)c.onclick=async()=>{try{LWA.d=await liveApi('DELETE','/api/whatsapp',{});lwaPaint()}catch(e){toast(e.message)}};
  const off=$('#lwaOff');if(off)off.onclick=async()=>{if(!confirm('Putuskan nomor WhatsApp ini? Perangkat tertaut dihapus dan bot berhenti membalas. Riwayat chat dan pesan tersimpan tetap ada.'))return;try{LWA.d=await liveApi('DELETE','/api/whatsapp',{});LWA.link=null;lwaSync();try{renderNav()}catch(e){}lwaPaint();toast('WhatsApp diputuskan')}catch(e){toast(e.message)}};
  const sel=$('#lwaAgentSel');if(sel)sel.onchange=()=>lwaPut({personaId:sel.value||null},'Agent diganti');
  const lk=$('#lwaLink');if(lk)lk.onclick=async()=>{try{LWA.link=await liveApi('POST','/api/whatsapp/link',{});lwaPaint();liveWaAfter()}catch(e){toast(e.message)}};
  const cp=$('#lwaCodeCp');if(cp)cp.onclick=()=>copyText($('#lwaCode').innerText);
  const st=$('#lwaStore');if(st)st.onchange=()=>{if(st.checked){lwaPut({storeAll:true},'Penyimpanan pesan nyala');return}
    const purge=confirm('Matikan penyimpanan. Hapus juga semua pesan WhatsApp yang sudah tersimpan? (OK = hapus, Batal = simpan yang lama)');lwaPut({storeAll:false,purge},purge?'Penyimpanan mati, pesan lama dihapus':'Penyimpanan mati')};
  const b=D.bot;if(!b)return;
  const addN=()=>{const v=$('#lwaNum').value.trim();if(v)lwaPut({allowed:[...b.allowed,v]},'Nomor ditambahkan')};
  const na=$('#lwaNumAdd');if(na){na.onclick=addN;$('#lwaNum').onkeydown=e=>{if(e.key==='Enter')addN()}}
  document.querySelectorAll('[data-lwa-udel]').forEach(x=>x.onclick=()=>lwaPut({allowed:b.allowed.filter((_,i)=>i!==+x.dataset.lwaUdel)},'Nomor dihapus'));
  const req=i=>(D.requests||[])[+i];
  const act=async(method,r,body,msg)=>{try{LWA.d=await liveApi(method,'/api/whatsapp/requests/'+encodeURIComponent(r.id),body);lwaSync();lwaPaint();if(msg)toast(msg)}catch(e){toast(e.message)}};
  chShareBind();
  document.querySelectorAll('[data-lwa-acc]').forEach(x=>x.onclick=()=>{const u=b.allowed[+x.dataset.lwaAcc];chAccModal('whatsapp',u,lwaPhone(u),b.access&&b.access[u],D.agents||[],d=>{LWA.d=d;lwaSync();lwaPaint()})});
  document.querySelectorAll('[data-lwa-me]').forEach(x=>x.onclick=()=>{const r=req(x.dataset.lwaMe);if(r&&chConfirmOwner((r.name||'Pengguna')+(r.phone?' ('+lwaPhone(r.phone)+')':'')))act('POST',r,{owner:true},'WhatsApp kamu terhubung sebagai pemilik')});
  document.querySelectorAll('[data-lwa-allow]').forEach(x=>x.onclick=()=>{const r=req(x.dataset.lwaAllow);if(r)act('POST',r,{},'Diizinkan')});
  document.querySelectorAll('[data-lwa-dismiss]').forEach(x=>x.onclick=()=>{const r=req(x.dataset.lwaDismiss);if(r)act('DELETE',r,{})});
}
function liveWaAfter(){
  lwaBind();
  // Always fresh when the page opens (requests and status change in the background).
  lwaLoad().then(()=>{if(page==='wa')lwaPaint();try{renderNav()}catch(e){}});
  clearInterval(LWA.timer);
  // Fast while a QR or a link code is waiting; slow otherwise.
  LWA.timer=setInterval(async()=>{
    if(page!=='wa'){clearInterval(LWA.timer);return}
    if(document.activeElement&&/INPUT|SELECT/.test(document.activeElement.tagName))return;
    const d=LWA.d||{};const fast=d.state==='pairing'||d.state==='linked'||(LWA.link&&d.bot&&!d.bot.ownerLinked);
    if(!fast&&Date.now()-LWA.lastSlow<15000)return;
    LWA.lastSlow=Date.now();
    const was=d.bot&&d.bot.ownerLinked;const wasLinked=d.linked;
    await lwaLoad();
    if(!wasLinked&&LWA.d.linked){toast('Nomor WhatsApp tertaut');try{renderNav()}catch(e){}}
    if(!was&&LWA.d.bot&&LWA.d.bot.ownerLinked){LWA.link=null;toast('WhatsApp kamu terhubung sebagai pemilik')}
    lwaPaint();
  },2500);
}

/* ---------- WhatsApp Summary ---------- */
async function lwaSumLoad(){try{LWA.sum=await liveApi('GET','/api/whatsapp/summary?range='+LWA.range)}catch(e){LWA.sum={error:e.message}}}
function liveWaSumPage(){
  const tabs=`<div class="tabs">${LTG_RANGES.map(([k,l])=>`<button class="${LWA.range===k?'on':''}" data-lwa-range="${k}">${l}</button>`).join('')}</div>`;
  const head=`<div class="page-h"><div><h2>WhatsApp Summary</h2><p>Ringkasan semua chat yang masuk ke nomor WhatsApp bot kamu.</p></div><div class="r">${tabs}</div></div>`;
  const s=LWA.sum;
  if(!s)return head+'<div class="card"><div class="empty">Memuat…</div></div>';
  if(s.error)return head+`<div class="card"><div class="empty">${esc(s.error)}</div></div>`;
  if(s.available===false)return head+'<div class="card"><div class="empty">WhatsApp belum diaktifkan di server ini.</div></div>';
  const st=s.stats;const hrs=s.hours;const max=Math.max(1,...hrs);
  const ai=s.ai;const sen=ai&&ai.sentiment;
  const aiByTitle=t=>ai&&ai.chats?ai.chats.find(c=>c.title===t):null;
  const avg=st.avgReplySec==null?'—':st.avgReplySec<90?st.avgReplySec+' dtk':Math.round(st.avgReplySec/60)+' mnt';
  const note=!s.linked?['Nomor WhatsApp belum ditautkan','Tautkan nomor bot dulu. Ringkasan muncul setelah ada pesan masuk.','Hubungkan']
    :!s.storing?['Penyimpanan pesan sedang mati','Pesan baru tidak disimpan, jadi tidak ikut diringkas. Nyalakan di WhatsApp Integrasi.','Atur']:null;
  return head+`
  ${note?`<div class="card" style="margin-bottom:16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap"><div class="ico-box amber">${ic('help')}</div><div style="flex:1"><b>${note[0]}</b><div class="hint">${note[1]}</div></div><button class="btn btn-red btn-sm" data-go="wa">${note[2]}</button></div>`:''}
  <div class="grid g4 keep" style="margin-bottom:16px">${[['chat','Pesan masuk',st.messages],['users','Chat aktif',st.chats],['bot','Dibalas agent',st.replies],['clock','Rata-rata balas',avg]].map(([i,l,v])=>`<div class="card stat"><div class="top"><div class="ico-box green">${ic(i)}</div></div><div><div class="v">${v}</div><div class="l">${l}</div></div></div>`).join('')}</div>
  <div class="grid g-main" style="margin-bottom:16px">
    <div class="card"><div class="card-h"><div><h3>Volume pesan per jam</h3><p>${esc(s.label)} · WIB</p></div></div>
      <div class="bar-chart">${hrs.map((v,i)=>`<div class="b ${v===max&&v>0?'hl':''}" data-v="${v} pesan" title="${String(i).padStart(2,'0')}.00 · ${v} pesan" style="height:${Math.max(3,v/max*100)}%"></div>`).join('')}</div>
      <div class="bar-x">${hrs.map((_,i)=>`<span>${i%3===0?i:''}</span>`).join('')}</div>
    </div>
    <div class="card" style="background:var(--sb);color:#fff"><div class="row" style="margin-bottom:12px"><span style="width:38px;height:38px;display:block">${mascot(S.agent.color)}</span><div style="flex:1"><b>Ringkasan AI</b><div style="font-size:12px;color:#a1a1aa">${ai?'dibuat '+ltgAgo(ai.createdAt):'belum dibuat untuk rentang ini'}</div></div></div>
      <p style="line-height:1.65;color:#d4d4d8;font-size:13.5px" id="lwaAi">${ai?esc(ai.overall):st.messages?'Klik tombol di bawah supaya agent merangkum chat WhatsApp di rentang ini.':'Belum ada pesan WhatsApp tersimpan di rentang ini.'}</p>
      ${sen?`<div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap"><span class="chip" style="background:rgba(255,255,255,.1);color:#fff">😊 Positif ${Math.round(sen.positif)}%</span><span class="chip" style="background:rgba(255,255,255,.1);color:#fff">😐 Netral ${Math.round(sen.netral)}%</span><span class="chip" style="background:rgba(198,45,34,.35);color:#fff">⚠ Perhatian ${Math.round(sen.perhatian)}%</span></div>`:''}
      <div class="row" style="margin-top:16px;gap:8px;flex-wrap:wrap"><button class="btn btn-red btn-sm" id="lwaMake" ${st.messages&&!LWA.sumBusy?'':'disabled'}>${ic('spark',14)}${LWA.sumBusy?'Merangkum…':ai?'Buat ulang':'Buat ringkasan AI'}</button>${ai?`<button class="btn btn-sm" style="background:rgba(255,255,255,.12);color:#fff" id="lwaCopy">${ic('copy',14)}Salin</button>`:''}</div>
    </div>
  </div>
  <div class="card"><div class="card-h"><div><h3>Ringkasan per chat</h3><p>${s.chats.length} percakapan</p></div></div>
    ${s.chats.length?s.chats.map((c,i)=>{const a=aiByTitle(c.title);return `<div class="list-row" style="align-items:flex-start"><div class="avatar" style="background:${COLORS[(i+3)%8]};flex-shrink:0">${esc((c.title||'?')[0])}</div><div class="t"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${esc(c.title)}</b><span class="chip">${c.type==='group'?'Grup':'Pribadi'}</span><span class="hint">${Number(c.messages)} pesan · ${ltgAgo(c.lastAt)}</span>${a?`<span class="chip ${a.sentiment==='Positif'?'green':a.sentiment==='Netral'?'':'amber'}" style="margin-left:auto">${esc(a.sentiment)}</span>`:''}</div><small style="margin-top:6px">${esc(a?a.summary:(c.last?'Terakhir: '+c.last:''))}</small>${a&&a.actions.length?`<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${a.actions.map(x=>`<span class="chip red">${ic('check',11)}${esc(x)}</span>`).join('')}</div>`:''}</div></div>`}).join(''):'<div class="empty">Belum ada chat di rentang ini.</div>'}
  </div>`;
}
function lwaSumBind(){
  document.querySelectorAll('[data-lwa-range]').forEach(b=>b.onclick=async()=>{LWA.range=b.dataset.lwaRange;LWA.sum=null;lwaPaint();await lwaSumLoad();lwaPaint()});
  const mk=$('#lwaMake');if(mk)mk.onclick=async()=>{LWA.sumBusy=true;lwaPaint();try{LWA.sum=await liveApi('POST','/api/whatsapp/summary',{range:LWA.range});toast('Ringkasan dibuat')}catch(e){toast(e.message)}LWA.sumBusy=false;lwaPaint()};
  const cp=$('#lwaCopy');if(cp)cp.onclick=()=>copyText($('#lwaAi').innerText);
}
async function liveWaSumAfter(){lwaSumBind();await lwaSumLoad();lwaPaint()}
if(TRIAL.live)setTimeout(()=>{lwaLoad().then(()=>{try{renderNav()}catch(e){}})},800);
