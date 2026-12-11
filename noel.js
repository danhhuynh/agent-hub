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
  drawSleigh(dt); drawSparks(dt);
  cx.fillStyle = '#fff'; cx.strokeStyle = 'rgba(255,255,255,.9)'; cx.lineWidth = 1; cx.lineCap = 'round';
  for (const f of flakes) {
    f.y += f.vy * (.6 + f.r / 3) * dt * k;
    f.x += (Math.sin(t * f.sw + f.ph) * 16 + wind) * dt * k;
    f.rot += dt * .6 * k;
    if (f.x < -10) f.x += W + 20; else if (f.x > W + 10) f.x -= W + 20;
    if (f.y > H - (bank[Math.round(f.x / BANK_STEP)] || 0)) { settle(f.x, f.r); Object.assign(f, flake(true)); }
    cx.globalAlpha = .55 + f.r / 8;
    if (f.star) snowflake(f); else { cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 6.29); cx.fill(); }
  }
  cx.globalAlpha = 1;
  drawBank(dt);
}

const CAP_SEL = '.dock .composer, .tile', CAP_PAD = 8, CAP_LIFT = 17, CAP_HANG = 36;
const capped = new WeakMap();
let capId = 0, capQueued = false;
const hashOf = str => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const mulberry = a => () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const n1 = v => +v.toFixed(1);
const curve = (pts, join) => pts.map((p, i) => {
  if (!i) return `${join ? 'L' : 'M'}${n1(p[0])} ${n1(p[1])}`;
  const a = pts[i - 2] || pts[i - 1], b = pts[i - 1], d = pts[i + 1] || p;
  return `C${n1(b[0] + (p[0] - a[0]) / 6)} ${n1(b[1] + (p[1] - a[1]) / 6)} ${n1(p[0] - (d[0] - b[0]) / 6)} ${n1(p[1] - (d[1] - b[1]) / 6)} ${n1(p[0])} ${n1(p[1])}`;
}).join('');

function capSvg(w, radius, seed) {
  const rnd = mulberry(seed), id = ++capId, P = CAP_PAD, L = CAP_LIFT, r = Math.min(radius, 28);
  const edge = x => x < r ? r - Math.sqrt(Math.max(0, r * r - (r - x) ** 2)) : x > w - r ? r - Math.sqrt(Math.max(0, r * r - (x - w + r) ** 2)) : 0;
  const a = r * .06, span = Math.max(r * .9, 14), T = Math.min(13, Math.max(9, w * .018));
  const env = x => { const k = Math.min(1, (x - a) / span, (w - a - x) / span); return k <= 0 ? 0 : Math.sin(k * Math.PI / 2) ** .8; };
  const bumps = [];
  for (let x = a + 6 + rnd() * 10; x < w - a;) {
    const R = 16 + rnd() ** 1.5 * 34;
    bumps.push({ c: x, R, h: .62 + rnd() * .38 });
    x += R * (.75 + rnd() * .55);
  }
  const lump = x => .48 + .52 * Math.max(0, ...bumps.map(b => Math.abs(x - b.c) < b.R ? b.h * (.5 + .5 * Math.cos(Math.PI * (x - b.c) / b.R)) ** .6 : 0));
  const drips = [];
  for (let x = r + 30 + rnd() * 50; x < w - r - 30; x += 90 + rnd() * 130) drips.push({ c: x, wd: 6 + rnd() * 6, dd: 2.4 + rnd() * 2.6 });
  for (const c of [r * .45, w - r * .45]) drips.push({ c, wd: Math.max(6, r * .45), dd: Math.min(5, r * .22) });
  const sag = x => (1.6 + drips.reduce((s, d) => s + d.dd * Math.exp(-(((x - d.c) / d.wd) ** 2)), 0)) * Math.sqrt(env(x));
  const n = Math.max(8, Math.ceil((w - 2 * a) / 3)), top = [], bottom = [];
  for (let i = 0; i <= n; i++) {
    const x = a + i * (w - 2 * a) / n, e = env(x), y = L + edge(x);
    top.push([x + P, y - T * e * lump(x)]); bottom.push([x + P, y + sag(x)]);
  }
  const shade = bottom.filter(([x]) => env(x - P) > .3).map(([x, y]) => [x, y - 2]);

  let ice = '', drop = '', longest = null;
  for (let x = r + 14 + rnd() * 24; x < w - r - 14; x += 30 + rnd() * 60) {
    const near = drips.some(d => Math.abs(d.c - x) < d.wd * 1.2), len = (near ? 8 : 4) + rnd() ** 2.2 * (near ? 14 : 9), half = 1.8 + rnd() * 1.6;
    const y = L + edge(x) + sag(x) - 1.5, X = x + P;
    ice += `<path d="M${n1(X - half)} ${n1(y)}C${n1(X - half)} ${n1(y + len * .35)} ${n1(X - half * .2)} ${n1(y + len * .7)} ${n1(X)} ${n1(y + len)}C${n1(X + half * .2)} ${n1(y + len * .7)} ${n1(X + half)} ${n1(y + len * .35)} ${n1(X + half)} ${n1(y)}Z"/>`
      + `<path class="glint" d="M${n1(X - half * .45)} ${n1(y + 1)}L${n1(X - half * .12)} ${n1(y + len * .62)}"/>`;
    if (!longest || len > longest.len) longest = { X, tip: y + len, len };
  }
  if (longest && longest.len > 8) drop = `<circle class="drop" style="--d:${(rnd() * 6).toFixed(2)}s" cx="${n1(longest.X)}" cy="${n1(longest.tip + 1.6)}" r="1.4" fill="#e0f2fe"/>`;

  let sparks = '';
  for (let i = 0, k = Math.round(w / 110) + 2; i < k; i++) {
    const x = r + rnd() * (w - 2 * r), s = 1.6 + rnd() * 1.4, y = L + edge(x) - T * env(x) * lump(x) * (.35 + rnd() * .3);
    sparks += `<g transform="translate(${n1(x + P)} ${n1(y)})"><path style="--d:${(rnd() * 3.2).toFixed(2)}s" d="M0 ${-s}L${s * .22} ${-s * .22}L${s} 0L${s * .22} ${s * .22}L0 ${s}L${-s * .22} ${s * .22}L${-s} 0L${-s * .22} ${-s * .22}Z"/></g>`;
  }
  const W2 = w + 2 * P, H2 = L + CAP_HANG;
  return `<svg class="noel-cap" aria-hidden="true" width="${W2}" height="${H2}" viewBox="0 0 ${W2} ${H2}" style="left:${-P - 1}px;top:${-L - 1}px">
<defs><linearGradient id="ncs${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${L - T}" x2="0" y2="${L + 6}"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#f4f8ff"/><stop offset=".8" stop-color="#dbe6f7"/><stop offset="1" stop-color="#b4c6e4"/></linearGradient>
<linearGradient id="nci${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#e8f4ff" stop-opacity=".9"/><stop offset="1" stop-color="#bfe3ff" stop-opacity=".45"/></linearGradient></defs>
<g fill="url(#nci${id})" stroke="#fff" stroke-width=".9" stroke-linecap="round" stroke-opacity=".85">${ice.replaceAll('<path d=', '<path stroke="none" d=')}</g>${drop}
<path class="snow" fill="url(#ncs${id})" d="${curve(top)}${curve(bottom.reverse(), true)}Z"/>
<path d="${curve(shade)}" fill="none" stroke="#a9bddd" stroke-width="2" stroke-linecap="round" opacity=".5"/>
<path d="${curve(top.filter(([x]) => env(x - P) > .5).map(([x, y]) => [x, y + 1.4]))}" fill="none" stroke="#fff" stroke-width="1.2" stroke-linecap="round" opacity=".95"/>
<g class="tw" fill="#fff">${sparks}</g></svg>`;
}

const capRO = new ResizeObserver(list => list.forEach(e => paintCap(e.target)));
function paintCap(el) {
  const w = el.offsetWidth;
  if (!w || capped.get(el) === w) return;
  capped.set(el, w);
  el.querySelector(':scope > .noel-cap')?.remove();
  el.insertAdjacentHTML('beforeend', capSvg(w, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, hashOf(el.title || el.className)));
}
function scanCaps() {
  capQueued = false;
  if (!document.body.classList.contains('noel')) return;
  for (const el of document.querySelectorAll(CAP_SEL)) if (!capped.has(el)) { capRO.observe(el); paintCap(el); }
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
