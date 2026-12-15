#!/usr/bin/env node
// Builds trial/console.html (EPIC-025) from the designer's dashboard mock-up.
//
//   node scripts/build-trial-page.js <path-to-reddie-agent-dashboard.html>
//
// The mock-up hard-codes its sample owner ("Irfan Arsandi"). This script swaps
// those spots for the visitor's name, which the server hands the page as
// window.__TRIAL, and points the upgrade button at the real sign-up page.
// Every replacement must match exactly once: if the mock-up changes shape the
// script stops instead of shipping a half-converted page.
const fs = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/build-trial-page.js <reddie-agent-dashboard.html>');
  process.exit(1);
}
const out = path.join(__dirname, '..', 'trial', 'console.html');
let html = fs.readFileSync(src, 'utf8');
// Code for the logged-in /console page; inert on /trial (TRIAL.live is false).
const LIVE_CHAT = fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-chat.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-chat-ai.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-schedule.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-dataroom.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-multi.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-agent.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-home.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-wizard.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-local.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-telegram.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-whatsapp.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-channel-access.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-office.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-tour.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-agent-forge.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-tutorial.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-brain.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '..', 'trial', 'live-erp-wizard.js'), 'utf8');

const REGISTER_URL = 'https://rederp.reddie.id/register?utm_source=agenticreddie.reddie.id&utm_medium=trial-console&utm_campaign=free-trial';

const swaps = [
  // EPIC-076: the header's ERP link goes through the console, which signs a tenant owner in.
  ['<a data-app="erp" href="https://rederp.reddie.id" target="_blank" rel="noopener"',
    '<a data-app="erp" href="/erp/open" target="_blank" rel="noopener"'],
  // The visitor's name, read once before any page code runs.
  ['/* ================= ICONS ================= */',
    "/* ================= TRIAL VISITOR (filled by the server) ================= */\n" +
    "const TRIAL=Object.assign({name:'Tamu'},window.__TRIAL||{});\n" +
    "TRIAL.first=String(TRIAL.name).split(/\\s+/)[0]||'Tamu';\n" +
    "TRIAL.initial=TRIAL.first.charAt(0).toUpperCase();\n" +
    "TRIAL.live=TRIAL.live===true&&typeof TRIAL.agentId==='string';\n\n" +
    LIVE_CHAT + '\n' +
    '/* ================= ICONS ================= */'],
  // The mock-up has no icon, so every page load asked for /favicon.ico and got a 404.
  ['<title>Reddie — AI Agent Console</title>',
    '<title>Reddie — AI Agent Console</title>\n<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 32 32%27%3E%3Crect width=%2732%27 height=%2732%27 rx=%278%27 fill=%27%23c62d22%27/%3E%3Ctext x=%2716%27 y=%2722%27 font-family=%27Arial,sans-serif%27 font-size=%2718%27 font-weight=%27700%27 fill=%27%23fff%27 text-anchor=%27middle%27%3ER%3C/text%3E%3C/svg%3E">'],
  // --- Live chat (EPIC-027): on /console the Console conversation is real. ---
  ['function sendChat(q){', "function sendChat(q){if(TRIAL.live&&curConv==='console'){liveSend(q);return}"],
  ['function renderMsgs(){', "function renderMsgs(){if(TRIAL.live&&curConv==='console'){liveRender();return}"],
  ["$('#clearChat').onclick=()=>{delete S.msgs[curConv];", "$('#clearChat').onclick=()=>{if(TRIAL.live&&curConv==='console'){liveReset();return}delete S.msgs[curConv];"],
  ['AFTER.chat=()=>{', 'AFTER.chat=()=>{if(TRIAL.live)liveLoad();'],
  // The sample WhatsApp/Telegram chats are invented; a live console hides them.
  ["return CONVS.filter(c=>f==='all'||c.ch===f||(c.ch==='web'&&f==='all'))", "return CONVS.filter(c=>!TRIAL.live||c.id==='console').filter(c=>f==='all'||c.ch===f||(c.ch==='web'&&f==='all'))"],
  ['<span class="chip red" style="margin-left:auto">${CONVS.length}</span>', '<span class="chip red" style="margin-left:auto" id="liveTopicN">${TRIAL.live?liveConvCount():CONVS.length}</span>'],
  // Quick prompts the real agent can act on (it has no PC, WhatsApp or files yet).
  ['<div class="quick">${[\'Cek status PC aku\',', '<div class="quick">${(TRIAL.live?LIVE_QUICK:[\'Cek status PC aku\','],
  ["'Buat jadwal briefing tiap pagi'].map(q=>", "'Buat jadwal briefing tiap pagi']).map(q=>"],
  ["${c.ch==='web'?'Console · '+esc(S.brain.model):", "${c.ch==='web'?(TRIAL.live?'Console · agent aktif':'Console · '+esc(S.brain.model)):"],
  // --- Live schedule (EPIC-028): the server's routines replace the sample table. ---
  ['PAGES.schedule=()=>`', 'PAGES.schedule=()=>TRIAL.live?liveSchedulePage():`'],
  ['AFTER.schedule=()=>{', 'AFTER.schedule=()=>{if(TRIAL.live){liveScheduleAfter();return}'],
  // --- Live Data Room (EPIC-029): the agents' real files. ---
  ['PAGES.data=()=>{', 'PAGES.data=()=>{if(TRIAL.live)return liveDataPage();'],
  ['AFTER.data=()=>{', 'AFTER.data=()=>{if(TRIAL.live){liveDataAfter();return}'],
  // --- Live Multi Agent (EPIC-030): console agents (personas) and chat with them. ---
  ['PAGES.multi=()=>{', 'PAGES.multi=()=>{if(TRIAL.live)return liveMultiPage();'],
  ['AFTER.multi=()=>{', 'AFTER.multi=()=>{if(TRIAL.live){liveMultiAfter();return}'],
  ['function convListHtml(f){', 'function convListHtml(f){if(TRIAL.live)return liveConvList(f);'],
  // EPIC-065: on the live console the side panel lists topics, not agents.
  ['<h3 style="font-size:15.5px">Percakapan</h3>', '<h3 style="font-size:15.5px">${TRIAL.live?\'Topik\':\'Percakapan\'}</h3>'],
  ['<div class="chat-head">\n        <span class="mas">${mascot(S.agent.color)}</span>', '<div class="chat-head">\n        <span class="mas">${TRIAL.live?agentFace(liveWho()):mascot(S.agent.color)}</span>'],
  ["${c.id==='console'?esc(S.agent.name):esc(c.n)}", "${c.id==='console'?esc(TRIAL.live?liveWho().name:S.agent.name):esc(c.n)}"],
  ['<input id="chatInp" placeholder="Tulis pesan untuk ${esc(S.agent.name)}…">', '<input id="chatInp" placeholder="Tulis pesan untuk ${esc(TRIAL.live?liveWho().name:S.agent.name)}…">'],
  // --- EPIC-031: real home page; pages not connected yet show no sample data. ---
  ['const PAGES={};const AFTER={};', 'const PAGES={};const AFTER={};if(TRIAL.live)AFTER.home=liveHomeAfter;'],
  ['PAGES.home=()=>{', 'PAGES.home=()=>{if(TRIAL.live)return liveHomePage();'],
  // EPIC-039: the real WhatsApp pages.
  ['PAGES.wa=()=>{', 'PAGES.wa=()=>{if(TRIAL.live)return liveWaPage();'],
  ['AFTER.wa=()=>{', 'AFTER.wa=()=>{if(TRIAL.live){liveWaAfter();return}'],
  // EPIC-037: the real Telegram pages.
  ['PAGES.tg=()=>{', 'PAGES.tg=()=>{if(TRIAL.live)return liveTgPage();'],
  ['AFTER.tg=()=>{', 'AFTER.tg=()=>{if(TRIAL.live){liveTgAfter();return}'],
  // EPIC-036: the real Local Connection page (team accounts; trial gets the placeholder).
  ['PAGES.local=()=>{', 'PAGES.local=()=>{if(TRIAL.live)return liveLocalPage();'],
  ['AFTER.local=()=>{', 'AFTER.local=()=>{if(TRIAL.live){liveLocalAfter();return}'],
  ["PAGES.wasum=()=>summaryPage('wa');PAGES.tgsum=()=>summaryPage('tg');", "PAGES.wasum=()=>TRIAL.live?liveWaSumPage():summaryPage('wa');PAGES.tgsum=()=>TRIAL.live?liveTgSumPage():summaryPage('tg');"],
  ['AFTER.wasum=sumAfter;AFTER.tgsum=sumAfter;', 'AFTER.wasum=()=>{if(TRIAL.live){liveWaSumAfter();return}sumAfter()};AFTER.tgsum=()=>{if(TRIAL.live){liveTgSumAfter();return}sumAfter()};'],
  // EPIC-048: the office shows the account's real agents (live-office.js).
  ['PAGES.office=()=>`<div class="page-h"><div><h2>Digital Virtual Office</h2>', "PAGES.office=()=>(TRIAL.live&&!LOFF.loaded)?liveOfficeLoading():`<div class=\"page-h\"><div><h2>Digital Virtual Office</h2>"],
  ['AFTER.office=()=>{', 'AFTER.office=()=>{if(TRIAL.live&&!LOFF.loaded){liveOfficeLoad();return}'],
  ['dd.innerHTML=`<div style="padding:8px 10px 4px"><b>Notifikasi</b></div>`+[', 'dd.innerHTML=TRIAL.live?liveNotif():`<div style="padding:8px 10px 4px"><b>Notifikasi</b></div>`+['],
  ["$('#bellBtn').innerHTML=ic('bell')+'<span class=\"pip\"></span>';", "$('#bellBtn').innerHTML=ic('bell')+'<span class=\"pip\"'+(TRIAL.live?' hidden':'')+'></span>';"],
  ["$('#userBtn').onclick=()=>modal(`", "$('#userBtn').onclick=()=>TRIAL.live?liveUserModal():modal(`"],
  ["$('#sbAgentStat').innerHTML=S.local.connected?", "$('#sbAgentStat').innerHTML=TRIAL.live?'<i class=\"dot\"></i>Online · Server':S.local.connected?"],
  // --- EPIC-034: the live Setup Wizard (password + first agent). ---
  ['function openWizard(){', 'function openWizard(){if(TRIAL.live){liveWizard();return}'],
  // EPIC-056: "Upgrade ke Reddie ERP" opens the ERP setup wizard on /console.
  ['function upgradeModal(){', 'function upgradeModal(){if(TRIAL.live){erpWizardOpen();return}'],
  // Mobile browsers count 100vh as if the address bar were hidden, so full-height
  // panels (the wizard, modals) ran past the screen and hid the wizard's buttons.
  // dvh is the height actually visible; browsers without it keep 100vh.
  ['  --z:.8; --vh:calc(100vh / var(--z));', '  --z:.8; --vh:calc(100vh / var(--z));\n}\n@supports (height:100dvh){:root{--vh:calc(100dvh / var(--z))}\n}\n:root{'],
  ['  .wz-foot{padding:14px 20px}', '  .wz-foot{padding:14px 20px calc(14px + env(safe-area-inset-bottom))}'],
  // The setup wizard is part of the simulation.
  ['if(!S.setupDone)setTimeout(openWizard,350);', 'if(!S.setupDone&&!TRIAL.live)setTimeout(openWizard,350);'],
  // Top-right user chip.
  ['<div class="avatar">I</div><div><b>Irfan Arsandi</b><small>Owner · WIT.id</small></div>',
    '<div class="avatar" id="tbAvatar">T</div><div><b id="tbName">Tamu</b><small>Trial · Reddie</small></div>'],
  // Home greeting.
  ['<h2>Halo Irfan, ${esc(a.name)} siap kerja 👋</h2>',
    '<h2>Halo ${esc(TRIAL.first)}, ${esc(a.name)} siap kerja 👋</h2>'],
  // First console message.
  ["t:'Halo Irfan! Aku {name}.", "t:'Halo {user}! Aku {name}."],
  ["esc(m.t.replace('{name}',S.agent.name))", "esc(m.t.replace('{name}',S.agent.name).replace('{user}',TRIAL.first))"],
  // Sample Telegram chat of the owner.
  ["n:'Irfan (Telegram)'", "n:TRIAL.first+' (Telegram)'"],
  // Profile card in the user menu.
  ['font-size:20px">I</div><div><h3>Irfan Arsandi</h3><p class="hint">Owner · WIT.id</p>',
    'font-size:20px">${esc(TRIAL.initial)}</div><div><h3>${esc(TRIAL.name)}</h3><p class="hint">Trial · Reddie</p>'],
  // The upgrade button promised a call nobody would make; send people to sign-up instead.
  ["$('#erpGo').onclick=()=>{closeModal();toast('Terima kasih! Tim WIT akan menghubungi kamu untuk aktivasi Reddie ERP')};",
    `$('#erpGo').onclick=()=>{closeModal();window.open('${REGISTER_URL}','_blank','noopener')};`]
];

for (const [from, to] of swaps) {
  const count = html.split(from).length - 1;
  if (count !== 1) {
    console.error(`expected exactly 1 match, found ${count}: ${from.slice(0, 70)}`);
    process.exit(1);
  }
  html = html.replace(from, () => to);
}

// Fill the user chip once the page's own script has run.
const fill = "\n/* ================= TRIAL: user chip ================= */\n" +
  "(()=>{const a=document.getElementById('tbAvatar'),n=document.getElementById('tbName');" +
  "if(a)a.textContent=TRIAL.initial;if(n)n.textContent=TRIAL.name;" +
  // A logged-in account is not a trial visitor.
  "const s=document.querySelector('#userBtn small');if(s&&TRIAL.live)s.textContent=TRIAL.role==='trial'?('Trial · '+((TRIAL.trial||{}).expired?'berakhir':((TRIAL.trial||{}).daysLeft+' hari lagi'))):'Akun tim · Reddie'})();\n";
const lastScript = html.lastIndexOf('</script>');
if (lastScript === -1) { console.error('no closing </script> found'); process.exit(1); }
html = html.slice(0, lastScript) + fill + html.slice(lastScript);

if (html.split('</head>').length !== 2) { console.error('expected exactly one </head>: the server places the visitor name there'); process.exit(1); }

fs.mkdirSync(path.dirname(out), { recursive: true });
// Written whole, then moved into place: a test or the server reading the page
// while another build runs never sees half a file.
const tmp = `${out}.${process.pid}.tmp`;
fs.writeFileSync(tmp, html);
fs.renameSync(tmp, out);
console.log(`wrote ${path.relative(process.cwd(), out)} (${html.length} bytes, ${swaps.length} swaps)`);
