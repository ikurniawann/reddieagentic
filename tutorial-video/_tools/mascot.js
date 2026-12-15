// Maskot Reddie digambar ulang sebagai SVG dari logo aplikasi, supaya tajam di ukuran besar dan wajahnya bisa bergerak.
//   const r = Reddie(container, sizePx); r.set({ look: [-1..1, -1..1], blink: 0..1, joy: 0..1, tilt: deg, thrust: 0..1, x, y, scale })
window.Reddie = (parent, size) => {
  const id = 'r' + Math.random().toString(36).slice(2, 8);
  const wrap = document.createElement('div');
  wrap.className = 'reddie';
  wrap.style.cssText = `position:absolute;left:0;top:0;width:${size}px;height:${size * 1.2}px;transform-origin:50% 42%;will-change:transform`;
  wrap.innerHTML = `<svg viewBox="0 0 240 288" width="${size}" height="${size * 1.2}" style="overflow:visible;display:block">
    <defs>
      <radialGradient id="${id}s" cx="38%" cy="26%" r="78%"><stop offset="0" stop-color="#FF6B5E"/><stop offset=".3" stop-color="#E5362D"/><stop offset=".68" stop-color="#B80D0E"/><stop offset="1" stop-color="#5E0506"/></radialGradient>
      <radialGradient id="${id}e" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#F0584E"/><stop offset=".6" stop-color="#A90B0C"/><stop offset="1" stop-color="#4F0405"/></radialGradient>
      <linearGradient id="${id}v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27272B"/><stop offset=".55" stop-color="#111114"/><stop offset="1" stop-color="#050506"/></linearGradient>
      <linearGradient id="${id}n" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1B1B1E"/><stop offset=".45" stop-color="#77777E"/><stop offset="1" stop-color="#1B1B1E"/></linearGradient>
      <radialGradient id="${id}f" cx="50%" cy="10%" r="90%"><stop offset="0" stop-color="#FFF4C2"/><stop offset=".4" stop-color="#FFB02E"/><stop offset="1" stop-color="#ED1C24" stop-opacity="0"/></radialGradient>
      <clipPath id="${id}c"><rect x="46" y="96" width="148" height="92" rx="44"/></clipPath>
    </defs>
    <ellipse class="flame" cx="120" cy="244" rx="20" ry="34" fill="url(#${id}f)" style="transform-origin:120px 226px"/>
    <rect x="102" y="212" width="36" height="24" rx="6" fill="url(#${id}n)"/>
    <rect x="96" y="208" width="48" height="10" rx="5" fill="#2A2A2E"/>
    <rect x="6" y="94" width="30" height="74" rx="14" fill="url(#${id}e)"/>
    <rect x="204" y="94" width="30" height="74" rx="14" fill="url(#${id}e)"/>
    <circle cx="120" cy="114" r="104" fill="url(#${id}s)"/>
    <g fill="none" stroke="#6E0708" stroke-width="2.2" opacity=".65">
      <path d="M78 18 C62 42 56 62 54 84"/><path d="M162 18 C178 42 184 62 186 84"/><path d="M120 10 V70"/>
    </g>
    <g fill="#7A0809" opacity=".8"><circle cx="72" cy="50" r="2.4"/><circle cx="168" cy="50" r="2.4"/><circle cx="36" cy="172" r="2.4"/><circle cx="204" cy="172" r="2.4"/></g>
    <path d="M62 34 C78 18 104 12 118 14 C96 22 74 36 60 58 C54 56 56 42 62 34Z" fill="#fff" opacity=".28"/>
    <path d="M30 88 C60 64 180 64 210 88 L204 106 C176 84 64 84 36 106Z" fill="#17171A"/>
    <rect x="34" y="84" width="172" height="116" rx="56" fill="#3D0304"/>
    <rect x="40" y="90" width="160" height="104" rx="50" fill="url(#${id}v)"/>
    <g clip-path="url(#${id}c)"><g class="face">
      <ellipse class="eye l" cx="88" cy="134" rx="13" ry="22" fill="#fff" style="transform-origin:88px 134px"/>
      <ellipse class="eye r" cx="152" cy="134" rx="13" ry="22" fill="#fff" style="transform-origin:152px 134px"/>
      <path class="arc l" d="M72 140 C78 122 98 122 104 140" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity="0"/>
      <path class="arc r" d="M136 140 C142 122 162 122 168 140" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity="0"/>
      <path class="mouth" d="M102 164 C110 172 130 172 138 164" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
    </g></g>
    <path d="M168 98 C182 104 190 116 190 132" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".16"/>
  </svg>`;
  parent.appendChild(wrap);
  const q = (s) => wrap.querySelector(s);
  const face = q('.face'), eyes = wrap.querySelectorAll('.eye'), arcs = wrap.querySelectorAll('.arc'), mouth = q('.mouth'), flame = q('.flame');
  return {
    el: wrap, size,
    set({ x = 0, y = 0, scale = 1, tilt = 0, look = [0, 0], blink = 0, joy = 0, thrust = 0, squash = 0, opacity = 1 } = {}) {
      wrap.style.transform = `translate(${x}px,${y}px) rotate(${tilt}deg) scale(${scale * (1 + squash * 0.12)},${scale * (1 - squash * 0.12)})`;
      wrap.style.opacity = opacity;
      face.setAttribute('transform', `translate(${look[0] * 14} ${look[1] * 8})`);
      const open = Math.max(0.08, 1 - blink) * (1 - joy);
      eyes.forEach((e) => { e.style.transform = `scaleY(${open})`; e.style.opacity = joy > 0.6 ? 0 : 1; });
      arcs.forEach((a) => { a.setAttribute('opacity', joy > 0.6 ? 1 : 0); });
      const w = 18 + joy * 10, d = 8 + joy * 14;
      mouth.setAttribute('d', `M${120 - w} 164 C${120 - w * 0.6} ${164 + d} ${120 + w * 0.6} ${164 + d} ${120 + w} 164`);
      flame.style.transform = `scale(${0.4 + thrust * 0.8},${thrust * (1 + Math.random() * 0)})`;
      flame.style.opacity = thrust > 0.02 ? 1 : 0;
    },
  };
};
