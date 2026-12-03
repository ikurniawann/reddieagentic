/* ================= LIVE TELEGRAM (EPIC-037) =================
   Only on /console: connect the account's own Telegram bot (token from
   @BotFather), link the owner's Telegram, choose who may use it, and read a
   summary of its chats. Uses liveApi from live-chat.js. Inlined into
   trial/console.html by scripts/build-trial-page.js. */
const LTG={d:null,loaded:false,link:null,sum:null,range:'today',sumBusy:false,timer:null};
const LTG_RANGES=[['today','Hari ini'],['7d','7 hari'],['30d','30 hari']];
const ltgAgo=ms=>{if(!ms)return 'belum pernah';const s=Math.round((Date.now()-ms)/1000);return s<60?'baru saja':s<3600?Math.round(s/60)+' menit lalu':s<86400?Math.round(s/3600)+' jam lalu':Math.round(s/86400)+' hari lalu'};
function ltgSync(){const b=LTG.d&&LTG.d.bot;S.tg.connected=!!(b&&b.status==='on');S.tg.bot=b?b.username:''}
async function ltgLoad(){try{LTG.d=await liveApi('GET','/api/telegram')}catch(e){LTG.d={available:false,error:e.message}}LTG.loaded=true;ltgSync()}
async function ltgRefresh(){await ltgLoad();ltgPaint();try{renderNav()}catch(e){}}
function ltgPaint(){if(page==='tg'){$('#content').innerHTML=liveTgPage();ltgBind()}if(page==='tgsum'){$('#content').innerHTML=liveTgSumPage();ltgSumBind()}}
async function ltgPut(body,msg){try{LTG.d=Object.assign({},LTG.d,await liveApi('PUT','/api/telegram',body));ltgSync();ltgPaint();if(msg)toast(msg)}catch(e){toast(e.message)}}

function ltgForm(){
  const ag=(LTG.d.agents||[]);
  return `<b style="font-size:16px">Hubungkan bot Telegram</b>
  <ol style="margin:10px 0 16px 18px;color:var(--muted);line-height:1.9;font-size:13.5px"><li>Buka <b>@BotFather</b> di Telegram, kirim <span class="mono">/newbot</span></li><li>Beri nama dan username bot (harus diakhiri <span class="mono">bot</span>)</li><li>Salin <b>HTTP API token</b> lalu tempel di bawah</li></ol>
  <div class="field"><label>Bot token</label><div class="inp-wrap"><input class="inp mono" id="ltgTok" type="password" autocomplete="off" placeholder="123456789:AAH…"><button id="ltgEye" type="button">${ic('eye',16)}</button></div><span class="hint">Token disimpan terenkripsi di server dan tidak pernah ditampilkan lagi.</span></div>
  ${ag.length?`<div class="field"><label>Agent yang menjawab</label><select class="inp" id="ltgAgent">${ag.map(a=>`<option value="${esc(a.personaId||'')}">${esc(a.name)}</option>`).join('')}</select></div>`:'<div class="hint" style="margin-bottom:12px">Buat agent dulu di Multi Agent, lalu hubungkan bot.</div>'}
  <button class="btn btn-red" id="ltgConnect" ${ag.length?'':'disabled'}>${ic('check')}Verifikasi & hubungkan</button>`;
}
function liveTgPage(){
  const head=(chip)=>`<div class="page-h"><div><h2>Telegram Integrations</h2><p>Hubungkan bot Telegram milikmu sebagai jalur chat ke agent. Pesan dijawab agent yang sama dengan di console.</p></div><div class="r">${chip||''}</div></div>`;
  if(!LTG.loaded)return head()+'<div class="card"><div class="empty">Memuat…</div></div>';
  const D=LTG.d;
  if(!D.available)return head()+`<div class="card"><div class="empty">${esc(D.error||'Telegram belum diaktifkan di server ini.')}</div></div>`;
  if(!D.connected)return head(connChip(false))+`<div class="grid g-main"><div class="card">${ltgForm()}</div>
    <div class="card"><div class="card-h"><div><h3>Cara kerjanya</h3></div></div><div class="hint" style="line-height:1.8">Server Reddie membaca pesan untuk bot kamu langsung dari Telegram (tanpa webhook), meneruskannya ke agent, lalu mengirim jawabannya. Percakapan tersimpan di akunmu dan diringkas di <b>Telegram Summary</b>.<br><br>Yang bisa memakai bot: kamu sendiri (setelah menghubungkan akun Telegram) dan orang yang kamu izinkan.</div></div></div>`;
  const b=D.bot;const ag=D.agents||[];
  const status=b.status!=='on'?connChip(false,'','Bermasalah'):b.lastError?`<span class="chip amber"><i class="dot warn"></i>Gangguan</span>`:connChip(true,'Aktif');
  const L=LTG.link;
  return head(status)+`<div class="grid g-main">
    <div>
      <div class="card" style="margin-bottom:16px">
        <div class="row" style="gap:16px;flex-wrap:wrap"><div class="ico-box blue" style="width:56px;height:56px;border-radius:18px">${ic('tg',26)}</div><div style="flex:1;min-width:180px"><b style="font-size:18px">@${esc(b.username)}</b><div class="hint">${esc(b.name||'')} · long polling dari server · sinkron ${ltgAgo(b.lastOk)}</div></div><a class="btn btn-line btn-sm" style="text-decoration:none;color:inherit" href="https://t.me/${encodeURIComponent(b.username)}" target="_blank" rel="noopener">${ic('link',14)}Buka bot</a><button class="btn btn-line btn-sm" id="ltgOff" style="color:var(--red)">${ic('power',14)}Putuskan</button></div>
        ${b.lastError?`<div class="hint" style="margin-top:12px;color:var(--red)">${esc(b.lastError)}</div>`:''}
        <div class="field" style="margin-top:16px"><label>Agent yang menjawab</label><select class="inp" id="ltgAgentSel">${ag.map(a=>`<option value="${esc(a.personaId||'')}" ${(a.personaId||null)===(b.personaId||null)?'selected':''}>${esc(a.name)}</option>`).join('')}</select></div>
      </div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>Telegram kamu</h3><p>${b.ownerLinked?'Sudah terhubung ke akun ini':'Hubungkan supaya kamu bisa memakai bot ini'}</p></div><div class="r">${b.ownerLinked?connChip(true):''}</div></div>
        ${b.ownerLinked?`<div class="hint">Pesanmu lewat bot dihitung sebagai kamu sendiri, jadi agent juga bisa membaca file di PC kamu (Local Connection). Pengguna lain yang kamu izinkan tidak bisa.</div>`
        :L?`<div class="hint" style="margin-bottom:10px">Buka tautan ini di Telegram <b>kamu sendiri</b>, tekan <b>Start</b>, lalu klik <b>Ini saya</b> pada permintaan atas namamu di "Minta izin". Berlaku 10 menit. <b>Jangan bagikan tautan ini</b>; untuk orang lain pakai "Bagikan bot".</div><div class="cmd"><code style="white-space:normal;word-break:break-all" id="ltgLinkTxt">${esc(L.url)}</code><button id="ltgLinkCp" title="Salin">${ic('copy',16)}</button></div><a class="btn btn-red" style="margin-top:12px;text-decoration:none;display:inline-flex" href="${esc(L.url)}" target="_blank" rel="noopener">${ic('tg',16)}Buka di Telegram</a>`
        :`${(D.requests&&D.requests.length)||b.allowed.some(u=>/^\d+$/.test(u))?`<div class="hint" style="margin-bottom:10px">Sudah mengirim pesan ke bot? Klik <b>Ini saya</b> pada ID Telegram kamu di "Minta izin" atau "Pengguna diizinkan".</div>`:''}<button class="btn btn-red" id="ltgLink">${ic('link',16)}Buat tautan penghubung</button><div class="hint" style="margin-top:8px">Khusus untuk Telegram kamu sendiri.</div>`}
      </div>
      <div class="card"><div class="card-h"><div><h3>Daftar perintah bot</h3><p>Muncul di menu "/" Telegram. /baru dan /bantuan dijawab langsung; perintah lain diteruskan ke agent.</p></div></div>
        ${b.commands.map(([c,d],i)=>`<div class="list-row"><span class="chip blue mono">/${esc(c)}</span><div class="t"><small style="margin:0">${esc(d)}</small></div><button class="hint" data-ltg-cmddel="${i}" title="Hapus">${ic('x',16)}</button></div>`).join('')}
        <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><input class="inp mono" id="ltgCmd" placeholder="ringkas" style="flex:1;min-width:120px"><input class="inp" id="ltgCmdD" placeholder="Keterangan" style="flex:2;min-width:160px"><button class="btn btn-line btn-sm" id="ltgCmdAdd">${ic('plus',14)}Tambah</button></div>
      </div>
    </div>
    <div>
      ${chShareCard(b.shareUrl)}
      <div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>Pengaturan</h3></div></div>
        <div class="list-row"><div class="t"><b>Mode koneksi</b><small>Long polling dari server Reddie. Tidak butuh domain atau webhook.</small></div><span class="chip green">Aktif</span></div>
        <div class="list-row"><div class="t"><b>Privacy mode di grup</b><small>${b.readsGroups?'Mati: bot menerima semua pesan grup, tapi hanya menjawab saat disebut atau dibalas.':'Nyala: bot hanya menerima pesan yang menyebut bot, membalas bot, atau perintah.'} Ubah lewat @BotFather → /setprivacy.</small></div><span class="chip ${b.readsGroups?'amber':'green'}">${b.readsGroups?'Mati':'Nyala'}</span></div>
      </div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>Pengguna diizinkan</h3><p>@username atau ID Telegram</p></div></div>
        <div class="row" style="margin-bottom:8px;gap:8px"><input class="inp" id="ltgUser" placeholder="@username atau 12345678"><button class="btn btn-red" id="ltgUserAdd" style="height:46px">${ic('plus')}</button></div>
        ${b.allowed.length?b.allowed.map((u,i)=>`<div class="list-row" style="flex-wrap:wrap"><div class="ico-box blue" style="width:34px;height:34px">${ic('users',16)}</div><div class="t"><b>${esc(u)}</b>${chAccChips(b.access&&b.access[u],ag)}</div>${!b.ownerLinked&&/^\d+$/.test(u)?`<button class="btn btn-red btn-sm" data-ltg-claim="${esc(u)}">Ini saya</button>`:''}<button class="btn btn-line btn-sm" data-ltg-acc="${i}">${ic('gear',14)}Akses</button><button class="hint" data-ltg-udel="${i}" title="Hapus">${ic('x',16)}</button></div>`).join(''):'<div class="hint">Belum ada. Selain kamu, tidak ada yang bisa memakai bot ini.</div>'}
      </div>
      ${D.requests&&D.requests.length?`<div class="card"><div class="card-h"><div><h3>Minta izin</h3><p>Orang yang mengirim pesan ke bot tapi belum diizinkan</p></div></div>
        ${D.requests.map(r=>`<div class="list-row"><div class="ico-box amber" style="width:34px;height:34px">${ic('users',16)}</div><div class="t"><b>${esc(r.name||'Pengguna')}</b>${r.ownerClaim?chClaimChip:''}<small>${r.username?'@'+esc(r.username)+' · ':''}ID ${Number(r.id)} · ${ltgAgo(r.at)}${r.ownerClaim?' · memakai tautan penghubung pemilik':''}</small></div>${b.ownerLinked&&!r.ownerClaim?'':`<button class="btn btn-red btn-sm" data-ltg-me="${Number(r.id)}" data-name="${esc(r.name||'pengguna ini')}">Ini saya</button>`}<button class="btn ${b.ownerLinked?'btn-red':'btn-line'} btn-sm" data-ltg-allow="${Number(r.id)}">Izinkan</button><button class="btn btn-line btn-sm" data-ltg-dismiss="${Number(r.id)}">Abaikan</button></div>`).join('')}</div>`:''}
    </div>
  </div>`;
}
function ltgBind(){
  const eye=$('#ltgEye');if(eye)eye.onclick=()=>{const i=$('#ltgTok');i.type=i.type==='password'?'text':'password'};
  const c=$('#ltgConnect');if(c)c.onclick=async()=>{
    const token=$('#ltgTok').value.trim();if(!token){toast('Tempel token bot dulu');return}
    const sel=$('#ltgAgent');c.disabled=true;c.innerHTML=ic('refresh')+'Memverifikasi…';
    try{LTG.d=await liveApi('POST','/api/telegram/connect',{token,personaId:sel&&sel.value?sel.value:null});ltgSync();try{renderNav()}catch(e){}toast('Bot @'+LTG.d.bot.username+' terhubung');ltgPaint()}
    catch(e){toast(e.message);c.disabled=false;c.innerHTML=ic('check')+'Verifikasi & hubungkan'}
  };
  const off=$('#ltgOff');if(off)off.onclick=async()=>{if(!confirm('Putuskan bot Telegram? Bot berhenti menjawab. Riwayat chat tetap tersimpan.'))return;try{LTG.d=await liveApi('DELETE','/api/telegram',{});LTG.link=null;ltgSync();try{renderNav()}catch(e){}ltgPaint();toast('Bot Telegram diputuskan')}catch(e){toast(e.message)}};
  const sel=$('#ltgAgentSel');if(sel)sel.onchange=()=>ltgPut({personaId:sel.value||null},'Agent bot diganti');
  const lk=$('#ltgLink');if(lk)lk.onclick=async()=>{try{LTG.link=await liveApi('POST','/api/telegram/link',{});ltgPaint();liveTgAfter()}catch(e){toast(e.message)}};
  const lcp=$('#ltgLinkCp');if(lcp)lcp.onclick=()=>copyText($('#ltgLinkTxt').innerText);
  const b=LTG.d&&LTG.d.bot;if(!b)return;
  const addU=()=>{const v=$('#ltgUser').value.trim();if(v)ltgPut({allowed:[...b.allowed,v]},'Pengguna ditambahkan')};
  $('#ltgUserAdd').onclick=addU;$('#ltgUser').onkeydown=e=>{if(e.key==='Enter')addU()};
  document.querySelectorAll('[data-ltg-udel]').forEach(x=>x.onclick=()=>ltgPut({allowed:b.allowed.filter((_,i)=>i!==+x.dataset.ltgUdel)},'Pengguna dihapus'));
  document.querySelectorAll('[data-ltg-cmddel]').forEach(x=>x.onclick=()=>ltgPut({commands:b.commands.filter((_,i)=>i!==+x.dataset.ltgCmddel)},'Perintah dihapus'));
  $('#ltgCmdAdd').onclick=()=>{const c2=$('#ltgCmd').value.trim().replace(/^\//,'').toLowerCase();if(!c2)return;ltgPut({commands:[...b.commands,[c2,$('#ltgCmdD').value.trim()||c2]]},'Perintah ditambahkan')};
  document.querySelectorAll('[data-ltg-allow]').forEach(x=>x.onclick=async()=>{try{LTG.d=await liveApi('POST','/api/telegram/requests/'+x.dataset.ltgAllow,{});ltgPaint();toast('Diizinkan')}catch(e){toast(e.message)}});
  chShareBind();
  document.querySelectorAll('[data-ltg-acc]').forEach(x=>x.onclick=()=>{const u=b.allowed[+x.dataset.ltgAcc];chAccModal('telegram',u,u,b.access&&b.access[u],(LTG.d&&LTG.d.agents)||[],d=>{LTG.d=d;ltgSync();ltgPaint()})});
  document.querySelectorAll('[data-ltg-claim]').forEach(x=>x.onclick=async()=>{if(!chConfirmOwner('ID Telegram '+x.dataset.ltgClaim))return;try{LTG.d=await liveApi('POST','/api/telegram/owner',{tgUserId:x.dataset.ltgClaim});ltgPaint();toast('Telegram kamu terhubung sebagai pemilik')}catch(e){toast(e.message)}});
  document.querySelectorAll('[data-ltg-me]').forEach(x=>x.onclick=async()=>{if(!chConfirmOwner(x.dataset.name))return;try{LTG.d=await liveApi('POST','/api/telegram/requests/'+x.dataset.ltgMe,{owner:true});LTG.link=null;ltgPaint();toast('Telegram kamu terhubung')}catch(e){toast(e.message)}});
  document.querySelectorAll('[data-ltg-dismiss]').forEach(x=>x.onclick=async()=>{try{LTG.d=await liveApi('DELETE','/api/telegram/requests/'+x.dataset.ltgDismiss,{});ltgPaint()}catch(e){toast(e.message)}});
}
function liveTgAfter(){
  ltgBind();
  if(!LTG.loaded){ltgRefresh();return}
  ltgLoad().then(()=>{if(page==='tg')ltgPaint()});
  clearInterval(LTG.timer);
  // Waiting for /start from the owner, or for new access requests: check now and then.
  LTG.timer=setInterval(async()=>{
    if(page!=='tg'){clearInterval(LTG.timer);return}
    if(document.activeElement&&/INPUT|SELECT/.test(document.activeElement.tagName))return;
    const was=LTG.d&&LTG.d.bot&&LTG.d.bot.ownerLinked;
    await ltgLoad();
    if(!was&&LTG.d.bot&&LTG.d.bot.ownerLinked){LTG.link=null;toast('Telegram kamu terhubung')}
    ltgPaint();
  },LTG.link?4000:15000);
}

/* ---------- Telegram Summary ---------- */
async function ltgSumLoad(){try{LTG.sum=await liveApi('GET','/api/telegram/summary?range='+LTG.range)}catch(e){LTG.sum={error:e.message}}}
function liveTgSumPage(){
  const tabs=`<div class="tabs">${LTG_RANGES.map(([k,l])=>`<button class="${LTG.range===k?'on':''}" data-ltg-range="${k}">${l}</button>`).join('')}</div>`;
  const head=`<div class="page-h"><div><h2>Telegram Summary</h2><p>Ringkasan percakapan bot Telegram kamu, dari chat yang tersimpan.</p></div><div class="r">${tabs}</div></div>`;
  const s=LTG.sum;
  if(!s)return head+'<div class="card"><div class="empty">Memuat…</div></div>';
  if(s.error)return head+`<div class="card"><div class="empty">${esc(s.error)}</div></div>`;
  if(s.available===false)return head+'<div class="card"><div class="empty">Telegram belum diaktifkan di server ini.</div></div>';
  const notConn=LTG.loaded&&LTG.d&&LTG.d.available&&!LTG.d.connected;
  const st=s.stats;const hrs=s.hours;const max=Math.max(1,...hrs);
  const ai=s.ai;const sen=ai&&ai.sentiment;
  const aiByTitle=t=>ai&&ai.chats?ai.chats.find(c=>c.title===t):null;
  const typeName=t=>t==='private'?'Pribadi':'Grup';
  const avg=st.avgReplySec==null?'—':st.avgReplySec<90?st.avgReplySec+' dtk':Math.round(st.avgReplySec/60)+' mnt';
  return head+`
  ${notConn?`<div class="card" style="margin-bottom:16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap"><div class="ico-box amber">${ic('help')}</div><div style="flex:1"><b>Bot Telegram belum terhubung</b><div class="hint">Hubungkan bot dulu. Ringkasan muncul setelah ada percakapan.</div></div><button class="btn btn-red btn-sm" data-go="tg">Hubungkan</button></div>`:''}
  <div class="grid g4 keep" style="margin-bottom:16px">${[['chat','Total pesan',st.messages],['term','Perintah bot',st.commands],['users','Pengguna',st.users],['clock','Rata-rata balas',avg]].map(([i,l,v])=>`<div class="card stat"><div class="top"><div class="ico-box blue">${ic(i)}</div></div><div><div class="v">${v}</div><div class="l">${l}</div></div></div>`).join('')}</div>
  <div class="grid g-main" style="margin-bottom:16px">
    <div class="card"><div class="card-h"><div><h3>Volume pesan per jam</h3><p>${esc(s.label)} · WIB</p></div></div>
      <div class="bar-chart">${hrs.map((v,i)=>`<div class="b ${v===max&&v>0?'hl':''}" data-v="${v} pesan" title="${String(i).padStart(2,'0')}.00 · ${v} pesan" style="height:${Math.max(3,v/max*100)}%"></div>`).join('')}</div>
      <div class="bar-x">${hrs.map((_,i)=>`<span>${i%3===0?i:''}</span>`).join('')}</div>
    </div>
    <div class="card" style="background:var(--sb);color:#fff"><div class="row" style="margin-bottom:12px"><span style="width:38px;height:38px;display:block">${mascot(S.agent.color)}</span><div style="flex:1"><b>Ringkasan AI</b><div style="font-size:12px;color:#a1a1aa">${ai?'dibuat '+ltgAgo(ai.createdAt):'belum dibuat untuk rentang ini'}</div></div></div>
      <p style="line-height:1.65;color:#d4d4d8;font-size:13.5px" id="ltgAi">${ai?esc(ai.overall):st.messages?'Klik tombol di bawah supaya agent merangkum percakapan Telegram di rentang ini.':'Belum ada pesan Telegram di rentang ini.'}</p>
      ${sen?`<div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap"><span class="chip" style="background:rgba(255,255,255,.1);color:#fff">😊 Positif ${Math.round(sen.positif)}%</span><span class="chip" style="background:rgba(255,255,255,.1);color:#fff">😐 Netral ${Math.round(sen.netral)}%</span><span class="chip" style="background:rgba(198,45,34,.35);color:#fff">⚠ Perhatian ${Math.round(sen.perhatian)}%</span></div>`:''}
      <div class="row" style="margin-top:16px;gap:8px;flex-wrap:wrap"><button class="btn btn-red btn-sm" id="ltgMake" ${st.messages&&!LTG.sumBusy?'':'disabled'}>${ic('spark',14)}${LTG.sumBusy?'Merangkum…':ai?'Buat ulang':'Buat ringkasan AI'}</button>${ai?`<button class="btn btn-sm" style="background:rgba(255,255,255,.12);color:#fff" id="ltgCopy">${ic('copy',14)}Salin</button>`:''}</div>
    </div>
  </div>
  <div class="card"><div class="card-h"><div><h3>Ringkasan per chat</h3><p>${s.chats.length} percakapan</p></div></div>
    ${s.chats.length?s.chats.map((c,i)=>{const a=aiByTitle(c.title);return `<div class="list-row" style="align-items:flex-start"><div class="avatar" style="background:${COLORS[(i+2)%8]};flex-shrink:0">${esc((c.title||'?')[0])}</div><div class="t"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${esc(c.title)}</b><span class="chip">${typeName(c.type)}</span><span class="hint">${Number(c.messages)} pesan · ${ltgAgo(c.lastAt)}</span>${a?`<span class="chip ${a.sentiment==='Positif'?'green':a.sentiment==='Netral'?'':'amber'}" style="margin-left:auto">${esc(a.sentiment)}</span>`:''}</div><small style="margin-top:6px">${esc(a?a.summary:(c.last?'Terakhir: '+c.last:''))}</small>${a&&a.actions.length?`<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${a.actions.map(x=>`<span class="chip red">${ic('check',11)}${esc(x)}</span>`).join('')}</div>`:''}</div></div>`}).join(''):'<div class="empty">Belum ada percakapan Telegram di rentang ini.</div>'}
  </div>`;
}
function ltgSumBind(){
  document.querySelectorAll('[data-ltg-range]').forEach(b=>b.onclick=async()=>{LTG.range=b.dataset.ltgRange;LTG.sum=null;ltgPaint();await ltgSumLoad();ltgPaint()});
  const mk=$('#ltgMake');if(mk)mk.onclick=async()=>{LTG.sumBusy=true;ltgPaint();try{LTG.sum=await liveApi('POST','/api/telegram/summary',{range:LTG.range});toast('Ringkasan dibuat')}catch(e){toast(e.message)}LTG.sumBusy=false;ltgPaint()};
  const cp=$('#ltgCopy');if(cp)cp.onclick=()=>copyText($('#ltgAi').innerText);
}
async function liveTgSumAfter(){ltgSumBind();if(!LTG.loaded)await ltgLoad();await ltgSumLoad();ltgPaint()}
if(TRIAL.live)setTimeout(()=>{ltgLoad().then(()=>{try{renderNav()}catch(e){}})},700);
