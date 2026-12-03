/* ================= LIVE: ACCESS PER PERSON ON TELEGRAM & WHATSAPP (EPIC-051) =================
   Shared by live-telegram.js and live-whatsapp.js: the access chips on an
   allowed person, the "Akses" dialog (agent, PC, files, daily limit), the
   "Bagikan bot" card, and the confirmation before "Ini saya" makes someone
   the owner. Uses modal(), closeModal(), sw(), ic(), esc(), toast(), liveApi. */
function chAccChips(acc,agents){
  if(!acc)return '';
  const out=[];
  const ag=acc.personaId?(agents||[]).find(a=>a.personaId===acc.personaId):null;
  if(acc.personaId)out.push(`<span class="chip blue">${ic('bot',12)}${esc(ag?ag.name:'Agent nonaktif')}</span>`);
  if(acc.local)out.push(`<span class="chip amber">${ic('monitor',12)}PC</span>`);
  if(!acc.files)out.push(`<span class="chip">${ic('x',12)}Tanpa file</span>`);
  if(acc.dailyLimit)out.push(`<span class="chip">${ic('clock',12)}${acc.dailyLimit}/hari</span>`);
  return `<div class="row" style="gap:4px;flex-wrap:wrap;margin-top:4px">${out.join('')||'<span class="chip">Akses standar</span>'}</div>`;
}
// kind: 'telegram' | 'whatsapp'. onSaved(view) gets the page's new data.
function chAccModal(kind,who,label,acc,agents,onSaved){
  acc=acc||{personaId:null,local:false,files:true,dailyLimit:null};
  modal(`<h3>Akses ${esc(label)}</h3><p class="sub">Atur apa saja yang boleh dipakai orang ini lewat ${kind==='telegram'?'bot Telegram':'nomor WhatsApp'} kamu.</p>
    <div class="field"><label>Agent yang menjawab</label><select class="inp" id="caAgent"><option value="">Sama dengan agent bot</option>${(agents||[]).filter(a=>a.personaId).map(a=>`<option value="${esc(a.personaId)}" ${a.personaId===acc.personaId?'selected':''}>${esc(a.name)}</option>`).join('')}</select><span class="hint">Berlaku di chat pribadi. Di grup, bot tetap memakai agent bot.</span></div>
    <div class="list-row"><div class="t"><b>Akses PC lokal</b><small>Agent boleh membuka file di PC kamu (Local Connection) saat menjawab orang ini.</small></div>${sw(acc.local,'id="caLocal"')}</div>
    <div class="list-row"><div class="t"><b>Terima file</b><small>Orang ini menerima file yang dibuat agent (dokumen, laporan).</small></div>${sw(acc.files,'id="caFiles"')}</div>
    <div class="field" style="margin-top:12px"><label>Batas pesan per hari</label><input class="inp" id="caLimit" type="number" min="1" max="1000" inputmode="numeric" value="${acc.dailyLimit||''}" placeholder="Kosongkan untuk tanpa batas"><span class="hint">Setelah batas tercapai, pesan berikutnya ditolak sampai besok (00.00 WIB).</span></div>
    <div class="modal-foot"><button class="btn btn-line" data-close>Batal</button><button class="btn btn-red" id="caSave">Simpan</button></div>`);
  $('#caLocal').onchange=e=>{if(e.target.checked&&!confirm(`Izinkan agent membuka file di PC kamu saat menjawab ${label}? Agent hanya bisa membaca folder yang kamu izinkan di Local Connection.`))e.target.checked=false};
  $('#caSave').onclick=async()=>{
    const v=$('#caLimit').value.trim(),lim=v===''?null:Number(v);
    if(lim!==null&&!(Number.isInteger(lim)&&lim>=1&&lim<=1000)){toast('Batas pesan 1 sampai 1000, atau kosong');$('#caLimit').focus();return}
    const body={who,personaId:$('#caAgent').value||null,local:$('#caLocal').checked,files:$('#caFiles').checked,dailyLimit:lim};
    const btn=$('#caSave');btn.disabled=true;
    try{const d=await liveApi('PUT',`/api/${kind}/access`,body);closeModal();toast('Akses disimpan');onSaved(d)}catch(e){toast(e.message);btn.disabled=false}
  };
}
// The link anyone may get: it leads to "Minta izin", never to the owner's place.
function chShareCard(url){
  if(!url)return '';
  return `<div class="card" style="margin-bottom:16px"><div class="card-h"><div><h3>Bagikan bot</h3><p>Tautan untuk orang lain</p></div></div>
    <div class="cmd"><code style="white-space:normal;word-break:break-all" id="chShareTxt">${esc(url)}</code><button id="chShareCp" title="Salin">${ic('copy',16)}</button></div>
    <div class="hint" style="margin-top:8px">Orang yang membuka tautan ini masuk ke <b>Minta izin</b>. Kamu yang memutuskan izin dan aksesnya. Jangan bagikan tautan atau kode penghubung pemilik.</div></div>`;
}
function chShareBind(){const b=$('#chShareCp');if(b)b.onclick=()=>copyText($('#chShareTxt').innerText)}
// "Ini saya" hands the bot and the owner's PC to this person: ask first.
function chConfirmOwner(name){
  return confirm(`Jadikan ${name} sebagai KAMU (pemilik)?\n\nPemilik bisa memakai semua agent dan membuka file di PC kamu. Klik OK hanya kalau ini benar akun kamu sendiri.`);
}
const chClaimChip='<span class="chip red" style="margin-left:6px">Minta jadi pemilik</span>';
