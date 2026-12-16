/* Login page scene: the Reddie Agentic board in three.js. The hub (the chip
   with its column of cubes) sits in the middle and six robot islands float
   around it, one picture per area, in a light and a dark set. On load the
   pictures drop into place one by one; a hovered island lifts and glows, a
   clicked one lifts higher, the camera moves to it and it pops again. Packets
   run along wires from the hub to every island. Slanted light streaks run
   behind it on a 2D canvas, and both speed up while a login is checked. */

import * as THREE from '/vendor/three/three.module.min.js';

// The areas, what each one does in the console, and where its picture sits on the board:
// centre [x, y] and width, in board units (the board is 1600 × 1200, y down).
export const AREAS = [
  { id: 'hub', name: 'Agentic AI', desc: 'Agent kamu menerima tugas lewat chat, WhatsApp, dan Telegram, lalu membagi pekerjaannya.', at: [800, 600], w: 640 },
  { id: 'data', name: 'Data Room', desc: 'File, dokumen, dan laporan yang boleh dibaca agent, tersusun per folder.', at: [360, 230], w: 340 },
  { id: 'plan', name: 'Rencana & SOP', desc: 'Agent bekerja mengikuti SOP dan target yang kamu tulis.', at: [1240, 230], w: 340 },
  { id: 'auto', name: 'Otomasi', desc: 'Tugas rutin berjalan sendiri sesuai jadwal.', at: [200, 640], w: 340 },
  { id: 'apps', name: 'Integrasi', desc: 'Tersambung ke Google, Notion, Reddie ERP, dan aplikasi lain.', at: [1400, 640], w: 340 },
  { id: 'multi', name: 'Multi Agent', desc: 'Beberapa agent berbagi tugas dan saling mendelegasikan.', at: [440, 1020], w: 340 },
  { id: 'approval', name: 'Approval', desc: 'Langkah penting menunggu persetujuanmu sebelum dijalankan.', at: [1160, 1020], w: 340 },
];

const BOARD = { w: 1600, h: 1200 };
const FRAME = { x: 20, y: 60, w: 1560, h: 1130 }; // what the camera keeps in view
const CORE = [800, 790]; // the chip's middle, where the wires start

const easeOutBack = (x) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2;
const easeOutBounce = (x) => {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));
// Board point to scene point: the board is centred on the origin, y up.
const world = ([x, y]) => new THREE.Vector2(x - BOARD.w / 2, BOARD.h / 2 - y);

function texture(source) {
  const t = new THREE.CanvasTexture(source);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function sheet(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'));
  return texture(c);
}
// The picture cropped to its visible pixels, and its alpha for hit tests.
function trim(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const { data, width, height } = x.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < width; i++) {
      if (data[(y * width + i) * 4 + 3] > 40) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  const w = Math.max(1, x1 - x0 + 1), h = Math.max(1, y1 - y0 + 1);
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, w, h);
  const alpha = out.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  return { canvas: out, w, h, solid: (u, v) => alpha[(Math.floor(v * (h - 1)) * w + Math.floor(u * (w - 1))) * 4 + 3] > 40 };
}

export function createAgenticScene(host, { theme = 'light', reducedMotion = false, onSelect = () => {}, onHover = () => {} } = {}) {
  const dark = theme === 'dark';
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const glowTex = sheet(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,110,110,0.55)');
    g.addColorStop(1, 'rgba(255,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
  // The ring an island sends out when it pops, drawn flat on the floor.
  const ringTex = sheet(256, 128, (c) => {
    c.strokeStyle = '#ff3b3b';
    c.lineWidth = 6;
    c.beginPath(); c.ellipse(128, 64, 120, 56, 0, 0, Math.PI * 2); c.stroke();
  });
  // Light glows add up on the dark card; on the light card they are laid over it.
  const glowMat = (map, color = 0xff3b3b) => new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, depthTest: false,
    blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending });
  const plane = (w, h, material, [x, y], z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.position.set(x, y, z);
    m.renderOrder = z * 10;
    scene.add(m);
    return m;
  };

  let ready = false, busy = false, speed = 1, selected = null, hovered = null, burstId = null, burstUntil = 0, clock = 0;
  let halfH = 500, aspect = 1, zoom = 1;
  const sections = [], links = [];
  let corePulse = null;
  const focus = new THREE.Vector2(), focusTarget = new THREE.Vector2();
  const center = world([FRAME.x + FRAME.w / 2, FRAME.y + FRAME.h / 2 + 70]); // a little low, so the tagline card covers less
  const core = world(CORE);

  function build(pics) {
    corePulse = plane(900, 560, glowMat(glowTex), [core.x, core.y], 0.1);
    AREAS.forEach((a, i) => {
      const pic = pics[i];
      const h = (a.w * pic.h) / pic.w;
      const home = world(a.at);
      const foot = new THREE.Vector2(home.x, home.y - h * 0.32);
      const z = 1 + (a.at[1] + h / 2) / BOARD.h; // islands lower on the board sit in front
      const glow = plane(a.w * 0.95, a.w * 0.5, glowMat(glowTex), [foot.x, foot.y], z - 0.01);
      const ring = plane(a.w * 0.8, a.w * 0.4, glowMat(ringTex, 0xffffff), [foot.x, foot.y], z - 0.005);
      const mesh = plane(a.w, h, new THREE.MeshBasicMaterial({ map: texture(pic.canvas), transparent: true, depthWrite: false, opacity: reducedMotion ? 1 : 0 }), [home.x, home.y], z);
      glow.material.opacity = ring.material.opacity = 0;
      sections.push({ id: a.id, pic, mesh, glow, ring, home, w: a.w, h, lift: 0, dropStart: 0.2 + i * 0.13, popStart: -10, phase: i * 1.3 });
      if (a.id === 'hub') return;
      // A wire from the chip to the island's foot, and two packets running along it.
      const d = foot.clone().sub(core);
      const wire = plane(d.length(), 3, new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: dark ? 0.55 : 0.4, depthWrite: false }),
        [core.x + d.x / 2, core.y + d.y / 2], 0.2);
      wire.rotation.z = Math.atan2(d.y, d.x);
      const packets = [0, 0.5].map((t, k) => ({ dot: plane(30, 30, glowMat(glowTex, k && dark ? 0xffffff : 0xff3b3b), [0, 0], 0.3), t }));
      links.push({ id: a.id, from: core, to: foot, wire, packets });
    });
    ready = true;
    host.classList.add('ready');
    if (reducedMotion) requestRender(); else run();
  }

  const fit = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    aspect = w / h;
    halfH = Math.max(FRAME.h / 2, FRAME.w / 2 / aspect) * 1.12;
    renderer.setSize(w, h, false);
    Object.assign(camera, { left: -halfH * aspect, right: halfH * aspect, top: halfH, bottom: -halfH });
    camera.updateProjectionMatrix();
  };
  const render = () => {
    camera.position.set(center.x + focus.x, center.y + focus.y, 50);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };

  // The island under the pointer: the front-most picture with a visible pixel there.
  const pick = (e) => {
    const r = canvas.getBoundingClientRect();
    const p = new THREE.Vector3(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1, 0).unproject(camera);
    const hits = sections.filter((s) => {
      const u = (p.x - s.mesh.position.x) / s.w + 0.5, v = 0.5 - (p.y - s.mesh.position.y) / s.h;
      return u >= 0 && u <= 1 && v >= 0 && v <= 1 && s.pic.solid(u, v);
    });
    hits.sort((a, b) => b.mesh.position.z - a.mesh.position.z);
    return hits[0] ? hits[0].id : null;
  };

  function select(id) {
    selected = id === selected ? null : id;
    const s = sections.find((q) => q.id === selected);
    if (s) {
      s.popStart = clock;
      burstId = selected;
      burstUntil = clock + 1.8;
      focusTarget.copy(s.home).sub(center).multiplyScalar(0.45);
    } else focusTarget.set(0, 0);
    onSelect(selected);
    requestRender();
  }

  canvas.addEventListener('pointermove', (e) => {
    const id = pick(e);
    if (id === hovered) return;
    hovered = id;
    canvas.style.cursor = id ? 'pointer' : 'default';
    onHover(id);
    requestRender();
  });
  canvas.addEventListener('pointerleave', () => { if (!hovered) return; hovered = null; onHover(null); requestRender(); });
  canvas.addEventListener('click', (e) => select(pick(e)));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected) select(null); });

  // `still` skips the entrance and the idle motion.
  const update = (dt, still = false) => {
    clock += dt;
    const t = clock;
    speed += ((busy ? 5 : 1) - speed) * Math.min(1, dt * 3);
    for (const s of sections) {
      const target = s.id === selected ? 1 : s.id === hovered ? 0.45 : 0;
      s.lift = still ? target : s.lift + (target - s.lift) * Math.min(1, dt * 8);
      const fall = still ? 0 : 1 - easeOutBounce(clamp01((t - s.dropStart) / 0.75));
      const bob = still ? 0 : Math.sin(t * 1.6 + s.phase) * (s.id === 'hub' ? 4 : 6);
      s.mesh.position.y = s.home.y + fall * 260 + s.lift * 26 + bob;
      s.mesh.material.opacity = still ? 1 : clamp01((t - s.dropStart) / 0.25);
      s.mesh.material.color.setScalar(1 + s.lift * (dark ? 0.2 : 0.08));
      s.glow.material.opacity = s.lift * (dark ? 0.9 : 0.6);
      const g = t - s.popStart;
      s.mesh.scale.setScalar(still || g > 0.6 ? 1 : 0.9 + 0.1 * easeOutBack(clamp01(g / 0.5)));
      const rg = clamp01(g / 0.9);
      s.ring.material.opacity = !still && g >= 0 && rg < 1 ? 1 - rg : 0;
      s.ring.scale.setScalar(0.4 + rg * 1.2);
    }
    for (const l of links) {
      const burst = l.id === burstId && t < burstUntil ? 3 : 1;
      const shown = still ? 1 : clamp01((t - 1.3) / 0.6); // wires appear once the islands have landed
      l.wire.material.opacity = (dark ? 0.55 : 0.4) * shown;
      for (const p of l.packets) {
        p.t = (p.t + dt * 0.35 * speed * burst) % 1;
        p.dot.position.set(l.from.x + (l.to.x - l.from.x) * p.t, l.from.y + (l.to.y - l.from.y) * p.t, 0.3);
        p.dot.material.opacity = still ? 0 : Math.sin(p.t * Math.PI) * shown;
        p.dot.scale.setScalar(burst > 1 ? 1.4 : 1);
      }
    }
    const k = 0.5 + 0.5 * Math.sin(t * 2.4 * Math.min(speed, 3));
    corePulse.material.opacity = (dark ? 0.35 : 0.18) * (still ? 1 : 0.6 + 0.4 * k);
    focus.lerp(focusTarget, still ? 1 : Math.min(1, dt * 4));
    zoom += ((selected ? 1.3 : 1) - zoom) * (still ? 1 : Math.min(1, dt * 4));
  };

  let raf = 0, last = 0;
  const tick = (now) => {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    update(dt);
    render();
    raf = requestAnimationFrame(tick);
  };
  const run = () => {
    cancelAnimationFrame(raf);
    if (!ready || reducedMotion || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  // Without motion: jump to the end state and draw once.
  function requestRender() {
    if (!ready || !reducedMotion) return;
    update(0, true);
    render();
  }

  new ResizeObserver(() => { fit(); requestRender(); }).observe(host);
  document.addEventListener('visibilitychange', run);
  fit();
  // If a picture fails, the fallback <img> stays as it is.
  Promise.all(AREAS.map((a) => {
    const img = new Image();
    img.src = `/assets/login/agentic/${dark ? 'dark' : 'light'}/${a.id}.webp`;
    return img.decode().then(() => trim(img));
  })).then(build, () => {});

  return { select, setBusy(b) { busy = !!b; } };
}

/* Slanted light streaks behind the card, red and white. */
export function startStreaks(canvas, isBusy, reducedMotion, dark = false) {
  const cx = canvas.getContext('2d');
  if (!cx) return;
  const ANG = 0.56, c = Math.cos(ANG), s = Math.sin(ANG);
  const spawn = (any) => ({
    t: any ? Math.random() : -Math.random() * 0.3, o: Math.random(), l: 0.12 + Math.random() * 0.3,
    v: 0.03 + Math.random() * 0.07, w: 1 + Math.random() ** 2 * 3, a: 0.15 + Math.random() * 0.4, red: Math.random() < 0.45,
  });
  const lines = Array.from({ length: 28 }, () => spawn(true));
  let width = 0, height = 0, speed = 1, raf = 0, last = 0;

  function draw(dt) {
    cx.clearRect(0, 0, width, height);
    const D = Math.hypot(width, height) * 1.15;
    lines.forEach((p, i) => {
      p.t += p.v * speed * dt;
      if (p.t - p.l > 1) p = lines[i] = spawn(false);
      const off = (p.o - 0.42) * height * 1.5;
      const x0 = -s * off - 60, y0 = c * off;
      const b = p.t * D, a = b - p.l * D * (1 + (speed - 1) * 0.12);
      const g = cx.createLinearGradient(x0 + c * a, y0 + s * a, x0 + c * b, y0 + s * b);
      const col = p.red ? '237,38,38' : dark ? '255,255,255' : '140,120,118';
      g.addColorStop(0, `rgba(${col},0)`);
      g.addColorStop(0.8, `rgba(${col},${p.a})`);
      g.addColorStop(1, `rgba(${col},0)`);
      cx.strokeStyle = g;
      cx.lineWidth = p.w;
      cx.beginPath();
      cx.moveTo(x0 + c * a, y0 + s * a);
      cx.lineTo(x0 + c * b, y0 + s * b);
      cx.stroke();
    });
  }
  function size() {
    const r = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 1.5);
    width = r.width; height = r.height;
    canvas.width = width * d; canvas.height = height * d;
    cx.setTransform(d, 0, 0, d, 0, 0);
    draw(0);
  }
  function tick(now) {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    speed += ((isBusy() ? 6 : 1) - speed) * Math.min(1, dt * 4);
    draw(dt);
    raf = requestAnimationFrame(tick);
  }
  function run() {
    cancelAnimationFrame(raf);
    if (reducedMotion || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', run);
  size();
  run();
}
