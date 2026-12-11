const KEY = 'noel', FLAKES = 140, CALM_FLAKES = 40, BANK_STEP = 6, BANK_MAX = 11, MELT = .04;
const SLEIGH_SPEED = 150, SLEIGH_K = 1.4, SLEIGH_FIRST = 6, SLEIGH_GAP = [40, 70];
const BULBS = ['#f87171', '#fbbf24', '#4ade80', '#60a5fa', '#f472b6'];

const inSeason = d => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
const forced = new URLSearchParams(location.search).get('noel');
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
let on = forced !== null ? forced !== '0' : saved() !== null ? saved() === '1' : inSeason(new Date());

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const site = document.getElementById('site'), btn = document.getElementById('noelBtn');
const cv = Object.assign(document.createElement('canvas'), { className: 'noel-snow' }), cx = cv.getContext('2d');
const lights = Object.assign(document.createElement('div'), { className: 'noel-lights' });
document.body.append(cv, lights);
document.querySelector('.logo')?.insertAdjacentHTML('beforeend', `<svg class="noel-hat" viewBox="0 0 30 26" aria-hidden="true">
  <path d="M4 20 C6 9 13 3 21 4 C25 5 27 9 26 13 C23 10 19 10 17 12 C15 15 16 19 16 20 Z" fill="#ef4444" stroke="#4a2c17" stroke-width="1.6" stroke-linejoin="round"/>
  <rect x="2" y="18" width="18" height="6" rx="3" fill="#fff" stroke="#4a2c17" stroke-width="1.4"/>
  <circle cx="26" cy="14" r="3.4" fill="#fff" stroke="#4a2c17" stroke-width="1.4"/></svg>`);

const svg = (w, h, body) => Object.assign(new Image(), { src: 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`) });
const INK = 'stroke="#4a2c17" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"';
const deer = nose => svg(70, 60, `
  <path d="M14 42 l-3 13 M24 44 l1 12 M42 44 l-1 12 M50 41 l4 13" ${INK} fill="none"/>
  <ellipse cx="32" cy="36" rx="22" ry="12" fill="#c08457" ${INK}/>
  <ellipse cx="31" cy="40" rx="11" ry="6" fill="#f5deb3"/>
  <path d="M50 18 l-4 -11 l-5 4 M50 18 l2 -12 l5 3 M57 16 l4 -10 l5 3" ${INK} fill="none"/>
  <circle cx="54" cy="24" r="10" fill="#c08457" ${INK}/>
  <circle cx="56" cy="22" r="1.8" fill="#1e293b"/><circle cx="56.6" cy="21.3" r=".6" fill="#fff"/>
  <ellipse cx="51" cy="27" rx="2.6" ry="1.6" fill="#ff8fa3" opacity=".8"/>
  <circle cx="64" cy="26" r="${nose ? 4.2 : 3}" fill="${nose ? '#ef4444' : '#4a2c17'}" ${nose ? INK : ''}/>
  <path d="M10 33 q-7 -3 -6 -9" ${INK} fill="none"/>`);
const SLEIGH = svg(96, 74, `
  <path d="M30 14 C30 5 44 2 48 10 L46 18 Z" fill="#ef4444" ${INK}/><circle cx="29" cy="14" r="4" fill="#fff" ${INK}/>
  <path d="M16 30 C14 18 30 12 40 18 L36 34 Z" fill="#a16207" ${INK}/>
  <circle cx="46" cy="26" r="13" fill="#ef4444" ${INK}/>
  <circle cx="50" cy="16" r="9" fill="#ffdbbe" ${INK}/>
  <path d="M41 19 C44 32 56 32 59 19 C55 23 45 23 41 19 Z" fill="#fff" ${INK}/>
  <circle cx="53" cy="14" r="1.6" fill="#1e293b"/><ellipse cx="56" cy="18" rx="2.2" ry="1.4" fill="#ff8fa3" opacity=".8"/>
  <path d="M40 10 C42 0 56 -1 60 9 Z" fill="#ef4444" ${INK}/><rect x="39" y="8" width="22" height="5" rx="2.5" fill="#fff" ${INK}/>
  <path d="M8 32 L80 32 C82 46 74 54 60 54 L22 54 C12 54 6 44 8 32 Z" fill="#ef4444" ${INK}/>
  <path d="M12 38 L78 38" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/>
  <path d="M10 64 L80 64 C88 64 92 58 90 52" stroke="#fbbf24" stroke-width="3.6" stroke-linecap="round" fill="none"/>
  <path d="M28 54 L26 64 M62 54 L64 64" ${INK} fill="none"/>`);
const DEER = [deer(false), deer(true)];

let W = 0, H = 0, dpr = 1, flakes = [], bank = new Float32Array(0), sparks = [], raf = 0, last = 0, wind = 0, mx = null;
let sleigh = null, sleighIn = SLEIGH_FIRST;
const rnd = (a, b) => a + Math.random() * (b - a);
const flake = top => ({ x: rnd(0, W), y: top ? rnd(-40, -6) : rnd(-H, H), r: 1 + Math.random() ** 2 * 3, vy: rnd(18, 46), ph: rnd(0, 7), sw: rnd(.5, 1.6), star: Math.random() < .14, rot: rnd(0, 7) });

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const old = bank; bank = new Float32Array(Math.ceil(W / BANK_STEP) + 2); bank.set(old.subarray(0, bank.length));
  const n = Math.max(6, Math.round(W / 44)), sag = 12;
  let wire = `M0 2`, dots = '';
  for (let i = 0; i < n; i++) {
    const a = i / n * W, b = (i + 1) / n * W, m = (a + b) / 2;
    wire += ` Q${m} ${2 + sag * 2} ${b} 2`;
    dots += `<g class="b" style="--c:${BULBS[i % BULBS.length]};--d:${(i * .37 % 1.6).toFixed(2)}s" transform="translate(${m} ${2 + sag})"><rect x="-2.5" y="-2" width="5" height="4" rx="1" fill="#4a2c17"/><ellipse cy="6" rx="4.2" ry="6"/></g>`;
  }
  lights.innerHTML = `<svg width="${W}" height="34" viewBox="0 0 ${W} 34"><path d="${wire}" fill="none" stroke="#4a2c17" stroke-width="2"/>${dots}</svg>`;
}

function snowflake(f) {
  cx.save(); cx.translate(f.x, f.y); cx.rotate(f.rot); cx.beginPath();
  const s = f.r * 2.2;
  for (let i = 0; i < 6; i++) {
    cx.rotate(Math.PI / 3); cx.moveTo(0, 0); cx.lineTo(0, -s);
    cx.moveTo(0, -s * .55); cx.lineTo(-s * .3, -s * .8); cx.moveTo(0, -s * .55); cx.lineTo(s * .3, -s * .8);
  }
  cx.stroke(); cx.restore();
}

function settle(x, r) {
  const i = Math.round(x / BANK_STEP);
  for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < bank.length) bank[j] = Math.min(BANK_MAX, bank[j] + r * .22 / (1 + Math.abs(k))); }
}

function launch() {
  const y = rnd(H * .12, H * .32);
  sleigh = { x: -260 * SLEIGH_K, y, t: 0 };
}

function drawSleigh(dt) {
  if (!sleigh) {
    if (calm.matches) return;
    if ((sleighIn -= dt) <= 0) { launch(); sleighIn = rnd(...SLEIGH_GAP); }
    return;
  }
  const s = sleigh; s.t += dt; s.x += SLEIGH_SPEED * dt;
  const y = s.y + Math.sin(s.t * 1.4) * 18;
  if (s.t % .05 < dt) sparks.push({ x: s.x + 10 * SLEIGH_K, y: y + 60 * SLEIGH_K, vx: rnd(-20, 10), vy: rnd(-10, 25), life: 1 });
  cx.save(); cx.globalAlpha = .9; cx.translate(s.x, y); cx.scale(SLEIGH_K, SLEIGH_K);
  cx.strokeStyle = '#4a2c17'; cx.lineWidth = 1.6; cx.beginPath();
  cx.moveTo(70, 40); cx.quadraticCurveTo(120, 52, 160, 42 + Math.sin(s.t * 8) * 3); cx.stroke();
  DEER.forEach((img, i) => {
    const hop = Math.abs(Math.sin(s.t * 6 + i * 1.3)) * 7;
    cx.save(); cx.translate(104 + i * 72, 18 - hop); cx.rotate(Math.sin(s.t * 6 + i) * .06);
    cx.drawImage(img, 0, 0); cx.restore();
  });
  cx.rotate(Math.sin(s.t * 1.4 + 1) * .05); cx.drawImage(SLEIGH, 0, 0);
  cx.restore();
  if (s.x > W + 40) sleigh = null;
}

function drawSparks(dt) {
  sparks = sparks.filter(p => (p.life -= dt * .8) > 0);
  for (const p of sparks) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    cx.globalAlpha = p.life; cx.fillStyle = p.life > .5 ? '#fde68a' : '#fff';
    const r = 1.4 + p.life * 2.2;
    cx.beginPath(); cx.moveTo(p.x, p.y - r * 2); cx.lineTo(p.x + r * .5, p.y - r * .5); cx.lineTo(p.x + r * 2, p.y); cx.lineTo(p.x + r * .5, p.y + r * .5);
    cx.lineTo(p.x, p.y + r * 2); cx.lineTo(p.x - r * .5, p.y + r * .5); cx.lineTo(p.x - r * 2, p.y); cx.lineTo(p.x - r * .5, p.y - r * .5); cx.fill();
  }
  cx.globalAlpha = 1;
}

function drawBank(dt) {
  cx.beginPath(); cx.moveTo(0, H);
  for (let i = 0; i < bank.length; i++) { bank[i] = Math.max(0, bank[i] - MELT * dt); cx.lineTo(i * BANK_STEP, H - bank[i]); }
  cx.lineTo(W, H); cx.closePath();
  cx.fillStyle = 'rgba(241,245,255,.82)'; cx.fill();
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min((now - (last || now)) / 1000, .1), t = now / 1000; last = now;
  wind += ((mx === null ? 0 : (mx / W - .5) * 40) - wind) * Math.min(1, dt * .8);
  cx.clearRect(0, 0, W, H);
  const n = calm.matches ? CALM_FLAKES : FLAKES, k = calm.matches ? .35 : 1;
  while (flakes.length < n) flakes.push(flake(false));
  flakes.length = n;
  drawSleigh(dt); drawSparks(dt); tickCaps(dt, now);
  cx.fillStyle = '#fff'; cx.strokeStyle = 'rgba(255,255,255,.9)'; cx.lineWidth = 1; cx.lineCap = 'round';
  for (const f of flakes) {
    const py = f.y;
    f.y += f.vy * (.6 + f.r / 3) * dt * k;
    f.x += (Math.sin(t * f.sw + f.ph) * 16 + wind) * dt * k;
    f.rot += dt * .6 * k;
    if (f.x < -10) f.x += W + 20; else if (f.x > W + 10) f.x -= W + 20;
    if (hitCap(f, py)) { Object.assign(f, flake(true)); continue; }
    if (f.y > H - (bank[Math.round(f.x / BANK_STEP)] || 0)) { settle(f.x, f.r); Object.assign(f, flake(true)); }
    cx.globalAlpha = .55 + f.r / 8;
    if (f.star) snowflake(f); else { cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 6.29); cx.fill(); }
  }
  cx.globalAlpha = 1;
  drawBank(dt);
}

const CAP_SEL = '.dock .composer, .tile', CAP_PAD = 6, CAP_LIFT = 12, CAP_HANG = 14;
const CAP_COLS = 96, CAP_START = .35, CAP_GROW = 240, CAP_HIT = .07, CAP_REDRAW = 1200, CAP_RECT = 300;
const caps = new Map(), piles = new Map();
let capQueued = false, capClock = 0;
const hashOf = str => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const mulberry = a => () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const n1 = v => +v.toFixed(1);
const ease = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const sumOf = list => list.reduce((s, v) => s + v, 0);
const curve = (pts, join) => pts.map((p, i) => {
  if (!i) return `${join ? 'L' : 'M'}${n1(p[0])} ${n1(p[1])}`;
  const a = pts[i - 2] || pts[i - 1], b = pts[i - 1], d = pts[i + 1] || p;
  return `C${n1(b[0] + (p[0] - a[0]) / 6)} ${n1(b[1] + (p[1] - a[1]) / 6)} ${n1(p[0] - (d[0] - b[0]) / 6)} ${n1(p[1] - (d[1] - b[1]) / 6)} ${n1(p[0])} ${n1(p[1])}`;
}).join('');

function capSvg(w, radius, seed, pile) {
  const rnd = mulberry(seed), P = CAP_PAD, L = CAP_LIFT, r = Math.min(radius, 28), W2 = w + 2 * P, H2 = L + CAP_HANG;
  const edge = x => x < r ? r - Math.sqrt(Math.max(0, r * r - (r - x) ** 2)) : x > w - r ? r - Math.sqrt(Math.max(0, r * r - (x - w + r) ** 2)) : 0;
  const a = r * .12, span = r * .8 + 6;
  const env = x => { const k = Math.min(1, (x - a) / span, (w - a - x) / span); return k <= 0 ? 0 : Math.sin(k * Math.PI / 2); };
  const ph = [rnd() * 9, rnd() * 9, rnd() * 9];
  const wave = (x, s) => .5 + .3 * Math.sin(x / (37 * s) + ph[0]) + .14 * Math.sin(x / (15 * s) + ph[1]) + .07 * Math.sin(x / (6.7 * s) + ph[2]);
  const drifts = [{ c: w * (.6 + rnd() * .32), wd: 18 + rnd() * 28, h: 3.6 + rnd() * 2.4 }];
  if (rnd() < .6) drifts.push({ c: w * (.08 + rnd() * .4), wd: 10 + rnd() * 16, h: 1.8 + rnd() * 2 });
  const fillAt = x => {
    const t = Math.min(CAP_COLS - 1, Math.max(0, x / w * (CAP_COLS - 1))), i = t | 0, k = t - i;
    return pile[i] * (1 - k) + pile[Math.min(CAP_COLS - 1, i + 1)] * k;
  };
  const depth = x => {
    const cover = ease(.26, .46, wave(x, 1)), drift = drifts.reduce((s, d) => s + d.h * Math.exp(-(((x - d.c) / d.wd) ** 2)), 0);
    return ((2.4 + 2.4 * wave(x + 300, .5)) * cover + drift * (.4 + .6 * cover)) * env(x) * (x < r || x > w - r ? .75 : 1) * fillAt(x);
  };
  const n = Math.max(8, Math.ceil((w - 2 * a) / 2.5)), top = [], bottom = [];
  for (let i = 0; i <= n; i++) {
    const x = a + i * (w - 2 * a) / n, y = L + edge(x), d = depth(x);
    top.push([x + P, y - d]); bottom.push([x + P, y + Math.min(1, d) * .9]);
  }
  let ice = '';
  const spots = drifts.map(d => d.c + (rnd() - .5) * d.wd * .6);
  if (r > 8 && rnd() < .5) spots.unshift(rnd() < .5 ? r * .55 : w - r * .55);
  for (const x of spots.slice(0, 2)) {
    const f = fillAt(x);
    if (f < .6 || depth(x) < 2.5) continue;
    const len = (3 + rnd() * 7) * (f - .5) * 2, half = .8 + rnd() * .7, y = L + edge(x) + .3, X = x + P;
    ice += `<path d="M${n1(X - half)} ${n1(y)}C${n1(X - half)} ${n1(y + len * .4)} ${n1(X - half * .15)} ${n1(y + len * .75)} ${n1(X)} ${n1(y + len)}C${n1(X + half * .15)} ${n1(y + len * .75)} ${n1(X + half)} ${n1(y + len * .4)} ${n1(X + half)} ${n1(y)}Z"/>`;
  }
  const s = seed % 997;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W2}" height="${H2}" viewBox="0 0 ${W2} ${H2}"><defs>
<filter id="s" filterUnits="userSpaceOnUse" x="0" y="0" width="${W2}" height="${H2}" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency=".035 .07" numOctaves="2" seed="${s}" result="n"/>
<feDisplacementMap in="SourceGraphic" in2="n" scale="2.6" xChannelSelector="R" yChannelSelector="G" result="d"/>
<feGaussianBlur in="d" stdDeviation=".55" result="soft"/>
<feGaussianBlur in="d" stdDeviation="1.6" result="h"/>
<feDiffuseLighting in="h" surfaceScale="2.6" diffuseConstant="1.25" lighting-color="#f6f9ff" result="l"><feDistantLight azimuth="270" elevation="50"/></feDiffuseLighting>
<feComposite in="soft" in2="l" operator="arithmetic" k1=".35" k2=".68" result="lit"/>
<feTurbulence type="fractalNoise" baseFrequency="1.9" numOctaves="1" seed="${s + 1}" result="g"/>
<feColorMatrix in="g" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 2.4 -1.35" result="gw"/>
<feComposite in="gw" in2="soft" operator="in" result="grain"/>
<feMerge><feMergeNode in="lit"/><feMergeNode in="grain"/></feMerge></filter>
<filter id="b"><feGaussianBlur stdDeviation=".25"/></filter>
<linearGradient id="i" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#cfeaff" stop-opacity=".2"/></linearGradient></defs>
<g fill="url(#i)" filter="url(#b)">${ice}</g>
<path fill="#f2f6fd" filter="url(#s)" d="${curve(top)}${curve(bottom.reverse(), true)}Z"/></svg>`;
}

function drawCap(c, now) {
  c.drawn = now; c.sum = sumOf(c.pile);
  c.img.src = 'data:image/svg+xml,' + encodeURIComponent(capSvg(c.w, c.r, c.key, c.pile));
}
const pileOf = key => piles.get(key) || piles.set(key, new Float32Array(CAP_COLS).fill(CAP_START)).get(key);
const capRO = new ResizeObserver(list => list.forEach(e => paintCap(e.target)));
function paintCap(el) {
  const w = el.offsetWidth;
  if (!w) return;
  let c = caps.get(el);
  if (!c) {
    const key = hashOf(el.title || el.className);
    c = { key, pile: pileOf(key), img: Object.assign(document.createElement('img'), { className: 'noel-cap', alt: '' }) };
    Object.assign(c.img.style, { left: `${-CAP_PAD - 1}px`, top: `${-CAP_LIFT - 1}px` });
    caps.set(el, c);
  }
  if (!c.img.isConnected) el.append(c.img);
  if (c.w === w) return;
  c.w = w; c.r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  drawCap(c, performance.now());
}
function tickCaps(dt, now) {
  const fresh = now - capClock > CAP_RECT;
  if (fresh) capClock = now;
  for (const [el, c] of caps) {
    if (!el.isConnected) { caps.delete(el); capRO.unobserve(el); continue; }
    if (fresh) { c.rect = el.getBoundingClientRect(); c.shown = !!c.img.offsetParent; }
    for (let i = 0; i < CAP_COLS; i++) c.pile[i] = Math.min(1, c.pile[i] + dt / CAP_GROW);
    if (now - c.drawn > CAP_REDRAW && sumOf(c.pile) - c.sum > .5) drawCap(c, now);
  }
}
function hitCap(f, py) {
  for (const c of caps.values()) {
    const r = c.rect;
    if (!c.shown || !r || py >= r.top || f.y < r.top || f.x <= r.left || f.x >= r.right) continue;
    const i = Math.round((f.x - r.left) / r.width * (CAP_COLS - 1));
    for (let k = -3; k <= 3; k++) if (i + k >= 0 && i + k < CAP_COLS) c.pile[i + k] = Math.min(1, c.pile[i + k] + CAP_HIT * f.r / 3 / (1 + Math.abs(k)));
    return true;
  }
  return false;
}
function scanCaps() {
  capQueued = false;
  if (!document.body.classList.contains('noel')) return;
  for (const el of document.querySelectorAll(CAP_SEL)) if (!caps.has(el)) { capRO.observe(el); paintCap(el); }
}
const queueCaps = () => { if (!capQueued) { capQueued = true; requestAnimationFrame(scanCaps); } };

function sync() {
  const live = on && site.hidden;
  document.body.classList.toggle('noel', live);
  btn?.classList.toggle('on', on);
  if (btn) btn.title = on ? 'Tắt tuyết & Noel' : 'Bật tuyết & Noel';
  if (live) queueCaps();
  if (live && !raf) { last = 0; raf = requestAnimationFrame(frame); }
  if (!live && raf) { cancelAnimationFrame(raf); raf = 0; cx.clearRect(0, 0, W, H); sleigh = null; sparks = []; }
}

btn?.addEventListener('click', e => { e.stopPropagation(); on = !on; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch {} sync(); });
addEventListener('resize', resize);
addEventListener('pointermove', e => { mx = e.clientX; }, { passive: true });
document.addEventListener('pointerleave', () => { mx = null; });
new MutationObserver(sync).observe(site, { attributes: true, attributeFilter: ['hidden'] });
new MutationObserver(queueCaps).observe(document.body, { childList: true, subtree: true });
resize(); sync();
