// Mesin motion deterministik: semua tampilan dihitung dari waktu t (detik). Diadaptasi dari Motion v2 Reddie OS untuk video tutorial:
// tanpa VO, durasi beat dihitung dari panjang subtitle, subtitle besar di pita bawah, teks intro dan outro diambil dari file video.
//   window.renderAt(t) ; window.TIMELINE -> { total, scenes, sfx, subs } ; window.__ready -> Promise
// Gaya: merah-hitam-putih mengikuti UI Reddie, jendela OS tebal, maskot memandu kursor, stiker dan cap tiket per babak.
// Pergantian bab selalu jatuh di grid musik (setengah bar), jadi gambar menempel ke lagu.
(() => {
  const SC = window.SCENES, VO = (window.__VO && window.__VO.scenes) || {}, RECTS = window.RECTS || {};
  const BPM = 106, BEAT = 60 / BPM, GRID = BEAT * 2;
  // portrait 9:16: yang penting di dalam area aman story (atas 270, bawah 420, samping 110)
  const PORTRAIT = !!window.__PORTRAIT, W = PORTRAIT ? 1080 : 1920, H = PORTRAIT ? 1920 : 1080;
  if (PORTRAIT) document.documentElement.classList.add('portrait');
  document.documentElement.classList.add('tut');
  const FAST = window.__CUT === 'summary';     // versi ringkas: beat pendek, kursor dan kamera lebih cepat
  const FRAME = PORTRAIT ? { x: 116, y: 453, w: 848, h: 676 } : { x: 476, y: 92, w: 1388, h: 724 };
  const BASE = PORTRAIT ? { x: 300, y: 0, s: 0.63 } : { x: 304, y: 0, s: 0.86 };
  const READ = 12, MIN_BEAT = 3.2;      // kecepatan baca subtitle (huruf/detik) dan durasi minimal satu beat
  const LEAD = 1.7, TAIL = 0.6, CLICK = FAST ? 0.55 : 0.95, MOVE = FAST ? 0.5 : 0.82, CAM = FAST ? 0.55 : 0.8, SLIDE = FAST ? 0.45 : 0.7;
  const COVER = 0.42;                          // detik setelah bab mulai saat garis sudah menutup layar
  const WIPE_OUT = LEAD - 0.5;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const eOut = (x) => 1 - Math.pow(1 - x, 3);
  const eOut5 = (x) => 1 - Math.pow(1 - x, 5);
  const eIn = (x) => x * x * x;
  const prog = (t, a, d) => clamp((t - a) / d, 0, 1);
  const lerp = (a, b, k) => a + (b - a) * k;
  const spring = (x) => (x <= 0 ? 0 : 1 - Math.exp(-7.5 * x) * Math.cos(15 * x));   // x dalam detik, melewati 1 lalu menetap
  const flowK = (x) => x - Math.sin(2 * Math.PI * x) / (4 * Math.PI);
  const flowInv = (y) => { let a = 0, b = 1; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (flowK(m) < y) a = m; else b = m; } return (a + b) / 2; };
  const FLOW_START = 1.4;
  const pulse = (t) => { const p = ((t % BEAT) + BEAT) % BEAT; return Math.exp(-p * 7); };
  const IMG = (n) => `../_assets/screens/${n}.jpg`;
  const ON = (c) => { const n = parseInt(c.slice(1), 16), l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); return l > 150 ? '#141414' : '#fff'; };
  const ASSET = (n) => `../_assets/${n}`;
  const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${window.ICONS[n] || ''}</svg>`;
  const el = (tag, cls, html, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (parent) parent.appendChild(e); return e; };
  const letters = (s) => [...s].map((c) => (c === ' ' ? '<i class="sp"> </i>' : `<b class="ch">${c}</b>`)).join('');

  // ---------- subtitle: satu baris pendek, berhenti di tanda baca bila bisa ----------
  const MAXLINE = PORTRAIT ? 70 : 100;   // satu cue = paling banyak dua baris teks besar
  const plain = (x) => x.replace(/<[^>]+>/g, '');
  const cuesOf = (txt) => {
    const out = [];
    txt.split(/(?<=[.?!:])\s+/).forEach((seg) => {
      const last = out[out.length - 1];
      if (last && plain(last + ' ' + seg).length <= MAXLINE) out[out.length - 1] = last + ' ' + seg;
      else if (plain(seg).length <= MAXLINE) out.push(seg);
      else { const w = seg.split(' '); let cur = ''; w.forEach((x) => { if (plain(cur + ' ' + x).length > MAXLINE * 0.62 && cur) { out.push(cur); cur = x; } else cur = (cur + ' ' + x).trim(); }); if (cur) out.push(cur); }
    });
    // tag <b> yang terpotong di antara dua cue: tutup di cue ini, buka lagi di cue berikutnya
    let open = false;
    return out.map((c) => { const x = (open ? '<b>' : '') + c; const o = (x.match(/<b>/g) || []).length, cl = (x.match(/<\/b>/g) || []).length; open = o > cl; return open ? x + '</b>' : x; });
  };

  // ---------- timeline ----------
  let cursor = 0;
  const TL = [], sfx = [], subs = [];
  SC.forEach((s, i) => {
    // tanpa VO: tiap beat cukup lama untuk dibaca (READ huruf per detik) dan untuk kursor mengklik
    const beatDur = s.beats.map((b) => Math.max(b.hold ?? 0, MIN_BEAT, plain(b.say || b.vo).length / READ + (b.target || b.rect ? 1.1 : 0.5)));
    const voDur = VO[s.id]?.duration ?? beatDur.reduce((a, x) => a + x, 0);
    const lead = s.lead ?? LEAD, tail = s.tail ?? TAIL;
    const start = cursor;
    const dur = Math.ceil((lead + voDur + tail) / GRID - 0.02) * GRID;
    const total = s.beats.reduce((a, b) => a + b.vo.length, 0);
    const pauses = VO[s.id]?.pauses || [];
    const snap = (rel, win) => { let best = rel, gap = win; pauses.forEach((m) => { if (Math.abs(m - rel) < gap) { gap = Math.abs(m - rel); best = m; } }); return best; };
    let acc = 0;
    const marks = VO[s.id] ? s.beats.map((b, j) => { const rel = voDur * (acc / total); acc += b.vo.length; return j ? snap(rel, 0.8) : 0; })
      : s.beats.map((b, j) => { const m = acc; acc += beatDur[j]; return m; });
    const beats = s.beats.map((b, j) => { const at = start + lead + marks[j]; const end = start + lead + (j + 1 < marks.length ? marks[j + 1] : voDur); return { ...b, at, d: end - at }; });
    TL.push({ id: s.id, kind: s.kind, start, dur, voStart: start + lead, voDur, lead, beats, s });
    beats.forEach((b) => {
      const cs = cuesOf(b.say || b.vo), chars = cs.reduce((a, c) => a + plain(c).length, 0);
      let used = 0;
      const starts = cs.map((c) => { const rel = b.at + b.d * (used / chars) - (start + lead), sn = start + lead + snap(rel, 0.32); used += plain(c).length; return sn; });
      cs.forEach((c, j) => subs.push({ start: +(j ? starts[j] : b.at).toFixed(3), end: +(j + 1 < cs.length ? starts[j + 1] : b.at + b.d).toFixed(3), text: plain(c), html: c }));
    });
    if (i > 0) { sfx.push({ t: +(start + 0.02).toFixed(3), type: 'whoosh' }); sfx.push({ t: +(start + 0.05).toFixed(3), type: 'jet' }); }
    if (s.kind === 'module') beats.forEach((b) => {
      if (b.target || b.rect) sfx.push({ t: +(b.at + CLICK).toFixed(3), type: 'click' });
      if (b.sticker) sfx.push({ t: +(b.at + CLICK + 0.08).toFixed(3), type: 'pop' });
      if (b.stamp) sfx.push({ t: +(b.at + (b.stampAt ?? 1.5)).toFixed(3), type: 'stamp' });
    });
    cursor = start + dur;
  });
  const pivAt = (T, j) => { const b = T.beats[1], m = T.s.tiles.length; return b.at + 0.3 + (j / m) * (b.d - 0.2); };
  TL.filter((T) => T.kind === 'pivot').forEach((T) => { sfx.push({ t: +(T.beats[0].at + 0.05).toFixed(3), type: 'shimmer' }); T.s.tiles.forEach((_, j) => sfx.push({ t: +pivAt(T, j).toFixed(3), type: 'pop' })); });
  const total = +(cursor + (FAST ? 0.4 : 0.6)).toFixed(3);
  const endT = TL[TL.length - 1];
  { const I = TL[0], b1 = I.beats[1]; const ni = (I.s.icons || []).length || 9; for (let j = 0; j < ni; j++) sfx.push({ t: +(b1.at + 0.2 + j * ((b1.d + 0.6) / ni)).toFixed(3), type: 'tick' }); if (I.beats[2]) sfx.push({ t: +(I.beats[2].at + 0.25).toFixed(3), type: 'pop' }); }
  { const b = endT.beats, fs0 = endT.start + (endT.s.flowStart ?? FLOW_START), fd = b[1].at - 0.1 - fs0 - 0.25, m = endT.s.flow.length; for (let j = 0; j < m; j++) sfx.push({ t: +(fs0 + fd * flowInv(j / (m - 1))).toFixed(3), type: 'tick' }); sfx.push({ t: +(b[1].at + 0.05).toFixed(3), type: 'shimmer' }); }
  window.TIMELINE = { total, fps: 30, bpm: BPM, sfx, subs, clicks: TL.flatMap((T) => (T.kind === 'module' ? T.beats.filter((b) => b.target || b.rect).map((b) => ({ t: +(b.at + CLICK + 0.75).toFixed(2), scene: T.id, shot: b.shot, target: b.target || 'rect' })) : [])), scenes: TL.map((T) => ({ id: T.id, start: T.start, dur: T.dur, voStart: T.voStart, voDur: T.voDur })) };

  // ---------- dom ----------
  const stage = document.getElementById('stage'), root = document.getElementById('scenes');
  const images = [];
  const pic = (src, cls, parent) => { const i = el('img', cls, null, parent); i.src = src; images.push(i); return i; };

  // hiasan kanvas: bentuk kecil yang hanyut dan berdenyut ikut ketukan
  const decoWrap = el('div', 'deco', null, stage);
  const DECOS = PORTRAIT ? [[1000, 330, 'plus', '#c62d22', 30], [36, 700, 'ring', '#141414', 30], [1012, 1160, 'dot', '#ff7a6e', 26], [52, 250, 'ring', '#c62d22', 26], [860, 300, 'squig', '#c62d22', 70], [44, 1260, 'plus', '#141414', 28], [1004, 1450, 'dot', '#141414', 22]] : [[440, 22, 'plus', '#c62d22', 30], [428, 620, 'ring', '#141414', 30], [60, 640, 'dot', '#ff7a6e', 26], [1880, 40, 'plus', '#141414', 30], [400, 960, 'squig', '#c62d22', 70], [30, 40, 'ring', '#c62d22', 26], [1888, 980, 'dot', '#141414', 22]];
  const decoEls = DECOS.map(([x, y, k, c, s]) => {
    const d = el('div', 'dc', null, decoWrap);
    d.style.cssText = `left:${x}px;top:${y}px;width:${s}px;height:${s}px;color:${c}`;
    d.innerHTML = k === 'plus' ? `<svg viewBox="0 0 24 24"><path d="M12 3v18M3 12h18" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>` : k === 'ring' ? `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="5"/></svg>` : k === 'dot' ? `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="currentColor"/></svg>` : `<svg viewBox="0 0 64 24"><path d="M3 12c6-11 11-11 17 0s11 11 17 0 11-11 17 0" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>`;
    return d;
  });

  const nodes = TL.map((T) => {
    const s = T.s, layer = el('div', 'layer', null, root); layer.style.display = 'none';
    const n = { s, T, layer };
    if (s.kind === 'module') {
      const col = s.color || '#c62d22', on = ON(col);
      n.title = el('div', 'title', letters(s.word) + '<b class="ch stop">.</b>', layer);
      const fs = PORTRAIT ? Math.min(92, 860 / (s.word.length * 0.54)) : Math.min(84, 390 / (s.word.length * 0.54));
      n.title.style.fontSize = fs + 'px';
      n.chars = [...n.title.querySelectorAll('.ch')];
      n.squig = el('div', 'squig', `<svg viewBox="0 0 300 18" width="300" height="18"><path d="M3 9c14-11 22-11 36 0s22 11 36 0 22-11 36 0 22 11 36 0 22-11 36 0 22 11 36 0 22-11 36 0 22 11 36 0" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" pathLength="1"/></svg>`, layer);
      n.squigP = n.squig.querySelector('path'); n.squigP.style.strokeDasharray = '1';
      const list = el('div', 'phrases', null, layer);
      n.ph = T.beats.map((b) => { const p = el('div', 'phrase', `<span class="tick">${icon('check')}</span><span class="tx">${b.text}</span>`, list); p.style.setProperty('--acc', col); p.style.setProperty('--on', on); return p; });
      n.win = el('div', 'win', null, layer);
      const bar = el('div', 'bar', '<span class="d on"></span><span class="d"></span><span class="d"></span>', n.win);
      bar.style.background = col; bar.style.color = on;
      n.pages = [...new Set(T.beats.map((b) => b.page))].map((page) => {
        const parts = page.split(' / ');
        const html = parts.length > 1 ? `${parts[0]}<i>/</i><b>${parts[1]}</b>` : `<b>${parts[0]}</b>`;
        return { page, line: el('div', 'crumb', html, bar) };
      });
      n.view = el('div', 'view', null, n.win);
      n.shots = [];
      T.beats.forEach((b, j) => {
        let sh = n.shots.find((x) => x.name === b.shot);
        if (!sh) {
          const cam = el('div', b.phone ? 'phonebg' : 'cam', null, n.view);
          if (b.phone) { cam.style.background = col; const ph = el('div', 'phone', null, cam); pic(IMG(b.shot), null, ph); }
          else pic(IMG(b.shot), null, cam);
          sh = { name: b.shot, cam, first: j, phone: !!b.phone };
          n.shots.push(sh);
        }
      });
      n.hl = el('div', 'hl', null, n.view);
      n.stickers = T.beats.map((b) => { if (!b.sticker) return null; const e = el('div', 'sticker', b.sticker, layer); const sc = b.stickerColor || '#FFFFFF'; e.style.background = sc; e.style.color = ON(sc); return e; });
      n.cur = el('div', 'cursor', '<div class="ripple"></div><svg class="arrow" viewBox="0 0 26 36"><path d="M2 2 L2 28.5 L8.6 22.6 L13.2 33.4 L18.4 31.1 L13.8 20.6 L22.6 20.2 Z"/></svg>', layer);
      n.ripple = n.cur.querySelector('.ripple'); n.arrow = n.cur.querySelector('.arrow');
      n.reddie = window.Reddie(layer, PORTRAIT ? 100 : 112);
    } else if (s.kind === 'intro') {
      layer.classList.add('darkbg');
      n.title = el('div', 'hero-title', letters(s.hero || 'Reddie'), layer);
      n.chars = [...n.title.querySelectorAll('.ch')];
      n.os = el('div', 'hero-os', s.badge || 'OS', layer);
      n.tag = el('div', 'hero-tag', (s.tag || ['From the first sip', 'to the board report']).map((x) => `<span>${x}</span>`).join(''), layer);
      n.tags = [...n.tag.children];
      n.row = el('div', 'hero-row', null, layer);
      n.icons = (s.icons || ['cup-soda', 'shopping-cart', 'chef-hat', 'boxes', 'landmark', 'flower-2', 'dumbbell', 'ferris-wheel', 'chart-no-axes-combined']).map((k, i) => { const d = el('div', 'hero-ic', icon(k), n.row); d.style.background = i % 2 ? '#c62d22' : '#fff'; d.style.color = i % 2 ? '#fff' : '#141414'; return d; });
      n.heroS = el('div', 'sticker', s.sticker || 'One iced coffee', layer); n.heroS.style.cssText = PORTRAIT ? 'display:block;left:370px;top:1250px;background:#fff' : 'display:block;left:1460px;top:720px;background:#fff';
      n.reddie = window.Reddie(layer, 340);
    } else if (s.kind === 'pivot') {
      layer.classList.add('darkbg');
      n.title = el('div', 'piv-title', letters(s.head[0]) + '<i class="sp"> </i>' + `<span class="red">${letters(s.head[1])}</span>`, layer);
      n.chars = [...n.title.querySelectorAll('.ch')];
      n.row = el('div', 'piv-row', null, layer);
      n.tiles = s.tiles.map(([ic, lb], i) => el('div', 'piv-t' + (i % 2 ? ' alt' : ''), `<div class="piv-ic">${icon(ic)}</div><div class="piv-lb">${lb}</div>`, n.row));
      n.reddie = window.Reddie(layer, 190);
    } else if (s.kind === 'ask') {
      n.bg = pic(IMG(s.bg), 'askbg', layer);
      n.shade = el('div', 'askshade', null, layer);
      n.reddie = window.Reddie(layer, 300);
      n.win = el('div', 'askwin', `<div class="bar" style="background:#141414;color:#fff"><span class="d on"></span><span class="d"></span><span class="d"></span><div class="crumb" style="transform:none"><b>Tanya Reddie</b></div></div>`, layer);
      n.q = el('div', 'bubble q', '', n.win);
      n.typing = el('div', 'typing', '<i></i><i></i><i></i>', n.win);
      n.a = el('div', 'bubble a', s.answerHead, n.win);
      n.rows = s.answerRows.map(([x, y, cl]) => el('div', 'arow', `<span>${x}</span><b style="color:${cl || '#c62d22'}">${y}</b>`, n.win));
      n.foot = el('div', 'bubble a foot', s.answerFoot, n.win);
    } else if (s.kind === 'outro') {
      layer.style.background = '#f6f6f7';
      n.map = el('div', 'flow', null, layer);
      // portrait: jalur zigzag ke bawah, label di sisi luar supaya tidak tertimpa garis
      const flow = s.flow.map((p, j, A) => (typeof p[0] === 'number' ? p : [Math.round(170 + (1580 * j) / Math.max(1, A.length - 1)), j % 2 ? 560 : 290, ...p]));
      n.pts = PORTRAIT ? flow.map((p, j) => [j % 2 ? 730 : 350, 500 + (820 * j) / (s.flow.length - 1), p[2], p[3], p[4]]) : flow;
      const d = n.pts.map((p, i) => { if (!i) return `M${p[0]} ${p[1]}`; const q = n.pts[i - 1], mx = (q[0] + p[0]) / 2; return `C${mx} ${q[1]} ${mx} ${p[1]} ${p[0]} ${p[1]}`; }).join(' ');
      n.map.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><path class="flowbg" d="${d}" fill="none" stroke="#D8D8D8" stroke-width="14" stroke-linecap="round"/><path class="flowln" d="${d}" fill="none" stroke="#c62d22" stroke-width="14" stroke-linecap="round"/></svg>`;
      n.flowP = n.map.querySelector('.flowln'); n.flowLen = 1;
      n.nodes = n.pts.map((p, j) => { const last = j === n.pts.length - 1, e = el('div', 'fnode' + (PORTRAIT ? (j % 2 ? ' rgt' : ' lft') : p[1] < 500 ? ' up' : ''), `<div class="fic" style="background:${p[4]};color:${ON(p[4])}">${last ? '' : icon(p[2])}</div><div class="flb">${p[3]}</div>`, n.map); e.style.left = p[0] + 'px'; e.style.top = p[1] + 'px'; return e; });
      n.flowR = window.Reddie(n.nodes[n.nodes.length - 1].querySelector('.fic'), 72);
      n.cup = el('div', 'fcup', icon(s.flowIcon || 'cup-soda'), n.map);
      n.line = el('div', 'flow-line', '', layer);
      n.line.innerHTML = (s.lines || ['One iced coffee.', 'A whole business.']).map((x) => `<span>${x}</span>`).join('');
      n.lines = [...n.line.children];
      n.end = el('div', 'endcard darkbg', null, layer);
      n.endR = window.Reddie(n.end, 330);
      n.endT = el('div', 'end-title', letters(s.endTitle || 'Reddie') + `<span class="end-os">${s.endBadge || 'OS'}</span>`, n.end);
      n.endC = [...n.endT.querySelectorAll('.ch')]; n.endO = n.endT.querySelector('.end-os');
      n.endS = el('div', 'end-sub', s.endSub || 'One OS for the whole business', n.end);
      n.endRule = el('div', 'end-rule', null, n.end);
      n.endLogo = pic(ASSET('wit-wordmark.png'), 'end-logo', n.end);
      n.endC2 = el('div', 'end-right', s.contact || 'business@wit.id&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;www.wit.id', n.end);
    }
    return n;
  });

  // tiket pesanan yang menemani video: nama menu tetap, cap bertambah per bab
  const tickets = {};
  Object.entries(window.TICKETS || {}).forEach(([k, d]) => { const e = el('div', 'ticket', `<div class="t-head"><div class="t-ic">${icon(d.icon)}</div><div><div class="t-name">${d.name}</div><div class="t-sub">${d.sub}</div></div></div><div class="t-cut"></div><div class="t-stamps"></div>`, stage); tickets[k] = { e, wrap: e.querySelector('.t-stamps') }; });
  const STAMPS = [];
  TL.forEach((T) => T.beats.forEach((b) => { if (b.stamp && T.s.ticket) { const [txt, col] = b.stamp; const e = el('div', 'stamp', txt, tickets[T.s.ticket].wrap); e.style.color = col; e.style.borderColor = col; e.style.rotate = ['-6deg', '4deg', '-3deg', '7deg', '-5deg', '3deg'][STAMPS.length % 6]; STAMPS.push({ e, at: b.at + (b.stampAt ?? 1.5) }); } }));

  // subtitle besar: teks putih tebal di pita gelap, paling banyak dua baris
  const subWrap = el('div', 'subs', null, stage);
  const subEls = subs.map((c) => ({ c, d: el('div', 'sub', `<span>${c.html}</span>`, subWrap) }));

  // garis pembuka bab dan kata besar
  const wipe = el('div', 'wipe', null, stage);
  const stripes = Array.from({ length: 6 }, (_, i) => { const e = el('div', 'stripe', null, wipe); e.style.top = (i * H / 6) + 'px'; e.style.height = (H / 6 + 1) + 'px'; return e; });
  const wipeWords = TL.map((T) => {
    if (T.kind === 'intro') return null;
    const w = T.s.word || T.s.bigWord; if (!w) return null;
    const e = el('div', 'bigword', letters(w) + '<b class="ch stop">.</b>', wipe);
    e.style.fontSize = (PORTRAIT ? Math.min(190, 860 / (w.length * 0.53)) : Math.min(300, 1680 / (w.length * 0.53))) + 'px';
    e.style.color = ON(T.s.color || '#c62d22'); [...e.querySelectorAll('.stop')].forEach((x) => { x.style.color = ON(T.s.color || '#c62d22') === '#fff' ? (T.s.color === '#c62d22' ? '#141414' : '#ff7a6e') : '#c62d22'; });
    e.style.display = 'none';
    return { e, chars: [...e.querySelectorAll('.ch')] };
  });
  const wipeR = window.Reddie(wipe, 230);
  wipeR.el && (wipeR.el.style.filter = 'drop-shadow(3px 0 0 #fff) drop-shadow(-3px 0 0 #fff) drop-shadow(0 3px 0 #fff) drop-shadow(0 -3px 0 #fff)');
  const fade = document.getElementById('fade');

  // ---------- kamera dan kursor (pola Mixist) ----------
  const rectOf = (b) => (PORTRAIT && b.prect) || b.rect || RECTS[b.shot + '|' + b.target] || (b.focus ? [b.focus[0] + b.focus[2] / 2, b.focus[1] + b.focus[3] / 2, 60, 30] : [960, 540, 60, 30]);
  const camFor = (b) => {
    if (PORTRAIT) {   // bingkai sempit: kamera mengikuti sasaran. pw = lebar layar yang terlihat, pc = titik tengah manual
      const r = rectOf(b), vw = b.pw || 900, s = FRAME.w / vw, vh = FRAME.h / s, c = b.pc || [r[0] + r[2] / 2, r[1] + r[3] / 2];
      return { x: clamp(c[0] - vw / 2, b.pc ? 0 : 270, 1920 - vw), y: clamp(c[1] - vh * 0.46, 0, 1080 - vh), s };
    }
    if (!b.focus) return BASE;
    const f = b.focus, r = rectOf(b);
    const pad = 30, s = clamp(Math.min((FRAME.w - 2 * pad) / f[2], (FRAME.h - 2 * pad) / f[3]), 0.76, 1.8);
    const vw = FRAME.w / s, vh = FRAME.h / s, m = 80 / s;
    let x = f[0] + f[2] / 2 - vw / 2, y = f[1] + f[3] / 2 - vh / 2;
    x = Math.min(x, r[0] - m); x = Math.max(x, r[0] + r[2] + m - vw);
    y = Math.min(y, r[1] - m); y = Math.max(y, r[1] + r[3] + m - vh);
    return { x: clamp(x, 0, 1920 - vw), y: clamp(y, 0, 1080 - vh), s };
  };
  const camAt = (n, t) => {
    const B = n.T.beats;
    let idx = 0;
    B.forEach((b, j) => { if (t >= b.at) idx = j; });
    const b = B[idx], target = camFor(b), prevB = B[idx - 1];
    const from = prevB && prevB.shot === b.shot ? camFor(prevB) : BASE;
    const k = ease(prog(t, b.at + 0.05, CAM));
    const drift = 1 + 0.016 * prog(t, b.at + 1.1, Math.max(b.d, 3));
    const s = lerp(from.s, target.s, k) * drift;
    const cx = lerp(from.x + FRAME.w / from.s / 2, target.x + FRAME.w / target.s / 2, k);
    const cy = lerp(from.y + FRAME.h / from.s / 2, target.y + FRAME.h / target.s / 2, k);
    return { x: clamp(cx - FRAME.w / s / 2, 0, 1920 - FRAME.w / s), y: clamp(cy - FRAME.h / s / 2, 0, 1080 - FRAME.h / s), s, idx };
  };
  const PH = PORTRAIT ? 0.72 : 0.86;   // skala layar ponsel
  const phonePt = (r) => { const w = 430 * PH, h = 900 * PH, left = FRAME.x + (FRAME.w - w) / 2, top = FRAME.y + (FRAME.h - h) / 2; return [left + (r[0] + r[2] * 0.6) * PH, top + (r[1] + r[3] * 0.7) * PH]; };
  const tipOn = (b, cam) => {
    const r = rectOf(b);
    if (b.phone) return phonePt(r);
    const x = r[0] + r[2] * 0.62, y = r[1] + r[3] * 0.72;
    return [clamp(FRAME.x + (x - cam.x) * cam.s, FRAME.x + 20, FRAME.x + FRAME.w - 20), clamp(FRAME.y + (y - cam.y) * cam.s, FRAME.y + 20, FRAME.y + FRAME.h - 20)];
  };
  const cursorAt = (n, t) => {
    const B = n.T.beats, c = camAt(n, t), b = B[c.idx], p = tipOn(b, c), prev = B[c.idx - 1];
    const q = prev ? tipOn(prev, camAt(n, b.at - 0.001)) : [FRAME.x + 80, FRAME.y + FRAME.h - 70];
    const k = ease(prog(t, b.at + 0.05, MOVE));
    const dx = p[0] - q[0], dy = p[1] - q[1], len = Math.hypot(dx, dy) || 1, bow = Math.sin(Math.PI * k) * Math.min(90, len * 0.18);
    return [lerp(q[0], p[0], k) + (dy / len) * bow, lerp(q[1], p[1], k) - (dx / len) * bow];
  };
  const blinkAt = (t) => { const p = (t * 0.31) % 1; return p < 0.05 ? Math.sin((p / 0.05) * Math.PI) : 0; };

  function renderDeco(t, on) {
    decoWrap.style.display = on ? 'block' : 'none';
    if (!on) return;
    const pu = pulse(t);
    decoEls.forEach((d, i) => { d.style.transform = `translate(${Math.sin(t * 0.5 + i) * 8}px,${Math.cos(t * 0.4 + i * 2) * 8}px) rotate(${t * 12 * (i % 2 ? 1 : -1)}deg) scale(${1 + pu * 0.16})`; });
  }

  function renderAt(t) {
    // bab yang tampil: berganti saat garis sudah menutup layar
    let cur = 0;
    TL.forEach((T, i) => { if (t >= (i === 0 ? 0 : T.start + COVER)) cur = i; });
    const pu = pulse(t);
    nodes.forEach((n, i) => {
      const T = n.T, on = i === cur;
      n.layer.style.display = on ? 'block' : 'none';
      if (!on) return;
      const lt = t - T.start;

      if (n.s.kind === 'intro') {
        const b = T.beats, inK = eOut5(prog(lt, 0.15, 1.05));
        const landed = prog(lt, 1.2, 0.3);
        const hop = Math.sin(Math.PI * prog(t, b[0].at + 0.1, 0.55)) * 46;
        const leave = eIn(prog(t, T.start + T.dur - 0.25, 0.3));
        n.reddie.set({
          x: lerp(-380, PORTRAIT ? 370 : 180, inK) + Math.sin(t * 1.4) * 8 + leave * 2300, y: lerp(PORTRAIT ? 1500 : 900, PORTRAIT ? 290 : 268, inK) - hop + Math.sin(t * 2.1) * 10 - pu * 6 - leave * 200,
          tilt: lerp(28, -4, inK) + Math.sin(t * 1.1) * 3 + leave * 24, thrust: Math.max(1 - landed, leave, 0.25), joy: prog(t, b[0].at, 0.1) * (1 - prog(t, b[0].at + 1.1, 0.1)),
          blink: blinkAt(t), look: t < b[0].at ? [0.5, -0.3] : [1, -0.1 + Math.sin(t) * 0.2], squash: Math.exp(-Math.max(0, lt - 1.15) * 7) * (lt > 1.15 ? 1 : 0),
        });
        n.chars.forEach((c, j) => { const k = spring(t - (b[0].at - 0.25) - j * 0.05); c.style.transform = `translateY(${(1 - k) * 160}px) scale(${0.3 + 0.7 * k},${0.3 + 0.7 * k})`; c.style.opacity = t < b[0].at - 0.25 + j * 0.05 ? 0 : 1; });
        const ok = spring(t - (b[0].at + 0.32));
        n.os.style.transform = `rotate(${(1 - ok) * 16}deg) scale(${ok * (1 + pu * 0.04)})`;
        n.tags.forEach((e, j) => { const k = eOut5(prog(t, b[1].at + 0.05 + j * b[1].d * 0.42, 0.55)); e.style.opacity = k; e.style.transform = `translateY(${(1 - k) * 30}px)`; });
        const foc = b[2] ? eOut5(prog(t, b[2].at + 0.05, 0.45)) : 0;
        n.icons.forEach((e, j) => { const a = b[1].at + 0.2 + j * ((b[1].d + 0.6) / n.icons.length), k = spring(t - a); e.style.opacity = t < a ? 0 : j ? 1 - 0.7 * foc : 1; e.style.transform = `translateY(${Math.sin(t * 2 + j) * 4 - pu * 5}px) scale(${k * (j ? 1 : 1 + 0.32 * foc)})`; e.style.position = 'relative'; e.style.zIndex = j ? 1 : 2; });
        const b2 = b[2] || b[1], hk = spring(t - b2.at - 0.25); n.heroS.style.transform = `rotate(-3deg) scale(${t < b2.at + 0.25 ? 0 : hk})`;
        return;
      }

      if (n.s.kind === 'pivot') {
        const b = T.beats;
        n.chars.forEach((ch, j) => { const a = b[0].at + j * 0.035, k = spring(t - a); ch.style.transform = `translateY(${(1 - k) * 120}px) scale(${0.4 + 0.6 * k}) rotate(${(1 - k) * (j % 2 ? 10 : -10)}deg)`; ch.style.opacity = t < a ? 0 : 1; });
        n.tiles.forEach((e, j) => { const a = pivAt(T, j), k = spring(t - a); e.style.opacity = t < a ? 0 : 1; e.style.transform = `translateY(${(1 - k) * 90 + Math.sin(t * 2 + j) * 4 - pu * 5}px) scale(${t < a ? 0 : k})`; });
        const fly = eOut5(prog(lt, 0.8, 0.8));
        n.reddie.set({ x: lerp(-260, 110, fly) + Math.sin(t * 1.3) * 8, y: (PORTRAIT ? 256 : 40) + Math.sin(t * 2) * 10 - pu * 6, tilt: 8 + Math.sin(t) * 3, look: [1, 0.3], joy: t > b[1].at ? 1 : 0, blink: blinkAt(t), thrust: 0.3 });
        return;
      }

      if (n.s.kind === 'ask') {
        const b = T.beats, Q = n.s.question, tq = b[0].at + 0.2, typed = Math.floor(clamp((t - tq) / 1.25, 0, 1) * Q.length), ansAt = b[1] ? b[1].at : tq + 2.4;
        n.bg.style.transform = `scale(${1.03 + lt * 0.004})`;
        n.q.textContent = Q.slice(0, typed) + (typed < Q.length && typed > 0 ? '|' : '');
        n.q.style.opacity = t > tq ? 1 : 0;
        n.typing.style.display = t > tq + 1.3 && t < ansAt ? 'flex' : 'none';
        [...n.typing.children].forEach((d, j) => { d.style.transform = `translateY(${Math.sin(t * 9 + j) * 5}px)`; });
        const k = spring(t - ansAt);
        n.a.style.display = t > ansAt ? 'block' : 'none'; n.a.style.transform = `scale(${k})`;
        n.rows.forEach((r, j) => { const a = ansAt + 0.3 + j * 0.28, kk = spring(t - a); r.style.opacity = t > a ? 1 : 0; r.style.transform = `translateX(${(1 - kk) * 40}px)`; });
        const fa = ansAt + 0.5 + n.rows.length * 0.28, fk = spring(t - fa);
        n.foot.style.display = t > fa ? 'block' : 'none'; n.foot.style.transform = `scale(${fk})`;
        const inK = eOut5(prog(lt, T.lead - 0.45, 0.8));
        n.win.style.transform = `translateY(${(1 - inK) * 120}px)`; n.win.style.opacity = inK;
        n.reddie.set({ x: lerp(-320, PORTRAIT ? 390 : 160, inK) + Math.sin(t * 1.2) * 8, y: (PORTRAIT ? 280 : 380) + Math.sin(t * 2) * 12 - pu * 6, tilt: 6 + Math.sin(t) * 3, look: [1, -0.1], joy: t > ansAt + 0.1 ? 1 : 0, blink: blinkAt(t), thrust: 0.3 });
        return;
      }

      if (n.s.kind === 'outro') {
        const b = T.beats, tEnd = b[1].at - 0.1;
        // garis mengalir melewati semua modul
        const len = n.flowLen === 1 ? (n.flowLen = n.flowP.getTotalLength()) : n.flowLen;
        const fStart = T.start + (T.s.flowStart ?? FLOW_START), fDur = tEnd - fStart - 0.25, fEnd = fStart + fDur, k = flowK(prog(t, fStart, fDur));
        n.flowP.style.strokeDasharray = `${len}`; n.flowP.style.strokeDashoffset = `${len * (1 - k)}`;
        const pt = n.flowP.getPointAtLength(len * k);
        const remain = len * (1 - k), EDGE = 62, tArrive = fStart + fDur * flowInv(1 - EDGE / len);
        const cupS = spring(t - fStart + 0.12) * clamp((remain - EDGE) / 60, 0, 1);
        n.cup.style.display = cupS <= 0.01 ? 'none' : 'block';
        n.cup.style.transform = `translate(${pt.x - 42}px,${pt.y - 42}px) rotate(${Math.sin(t * 6) * 5}deg) scale(${cupS})`;
        n.nodes.forEach((e, j) => { const a = j === n.pts.length - 1 ? tArrive : fStart + fDur * flowInv(j / (n.pts.length - 1)), hit = t >= a - 0.03, kk = spring(t - a + 0.03); e.style.transform = `translate(-50%,-50%) scale(${hit ? 0.86 + 0.14 * kk : 0.86})`; e.style.filter = hit ? 'none' : 'grayscale(1) brightness(1.18) contrast(.55)'; });
        { const on = t >= tArrive - 0.03; n.flowR.set({ x: 12, y: 2 - (on ? Math.sin(Math.PI * prog(t, tArrive, 0.35)) * 14 : 0), joy: on ? 1 : 0, blink: on ? 0 : blinkAt(t), look: on ? [0, 0] : [-0.8, -0.2], thrust: 0 }); }
        n.lines.forEach((e, j) => { const kk = eOut5(prog(t, b[0].at + j * 0.75, 0.55)); e.style.opacity = kk; e.style.transform = `translateY(${(1 - kk) * 24}px)`; });
        // kartu penutup
        const ec = eOut5(prog(t, tEnd, 0.6));
        n.end.style.transform = `translateY(${(1 - ec) * 100}%)`;
        n.endR.set({ x: PORTRAIT ? 375 : 760, y: lerp(PORTRAIT ? 800 : 620, PORTRAIT ? 290 : 120, spring(t - tEnd - 0.1)) + Math.sin(t * 2) * 8 - pu * 5, tilt: Math.sin(t * 1.3) * 3, joy: t > tEnd + 0.7 ? 1 : 0, blink: blinkAt(t), thrust: 0.25, look: [0, 0.1] });
        n.endC.forEach((c, j) => { const kk = spring(t - tEnd - 0.3 - j * 0.05); c.style.transform = `translateY(${(1 - kk) * 120}px) scale(${0.3 + 0.7 * kk})`; c.style.opacity = t < tEnd + 0.3 + j * 0.05 ? 0 : 1; });
        const ok = spring(t - tEnd - 0.75); n.endO.style.transform = `scale(${ok})`;
        const sk = eOut5(prog(t, tEnd + 0.95, 0.6)); n.endS.style.opacity = sk; n.endS.style.transform = `translateY(${(1 - sk) * 20}px)`;
        const rk = eOut(prog(t, tEnd + 1.2, 0.8)); n.endRule.style.transform = `scaleX(${rk})`; n.endLogo.style.opacity = rk; n.endC2.style.opacity = rk;
        return;
      }

      // ---------- bab modul ----------
      const inK = eOut5(prog(lt, COVER + 0.3, 0.8));
      n.win.style.transform = `translateY(${(1 - inK) * 70}px) rotate(${(1 - inK) * 1.4}deg)`;
      n.chars.forEach((ch, j) => { const k = spring(t - (T.start + COVER + 0.42) - j * 0.028); ch.style.transform = `translateY(${(1 - k) * 60}px) scale(${0.4 + 0.6 * k})`; ch.style.opacity = t < T.start + COVER + 0.42 + j * 0.028 ? 0 : 1; });
      n.squigP.style.strokeDashoffset = `${1 - eOut(prog(t, T.start + COVER + 0.7, 0.8))}`;

      const c = camAt(n, t), b = T.beats[c.idx];
      n.shots.forEach((sh) => {
        const firstAt = T.beats[sh.first].at;
        const lastIdx = T.beats.reduce((a, x, j) => (x.shot === sh.name ? j : a), 0), nextB = T.beats[lastIdx + 1];
        const visible = t >= firstAt - 0.001 && (!nextB || t < nextB.at + 0.7);
        sh.cam.style.display = (visible || (sh.first === 0 && t < firstAt)) ? 'block' : 'none';
        const up = sh.first === 0 ? 1 : eOut5(prog(t, firstAt, SLIDE));
        sh.cam.style.zIndex = sh.first;
        if (sh.phone) { sh.cam.style.transform = `translateY(${(1 - up) * FRAME.h}px)`; return; }
        const cam = sh.name === b.shot ? c : camFor(T.beats[lastIdx]);
        sh.cam.style.transform = `translate(${-cam.x * cam.s}px,${-cam.y * cam.s + (1 - up) * FRAME.h}px) scale(${cam.s})`;
      });

      // frasa: yang aktif berwarna, yang lewat dicentang, yang belum tiba disembunyikan
      n.ph.forEach((p, j) => {
        const bb = T.beats[j], next = T.beats[j + 1], k = spring(t - bb.at), done = next ? prog(t, next.at - 0.05, 0.25) : 0;
        p.style.display = (PORTRAIT ? j === c.idx : t >= bb.at && j >= c.idx - 2) ? 'flex' : 'none';
        p.style.transform = `translateX(${(1 - k) * -30}px) scale(${0.9 + 0.1 * Math.min(1.1, k)})`;
        p.classList.toggle('done', done >= 0.5);
      });

      const pi = n.pages.findIndex((x) => x.page === b.page), prevPage = c.idx > 0 ? n.pages.findIndex((x) => x.page === T.beats[c.idx - 1].page) : pi;
      const pk = pi === prevPage ? 1 : eOut5(prog(t, b.at + 0.05, 0.5));
      n.pages.forEach((x, j) => { x.line.style.transform = `translateY(${j === pi ? (1 - pk) * 54 : j === prevPage ? -pk * 54 : 80}px)`; });

      // kursor
      const [cx, cy] = cursorAt(n, t), clickAt = b.at + CLICK, hasTarget = !!(b.target || b.rect);
      const curK = eOut5(prog(t, T.beats[0].at - 0.15, 0.5)), press = hasTarget ? Math.sin(Math.PI * prog(t, clickAt, 0.24)) : 0;
      n.cur.style.transform = `translate(${cx}px,${cy}px) scale(${curK})`;
      n.arrow.style.transform = `scale(${1 - 0.16 * press})`;
      const rk = hasTarget ? prog(t, clickAt, 0.6) : 0;
      n.ripple.style.opacity = rk > 0 && rk < 1 ? (1 - rk) * 0.95 : 0;
      n.ripple.style.transform = `scale(${0.5 + 2 * eOut(rk)})`;

      // Reddie mengikuti kursor dengan sedikit tertinggal, melirik target, senang setelah klik
      const [lx, ly] = cursorAt(n, t - 0.22), [px, py] = cursorAt(n, t - 0.3);
      const side = lx > FRAME.x + FRAME.w - 210 ? -1 : 1, up2 = ly < FRAME.y + 170 ? 1 : -1;
      // reddieOff pada beat: geser Reddie kalau posisi bawaannya menutupi hal penting di layar
      const offOf = (x) => (PORTRAIT ? x?.preddieOff : x?.reddieOff) || [0, 0];
      const offK = ease(prog(t, b.at, 0.6)), offB = offOf(b), offP = offOf(T.beats[c.idx - 1]);
      const rx = clamp(lx + side * 62 + (side < 0 ? -112 : 0) + lerp(offP[0], offB[0], offK), FRAME.x + 6, FRAME.x + FRAME.w - 118), ry = clamp(ly + up2 * 40 + (up2 < 0 ? -130 : 18) + lerp(offP[1], offB[1], offK), FRAME.y + 4, FRAME.y + FRAME.h - 138);
      const speed = Math.hypot(lx - px, ly - py);
      const lookX = clamp((cx - rx - 56) / 120, -1, 1), lookY = clamp((cy - ry - 60) / 120, -1, 1);
      const joyK = hasTarget ? prog(t, clickAt, 0.06) * (1 - prog(t, clickAt + 0.95, 0.1)) : 0;
      const enter = eOut5(prog(t, T.beats[0].at - 0.2, 0.55));
      const hop = hasTarget ? Math.sin(Math.PI * prog(t, clickAt, 0.3)) * 20 : 0;
      n.reddie.set({ x: rx + Math.sin(t * 1.7) * 3, y: ry + Math.sin(t * 2.4) * 5 - pu * 3 - hop + (1 - enter) * 300, scale: enter, tilt: clamp((lx - px) * 0.28, -22, 22), look: [lookX, lookY], joy: joyK, blink: blinkAt(t), thrust: clamp(speed / 26, 0.12, 1), squash: pu * 0.25 });

      // sorot elemen
      const r = rectOf(b), next = T.beats[c.idx + 1], pad = 8;
      const hIn = eOut5(prog(t, clickAt, 0.35)), hOut = next ? ease(prog(t, next.at - 0.02, 0.2)) : 0, ha = hasTarget && !b.phone ? hIn * (1 - hOut) : 0;
      n.hl.style.left = (r[0] - c.x) * c.s - pad + 'px'; n.hl.style.top = (r[1] - c.y) * c.s - pad + 'px';
      n.hl.style.width = r[2] * c.s + pad * 2 + 'px'; n.hl.style.height = r[3] * c.s + pad * 2 + 'px';
      n.hl.style.opacity = ha; n.hl.style.transform = `scale(${1 + 0.1 * (1 - hIn)})`;
      n.hl.style.boxShadow = `0 0 0 6000px rgba(23,18,15,${(0.1 * ha).toFixed(3)})`;

      // stiker detail: muncul memantul saat klik
      n.stickers.forEach((e, j) => {
        if (!e) return;
        const bb = T.beats[j], nb = T.beats[j + 1], a = bb.at + CLICK + 0.08, out = nb ? eIn(prog(t, nb.at - 0.12, 0.18)) : eIn(prog(t, T.start + T.dur - 0.05, 0.1));
        const vis = t >= a && out < 1; e.style.display = vis ? 'block' : 'none';
        if (!vis) return;
        const cb = camAt(n, t), p = tipOn(bb, cb), w = e.offsetWidth, h = e.offsetHeight;
        const rRight = p[0] <= FRAME.x + FRAME.w - 210, below = !(PORTRAIT ? bb.pstickerAbove : bb.stickerAbove) && p[1] + 40 + h <= FRAME.y + FRAME.h - 14;
        const sx = clamp(rRight ? p[0] - w - 10 : p[0] + 44, FRAME.x + 14, FRAME.x + FRAME.w - w - 14), sy = clamp(below ? p[1] + 40 : p[1] - h - 34, FRAME.y + 14, FRAME.y + FRAME.h - h - 14);
        const k = spring(t - a);
        e.style.left = sx + 'px'; e.style.top = sy + 'px';
        e.style.transform = `rotate(${(j % 2 ? 3 : -3) + Math.sin(t * 3) * 0.8}deg) scale(${k * (1 - out) * (1 + pu * 0.03)})`;
      });
    });

    // tiket hanya di bab modul
    const curN = nodes[cur], showT = curN.s.kind === 'module', tk = showT && curN.s.ticket ? tickets[curN.s.ticket] : null;
    Object.values(tickets).forEach((x) => { x.e.style.display = x === tk ? 'block' : 'none'; });
    renderDeco(t, showT);
    if (tk) {
      const kT = eOut5(prog(t - curN.T.start, COVER + 0.35, 0.7));
      tk.e.style.transform = `translateY(${(1 - kT) * 60}px) rotate(${-1.5 + Math.sin(t * 0.8) * 0.5}deg)`;
      STAMPS.forEach((st) => {
        const on = t >= st.at; st.e.style.display = on ? 'inline-block' : 'none';
        if (on) { const k = prog(t, st.at, 0.14); st.e.style.transform = `scale(${lerp(2.4, 1, eOut(k))})`; st.e.style.opacity = k < 0.05 ? 0.4 : 1; }
      });
    }

    // subtitle
    subEls.forEach(({ c, d }, i) => {
      const nextStart = subEls[i + 1] ? subEls[i + 1].c.start : c.end + 0.3, on = t >= c.start && t < Math.min(c.end + 0.25, nextStart);
      d.style.display = on ? 'block' : 'none';
      if (on) { const k = eOut(prog(t, c.start, 0.16)); d.style.opacity = k; d.style.transform = `translateY(${(1 - k) * 14}px)`; }
    });

    // garis pembuka bab: masuk dari kiri berjenjang, kata besar memantul, keluar ke kanan
    let wi = -1;
    const wipeOf = (T) => T.s.wipeOut ?? (T.s.kind === 'pivot' ? 0.5 : WIPE_OUT);   // pivot tanpa kata besar, jadi garis tidak perlu menahan layar
    TL.forEach((T, i) => { if (i > 0 && T.s.kind !== 'intro' && t >= T.start && t < T.start + wipeOf(T) + 0.62) wi = i; });
    wipe.style.display = wi === -1 ? 'none' : 'block';
    wipeWords.forEach((w) => { if (w) w.e.style.display = 'none'; });
    if (wi !== -1) {
      const T = TL[wi], lt = t - T.start, col = T.s.color || '#141414', wo = wipeOf(T);
      stripes.forEach((e, j) => {
        const o = j % 2 ? 0.05 : 0, k = eOut(prog(lt, o + j * 0.012, COVER - 0.08)), x = eIn(prog(lt, wo + o + j * 0.015, 0.42));
        e.style.background = col; e.style.transform = `translateX(${(k - 1) * 100 + x * 100}%)`;
      });
      const w = wipeWords[wi];
      if (w) {
        w.e.style.display = 'block';
        const x = eIn(prog(lt, wo, 0.42));
        w.e.style.transform = `translateX(${x * W}px)`;
        w.chars.forEach((ch, j) => { const a = 0.2 + j * 0.03, k = spring(lt - a); ch.style.transform = `translateY(${(1 - k) * 200}px) scale(${0.4 + 0.6 * k}) rotate(${(1 - k) * (j % 2 ? 14 : -14)}deg)`; ch.style.opacity = lt < a ? 0 : 1; });
      }
      const fly = prog(lt, 0.02, 0.78);
      wipeR.set({ x: lerp(-320, W + 180, ease(fly)), y: (PORTRAIT ? 300 : 40) + Math.sin(fly * 6) * 26, tilt: 18, thrust: 1, joy: 1, look: [1, 0], opacity: fly >= 1 ? 0 : 1 });
    }

    fade.style.opacity = Math.max(1 - eOut(prog(t, 0, 0.35)), ease(prog(t, total - 0.75, 0.7)));
  }
  window.renderAt = renderAt;

  window.__ready = Promise.all(images.map((i) => (i.complete ? (i.decode ? i.decode().catch(() => {}) : 0) : new Promise((r) => { i.onload = i.onerror = r; }))))
    .then(() => document.fonts.load('800 80px "Bricolage Grotesque"'))
    .then(() => document.fonts.load('300 24px "DM Sans"'))
    .then(() => document.fonts.ready)
    .then(() => { renderAt(0); return 1; });
})();
