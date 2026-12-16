/* Login page scene: the Agentic AI board built in three.js, after the Reddie
   picture. A low-poly isometric board: the hub chip with the red robot in the
   middle and seven areas around it. On load the slabs drop in one by one and
   their parts build; a hovered area lifts, a clicked one lifts, the camera moves
   to it and its parts build again. Packets run from the chip to every area.
   Slanted light streaks run behind it on a 2D canvas, and both speed up while a
   login is checked. Same layout and behaviour as the RedERP login scene. */

import * as THREE from '/vendor/three/three.module.min.js';

// The areas and what each one does in the console.
export const AREAS = [
  { id: 'hub', name: 'Agentic AI', desc: 'Agent kamu menerima tugas lewat chat, WhatsApp, dan Telegram, lalu membagi pekerjaannya.' },
  { id: 'plan', name: 'Rencana & SOP', desc: 'Agent bekerja mengikuti SOP dan target yang kamu tulis.' },
  { id: 'apps', name: 'Integrasi', desc: 'Tersambung ke Google, Notion, Reddie ERP, dan aplikasi lain.' },
  { id: 'data', name: 'Data Room', desc: 'File dan dokumen yang boleh dibaca agent, tersusun per folder.' },
  { id: 'auto', name: 'Otomasi', desc: 'Tugas rutin berjalan sendiri sesuai jadwal.' },
  { id: 'approval', name: 'Approval', desc: 'Langkah penting menunggu persetujuanmu sebelum dijalankan.' },
  { id: 'multi', name: 'Multi Agent', desc: 'Beberapa agent berbagi tugas dan saling mendelegasikan.' },
  { id: 'flow', name: 'Alur kerja', desc: 'Dari permintaan ke jadwal, eksekusi, lalu selesai.' },
];

const CELL = 4.4;
// Grid cell of each area. The camera looks from +x +z, so -x is up-left on screen and -z up-right.
const GRID = { hub: [0, 0], plan: [-1, 0], apps: [0, -1], data: [-1, 1], auto: [1, -1], approval: [0, 1], multi: [1, 0], flow: [1, 1] };
const C = { slab: 0x232327, dark: 0x141418, steel: 0x8b8e95, light: 0xd3d5da, white: 0xf1f1f3, red: 0xe11d25, suit: 0x1c1d22, leaf: 0x3f7a3a };
const TOP = 0.3; // height of a slab's top
const DIR = new THREE.Vector3(1, 0.85, 1).normalize();

const easeOutBack = (x) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2;
const easeOutBounce = (x) => {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));

function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// White line icons on red glass: the hologram panels, screens and cube faces.
function drawIcon(c, kind, w, h, glass = true) {
  c.clearRect(0, 0, w, h);
  if (glass) {
    c.fillStyle = 'rgba(255,60,60,0.26)';
    c.strokeStyle = 'rgba(255,140,140,0.95)';
    c.lineWidth = 4;
    c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 18); c.fill(); c.stroke();
  }
  c.strokeStyle = c.fillStyle = '#fff';
  c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round';
  const cx = w / 2, cy = h / 2;
  c.beginPath();
  switch (kind) {
    case 'checks':
      for (let i = 0; i < 4; i++) {
        const y = cy - 36 + i * 24;
        c.moveTo(cx - 34, y); c.lineTo(cx - 28, y + 6); c.lineTo(cx - 18, y - 6);
        c.moveTo(cx - 6, y); c.lineTo(cx + 34, y);
      }
      break;
    case 'org':
      c.rect(cx - 16, cy - 40, 32, 18);
      c.moveTo(cx, cy - 22); c.lineTo(cx, cy - 8); c.moveTo(cx - 30, cy - 8); c.lineTo(cx + 30, cy - 8);
      c.moveTo(cx - 30, cy - 8); c.lineTo(cx - 30, cy + 6); c.moveTo(cx + 30, cy - 8); c.lineTo(cx + 30, cy + 6);
      c.rect(cx - 46, cy + 6, 32, 18); c.rect(cx + 14, cy + 6, 32, 18);
      break;
    case 'bars':
      [[-30, 20], [-12, 36], [6, 52], [24, 70]].forEach(([x, hh]) => c.rect(cx + x, cy + 36 - hh, 12, hh));
      break;
    case 'code':
      c.moveTo(cx - 14, cy - 20); c.lineTo(cx - 34, cy); c.lineTo(cx - 14, cy + 20);
      c.moveTo(cx + 14, cy - 20); c.lineTo(cx + 34, cy); c.lineTo(cx + 14, cy + 20);
      c.moveTo(cx + 6, cy - 26); c.lineTo(cx - 6, cy + 26);
      break;
    case 'db':
      for (let i = 0; i < 3; i++) c.ellipse(cx, cy - 24 + i * 22, 28, 9, 0, 0, Math.PI * 2);
      c.moveTo(cx - 28, cy - 24); c.lineTo(cx - 28, cy + 20); c.moveTo(cx + 28, cy - 24); c.lineTo(cx + 28, cy + 20);
      break;
    case 'cloud':
      c.moveTo(cx - 30, cy + 18); c.arc(cx - 22, cy + 4, 14, Math.PI * 0.5, Math.PI * 1.5);
      c.arc(cx, cy - 8, 20, Math.PI, Math.PI * 2); c.arc(cx + 24, cy + 4, 14, Math.PI * 1.5, Math.PI * 0.5); c.closePath();
      break;
    case 'nodes':
      [[-22, -20], [22, -6], [-10, 24]].forEach(([x, y]) => { c.moveTo(cx + x + 8, cy + y); c.arc(cx + x, cy + y, 8, 0, Math.PI * 2); });
      c.moveTo(cx - 14, cy - 17); c.lineTo(cx + 14, cy - 8); c.moveTo(cx + 17, cy); c.lineTo(cx - 4, cy + 19);
      break;
    case 'profile':
      c.moveTo(cx + 14, cy - 14); c.arc(cx, cy - 14, 14, 0, Math.PI * 2);
      c.moveTo(cx - 28, cy + 30); c.quadraticCurveTo(cx, cy - 6, cx + 28, cy + 30);
      break;
    case 'check':
      c.lineWidth = 9; c.moveTo(cx - 26, cy); c.lineTo(cx - 6, cy + 20); c.lineTo(cx + 28, cy - 22);
      break;
    case 'doc':
      c.rect(cx - 30, cy - 40, 60, 80);
      for (let i = 0; i < 4; i++) { c.moveTo(cx - 18, cy - 22 + i * 16); c.lineTo(cx + (i === 3 ? 4 : 18), cy - 22 + i * 16); }
      break;
    case 'dots':
      [-18, 0, 18].forEach((x) => { c.moveTo(cx + x + 6, cy); c.arc(cx + x, cy, 6, 0, Math.PI * 2); });
      c.fill();
      break;
    case 'target':
      c.fillStyle = '#e11d25'; c.arc(cx, cy, 44, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.fillStyle = '#fff'; c.arc(cx, cy, 32, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.fillStyle = '#e11d25'; c.arc(cx, cy, 20, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.fillStyle = '#fff'; c.arc(cx, cy, 8, 0, Math.PI * 2); c.fill();
      return;
  }
  c.stroke();
}

// The flowchart on the planning board.
function drawFlowchart(c, w, h) {
  c.fillStyle = '#1b1c21'; c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(255,120,120,.8)'; c.lineWidth = 3;
  const nodes = [[30, 40], [100, 40], [170, 70], [60, 110], [140, 120], [200, 130]];
  c.beginPath();
  [[0, 1], [1, 2], [0, 3], [3, 4], [2, 5], [4, 5]].forEach(([a, b]) => { c.moveTo(nodes[a][0] + 18, nodes[a][1] + 9); c.lineTo(nodes[b][0] + 18, nodes[b][1] + 9); });
  c.stroke();
  nodes.forEach(([x, y], i) => { c.fillStyle = i % 2 ? '#ff6b6b' : '#e11d25'; c.beginPath(); c.roundRect(x, y, 36, 18, 4); c.fill(); });
}

// The glass bar: request, schedule, run, done.
function drawFlowBar(c, w, h) {
  c.clearRect(0, 0, w, h);
  c.fillStyle = 'rgba(255,60,60,0.22)'; c.strokeStyle = 'rgba(255,150,150,.95)'; c.lineWidth = 4;
  c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 26); c.fill(); c.stroke();
  c.strokeStyle = c.fillStyle = '#fff'; c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round';
  const y = h / 2, xs = [70, 190, 310, 430];
  c.beginPath();
  // sparkle
  c.moveTo(xs[0], y - 26); c.quadraticCurveTo(xs[0] + 4, y - 4, xs[0] + 24, y); c.quadraticCurveTo(xs[0] + 4, y + 4, xs[0], y + 26);
  c.quadraticCurveTo(xs[0] - 4, y + 4, xs[0] - 24, y); c.quadraticCurveTo(xs[0] - 4, y - 4, xs[0], y - 26);
  // calendar
  c.rect(xs[1] - 22, y - 18, 44, 40); c.moveTo(xs[1] - 22, y - 6); c.lineTo(xs[1] + 22, y - 6);
  c.moveTo(xs[1] - 10, y - 26); c.lineTo(xs[1] - 10, y - 14); c.moveTo(xs[1] + 10, y - 26); c.lineTo(xs[1] + 10, y - 14);
  // gear
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; c.moveTo(xs[2] + Math.cos(a) * 14, y + Math.sin(a) * 14); c.lineTo(xs[2] + Math.cos(a) * 24, y + Math.sin(a) * 24); }
  c.moveTo(xs[2] + 16, y); c.arc(xs[2], y, 16, 0, Math.PI * 2);
  // done
  c.moveTo(xs[3] + 24, y); c.arc(xs[3], y, 24, 0, Math.PI * 2); c.moveTo(xs[3] - 11, y); c.lineTo(xs[3] - 3, y + 9); c.lineTo(xs[3] + 12, y - 8);
  // arrows
  [130, 250, 370].forEach((x) => { c.moveTo(x - 14, y); c.lineTo(x + 12, y); c.moveTo(x + 4, y - 8); c.lineTo(x + 12, y); c.lineTo(x + 4, y + 8); });
  c.stroke();
}

export function createAgenticScene(host, { reducedMotion = false, onSelect = () => {}, onHover = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a0505, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(6, 14, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  const hubLight = new THREE.PointLight(0xff2a2a, 30, 10, 1.6);
  hubLight.position.set(0, 2.2, 0);
  scene.add(hubLight);

  const mats = new Map();
  const mat = (color, emissive = 0, intensity = 0) => {
    const key = `${color}-${emissive}-${intensity}`;
    if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, emissive, emissiveIntensity: intensity }));
    return mats.get(key);
  };
  // Unlit and outside tone mapping, so the edges stay Reddie red instead of turning orange.
  const glow = new THREE.MeshBasicMaterial({ color: 0xe0141c, toneMapped: false });
  const glowTex = canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,120,120,0.6)');
    g.addColorStop(1, 'rgba(255,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });

  const box = (w, h, d, m) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  const cyl = (rt, rb, h, m, seg = 16) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
    mesh.castShadow = true;
    return mesh;
  };
  const panel = (w, h, kind, glass = true) => new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: canvasTexture(128, 148, (c) => drawIcon(c, kind, 128, 148, glass)), transparent: true, depthWrite: false, side: THREE.DoubleSide }));

  // The board under everything, with a red line around its side.
  const platform = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRect(13.8, 13.8, 2.6), { depth: 0.8, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }),
    mat(0x1a1a1e));
  platform.rotation.x = -Math.PI / 2;
  platform.position.y = -0.88;
  platform.receiveShadow = true;
  scene.add(platform);
  const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(roundedRect(13.95, 13.95, 2.65), { depth: 0.05, bevelEnabled: false }), glow);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = -0.55;
  scene.add(rim);

  const animators = [];
  const sections = [];
  const billboards = [];

  // A small robot: white helpers, red agents. `tablet` puts a glowing tablet in its hands.
  const robot = (color, tablet = false) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.25, 4, 12), mat(color));
    body.position.y = 0.325;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 20, 16), mat(color));
    head.position.y = 0.86;
    head.castShadow = true;
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.21, 20, 16), mat(0x0a0a0c));
    visor.scale.set(1, 0.75, 0.55);
    visor.position.set(0, 0.86, 0.15);
    const eyeM = mat(0xffffff, 0xffffff, 2);
    const eyes = [-0.07, 0.07].map((x) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), eyeM);
      e.position.set(x, 0.88, 0.27);
      return e;
    });
    const ears = [-0.27, 0.27].map((x) => { const e = cyl(0.08, 0.08, 0.06, mat(color === C.red ? 0x8a0f14 : C.light), 14); e.rotation.z = Math.PI / 2; e.position.set(x, 0.86, 0); return e; });
    g.add(body, head, visor, ...eyes, ...ears);
    if (tablet) {
      const t = box(0.34, 0.24, 0.03, mat(0xffd2d2, 0xff4040, 0.8));
      t.position.set(0, 0.42, 0.26);
      t.rotation.x = -0.6;
      g.add(t);
    }
    g.rotation.y = Math.PI / 4;
    const phase = Math.random() * 6;
    animators.push((t) => {
      g.position.y = TOP + Math.abs(Math.sin(t * 2.2 + phase)) * 0.06;
      head.rotation.y = Math.sin(t * 0.9 + phase) * 0.35;
      const blink = (t + phase) % 4.2 < 0.12 ? 0.15 : 1;
      eyes.forEach((e) => e.scale.set(1, blink, 1));
    });
    return g;
  };
  const plant = () => {
    const g = new THREE.Group();
    const pot = cyl(0.14, 0.11, 0.24, mat(C.white));
    pot.position.y = 0.12;
    const leaves = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 7), mat(C.leaf));
    leaves.position.y = 0.45;
    leaves.castShadow = true;
    g.add(pot, leaves);
    return g;
  };
  // A glass board facing the camera, on a post.
  const board = (w, h, tex) => {
    const g = new THREE.Group();
    g.add(box(w + 0.08, h + 0.08, 0.06, mat(C.light)));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    face.position.z = 0.035;
    g.add(face);
    g.rotation.y = Math.PI / 4;
    return g;
  };

  /** One area on its slab; `build` adds its parts through `put`. */
  const addSection = (id, build, { size = 3.5, slab = true } = {}) => {
    const [gx, gz] = GRID[id];
    const group = new THREE.Group();
    const home = new THREE.Vector3(gx * CELL, 0, gz * CELL);
    group.position.copy(home);
    group.userData.sectionId = id;
    if (slab) {
      const s = box(size, 0.3, size, mat(id === 'hub' ? 0x101013 : C.slab));
      s.position.y = 0.15;
      const edge = box(size + 0.1, 0.05, size + 0.1, glow);
      edge.position.y = 0.04;
      edge.castShadow = false;
      group.add(s, edge);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.62, 48),
      new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = TOP + 0.02;
    group.add(ring);
    const parts = [];
    build((o, x, y, z) => {
      o.position.set(x, y, z);
      group.add(o);
      parts.push({ obj: o, scale: o.scale.clone() });
      return o;
    });
    scene.add(group);
    sections.push({ id, group, home, parts, ring, lift: 0, drop: 0, dropStart: 0, genStart: -10 });
  };

  // Hub: the chip with its pins, the glowing "Agentic AI" block, the red robot, three hologram panels and its halo.
  addSection('hub', (put) => {
    const pins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 0.1, 0.32), mat(C.light), 4 * 13);
    const m = new THREE.Matrix4();
    let n = 0;
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i < 13; i++) {
        const o = -1.38 + i * 0.23;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), side % 2 ? Math.PI / 2 : 0);
        const p = [new THREE.Vector3(o, 0, 1.78), new THREE.Vector3(1.78, 0, o), new THREE.Vector3(o, 0, -1.78), new THREE.Vector3(-1.78, 0, o)][side];
        m.compose(p, q, new THREE.Vector3(1, 1, 1));
        pins.setMatrixAt(n++, m);
      }
    }
    put(pins, 0, 0.12, 0);
    put(box(2.5, 0.1, 2.5, glow), 0, TOP + 0.03, 0);
    const blockMat = new THREE.MeshPhysicalMaterial({ color: 0x2a0c0e, roughness: 0.25, metalness: 0.1, emissive: 0x8a0a0e, emissiveIntensity: 0.5 });
    put(box(2, 0.9, 2, blockMat), 0, TOP + 0.53, 0);
    const text = canvasTexture(512, 160, (c) => {
      c.fillStyle = '#fff';
      c.font = '800 70px "Plus Jakarta Sans", system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('Agentic AI', 290, 84);
      c.lineWidth = 6; c.strokeStyle = '#fff'; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(70, 50); c.quadraticCurveTo(74, 80, 100, 84); c.quadraticCurveTo(74, 88, 70, 118); c.quadraticCurveTo(66, 88, 40, 84); c.quadraticCurveTo(66, 80, 70, 50); c.fill();
    });
    [[Math.PI / 2, 1.01, 0], [0, 0, 1.01]].forEach(([ry, x, z]) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.56), new THREE.MeshBasicMaterial({ map: text, transparent: true, depthWrite: false }));
      p.rotation.y = ry;
      put(p, x, TOP + 0.55, z);
    });
    const agent = robot(C.red, true);
    agent.scale.setScalar(1.55);
    const stand = put(new THREE.Group(), 0, TOP + 0.98, 0);
    stand.add(agent);
    // The halo: two rings around the robot's waist, turning.
    const halo = put(new THREE.Group(), 0, TOP + 1.65, 0);
    [1.15, 1.45].forEach((r, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 8, 80), mat(0xff4040, 0xff2020, 2.2 - i * 0.8));
      ring.rotation.x = Math.PI / 2;
      halo.add(ring);
    });
    // Hologram panels behind the robot: checklist, org chart, chart.
    // Screen right is (+x, -z), away from the camera is (-x, -z).
    [['checks', -1.25], ['org', 0], ['bars', 1.25]].forEach(([kind, side]) => {
      const p = panel(1.05, 1.2, kind);
      p.rotation.y = Math.PI / 4;
      const back = side ? 0.75 : 1.05;
      put(p, -back + side * 0.71, TOP + 2.85 - Math.abs(side) * 0.12, -back - side * 0.71);
    });
    animators.push((t, _dt, speed) => {
      const k = 0.5 + 0.5 * Math.sin(t * 2.4 * Math.min(speed, 3));
      blockMat.emissiveIntensity = 0.35 + k * 0.5;
      hubLight.intensity = 20 + k * 25;
      halo.rotation.y = t * 0.6 * Math.min(speed, 4);
      halo.position.y = TOP + 1.65 + Math.sin(t * 1.4) * 0.05;
    });
  }, { size: 3.4 });

  // Plan: the flowchart board, the target, a white robot with a tablet, a plant.
  addSection('plan', (put) => {
    put(board(1.9, 1.15, canvasTexture(256, 160, (c) => drawFlowchart(c, 256, 160))), -0.25, TOP + 1.05, -0.45);
    put(box(0.06, 0.5, 0.06, mat(C.steel)), -0.25, TOP + 0.25, -0.45);
    const target = panel(0.6, 0.6, 'target', false);
    target.rotation.y = Math.PI / 4;
    const t = put(target, 0.95, TOP + 1.55, -0.9);
    put(box(0.04, 1.2, 0.04, mat(C.steel)), 0.95, TOP + 0.6, -0.9);
    put(robot(C.white, true), 0.75, TOP, 0.55);
    put(plant(), -1.15, TOP, 0.95);
    animators.push((time) => { t.rotation.z = Math.sin(time * 1.3) * 0.12; });
  });

  // Integrations: dark cubes with app icons, small red nodes on posts.
  addSection('apps', (put) => {
    const cube = (kind, x, y, z, s = 0.9) => {
      const g = new THREE.Group();
      g.add(box(s, s, s, mat(0x3a3b41)));
      const fs = s * 0.8;
      [[0, s / 2 + 0.006, 0], [Math.PI / 2, 0, 0]].forEach(([ry]) => {
        const f = panel(fs, fs * 1.16, kind, false);
        f.rotation.y = ry;
        f.position.set(ry ? s / 2 + 0.006 : 0, 0, ry ? 0 : s / 2 + 0.006);
        g.add(f);
      });
      return put(g, x, y, z);
    };
    cube('cloud', -0.15, TOP + 0.45, 0.55);
    cube('nodes', 0.6, TOP + 0.45, -0.2);
    cube('code', -0.6, TOP + 0.45, -0.6);
    const db = cube('db', -0.6, TOP + 1.4, -0.6, 0.8);
    [[-1.2, 0.6], [1.2, -0.9]].forEach(([x, z]) => {
      put(box(0.03, 0.8, 0.03, mat(C.steel)), x, TOP + 0.4, z);
      put(box(0.22, 0.22, 0.22, glow), x, TOP + 0.9, z);
    });
    animators.push((t) => { db.position.y = TOP + 1.4 + Math.sin(t * 1.8) * 0.05; });
  });

  // Data Room: server racks with red lights, a document, a database.
  addSection('data', (put) => {
    const ledM = mat(0xff3030, 0xff2020, 2.5);
    const leds = [];
    [[-0.9, -0.3, 3], [-0.25, -0.95, 2]].forEach(([x, z, n]) => {
      for (let i = 0; i < n; i++) {
        put(box(0.75, 0.32, 0.75, mat(0x4a4b52)), x, TOP + 0.16 + i * 0.34, z);
        const led = box(0.2, 0.05, 0.02, ledM);
        leds.push(put(led, x + 0.2, TOP + 0.18 + i * 0.34, z + 0.38));
      }
    });
    const doc = panel(0.75, 0.95, 'doc', false);
    doc.rotation.y = Math.PI / 4;
    put(box(0.82, 1.02, 0.05, mat(0x2a2b30)), 0.45, TOP + 0.6, 0.15).rotation.y = Math.PI / 4;
    put(doc, 0.47, TOP + 0.6, 0.17);
    const dbm = put(new THREE.Group(), 0.95, TOP, 0.95);
    [0, 0.2, 0.4].forEach((y, i) => {
      const d = cyl(0.32, 0.32, 0.16, mat(i === 1 ? 0xb3141a : C.light, i === 1 ? 0xff2020 : 0, i === 1 ? 1 : 0), 24);
      d.position.y = 0.1 + y;
      dbm.add(d);
    });
    animators.push((t) => leds.forEach((l, i) => { l.visible = Math.sin(t * 5 + i * 1.7) > -0.3; }));
  });

  // Automation: a conveyor with boxes, a red robot arm, a red agent, a check panel.
  addSection('auto', (put) => {
    put(box(2.2, 0.3, 0.75, mat(0x2b2c31)), -0.1, TOP + 0.15, 0.25);
    const belt = box(2.2, 0.03, 0.62, mat(0x55565c));
    put(belt, -0.1, TOP + 0.31, 0.25);
    const crates = [0, 1, 2].map((i) => put(box(0.32, 0.3, 0.32, mat(C.white)), -0.8 + i * 0.7, TOP + 0.48, 0.25));
    const arm = put(new THREE.Group(), 0.85, TOP, -0.75);
    arm.add(cyl(0.3, 0.36, 0.25, mat(0x2b2c31), 20));
    const upper = new THREE.Group();
    upper.position.y = 0.2;
    arm.add(upper);
    const seg1 = box(0.16, 1.1, 0.16, mat(C.red)); seg1.position.y = 0.55; upper.add(seg1);
    const elbow = new THREE.Group(); elbow.position.y = 1.1; upper.add(elbow);
    const seg2 = box(0.14, 0.85, 0.14, mat(C.red)); seg2.position.y = 0.42; elbow.add(seg2);
    const claw = box(0.26, 0.12, 0.12, mat(C.dark)); claw.position.y = 0.85; elbow.add(claw);
    put(robot(C.red, true), -1.05, TOP, -0.65);
    const check = panel(0.6, 0.65, 'check');
    check.rotation.y = Math.PI / 4;
    put(check, 1.25, TOP + 0.55, 0.95);
    animators.push((t, dt, speed) => {
      const s = Math.min(speed, 4);
      upper.rotation.z = -0.35 + Math.sin(t * 1.2 * s) * 0.25;
      elbow.rotation.z = 1.2 + Math.sin(t * 1.2 * s + 1) * 0.35;
      arm.rotation.y = Math.sin(t * 0.6 * s) * 0.6;
      crates.forEach((c) => { c.position.x += dt * 0.35 * s; if (c.position.x > 0.95) c.position.x -= 2.1; });
    });
  });

  // Approval: a person at a desk with two screens (profile and a check), on a red chair, a plant.
  addSection('approval', (put) => {
    put(box(1.7, 0.08, 0.8, mat(C.white)), 0.1, TOP + 0.72, -0.35);
    [-0.65, 0.85].forEach((x) => put(box(0.06, 0.7, 0.75, mat(C.light)), x, TOP + 0.36, -0.35));
    [['profile', -0.25], ['check', 0.45]].forEach(([kind, x]) => {
      put(box(0.66, 0.5, 0.04, mat(C.dark)), x, TOP + 1.12, -0.62);
      const face = panel(0.58, 0.44, kind);
      put(face, x, TOP + 1.12, -0.595);
    });
    put(box(0.55, 0.08, 0.55, mat(C.red)), 0.1, TOP + 0.42, 0.45);
    put(box(0.55, 0.6, 0.08, mat(C.red)), 0.1, TOP + 0.72, 0.72);
    const person = put(new THREE.Group(), 0.1, TOP + 0.46, 0.4);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.32, 4, 12), mat(C.suit));
    torso.position.y = 0.36;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), mat(0xe8c4a8));
    head.position.y = 0.86;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x16161a));
    hair.position.y = 0.88;
    person.add(torso, head, hair);
    put(plant(), -1.2, TOP, -0.95);
    animators.push((t) => { person.rotation.x = -0.12 + Math.sin(t * 6) * 0.02; head.rotation.y = Math.sin(t * 0.7) * 0.3; });
  });

  // Multi agent: two white robots and a red one in a glowing circle, a chat bubble above.
  addSection('multi', (put) => {
    const circle = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.03, 8, 80), mat(0xff4040, 0xff2020, 2));
    circle.rotation.x = Math.PI / 2;
    put(circle, 0, TOP + 0.03, 0);
    const team = put(new THREE.Group(), 0, 0, 0);
    [[C.red, 0, 0.35], [C.white, -0.75, -0.3], [C.white, 0.55, -0.6]].forEach(([c, x, z], i) => {
      const r = robot(c, i > 0);
      r.position.set(x, TOP, z);
      r.lookAt(0, TOP, 0);
      team.add(r);
    });
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(128, 148, (c) => drawIcon(c, 'dots', 128, 148)), transparent: true, depthWrite: false }));
    bubble.scale.set(0.6, 0.7, 1);
    billboards.push(bubble);
    put(bubble, -0.1, TOP + 2, -0.1);
    animators.push((t) => { bubble.position.y = TOP + 2 + Math.sin(t * 2) * 0.08; circle.material.emissiveIntensity = 1.4 + Math.sin(t * 3) * 0.8; });
  });

  // Flow: a glass bar floating above a low glow, request → schedule → run → done.
  addSection('flow', (put) => {
    put(box(2.8, 0.06, 0.9, mat(0x3a0f12, 0xff1010, 0.5)), 0, 0.04, 0);
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.78),
      new THREE.MeshBasicMaterial({ map: canvasTexture(512, 136, (c) => drawFlowBar(c, 512, 136)), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    billboards.push(bar);
    const b = put(bar, 0, 0.85, 0);
    animators.push((t) => { b.position.y = 0.85 + Math.sin(t * 1.5) * 0.06; });
  }, { slab: false });

  // Data lines from the chip to every area, with glowing packets, red and white.
  const links = [];
  for (const s of sections) {
    if (s.id === 'hub') continue;
    const dir = s.home.clone().normalize();
    const from = dir.clone().multiplyScalar(1.9);
    const to = s.home.clone().sub(dir.clone().multiplyScalar(s.home.length() > CELL + 0.1 ? 2.4 : 1.85));
    from.y = to.y = 0.04;
    const strip = box(from.distanceTo(to), 0.04, 0.12, mat(0x3a3a40));
    strip.castShadow = false;
    strip.position.copy(from).lerp(to, 0.5);
    strip.lookAt(to.x, strip.position.y, to.z);
    strip.rotateY(Math.PI / 2);
    scene.add(strip);
    const node = box(0.22, 0.08, 0.22, glow);
    node.position.copy(from).lerp(to, 0.5);
    scene.add(node);
    const packets = [0, 0.5].map((t, k) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: k ? 0xffffff : 0xff4040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      sp.scale.setScalar(0.55);
      scene.add(sp);
      return { sprite: sp, t };
    });
    links.push({ id: s.id, from: from.add(new THREE.Vector3(0, 0.12, 0)), to: to.add(new THREE.Vector3(0, 0.12, 0)), packets });
  }

  // Camera, size and interaction.
  let halfH = 8, aspect = 1, zoom = 1, busy = false, speed = 1, selected = null, hovered = null, burstId = null, burstUntil = 0, clock = 0;
  const focus = new THREE.Vector3(), focusTarget = new THREE.Vector3();

  const fit = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    aspect = w / h;
    halfH = Math.max(7, 9.5 / aspect);
    renderer.setSize(w, h, false);
    Object.assign(camera, { left: -halfH * aspect, right: halfH * aspect, top: halfH, bottom: -halfH });
    camera.updateProjectionMatrix();
  };
  const placeCamera = () => {
    camera.position.copy(focus).addScaledVector(DIR, 30);
    camera.lookAt(focus.x, focus.y + 1.1, focus.z);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
  };
  const byId = (id) => sections.find((s) => s.id === id);
  const generate = (s, at) => { s.genStart = at; for (const p of s.parts) p.obj.scale.setScalar(0.0001); };

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pick = (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    placeCamera();
    raycaster.setFromCamera(pointer, camera);
    let o = (raycaster.intersectObjects(sections.map((s) => s.group), true)[0] || {}).object || null;
    while (o && !o.userData.sectionId) o = o.parent;
    return o ? o.userData.sectionId : null;
  };

  function select(id) {
    selected = id === selected ? null : id;
    if (selected) {
      const s = byId(selected);
      generate(s, clock);
      burstId = selected;
      burstUntil = clock + 1.8;
      focusTarget.copy(s.home).multiplyScalar(0.45);
    } else focusTarget.set(0, 0, 0);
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

  // On load the slabs drop one by one, then their parts build.
  sections.forEach((s, i) => {
    if (reducedMotion) return;
    s.drop = 9;
    s.dropStart = 0.15 + i * 0.16;
    generate(s, s.dropStart + 0.5);
  });

  const update = (dt) => {
    clock += dt;
    const t = clock;
    speed += ((busy ? 5 : 1) - speed) * Math.min(1, dt * 3);
    for (const s of sections) {
      if (s.drop > 0 || t < s.dropStart + 0.8) s.drop = 9 * (1 - easeOutBounce(clamp01((t - s.dropStart) / 0.75)));
      const target = s.id === selected ? 0.6 : s.id === hovered ? 0.2 : 0;
      s.lift += (target - s.lift) * Math.min(1, dt * 8);
      s.group.position.y = s.lift + s.drop;
      const g = t - s.genStart;
      if (g >= 0 && g < 0.55 + s.parts.length * 0.05) {
        s.parts.forEach((p, i) => p.obj.scale.copy(p.scale).multiplyScalar(Math.max(0.0001, easeOutBack(clamp01((g - i * 0.05) / 0.45)))));
      }
      const rg = clamp01(g / 0.9);
      s.ring.material.opacity = g >= 0 && rg < 1 ? 0.9 * (1 - rg) : 0;
      s.ring.scale.setScalar(0.3 + rg * 1.1);
    }
    for (const l of links) {
      const burst = l.id === burstId && t < burstUntil ? 3 : 1;
      for (const p of l.packets) {
        p.t = (p.t + dt * 0.4 * speed * burst) % 1;
        p.sprite.position.copy(l.from).lerp(l.to, p.t);
        p.sprite.material.opacity = Math.sin(p.t * Math.PI);
        p.sprite.scale.setScalar(burst > 1 ? 0.8 : 0.55);
      }
    }
    for (const a of animators) a(t, dt, speed);
    focus.lerp(focusTarget, Math.min(1, dt * 4));
    zoom += ((selected ? 1.35 : 1) - zoom) * Math.min(1, dt * 4);
  };

  const render = () => {
    placeCamera();
    for (const b of billboards) b.quaternion.copy(camera.quaternion);
    renderer.render(scene, camera);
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
    if (reducedMotion || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  // Without motion: jump to the end state and draw once.
  function requestRender() {
    if (!reducedMotion) return;
    focus.copy(focusTarget);
    zoom = selected ? 1.35 : 1;
    for (const s of sections) {
      s.lift = s.id === selected ? 0.6 : s.id === hovered ? 0.2 : 0;
      s.group.position.y = s.lift;
      s.parts.forEach((p) => p.obj.scale.copy(p.scale));
    }
    render();
  }

  new ResizeObserver(() => { fit(); if (reducedMotion) render(); }).observe(host);
  document.addEventListener('visibilitychange', run);
  fit();
  host.classList.add('ready');
  if (reducedMotion) requestRender(); else { render(); run(); }

  return { select, setBusy(b) { busy = !!b; } };
}

/* Slanted light streaks behind the card, red and white. */
export function startStreaks(canvas, isBusy, reducedMotion) {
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
      const col = p.red ? '237,38,38' : '255,255,255';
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
