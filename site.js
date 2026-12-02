// Công trường: một cảnh three.js duy nhất cho cả dashboard — mỗi project là một
// đoạn đường, mỗi session là một công nhân chibi làm việc trên đó.
// Một scene, không phải một canvas mỗi tile: browser chỉ cho ~16 WebGL context.
import * as THREE from '/vendor/three.module.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// cùng công thức màu với hub, nên một session giữ nguyên màu ở cả hai màn
const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const ago = t => { const s = (Date.now() - t) / 1000;
  return s < 60 ? 'vừa xong' : s < 3600 ? `${s / 60 | 0} phút trước` : s < 86400 ? `${s / 3600 | 0} giờ trước` : `${s / 86400 | 0} ngày trước`; };
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = x => (x = clamp(x, 0, 1)) * x * (3 - 2 * x);

// khoảng cách giữa hai công nhân, và lề của đoạn đường
const SP = 1.9, PAD = 1.5, RUN_MS = 90e3, RECENT_MS = 3600e3, MAX_WORKERS = 90;
const stateOf = s => { const d = Date.now() - s.updated;
  return d < RUN_MS ? 'drill' : d < RECENT_MS ? 'shovel' : 'rest'; };

// ───────────────────────────── scene ─────────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 1, 600);
const world = new THREE.Group(); scene.add(world);

// một directional light duy nhất đổ bóng cho cả cảnh — nhiều đèn đổ bóng thì tụt fps
const sun = new THREE.DirectionalLight(0xffffff, 1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0015;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
scene.add(hemi);
const moonFill = new THREE.DirectionalLight(0x7fa8ff, 0); scene.add(moonFill);

const THEME = {
  night: { bg: 0x07080c, fog: 0x0b0d14, sky: 0x4a5c93, ground: 0x15161c, hemi: .85, sun: .5, sunCol: 0x9dbcff, fill: .35,
    asphalt: 0x3d4049, dirt: 0x4a3b2d, rock: 0x5b5044, lamp: 1 },
  day: { bg: 0x9ed4f5, fog: 0xbfe3fa, sky: 0xbfe3fa, ground: 0x8a7f6d, hemi: .95, sun: 1.25, sunCol: 0xfff3dd, fill: 0,
    asphalt: 0x53565f, dirt: 0x8a6b4d, rock: 0x9c8b7a, lamp: 0 },
};
let night = true;

// ───────────────────────────── vật liệu & hình dùng chung ─────────────────────────────
// hình học dùng chung cho mọi công nhân: vài chục công nhân vẫn chỉ vài geometry
const G = {
  head: new THREE.SphereGeometry(.42, 20, 16),
  hat: new THREE.SphereGeometry(.45, 20, 12, 0, Math.PI * 2, 0, Math.PI * .55),
  brim: new THREE.CylinderGeometry(.52, .52, .07, 20),
  knob: new THREE.SphereGeometry(.09, 10, 8),
  eye: new THREE.SphereGeometry(.075, 10, 8),
  cheek: new THREE.SphereGeometry(.085, 8, 6),
  body: new THREE.CapsuleGeometry(.3, .26, 4, 14),
  stripe: new THREE.TorusGeometry(.305, .035, 6, 18),
  limb: new THREE.CapsuleGeometry(.12, .2, 3, 10),
  boot: new THREE.SphereGeometry(.17, 10, 8),
  hand: new THREE.SphereGeometry(.14, 10, 8),
  cube: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  cone: new THREE.CylinderGeometry(.09, .3, .62, 14),
  hit: new THREE.BoxGeometry(1.1, 2.1, 1.1),
};
const mat = (color, o = {}) => new THREE.MeshPhongMaterial({ color, shininess: 18, ...o });
const M = {
  skin: mat(0xf6c8a0), hat: mat(0xffc93c, { shininess: 70, specular: 0x886600 }),
  dark: mat(0x23242a), white: mat(0xf2f3f5), blush: mat(0xff9d9d, { transparent: true, opacity: .55 }),
  boot: mat(0x3a3f4b), steel: mat(0x9aa3b2, { shininess: 90, specular: 0x555c6b }),
  wood: mat(0xb0804a), cone: mat(0xff6b35), amber: mat(0xffb020),
  asphalt: mat(0x2b2d34, { shininess: 4 }), dirt: mat(0x3a2f26, { shininess: 2 }), rock: mat(0x4a4038, { shininess: 2 }),
  line: mat(0xe8e8ea, { shininess: 2 }),
  hit: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
};
// áo phản quang nhuộm theo hue của session → nhận ra ai là ai ngay trên cảnh
const vestCache = new Map();
const vestOf = h => vestCache.get(h) || vestCache.set(h, mat(new THREE.Color().setHSL(h / 360, .78, .56), { shininess: 40 })).get(h);

const box = (g, m, sx, sy, sz, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m); o.scale.set(sx, sy, sz); o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true; return o;
};

// mặt đường bo góc: Shape + Extrude rồi lật nằm ngang, mặt trên nằm ở y = 0
const BEV = .05;
const slab = (w, d, h, r) => {
  const s = new THREE.Shape(), x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: BEV, bevelThickness: BEV, bevelSegments: 2, curveSegments: 8 });
  // bevel ăn thêm BEV ở hai đầu — dời để mặt trên đúng y = 0, mọi thứ khác đặt theo mốc đó
  g.rotateX(-Math.PI / 2); g.translate(0, -(h + BEV), 0);
  return g;
};

// ───────────────────────────── công nhân chibi ─────────────────────────────
function makeWorker(s) {
  const g = new THREE.Group(), h = hue(s.id || s.title), vest = vestOf(h);
  const pivot = new THREE.Group(); g.add(pivot);            // cả người nhún / cúi
  const body = box(G.body, vest, 1, 1, .8, 0, .72, 0); pivot.add(body);
  pivot.add(box(G.stripe, M.white, 1, 1, .8, 0, .78, 0));   // sọc phản quang
  const chest = box(G.cube, M.dark, .34, .3, .02, 0, .8, .25); pivot.add(chest);

  const arm = side => { const a = new THREE.Group();
    a.position.set(side * .36, .92, 0);
    a.add(box(G.limb, vest, 1, 1, 1, 0, -.2, 0));
    a.add(box(G.hand, M.skin, 1, 1, 1, 0, -.44, 0));
    pivot.add(a); return a; };
  const armL = arm(-1), armR = arm(1);

  const leg = side => { const l = new THREE.Group();
    l.position.set(side * .17, .4, 0);
    l.add(box(G.limb, M.dark, .95, .9, .95, 0, -.16, 0));
    l.add(box(G.boot, M.boot, 1.1, .8, 1.4, 0, -.34, .06));
    pivot.add(l); return l; };
  const legL = leg(-1), legR = leg(1);

  const head = new THREE.Group(); head.position.y = 1.42; pivot.add(head);
  head.add(box(G.head, M.skin, 1, .95, .95));
  head.add(box(G.hat, M.hat, 1, 1, 1, 0, .08, 0));
  head.add(box(G.brim, M.hat, 1, 1, .62, 0, .16, .14));
  head.add(box(G.knob, M.hat, 1, 1, 1, 0, .48, 0));
  const eyeL = box(G.eye, M.dark, 1, 1, 1, -.15, .04, .37);
  const eyeR = box(G.eye, M.dark, 1, 1, 1, .15, .04, .37);
  head.add(eyeL, eyeR);
  head.add(box(G.cheek, M.blush, 1, .7, .5, -.27, -.09, .3), box(G.cheek, M.blush, 1, .7, .5, .27, -.09, .3));

  // dụng cụ: cầm trước ngực, hiện/ẩn theo trạng thái
  const drill = new THREE.Group(); drill.position.set(0, .72, .5); pivot.add(drill);
  drill.add(box(G.cyl, M.steel, .13, .5, .13, 0, .05, 0));
  drill.add(box(G.cyl, M.amber, .17, .14, .17, 0, .3, 0));
  drill.add(box(G.cyl, M.steel, .05, .42, .05, 0, -.4, 0));
  const drillTip = new THREE.Object3D(); drillTip.position.y = -.62; drill.add(drillTip);

  const shovel = new THREE.Group(); shovel.position.set(.2, .78, .36); pivot.add(shovel);
  shovel.add(box(G.cyl, M.wood, .05, .9, .05, 0, -.1, 0));
  shovel.add(box(G.cube, M.steel, .34, .04, .42, 0, -.56, .08));
  const shovelTip = new THREE.Object3D(); shovelTip.position.set(0, -.58, .2); shovel.add(shovelTip);

  const hit = new THREE.Mesh(G.hit, M.hit); hit.position.y = 1; g.add(hit);
  hit.userData.worker = g;

  g.userData = { s, state: '', h, pivot, armL, armR, legL, legR, head, eyeL, eyeR, drill, shovel, drillTip, shovelTip, hit,
    t: Math.random() * 10, blink: 1 + Math.random() * 4, emit: 0 };
  return g;
}

function setState(g, state) {
  const u = g.userData; if (u.state === state) return;
  u.state = state;
  u.drill.visible = state === 'drill';
  u.shovel.visible = state === 'shovel';
}

function animWorker(g, dt) {
  const u = g.userData, t = (u.t += dt);

  // chớp mắt: đều đặn ở mọi trạng thái, nhỏ thôi nhưng làm cả cảnh "sống"
  if ((u.blink -= dt) < 0) u.blink = 2.2 + Math.random() * 4;
  const sy = u.blink < .11 ? .12 : 1;
  u.eyeL.scale.y = u.eyeR.scale.y = sy;

  const { pivot, armL, armR, legL, legR, head } = u;
  legL.rotation.x = legR.rotation.x = 0;
  head.rotation.z = 0;

  if (u.state === 'drill') {
    const f = t * 17, k = Math.abs(Math.sin(f));
    pivot.position.y = k * .07;
    pivot.rotation.x = .2 + Math.sin(f) * .035;
    armL.rotation.x = armR.rotation.x = -1.15 + Math.sin(f) * .06;
    armL.rotation.z = .25; armR.rotation.z = -.25;
    head.rotation.x = .12 + Math.sin(f) * .04;
    u.drill.rotation.x = -.12;
    u.drill.position.y = .72 + Math.sin(f) * .05;
    if ((u.emit -= dt) < 0) { u.emit = .05;
      puff(u.drillTip, 'dust', 2); if (Math.random() < .45) puff(u.drillTip, 'spark', 2); }

  } else if (u.state === 'shovel') {
    const c = (t % 1.7) / 1.7;
    // đào xuống → nhấc lên → hất đất ra sau → về tư thế
    const dig = smooth(clamp(c / .3, 0, 1)), lift = smooth(clamp((c - .32) / .26, 0, 1)), toss = smooth(clamp((c - .6) / .18, 0, 1));
    const back = smooth(clamp((c - .82) / .18, 0, 1));
    const a = (-.3 + dig * .95 - lift * 1.1 - toss * .75) * (1 - back) ;
    armL.rotation.x = armR.rotation.x = a;
    armL.rotation.z = .3; armR.rotation.z = -.15;
    u.shovel.rotation.x = a + .25;
    pivot.rotation.x = .12 + dig * .22 - toss * .18;
    pivot.position.y = 0;
    head.rotation.x = .2 - toss * .3;
    if (toss > .5 && u.emit < t) { u.emit = t + 1.7; puff(u.shovelTip, 'dirt', 3); }

  } else {
    // nghỉ: nhún nhẹ, thỉnh thoảng vẫy tay rồi lau mồ hôi
    const w = (t % 6) / 6;
    pivot.position.y = Math.sin(t * 1.8) * .035;
    pivot.rotation.x = 0;
    armL.rotation.x = Math.sin(t * 1.8) * .08; armL.rotation.z = .12;
    if (w < .35) { armR.rotation.x = -2.5; armR.rotation.z = -.35 + Math.sin(t * 9) * .45; }
    else if (w < .6) { armR.rotation.x = -2.2; armR.rotation.z = -.9; head.rotation.z = .12;
      if ((u.emit -= dt) < 0) { u.emit = .5; puff(head, 'sweat', 1); } }
    else { armR.rotation.x = Math.sin(t * 1.8 + 1) * .08; armR.rotation.z = -.12; }
    head.rotation.x = Math.sin(t * 1.4) * .05;
    legL.rotation.x = legR.rotation.x = 0;
  }
}

// ───────────────────────────── hạt (bụi, tia lửa, đất, mồ hôi) ─────────────────────────────
const PM = { dust: mat(0xb9bcc4, { transparent: true, opacity: .75 }), spark: mat(0xffd24a, { emissive: 0xff9a1f }),
  dirt: mat(0x6b5134), sweat: mat(0x8fd4ff, { transparent: true, opacity: .8 }) };
const pool = [], alive = [];
const _v = new THREE.Vector3();

function puff(from, kind, n) {
  from.getWorldPosition(_v);
  for (let i = 0; i < n; i++) {
    const p = pool.pop() || new THREE.Mesh(G.cube, PM.dust);
    p.material = PM[kind];
    const sc = kind === 'dirt' ? .12 + Math.random() * .08 : kind === 'spark' ? .05 : .09 + Math.random() * .07;
    p.scale.setScalar(sc);
    p.position.copy(_v);
    const a = Math.random() * Math.PI * 2, sp = kind === 'spark' ? 3 : kind === 'dirt' ? 2.2 : 1;
    p.userData = { vx: Math.cos(a) * sp * Math.random(), vy: kind === 'sweat' ? 1.4 : 1.2 + Math.random() * sp,
      vz: Math.sin(a) * sp * Math.random() - (kind === 'dirt' ? 1.6 : 0),
      life: 0, max: kind === 'spark' ? .3 : kind === 'dirt' ? .9 : .75, grav: kind === 'spark' ? 5 : 4.5,
      rx: (Math.random() - .5) * 8, ry: (Math.random() - .5) * 8 };
    world.add(p); alive.push(p);
  }
}

function stepParticles(dt) {
  for (let i = alive.length - 1; i >= 0; i--) {
    const p = alive[i], u = p.userData;
    if ((u.life += dt) > u.max) { world.remove(p); alive.splice(i, 1); pool.push(p); continue; }
    u.vy -= u.grav * dt;
    p.position.x += u.vx * dt; p.position.y += u.vy * dt; p.position.z += u.vz * dt;
    p.rotation.x += u.rx * dt; p.rotation.y += u.ry * dt;
    const k = 1 - u.life / u.max;
    p.scale.setScalar(Math.max(.01, p.scale.x * (1 - dt * .5)));
    if (p.material.transparent) p.material.opacity = k * .8;
  }
}

// ───────────────────────────── đoạn đường của một project ─────────────────────────────
const beacons = [];

function makeTile(w, d) {
  const g = new THREE.Group();
  const earth = new THREE.Mesh(slab(w, d, .55, .5), M.dirt);
  earth.receiveShadow = true; g.add(earth);                      // mặt đất ở y = 0
  const road = new THREE.Mesh(slab(w - 1.1, d - 1.1, .22, .38), M.asphalt);
  road.receiveShadow = true; road.castShadow = true; road.position.y = .22; g.add(road);
  // vạch kẻ nét đứt chạy dọc đoạn đường
  for (let z = -d / 2 + 1.1; z < d / 2 - .8; z += 1.3) g.add(box(G.cube, M.line, .13, .01, .6, 0, .23, z));
  // ổ gà: chỗ công nhân đang khoan
  const pit = box(G.cube, M.rock, 1, .04, 1, -w / 2 + 1.1, .23, d / 2 - 1.1);
  pit.rotation.y = .3; g.add(pit);

  // cọc tiêu đứng trên lề đất, nên gốc ở y = 0
  const cone = (x, z) => { const c = box(G.cone, M.cone, 1, 1, 1, x, .31, z);
    c.add(box(G.cyl, M.white, .23, .1, .23, 0, .05, 0)); g.add(c); };
  cone(-w / 2 + .5, d / 2 - .55); cone(w / 2 - .5, d / 2 - .55);

  // rào chắn sọc + đèn vàng nhấp nháy
  const bar = new THREE.Group(); bar.position.set(w / 2 - 1.2, .22, -d / 2 + .7); g.add(bar);
  bar.add(box(G.cyl, M.dark, .06, .7, .06, -.5, .35, 0), box(G.cyl, M.dark, .06, .7, .06, .5, .35, 0));
  for (let i = 0; i < 4; i++) bar.add(box(G.cube, i % 2 ? M.cone : M.white, .28, .22, .07, -.42 + i * .28, .58, 0));
  const lamp = box(G.knob, M.amber, 1.1, 1.1, 1.1, 0, .82, 0); bar.add(lamp);
  const blink = new THREE.PointLight(0xffb020, 0, 4); blink.position.set(0, .82, 0); bar.add(blink);
  beacons.push({ lamp, blink, off: Math.random() * 2 });

  // cột đèn đường: chỉ bật về đêm
  const post = new THREE.Group(); post.position.set(-w / 2 + .5, 0, -d / 2 + .7); g.add(post);
  post.add(box(G.cyl, M.steel, .07, 3, .07, 0, 1.5, 0), box(G.cube, M.steel, .08, .08, .9, 0, 2.95, .45));
  const bulb = box(G.knob, M.white, 1.6, .8, 1.6, 0, 2.85, .85); post.add(bulb);
  const street = new THREE.PointLight(0xffd9a0, 0, 22, 1.5);
  street.position.set(0, 2.8, .85); post.add(street);
  g.userData = { street, bulb };
  return g;
}

// ───────────────────────────── dựng cảnh từ dữ liệu ─────────────────────────────
let tiles = [], workers = [], bounds = new THREE.Box3();

function build(groups) {
  for (const t of tiles) world.remove(t.g);
  tiles = []; workers = [];
  while (alive.length) { const p = alive.pop(); world.remove(p); pool.push(p); }
  beacons.length = 0;

  // xếp các đoạn đường theo kiểu shelf: lấp đầy từng hàng rồi xuống hàng mới
  const sized = groups.map(gr => {
    const cols = Math.ceil(Math.sqrt(gr.items.length)), rows = Math.ceil(gr.items.length / cols);
    return { ...gr, cols, rows, w: cols * SP + PAD * 2, d: rows * SP + PAD * 2 + 1 };
  });
  const maxW = Math.max(14, Math.sqrt(sized.reduce((a, t) => a + t.w * t.d, 0)) * 1.45);
  let x = 0, z = 0, rowD = 0;
  for (const t of sized) {
    if (x > 0 && x + t.w > maxW) { z += rowD + 2.2; x = 0; rowD = 0; }
    t.x = x + t.w / 2; t.z = z + t.d / 2; x += t.w + 2.2; rowD = Math.max(rowD, t.d);
  }
  const totalW = Math.max(...sized.map(t => t.x + t.w / 2)), totalD = z + rowD;

  for (const t of sized) {
    const g = makeTile(t.w, t.d);
    g.position.set(t.x - totalW / 2, 0, t.z - totalD / 2);
    world.add(g);
    t.items.forEach((s, i) => {
      const w = makeWorker(s);
      const c = i % t.cols, r = (i / t.cols) | 0;
      w.position.set((c - (t.cols - 1) / 2) * SP, .22, (r - (t.rows - 1) / 2) * SP - .4);
      w.rotation.y = .25 + (Math.random() - .5) * .5;   // mỗi người quay một hướng hơi khác
      setState(w, stateOf(s));
      g.add(w); workers.push(w);
    });
    t.g = g; t.label = labelFor(t);
    tiles.push(t);
  }
  bounds = new THREE.Box3().setFromObject(world);
  frame();
}

function labelFor(t) {
  const el = document.createElement('div'); el.className = 'lab';
  $('#labels').appendChild(el); return el;
}

function labelText(t) {
  const n = t.items.filter(s => stateOf(s) === 'drill').length;
  return `<b>${esc(t.name)}</b><i class="${n ? 'live' : ''}">${n ? `● ${n} đang chạy · ` : ''}${t.items.length} session</i>`;
}

// ───────────────────────────── camera: orbit tự viết, khỏi thêm file vendor ─────────────────────────────
const cam = { yaw: -.6, pitch: .78, dist: 34, target: new THREE.Vector3() };
let home = null;

function frame() {
  const c = bounds.getCenter(new THREE.Vector3()), sz = bounds.getSize(new THREE.Vector3());
  cam.target.copy(c); cam.target.y = 0;
  // lùi đủ xa để cả công trường lọt khung, tính theo cả fov dọc lẫn fov ngang
  const vfov = camera.fov * Math.PI / 180, r = Math.hypot(sz.x, sz.z) / 2;
  cam.dist = clamp(Math.max(r / Math.tan(vfov / 2), r / Math.tan(Math.atan(Math.tan(vfov / 2) * camera.aspect))) * .78, 12, 420);
  cam.yaw = -.52; cam.pitch = .46;
  home = { ...cam, target: cam.target.clone() };
  updateCamera();
}

function updateCamera() {
  const { yaw, pitch, dist, target } = cam;
  camera.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch),
    target.z + dist * Math.cos(pitch) * Math.cos(yaw));
  camera.lookAt(target);
  const d = Math.max(20, dist);
  sun.position.set(target.x - d * .5, d * .9, target.z + d * .45);
  sun.target.position.copy(target); sun.target.updateMatrixWorld();
  const s = sun.shadow.camera;
  s.left = -d * .8; s.right = d * .8; s.top = d * .8; s.bottom = -d * .8; s.near = 1; s.far = d * 3;
  s.updateProjectionMatrix();
  moonFill.position.set(target.x + d, d * .6, target.z - d);
}

let drag = null;
renderer.domElement.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointerup', e => { drag = null; renderer.domElement.releasePointerCapture(e.pointerId); });
addEventListener('pointermove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = true;
  if (!drag) return;
  cam.yaw -= (e.clientX - drag.x) * .006;
  cam.pitch = clamp(cam.pitch + (e.clientY - drag.y) * .005, .12, 1.45);
  drag = { x: e.clientX, y: e.clientY };
  updateCamera();
});
renderer.domElement.addEventListener('wheel', e => { e.preventDefault();
  cam.dist = clamp(cam.dist * (1 + Math.sign(e.deltaY) * .11), 6, 260); updateCamera(); }, { passive: false });
addEventListener('keydown', e => { if (e.key === 'r' || e.key === 'R') { Object.assign(cam, home, { target: home.target.clone() }); updateCamera(); } });

// ───────────────────────────── hover → tooltip ─────────────────────────────
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), mouse = { x: 0, y: 0, moved: false };
let hovered = null;

function pick() {
  if (!mouse.moved) return; mouse.moved = false;
  ndc.set(mouse.x / innerWidth * 2 - 1, -(mouse.y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(workers.map(w => w.userData.hit), false)[0];
  const g = hit?.object.userData.worker || null;
  if (g !== hovered) {
    if (hovered) hovered.scale.setScalar(1);
    hovered = g;
    if (g) g.scale.setScalar(1.12);
  }
  const tip = $('#tip');
  if (!g) return tip.hidden = true;
  const s = g.userData.s, st = g.userData.state;
  tip.innerHTML = `<b>${esc(s.title || 'Session')}</b>`
    + `<span style="color:hsl(${g.userData.h} 78% 62%)">${st === 'drill' ? '● đang khoan (chạy)' : st === 'shovel' ? 'đang xúc (vừa chạy)' : 'đang nghỉ'}</span>`
    + (s.last ? `<p>${esc(s.last.replace(/^⚡ 80\/20 · concise · fast\s*/, ''))}</p>` : '')
    + `<div class="m">${esc(s.name)} · ${ago(s.updated)}${s.model ? ` · ${esc(s.model)}` : ''}${s.cost ? ` · $${s.cost.toFixed(2)}` : ''}</div>`;
  tip.hidden = false;
  tip.style.left = Math.min(mouse.x + 16, innerWidth - tip.offsetWidth - 12) + 'px';
  tip.style.top = Math.min(mouse.y + 16, innerHeight - tip.offsetHeight - 12) + 'px';
}

// ───────────────────────────── ngày / đêm ─────────────────────────────
function applyTheme() {
  const c = night ? THEME.night : THEME.day;
  scene.background = new THREE.Color(c.bg);
  scene.fog = new THREE.Fog(c.fog, 60, 320);
  hemi.color.setHex(c.sky); hemi.groundColor.setHex(c.ground); hemi.intensity = c.hemi;
  sun.intensity = c.sun; sun.color.setHex(c.sunCol);
  moonFill.intensity = c.fill;
  M.asphalt.color.setHex(c.asphalt); M.dirt.color.setHex(c.dirt); M.rock.color.setHex(c.rock);
  for (const t of tiles) { t.g.userData.street.intensity = c.lamp * 40; t.g.userData.bulb.material = c.lamp ? M.amber : M.white; }
  $('#dayBtn').textContent = night ? '🌙 Đêm' : '☀️ Ngày';
}

// ───────────────────────────── dữ liệu ─────────────────────────────
let minutes = 1440, sig = '';

async function load() {
  const r = await fetch(`/active?minutes=${minutes}`);
  const all = (await r.json()).sort((a, b) => b.updated - a.updated).slice(0, MAX_WORKERS);
  const by = new Map();
  for (const s of all) { const k = s.project || s.cwd || s.name;
    if (!by.has(k)) by.set(k, { key: k, name: s.name, items: [] });
    by.get(k).items.push(s); }
  const groups = [...by.values()].sort((a, b) =>
    b.items.filter(s => stateOf(s) === 'drill').length - a.items.filter(s => stateOf(s) === 'drill').length
    || b.items[0].updated - a.items[0].updated);

  const next = groups.map(g => g.key + ':' + g.items.map(s => s.id).join(',')).join('|');
  if (next !== sig) { sig = next; build(groups); applyTheme(); }
  else for (const t of tiles) { const m = new Map(groups.find(g => g.key === t.key).items.map(s => [s.id, s])); t.items = t.items.map(s => m.get(s.id) || s); }

  for (const w of workers) setState(w, stateOf(w.userData.s));
  for (const t of tiles) t.label.innerHTML = labelText(t);
  const run = all.filter(s => stateOf(s) === 'drill').length;
  $('#count').innerHTML = `<b>${run}</b> đang chạy · ${all.length} session · ${groups.length} dự án`;
  $('#boot')?.remove();
}

// ───────────────────────────── vòng lặp ─────────────────────────────
const _p = new THREE.Vector3();

function placeLabels() {
  for (const t of tiles) {
    _p.set(t.g.position.x, 1.1, t.g.position.z - t.d / 2 + .2).project(camera);
    const vis = _p.z < 1;
    t.label.style.display = vis ? '' : 'none';
    if (vis) t.label.style.transform =
      `translate(${(_p.x * .5 + .5) * innerWidth}px, ${(-_p.y * .5 + .5) * innerHeight}px) translate(-50%,-100%)`;
  }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min((now - last) / 1000, .05); last = now;
  for (const w of workers) animWorker(w, dt);
  stepParticles(dt);
  const bt = now / 1000;
  for (const b of beacons) { const on = ((bt + b.off) % 1.2) < .45;
    b.lamp.material = on ? M.amber : M.dark; b.blink.intensity = on ? 6 : 0; }
  pick(); placeLabels();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

function resize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

$('#dayBtn').onclick = () => { night = !night; applyTheme(); };
$('#winBtn').onclick = () => { minutes = minutes === 1440 ? 60 : 1440;
  $('#winBtn').textContent = minutes === 1440 ? '24 giờ' : '60 phút'; sig = ''; load(); };

resize(); applyTheme(); load(); setInterval(load, 10e3); requestAnimationFrame(loop);
