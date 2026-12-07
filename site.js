import * as THREE from '/vendor/three.module.js';
import createActions from '/site-actions.js';
import createRoads from '/site-road.js';
import createRain from '/site-rain.js';
import { KINDS, kindOf, weatherAt, easeWeather, stepWet, wetAt } from '/site-weather.js';
import createRig from '/site-rig.js';
import createGarden from '/site-garden.js';
import createCritters from '/site-critters.js';
import createBoard from '/site-board.js';
import createTown from '/site-town.js';
import { LOT_W, LOT_FRONT, GATE_IN, DRIVE_W, FADE, BOARD_GAP, reachFor, townBlocks, townCells, colX, slotCol, slotDir, slotAt, roadSpan, assignSlots,
  assignCells, assignSeats, columnsFor, MAIN_W } from '/site-street.js';

THREE.ColorManagement.enabled = false;

const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = x => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? 'vừa xong' : s < 3600 ? `${s / 60 | 0} phút trước` : `${s / 3600 | 0} giờ trước`; };
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, ...o });

const WORKER_K = .8;
const SKY = { day: new THREE.Color(0x3b4659), night: new THREE.Color(0x0b1120), flash: new THREE.Color(0xe0e7ff) };
const GREY = { sky: new THREE.Color(0xaab6c8), ground: new THREE.Color(0x64748b), sun: new THREE.Color(0xcbd5e1) };
const LIT_DIM = .58, DARK_SKY_DIM = .45, COAT_RAIN = .08, DRIP_RAIN = .6, MUDDY = .45, GALE = .6, MUD_DUST = 0x8b6f5a;
const CELL_X = 4.1, CELL_Z = 3.5, ZONE_W = 3, ZONE_D = 2.6, ZONE_X = .1, ZONE_Z = -.1,
  SEAT_X = -.4, SEAT_Z = .5,
  YARD = 2.1,
  COLS = 3, APRON = .9, BACK = YARD + .55,
  SHOVEL_AT = { x: .02, z: -.12 },
  JACK_AT = { x: .16, z: .14 }, MAX_WORKERS = 40, MAX_LAMPS = 8;
const RUN_ACT = { edit: 'plaster', write: 'brick', shell: 'mortar', ship: 'barrow', read: 'plan' };
const HOLD = 20e3, held = new Map();
const REST_AFTER = 15 * 60e3, SLEEP_AFTER = 35 * 60e3;
const CHORES = ['sweep', 'shovel', 'plan'];
function choreOf(s, idle) {
  const rnd = seeded('việc' + s.id + s.updated);
  let k = rnd() * CHORES.length | 0;
  for (let t = 40e3 + rnd() * 140e3; t <= idle; t += 40e3 + rnd() * 140e3) k = (k + 1 + (rnd() * (CHORES.length - 1) | 0)) % CHORES.length;
  return CHORES[k];
}
const wantsHut = s => !s.demo && !s.running && !s.waiting && Date.now() - s.updated >= REST_AFTER;
function modeOf(s) {
  if (s.demo) return s.demo;
  const now = Date.now(), idle = now - s.updated, running = !!s.running, h = held.get(s.id);
  const want = running ? RUN_ACT[s.act] || 'drill' : s.waiting || idle >= REST_AFTER ? 'rest' : choreOf(s, idle);
  if (running && h?.running && h.mode !== want && now - h.at < HOLD) return h.mode;
  if (h?.mode !== want || h.running !== running) held.set(s.id, { mode: want, at: now, running });
  return want;
}
const QUERY = new URLSearchParams(location.search);
const DEMO = QUERY.get('demo');
const DEMO_NAMES = ['demo-shop', 'demo-api', 'demo-web', 'demo-app', 'demo-docs', 'demo-data', 'demo-ops', 'demo-lab'];
function demoLots(counts) {
  const jobs = Object.keys(ACTIONS);
  return counts.flatMap((n, p) => Array.from({ length: n }, (_, i) => {
    const k = jobs[(p * 2 + i) % jobs.length];
    return { id: `${DEMO_NAMES[p]}-${i}`, title: ACTIONS[k].title, cwd: DEMO_NAMES[p], name: DEMO_NAMES[p], updated: Date.now(), running: true, demo: k };
  }));
}
const T0 = Date.now();
const demoHut = () => [[0, 5, 14.75, 18, 40], [16, 22, 28, 37, 50, 52], [0, 25]].flatMap((list, p) => list.map((min, i) => ({
  id: `${DEMO_NAMES[p]}-${i}`, title: min ? `nghỉ ${Math.round(min)}'` : 'đang chạy', cwd: DEMO_NAMES[p], name: DEMO_NAMES[p], updated: T0 - min * 60e3, running: !min })));
const demoSessions = () => DEMO === 'hut' ? demoHut() : DEMO.startsWith('lots') ? demoLots((DEMO.split(':')[1] || '3,2,4,1,2,3').split(',').slice(0, DEMO_NAMES.length).map(Number))
  : (DEMO || Object.keys(ACTIONS).join(',')).split(',').filter(k => ACTIONS[k])
  .map(k => ({ id: 'demo-' + k, title: ACTIONS[k].title, cwd: 'demo', name: 'demo', updated: Date.now(), running: true, demo: k }));

const M = {
  skin: std(0xffdbbe, { roughness: .55 }), vest: std(0xff7b29, { roughness: .4 }),
  stripe: std(0xffffff, { emissive: 0xfef08a, emissiveIntensity: .2, roughness: .25 }),
  pants: std(0x334155, { roughness: .75 }), boot: std(0x92400e, { roughness: .6 }), glove: std(0xfbbf24, { roughness: .45 }),
  hat: std(0xfacc15, { roughness: .18, metalness: .05 }), hair: std(0x5c3a21, { roughness: .85 }),
  eye: new THREE.MeshBasicMaterial({ color: 0x1e293b }), shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  blush: new THREE.MeshBasicMaterial({ color: 0xff8fa3, transparent: true, opacity: .75 }),
  mouth: new THREE.MeshBasicMaterial({ color: 0x9f1239 }), sweat: std(0x38bdf8, { roughness: .1, transparent: true, opacity: .92 }),
  earth: std(0xa16247, { roughness: .9 }), stone: std(0x94a3b8, { roughness: .85, flatShading: true }),
  base: std(0x64748b, { roughness: .85 }), asphalt: std(0x334155, { roughness: .8 }),
  curb: std(0xe2e8f0, { roughness: .7 }), grass: std(0x4ade80, { roughness: .85 }), tuft: std(0x22c55e), flower: std(0xfacc15),
  dash: std(0xfbbf24, { roughness: .45 }), soil: std(0x78472a, { roughness: .95 }), rim: std(0x475569, { roughness: .85, flatShading: true }),
  orange: std(0xff6b2b, { roughness: .4 }), white: std(0xffffff, { roughness: .35 }), dark: std(0x1e293b, { roughness: .8 }),
  yellow: std(0xfbbf24, { roughness: .3 }), slate: std(0x334155, { roughness: .5 }), steel: std(0x94a3b8, { metalness: .6, roughness: .3 }),
  thatch: std(0xa4622a, { roughness: 1 }), straw: std(0xcb8c42, { roughness: 1 }), bamboo: std(0xa3a14e, { roughness: .6 }),
  wood: std(0xd97706, { roughness: .65 }), crate: std(0xb45309, { roughness: .8 }), flask: std(0xef4444, { roughness: .3 }),
  tea: std(0x92400e, { roughness: .2 }), mug: std(0x38bdf8, { roughness: .35 }),
  glass: std(0xbae6fd, { roughness: .15, metalness: .2 }), tail: std(0xef4444, { emissive: 0xdc2626, emissiveIntensity: .8 }),
  beacon: std(0xfbbf24, { emissive: 0xff9f1c, emissiveIntensity: 1, roughness: .2 }),
  hit: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  concrete: std(0x8d9bb0, { roughness: .9 }), brick: std(0xb4705c, { roughness: .9 }), plaster: std(0xcdbd9e, { roughness: .85 }),
  roof: std(0x9a5348, { roughness: .8 }), plank: std(0xa97f52, { roughness: .85 }), rebar: std(0x9a6b58, { roughness: .6, metalness: .3 }),
  rig: std(0xd49a2a, { roughness: .55 }), sand: std(0xc29a62, { roughness: .95 }), bar: std(0xa8433a, { roughness: .4, metalness: .4 }),
  win: std(0xa9cfe0, { emissive: 0xfbbf24, emissiveIntensity: 0, roughness: .25 }),
  ground: std(0x8a6f55, { roughness: .95 }), meadow: std(0x4d8456, { roughness: .95 }), field: std(0x436f4e, { roughness: .95 }), apron: std(0x293548, { roughness: .85 }), drive: std(0x6b7789, { roughness: .9 }),
  bulb: std(0xfef3c7, { emissive: 0xfbbf24, emissiveIntensity: .08, roughness: .15 }),
  head: std(0xfef9c3, { emissive: 0xfef08a, emissiveIntensity: .15, roughness: .1 }),
  cap: std(0xfef08a, { emissive: 0xfacc15, emissiveIntensity: .15, roughness: .25 }),
  ink: std(0x4a2c17, { roughness: .7 }),
};
const lotMats = new Map();
const lotMatOf = h => lotMats.get(h) || lotMats.set(h, {
  band: std(new THREE.Color().setHSL(h / 360, .85, .74), { emissive: new THREE.Color().setHSL(h / 360, .85, .5), emissiveIntensity: .18, roughness: .55 }),
  deep: std(new THREE.Color().setHSL(h / 360, .72, .58), { roughness: .5, side: THREE.DoubleSide }) }).get(h);
const BUNTING = [0xff8fab, 0xfde047, 0x86efac, 0x7dd3fc, 0xc4b5fd, 0xfdba74].map(c => std(c, { emissive: c, emissiveIntensity: .65, roughness: .6, side: THREE.DoubleSide }));
const glowMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: .12, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
const beamMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: .18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
const glowing = m => (m.userData.glow = true, m);
const glowCone = (r, h, mat) => glowing(new THREE.Mesh(new THREE.ConeGeometry(r, h, 16, 1, true).translate(0, -h / 2, 0), mat));
const shirtCache = new Map();
const zoneCache = new Map();
const zoneOf = h => zoneCache.get(h) || zoneCache.set(h, {
  fill: std(new THREE.Color().setHSL(h / 360, .65, .74), { roughness: .9, transparent: true, opacity: .75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
  ring: std(new THREE.Color().setHSL(h / 360, .7, .55), { roughness: .6, polygonOffset: true, polygonOffsetFactor: -2 }) }).get(h);
const shirtOf = h => shirtCache.get(h) || shirtCache.set(h, std(new THREE.Color().setHSL(h / 360, .72, .58), { roughness: .7 })).get(h);
const coats = [0xfacc15, 0x38bdf8, 0xf472b6, 0x4ade80].map(c => std(c, { roughness: .18, metalness: .1, side: THREE.DoubleSide }));
const soaked = [M.ground, M.meadow, M.field, M.apron, M.drive, M.base, M.asphalt, M.curb, M.earth, M.grass].map(m => ({ m, dry: m.color.clone() }));
const sky = { clear: new THREE.Color(), wet: 0, rain: 0, wind: 0 };

const mesh = (geo, mat, x = 0, y = 0, z = 0, shadow = true) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  if (shadow) m.castShadow = m.receiveShadow = true; return m;
};

const ARM_UP = .14, ARM_FORE = .14, ARM_REACH = ARM_UP + ARM_FORE - .004;
const _ikD = new THREE.Vector3(), _ikU = new THREE.Vector3(), _ikV = new THREE.Vector3(),
  _ikA = new THREE.Vector3(), _ikB = new THREE.Vector3(), _ikT = new THREE.Vector3(),
  _DOWN = new THREE.Vector3(0, -1, 0), _qA = new THREE.Quaternion(), _qB = new THREE.Quaternion(), _qI = new THREE.Quaternion();
const POLE_L = new THREE.Vector3(.95, -.3, -.25), POLE_R = new THREE.Vector3(-.95, -.3, -.25);
function reach(c, left, target) {
  const a = left ? c.armL : c.armR, el = left ? c.elbowL : c.elbowR, pole = left ? POLE_L : POLE_R;
  _ikD.subVectors(target, a.position);
  const raw = _ikD.length(), d = Math.min(Math.max(raw, .06), ARM_REACH);
  _ikU.copy(raw < 1e-4 ? _DOWN : _ikD).normalize();
  const cos = Math.min(Math.max((ARM_UP * ARM_UP + d * d - ARM_FORE * ARM_FORE) / (2 * ARM_UP * d), -1), 1);
  _ikV.copy(pole).addScaledVector(_ikU, -pole.dot(_ikU));
  if (_ikV.lengthSq() < 1e-5) { _ikV.set(left ? 1 : -1, 0, -.5); _ikV.addScaledVector(_ikU, -_ikV.dot(_ikU)); }
  _ikV.normalize();
  _ikA.copy(_ikU).multiplyScalar(cos).addScaledVector(_ikV, Math.sqrt(Math.max(0, 1 - cos * cos))).normalize();
  _ikB.copy(_ikU).multiplyScalar(d).addScaledVector(_ikA, -ARM_UP).normalize();
  _qA.setFromUnitVectors(_DOWN, _ikA); a.quaternion.copy(_qA);
  el.quaternion.copy(_qB.setFromUnitVectors(_DOWN, _ikB).premultiply(_qI.copy(_qA).invert()));
}
const gripIn = (c, obj) => c.body.worldToLocal(obj.getWorldPosition(_ikT));

const rrect = (w, d, r, s = new THREE.Shape()) => { const hw = w / 2, hd = d / 2;
  s.moveTo(-hw + r, -hd); s.lineTo(hw - r, -hd); s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r); s.quadraticCurveTo(hw, hd, hw - r, hd); s.lineTo(-hw + r, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - r); s.lineTo(-hw, -hd + r); s.quadraticCurveTo(-hw, -hd, -hw + r, -hd); return s; };
function roundedTile(w, d, thick, r) {
  const g = new THREE.ExtrudeGeometry(rrect(w, d, r), { depth: thick, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: .05, bevelThickness: .05 });
  g.rotateX(Math.PI / 2); return g;
}

const lotDepth = rows => APRON + rows * CELL_Z + BACK;
function buildLot(d, dir, vacant, h) {
  const w = LOT_W, g = new THREE.Group(), front = -dir * d / 2, back = dir * d / 2;
  const gate = dir * (w / 2 - GATE_IN), lm = h == null ? null : lotMatOf(h);
  g.add(mesh(roundedTile(w, d, .12, .22), vacant ? M.meadow : M.ground, 0, .05, 0));
  if (lm) g.add(mesh(roundedTile(w + .5, d + .5, .08, .45), M.ink, 0, .03, 0), mesh(roundedTile(w + .32, d + .32, .08, .36), lm.band, 0, .045, 0));

  g.add(box(w - .16, .012, APRON - .1, M.apron, 0, .104, front + dir * APRON / 2));
  g.add(box(DRIVE_W - .2, .014, 2.7, M.drive, gate, .106, front + dir * 1.37));
  for (const k of [-.24, .24]) g.add(box(.09, .016, 2.5, M.apron, gate + k, .107, front + dir * 1.3, false));

  const fz = front + dir * .08;
  const rail = (a, b) => {
    if (!lm) {
      for (let i = 0, n = Math.ceil((b - a) / .9); i <= n; i++) g.add(mesh(new THREE.CylinderGeometry(.028, .032, .26, 8), M.white, a + (b - a) * i / n, .23, fz));
      for (const y of [.22, .32]) g.add(box(b - a, .028, .022, M.orange, (a + b) / 2, y, fz, false));
      return;
    }
    for (let i = 0, n = Math.ceil((b - a) / .6); i <= n; i++) {
      const x = a + (b - a) * i / n;
      g.add(mesh(new THREE.CapsuleGeometry(.07, .2, 4, 12), i % 2 ? M.white : lm.band, x, .27, fz), ball(.045, M.yellow, x, .44, fz, false));
    }
    for (const y of [.22, .32]) g.add(mesh(new THREE.CylinderGeometry(.03, .03, b - a, 10).rotateZ(Math.PI / 2), lm.deep, (a + b) / 2, y, fz, false));
  };
  for (const [a, b] of [[-w / 2 + .14, gate - DRIVE_W / 2], [gate + DRIVE_W / 2, w / 2 - .14]]) if (b - a > .3) rail(a, b);
  for (const k of [-1, 1]) {
    const x = gate + k * (DRIVE_W / 2 + .02);
    if (lm) g.add(gatePost(lm, dir, x, front + dir * .1));
    else g.add(mesh(new THREE.CylinderGeometry(.055, .065, .56, 10), M.orange, x, .38, front + dir * .1), ball(.066, M.beacon, x, .71, front + dir * .1, false));
  }

  const bz = back - dir * .36;
  g.add(mesh(new THREE.BoxGeometry(w - .55, .11, .46), M.curb, 0, .13, bz));
  g.add(mesh(new THREE.BoxGeometry(w - .75, .05, .32), M.grass, 0, .19, bz + dir * .02));

  const bar = barricade(); bar.position.set(-w / 2 + .78, .1, back - dir * .94); g.add(bar);
  g.add(cone(gate - dir * (DRIVE_W / 2 + .35), front + dir * 1.2, .2));

  g.userData = { w, d, dir, front, bar, particles: [], flyT: 0 };
  if (lm) { flagPole(g, lm, -dir * (w / 2 - .22), fz); bunting(g, gate - DRIVE_W / 2 - .02, gate + DRIVE_W / 2 + .02, POST_H + .5, front + dir * .1); }
  return g;
}
const POST_H = 1.7, POLE_H = 2.6;
function gatePost(lm, dir, x, z) {
  const p = new THREE.Group(), out = -dir; p.position.set(x, .1, z);
  p.add(mesh(new THREE.CylinderGeometry(.3, .34, .16, 20), M.ink, 0, .08, 0), mesh(new THREE.CapsuleGeometry(.2, POST_H - .2, 6, 20), lm.band, 0, POST_H / 2, 0));
  for (const y of [.45, .85, 1.25]) p.add(mesh(new THREE.CylinderGeometry(.208, .208, .16, 20), M.white, 0, y, 0, false));
  p.add(mesh(new THREE.CylinderGeometry(.28, .22, .12, 20), M.ink, 0, POST_H + .05, 0), ball(.26, M.beacon, 0, POST_H + .3, 0, false));
  for (const k of [-1, 1]) p.add(ball(.04, M.eye, k * .09, POST_H + .34, out * .235, false), ball(.045, M.blush, k * .16, POST_H + .25, out * .2, false));
  p.add(mesh(new THREE.TorusGeometry(.05, .016, 6, 12, Math.PI), M.mouth, 0, POST_H + .27, out * .25, false).rotateZ(Math.PI));
  return p;
}
function flagPole(g, lm, x, z) {
  g.add(mesh(new THREE.CylinderGeometry(.06, .075, POLE_H, 12), M.white, x, .1 + POLE_H / 2, z), mesh(new THREE.CylinderGeometry(.16, .18, .12, 14), M.ink, x, .16, z),
    ball(.11, M.yellow, x, POLE_H + .2, z, false));
  const pen = new THREE.Group(), tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(.75, -.2), new THREE.Vector2(0, -.42)]);
  pen.position.set(x, POLE_H + .05, z); pen.scale.x = -Math.sign(x); pen.add(mesh(new THREE.ShapeGeometry(tri), lm.deep, .06, 0, 0, false)); g.add(pen);
  (g.userData.sway ||= []).push({ crown: pen, ph: x });
}
function bunting(g, xa, xb, y, z) {
  const at = t => V(lerp(xa, xb, t), y - .28 * 4 * t * (1 - t), z), n = 5, sway = g.userData.sway ||= [];
  const flagGeo = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-.13, 0), new THREE.Vector2(.13, 0), new THREE.Vector2(0, -.3)]));
  g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => at(i / 8))), 24, .022, 6), M.ink, 0, 0, 0, false));
  for (let i = 0; i < n; i++) {
    const f = new THREE.Group(); f.position.copy(at((i + .5) / n)); f.add(mesh(flagGeo, BUNTING[i % BUNTING.length], 0, 0, 0, false));
    g.add(f); sway.push({ crown: f, ph: i * .9 });
  }
}
function paintName(g, text) {
  const { dir, front } = g.userData, n = nameSign(text, NAME_MAX_W);
  n.position.set(dir * 1.4, .12, front - dir * WALK_HALF); g.add(n); S.signs.push(n);
}
const TASK_W = 1.6, TASK_H = 1.1, TASK_LIFT = .5, TASK_R = .22;
let taskFace = null;
function roundRect(x, l, t, w, h, r) { x.beginPath(); x.roundRect(l, t, w, h, r); }
function taskTexture() {
  if (taskFace) return taskFace;
  const W = 448, H = 308, ink = '#4a2c17', cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = cv.getContext('2d');
  x.lineJoin = 'round'; x.textAlign = 'center'; x.textBaseline = 'middle';
  roundRect(x, 6, 6, W - 12, H - 12, 64); x.fillStyle = '#fff4dc'; x.fill(); x.lineWidth = 10; x.strokeStyle = ink; x.stroke();
  roundRect(x, 58, 22, W - 116, 70, 35); x.fillStyle = '#ff7b29'; x.fill(); x.lineWidth = 7; x.stroke();
  x.fillStyle = '#ffb27a'; roundRect(x, 82, 32, W - 164, 14, 7); x.fill();
  x.font = '900 42px system-ui, sans-serif'; x.lineWidth = 8; x.strokeText('GIAO VIỆC', W / 2, 60, W - 150); x.fillStyle = '#fff'; x.fillText('GIAO VIỆC', W / 2, 60, W - 150);
  x.save(); x.translate(128, 190); x.rotate(-.1);
  roundRect(x, -62, -66, 124, 146, 20); x.fillStyle = '#7dd3fc'; x.fill(); x.lineWidth = 7; x.stroke();
  roundRect(x, -30, -80, 60, 28, 12); x.fillStyle = '#fbbf24'; x.fill(); x.stroke();
  x.fillStyle = ink; for (const ex of [-22, 22]) { x.beginPath(); x.ellipse(ex, -6, 9, 12, 0, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = '#fff'; for (const ex of [-19, 25]) { x.beginPath(); x.arc(ex, -11, 4, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = '#ff8fa3'; for (const ex of [-40, 40]) { x.beginPath(); x.ellipse(ex, 14, 11, 7, 0, 0, Math.PI * 2); x.fill(); }
  x.beginPath(); x.arc(0, 14, 13, .15 * Math.PI, .85 * Math.PI); x.lineWidth = 6; x.lineCap = 'round'; x.stroke();
  x.lineWidth = 6; for (const y of [48, 64]) { x.beginPath(); x.moveTo(-34, y); x.lineTo(34, y); x.stroke(); }
  x.restore();
  x.beginPath(); x.arc(320, 172, 64, 0, Math.PI * 2); x.fillStyle = '#4ade80'; x.fill(); x.lineWidth = 8; x.stroke();
  x.beginPath(); x.arc(304, 150, 18, 0, Math.PI * 2); x.fillStyle = 'rgba(255,255,255,.55)'; x.fill();
  x.lineCap = 'round'; x.lineWidth = 26; x.strokeStyle = ink;
  x.beginPath(); x.moveTo(290, 174); x.lineTo(350, 174); x.moveTo(320, 144); x.lineTo(320, 204); x.stroke();
  x.lineWidth = 14; x.strokeStyle = '#fff'; x.stroke();
  x.font = '900 30px system-ui, sans-serif'; x.fillStyle = ink; x.fillText('session mới', 320, 266, 170);
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  return taskFace = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: .5 });
}
function roundFrame(w, h, r) {
  const sh = new THREE.Shape();
  sh.moveTo(-w / 2 + r, -h / 2); sh.lineTo(w / 2 - r, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  sh.lineTo(w / 2, h / 2 - r); sh.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); sh.lineTo(-w / 2 + r, h / 2);
  sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); sh.lineTo(-w / 2, -h / 2 + r); sh.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return new THREE.ExtrudeGeometry(sh, { depth: .06, bevelEnabled: true, bevelThickness: .04, bevelSize: .04, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -.03);
}
function addTaskBoard(g, s) {
  const { w, dir, front } = g.userData, b = new THREE.Group(), panel = new THREE.Group();
  b.position.set(-dir * (w / 2 - 1.1), .1, front + dir * .5); b.rotation.y = dir > 0 ? Math.PI : 0;
  for (const k of [-1, 1]) {
    const px = k * TASK_W * .36, top = TASK_LIFT + TASK_H * .55;
    b.add(mesh(new THREE.CylinderGeometry(.075, .09, top, 12), M.crate, px, top / 2, -.07),
      mesh(new THREE.SphereGeometry(.12, 16, 12), M.yellow, px, top + .02, -.07),
      mesh(new THREE.CylinderGeometry(.16, .19, .1, 14), M.concrete, px, .05, -.07));
  }
  panel.position.y = TASK_LIFT + TASK_H / 2; b.add(panel);
  panel.add(mesh(roundFrame(TASK_W + .16, TASK_H + .16, TASK_R + .06), M.wood, 0, 0, 0));
  for (const side of [1, -1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(TASK_W, TASK_W * 308 / 448), taskTexture());
    face.position.z = side * .075; face.rotation.y = side > 0 ? 0 : Math.PI; panel.add(face);
  }
  const hat = new THREE.Group(); hat.position.set(TASK_W * .32, TASK_H / 2 + .12, 0); hat.rotation.z = -.22;
  hat.add(mesh(new THREE.SphereGeometry(.17, 18, 12, 0, Math.PI * 2, 0, Math.PI * .52), M.hat), mesh(new THREE.BoxGeometry(.04, .035, .24), M.hat, 0, .155, 0));
  const brim = mesh(new THREE.CylinderGeometry(.18, .19, .022, 18), M.hat, 0, .01, .02); brim.scale.z = 1.15; hat.add(brim); panel.add(hat);
  const hit = mesh(new THREE.BoxGeometry(TASK_W + .3, TASK_LIFT + TASK_H + .3, .5), M.hit, 0, (TASK_LIFT + TASK_H + .3) / 2, 0, false);
  hit.userData.task = { s, panel }; b.add(hit); g.add(b);
  return hit;
}
function buildVacant(slot) {
  const d = lotDepth(1), g = buildLot(d, slotDir(slot), true), rnd = seeded('trống' + slot), w = LOT_W - 1.6;
  for (let i = 0; i < 26; i++) g.add(mesh(new THREE.ConeGeometry(.07 + rnd() * .06, .15 + rnd() * .14, 6), M.tuft, (rnd() - .5) * w, .17, (rnd() - .5) * (d - 2.2), false));
  for (let i = 0; i < 5; i++) { const st = mesh(new THREE.DodecahedronGeometry(.1 + rnd() * .14, 0), M.stone, (rnd() - .5) * w, .14, (rnd() - .5) * (d - 2.2)); st.rotation.set(rnd() * 3, rnd() * 3, 0); g.add(st); }
  for (let i = 0; i < 9; i++) g.add(ball(.045, M.flower, (rnd() - .5) * w, .13, (rnd() - .5) * (d - 2.2), false));
  const pile = ball(.5, M.soil, 1.6, .1, 0); pile.scale.set(1.2, .5, 1); g.add(pile);
  const pallet = brickStack(); pallet.position.set(-1.4, .1, .1); pallet.rotation.y = .4; g.add(pallet);
  park(g, d, slotDir(slot), seeded('vườn' + slot));
  for (const [x, z] of PARK_BEDS) { const bed = new THREE.Group(); bed.position.set(x, .11, slotDir(slot) * z); bed.scale.setScalar(.65); TOWN.flowers(bed, rnd); g.add(bed); }
  parkLife(g, slot);
  return g;
}

const PARK_BEDS = [[-1.7, 1.45], [4.2, .15]];
const PARK_TREES = [[-4.9, 2.1], [-3.2, 2.45], [-.9, 2.15], [3.5, 2.35], [5.1, 1.5], [-5.15, -.35], [4.65, -.9]];
function park(g, d, dir, rnd) {
  for (const [x, z] of PARK_TREES) GARDEN.plant(g, x + (rnd() - .5) * .4, .1, dir * (z + (rnd() - .5) * .3), rnd, { size: 1.4 });
  for (let i = 0; i < 9; i++) GARDEN.bush(g, (rnd() - .5) * (LOT_W - 1.4), .12, dir * (rnd() - .35) * (d - 2.8), rnd, .8 + rnd() * .5);
  GARDEN.bench(g, 1.2, .11, dir * 2.2, dir > 0 ? Math.PI : 0);
  hedge(g, d, dir, rnd);
}
function hedge(g, d, dir, rnd, clear = []) {
  const z = dir * (d / 2 - .36);
  for (let x = -LOT_W / 2 + .62; x < LOT_W / 2 - .5; x += .5 + rnd() * .45)
    if (!clear.some(([a, b]) => x > a && x < b)) GARDEN.bush(g, x, .21, z, rnd, .9 + rnd() * .3);
}

const PARK_SPOTS = [[-3.9, .9], [-2.4, -.9], [-.1, .75], [.2, -1.15], [2.9, .8], [3.1, -.2], [-3.3, -.1]];
const PARK_BUTTERFLIES = [[-3.8, 1.2], [-1.8, .4], [.4, 1.4], [2.7, .3], [4.2, 1.1]];
function parkLife(g, slot) {
  const { dir } = g.userData, rnd = seeded('thú' + slot), flip = ([x, z]) => [x, dir * z], spots = PARK_SPOTS.map(flip);
  for (const [kind, at, roof] of [['dog', [-4.3, -1.5], M.bar], ['cat', [2.3, -1.75], M.mug]])
    CRITTERS.addPet(g, { id: `${slot}:${kind}`, kind, tone: rnd() * 3 | 0, spots, shelter: CRITTERS.kennel(g, flip(at), roof) });
  CRITTERS.butterflies(g, PARK_BUTTERFLIES.map(flip));
}
function lotLife(g, key, slot, rows) {
  const { d, dir, front, w, hut } = g.userData, rnd = seeded('thú' + key);
  const aisle = front + dir * (APRON + rows * CELL_Z), spots = [-.4, -.22, -.05, .12, .28, .42].map((k, i) => [k * w, aisle + (i % 2 ? .22 : -.12)]);
  const kind = rnd() < .5 ? 'dog' : 'cat', end = hut.position.x + (rnd() < .5 ? -1 : 1) * (HUT_W / 2 + .3), z = hut.position.z - .42;
  const shelter = { path: [[end, aisle], [end, z], [hut.position.x + (rnd() - .5) * (HUT_W - 1.2), z]], y: .12 };
  CRITTERS.addPet(g, { id: `${slot}:${kind}`, kind, tone: rnd() * 3 | 0, spots, shelter });
  CRITTERS.butterflies(g, [-.3, .24].map(k => [k * w, dir * (d / 2 - .4)]));
}
function restingLife(g, slot) {
  const { dir } = g.userData, spots = [[-1.6, -.45], [-.5, -.75], [1.5, -.6], [-1.5, .9]].map(([x, z]) => [x, dir * z]);
  CRITTERS.addPet(g, { id: `${slot}:cat`, kind: 'cat', tone: 0, spots, shelter: CRITTERS.kennel(g, [-1.15, dir * .1], M.mug) });
}

function cone(x, z, rotY) {
  const c = new THREE.Group(); c.position.set(x, .1, z); c.rotation.y = rotY;
  c.add(mesh(new THREE.CylinderGeometry(.2, .22, .055, 16), M.orange, 0, .028, 0));
  c.add(mesh(new THREE.CylinderGeometry(.062, .155, .36, 16), M.orange, 0, .22, 0));
  c.add(mesh(new THREE.CylinderGeometry(.092, .122, .1, 16), M.white, 0, .23, 0, false));
  c.add(mesh(new THREE.SphereGeometry(.062, 12, 10), M.orange, 0, .4, 0, false));
  c.add(mesh(new THREE.SphereGeometry(.046, 12, 10), M.cap, 0, .455, 0, false));
  return c;
}

function streetLamp() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(.09, .12, .09, 14), M.rim, 0, .045, 0));
  g.add(mesh(new THREE.TorusGeometry(.082, .02, 8, 14), M.rim, 0, .1, 0, false).rotateX(Math.PI / 2));
  g.add(mesh(new THREE.CylinderGeometry(.04, .052, 1.3, 12), M.rim, 0, .7, 0));
  const neck = mesh(new THREE.TorusGeometry(.22, .032, 8, 16, Math.PI), M.rim, 0, 1.35, .22);
  neck.rotation.y = -Math.PI / 2; g.add(neck);
  g.add(mesh(new THREE.ConeGeometry(.17, .13, 16), M.rim, 0, 1.33, .44));
  g.add(mesh(new THREE.SphereGeometry(.082, 14, 12), M.bulb, 0, 1.26, .44, false));
  const cone = glowCone(.62, 1.2, glowMat); cone.position.set(0, 1.26, .44); g.add(cone);
  return g;
}

function floodlight() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.Group(); leg.rotation.y = i / 3 * Math.PI * 2; leg.position.y = .3;
    const rod = mesh(new THREE.CylinderGeometry(.022, .022, .4, 8), M.yellow, 0, -.15, .11); rod.rotation.x = -.56; leg.add(rod);
    leg.add(mesh(new THREE.SphereGeometry(.03, 8, 8), M.dark, 0, -.3, .21, false)); g.add(leg);
  }
  g.add(mesh(new THREE.CylinderGeometry(.026, .032, .76, 10), M.yellow, 0, .46, 0));
  g.add(mesh(new THREE.BoxGeometry(.34, .035, .035), M.dark, 0, .84, 0, false));
  for (const lx of [-.11, .11]) {
    const pod = new THREE.Group(); pod.position.set(lx, .88, 0); pod.rotation.x = .55; g.add(pod);
    pod.add(mesh(new THREE.BoxGeometry(.14, .11, .09), M.yellow),
      mesh(new THREE.BoxGeometry(.15, .12, .025), M.dark, 0, 0, .046, false),
      mesh(new THREE.PlaneGeometry(.12, .09), M.bulb, 0, 0, .06, false));
    const beam = glowCone(.34, 1.05, glowMat); beam.rotation.x = -Math.PI / 2; beam.position.z = .06; pod.add(beam);
  }
  return g;
}

function barricade() {
  const b = new THREE.Group(); b.rotation.y = .42;
  for (const lx of [-.38, .38]) {
    b.add(mesh(new THREE.CylinderGeometry(.042, .042, .56, 12), M.dark, lx, .28, 0));
    b.add(mesh(new THREE.BoxGeometry(.13, .045, .25), M.dark, lx, .022, 0));
  }
  for (let i = 0; i < 5; i++) b.add(mesh(new THREE.BoxGeometry(.18, .2, .075), i % 2 ? M.white : M.orange, -.36 + i * .18, .4, 0));
  b.add(mesh(new THREE.CylinderGeometry(.06, .07, .045, 12), M.dark, .34, .52, 0, false));
  b.add(mesh(new THREE.SphereGeometry(.062, 14, 12), M.beacon, .34, .58, 0, false));
  const sign = new THREE.Group(); sign.position.set(-.06, .3, .05);
  for (const hx of [-.07, .07]) sign.add(mesh(new THREE.CylinderGeometry(.008, .008, .05, 8), M.slate, hx, -.02, 0, false));
  sign.add(mesh(new THREE.BoxGeometry(.22, .15, .02), M.yellow, 0, -.1, 0),
    mesh(new THREE.BoxGeometry(.026, .062, .026), M.dark, 0, -.082, .012, false),
    mesh(new THREE.BoxGeometry(.026, .024, .026), M.dark, 0, -.138, .012, false));
  b.add(sign); b.userData.sign = sign;
  return b;
}

function buildJack() {
  const g = new THREE.Group();
  const handle = mesh(new THREE.CylinderGeometry(.028, .028, .42, 12), M.slate, 0, .55, 0); handle.rotation.x = Math.PI / 2; g.add(handle);
  g.add(mesh(new THREE.CylinderGeometry(.115, .1, .28, 16), M.yellow, 0, .39, 0));
  g.add(mesh(new THREE.CylinderGeometry(.068, .048, .15, 14), M.slate, 0, .2, 0));
  const bit = mesh(new THREE.ConeGeometry(.04, .2, 12), M.steel, 0, .08, 0); bit.rotation.x = Math.PI; g.add(bit);
  const gripL = new THREE.Object3D(), gripR = new THREE.Object3D();
  gripL.position.set(0, .55, -.19); gripR.position.set(0, .55, .19); g.add(gripL, gripR);
  g.userData = { bit, gripL, gripR };
  return g;
}

function buildShovel() {
  const g = new THREE.Group();
  const shaft = mesh(new THREE.CylinderGeometry(.024, .024, .64, 12), M.wood); shaft.rotation.x = Math.PI / 2; g.add(shaft);
  const dh = mesh(new THREE.TorusGeometry(.055, .018, 8, 14), M.slate, 0, 0, -.34, false); dh.rotation.x = Math.PI / 2; g.add(dh);
  const scoop = mesh(new THREE.SphereGeometry(.14, 14, 12), M.steel, 0, -.02, .38); scoop.scale.set(1, .25, 1.25); g.add(scoop);
  const dirt = mesh(new THREE.BoxGeometry(.16, .12, .16), M.soil, 0, .045, .38); dirt.rotation.y = .4; dirt.visible = false; g.add(dirt);
  g.userData = { dirt };
  return g;
}

function seeded(key) {
  let h = 2166136261;
  for (const ch of String(key)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return () => { h = Math.imul(h ^ h >>> 15, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
const box = (w, h, d, mat, x, y, z, shadow) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, shadow);
const ball = (r, mat, x, y, z, shadow) => mesh(new THREE.SphereGeometry(r, 12, 10), mat, x, y, z, shadow);
const UP = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, mat, shadow) {
  const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat, 0, 0, 0, shadow);
  m.position.set(...a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
function bricks(list) {
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(.2, .095, .1), M.brick, list.length), o = new THREE.Object3D();
  list.forEach(([x, y, z, ry = 0], i) => { o.position.set(x, y, z); o.rotation.y = ry; o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.castShadow = m.receiveShadow = true; return m;
}

const RIG = createRig({ THREE, M, std, mesh, box, ball, bricks });
const GARDEN = createGarden({ THREE, M, std, mesh, box, rod });
soaked.push(...GARDEN.foliage.map(m => ({ m, dry: m.color.clone() })));

const HOUSE_K = 1.4, SCAFFOLD_OUT = 1.38, CRANE_SPARE_X = 3.4, CRANE_TOP = 5.5, CRANE_INSET = 1.2, CRANE_OVERHANG = .6;
const HW = 1.35, HD = .95;
const HOUSES = [
  function frameHouse(g, rnd) {
    for (const x of [-HW / 2, 0, HW / 2]) for (const z of [-HD / 2, HD / 2]) g.add(box(.09, .62, .09, M.concrete, x, .39, z));
    g.add(box(HW + .12, .08, HD + .12, M.concrete, 0, .74, 0));
    const done = rnd() < .5 ? 4 : 3;
    [[-1, -1], [0, -1], [-1, 1], [1, -1]].slice(0, done).forEach(([i, k]) => {
      const x = i * HW / 2, z = k * HD / 2;
      g.add(box(.09, .42, .09, M.concrete, x, .99, z));
      for (const o of [-.025, .025]) g.add(rod([x + o, 1.2, z + o], [x + o * 2.2, 1.36, z - o], .008, M.rebar, false));
    });
    g.add(box(HW / 2 + .1, .07, .09, M.concrete, -HW / 4, 1.19, -HD / 2));
    for (const x of [-HW / 4, HW / 4]) { g.add(rod([x, .02, 0], [x, .7, 0], .014, M.steel), box(.07, .012, .07, M.steel, x, .008, 0, false)); g.add(rod([x, .12, 0], [x + .1, .02, .12], .007, M.steel, false)); }
    for (let i = 0; i < 6; i++) g.add(rod([-HW / 2 + .06 + i * .22, .79, -HD / 2 + .05], [-HW / 2 + .06 + i * .22, .79, HD / 2 - .05], .007, M.rebar, false));
    for (let i = 0; i < 4; i++) g.add(rod([-HW / 2 + .05, .8, -HD / 2 + .08 + i * .26], [HW / 2 - .05, .8, -HD / 2 + .08 + i * .26], .007, M.rebar, false));
    const bk = mesh(new THREE.CylinderGeometry(.07, .055, .1, 12), M.yellow, HW / 2 - .15, .84, HD / 2 - .15); g.add(bk, mesh(new THREE.CylinderGeometry(.062, .062, .01, 12), M.concrete, HW / 2 - .15, .885, HD / 2 - .15, false));
    for (let i = 0; i < 5; i++) g.add(rod([HW / 2 + .1, .02 + i * .004, -.3 + i * .015], [HW / 2 + .1, .02, .25], .008, M.rebar, false));
    g.add(box(.5, .015, .035, M.plank, -HW / 4, .8, HD / 2 + .1, false));
    const wall = [];
    for (let r = 0; r < 4; r++) for (let i = 0; i < 3 - (r > 1); i++) wall.push([-HW / 2 + .15 + i * .21 + (r % 2) * .1, .13 + r * .1, -HD / 2]);
    g.add(bricks(wall), ball(.05, M.win, .32, .64, 0, false), rod([.32, .7, 0], [.32, .66, 0], .006, M.dark, false));
  },
  function brickHouse(g, rnd) {
    const wall = [], N = 6;
    for (let i = 0; i < N; i++) {
      const x = -HW / 2 + .12 + i * .22;
      for (let r = 0, n = 6 + (rnd() * 4 | 0); r < n; r++) if (!((i === 2 || i === 3) && r > 1 && r < 5)) wall.push([x, .13 + r * .1, -HD / 2]);
      for (let r = 0, n = 2 + (rnd() * 2 | 0); r < n; r++) if (i !== 1 && i !== 2) wall.push([x, .13 + r * .1, HD / 2]);
    }
    for (const side of [-1, 1]) for (let i = 0; i < 4; i++)
      for (let r = 0, n = 7 - i - (rnd() * 2 | 0); r < n; r++) wall.push([side * HW / 2, .13 + r * .1, -HD / 2 + .15 + i * .21, Math.PI / 2]);
    g.add(bricks(wall), box(.42, .29, .03, M.win, -.01, .38, -HD / 2, false), box(.5, .035, .13, M.plank, -.01, .545, -HD / 2));
    for (const x of [-.23, .21]) g.add(box(.03, .3, .045, M.plank, x, .38, -HD / 2 + .01, false));
    g.add(box(.54, .045, .12, M.concrete, -.01, .6, -HD / 2), box(.015, .29, .02, M.plank, -.01, .38, -HD / 2 + .02, false), box(.42, .015, .02, M.plank, -.01, .38, -HD / 2 + .02, false));
    for (const x of [-.44, -.01]) g.add(box(.045, .38, .06, M.plank, x, .29, HD / 2));
    g.add(box(.5, .045, .06, M.plank, -.225, .5, HD / 2));
    const loose = []; for (let i = 0; i < 5; i++) loose.push([HW / 2 + .1 + rnd() * .1, .05, -.3 + rnd() * .6, rnd() * 3]); g.add(bricks(loose));
    g.add(box(.26, .03, .2, M.plank, -HW / 2 - .16, .015, HD / 2 - .2), box(.2, .025, .15, M.sand, -HW / 2 - .16, .04, HD / 2 - .2, false), rod([-HW / 2 - .1, .06, HD / 2 - .15], [-HW / 2 - .02, .1, HD / 2 - .05], .008, M.steel, false));
  },
  function roofHouse(g) {
    g.add(box(HW, .68, HD, M.plaster, 0, .42, 0));
    g.add(box(.24, .4, .02, M.dark, -.34, .28, HD / 2 + .005, false));
    for (const x of [.1, .43]) g.add(box(.22, .22, .02, M.win, x, .46, HD / 2 + .008, false), box(.26, .03, .05, M.plank, x, .34, HD / 2 + .015, false));
    const top = 1.14, eave = .77;
    for (const x of [-HW / 2 + .04, -.22, .22, HW / 2 - .04])
      g.add(rod([x, eave, -HD / 2 - .08], [x, top, 0], .022, M.plank), rod([x, top, 0], [x, eave, HD / 2 + .08], .022, M.plank));
    g.add(rod([-HW / 2, top, 0], [HW / 2, top, 0], .026, M.plank));
    const len = Math.hypot(HD / 2 + .08, top - eave), a = Math.atan2(top - eave, HD / 2 + .08);
    const slope = (k, x, w) => { const m = box(w, .04, len, M.roof, x, (top + eave) / 2 + .025, k * (HD / 2 + .08) / 2); m.rotation.x = k * a; g.add(m); };
    slope(-1, 0, HW + .12); slope(1, -HW / 4 - .03, HW / 2);
    const onSlope = (k, t, x, w, mat) => { const m = box(w, .02, .03, mat, x, top - (top - eave) * t + .05, k * (HD / 2 + .08) * t); m.rotation.x = k * a; g.add(m); };
    for (let j = 1; j <= 7; j++) { onSlope(-1, j / 8, 0, HW + .12, M.bar); onSlope(1, j / 8, -HW / 4 - .03, HW / 2, M.bar); onSlope(1, j / 8, HW / 4 + .03, HW / 2 - .06, M.plank); }
    g.add(box(HW + .16, .035, .04, M.plank, 0, eave - .005, -HD / 2 - .1, false), box(HW + .16, .035, .04, M.plank, 0, eave - .005, HD / 2 + .1, false));
    g.add(box(.14, .3, .14, M.brick, HW / 2 - .22, 1.05, -.18), box(.18, .04, .18, M.concrete, HW / 2 - .22, 1.22, -.18));
    for (const x of [.1, .43]) g.add(box(.03, .24, .03, M.plank, x - .12, .46, HD / 2 + .02, false), box(.03, .24, .03, M.plank, x + .12, .46, HD / 2 + .02, false), box(.26, .025, .03, M.plank, x, .58, HD / 2 + .02, false));
    g.add(box(.3, .44, .03, M.plank, -.34, .28, HD / 2 + .004, false), box(.03, .02, .02, M.beacon, -.24, .28, HD / 2 + .03, false));
    for (const x of [-HW / 2 - .13, -HW / 2 - .03]) g.add(rod([x, 0, HD / 2 + .12], [x + .02, .95, HD / 2 - .02], .012, M.wood, false));
    for (let i = 1; i < 7; i++) g.add(rod([-HW / 2 - .13 + .002 * i, i * .13, HD / 2 + .12 - i * .016], [-HW / 2 - .03 + .002 * i, i * .13, HD / 2 + .12 - i * .016], .008, M.wood, false));
  },
];

function mixer() {
  const g = new THREE.Group();
  for (const z of [-.15, .15]) {
    g.add(rod([-.24, .03, z], [-.04, .36, z], .02, M.slate), rod([.2, .1, z], [-.04, .36, z], .02, M.slate), rod([-.24, .1, z], [.2, .1, z], .018, M.slate));
    const wheel = mesh(new THREE.CylinderGeometry(.095, .095, .06, 16).rotateX(Math.PI / 2), M.dark, .2, .095, z * 1.3);
    g.add(wheel, ball(.032, M.curb, .2, .095, z * 1.55, false));
  }
  g.add(box(.15, .15, .16, M.rig, -.2, .2, 0));
  const tilt = new THREE.Group(); tilt.position.set(0, .42, 0); tilt.rotation.z = -.7; g.add(tilt);
  const drum = new THREE.Group(); tilt.add(drum);
  const shell = [[0, -.19], [.13, -.18], [.2, -.05], [.2, .04], [.12, .2]].map(([x, y]) => new THREE.Vector2(x, y));
  drum.add(mesh(new THREE.LatheGeometry(shell, 18), M.rig));
  drum.add(mesh(new THREE.TorusGeometry(.12, .018, 8, 18).rotateX(Math.PI / 2), M.slate, 0, .2, 0, false), mesh(new THREE.CircleGeometry(.11, 18).rotateX(-Math.PI / 2), M.dark, 0, .185, 0, false));
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; drum.add(rod([Math.cos(a) * .2, -.06, Math.sin(a) * .2], [Math.cos(a + .7) * .15, .15, Math.sin(a + .7) * .15], .014, M.slate, false)); }
  const sand = mesh(new THREE.ConeGeometry(.24, .2, 12), M.sand, .5, .1, .12); g.add(sand);
  g.userData = { drum };
  return g;
}

function wheelbarrow() {
  const g = new THREE.Group();
  const tray = mesh(new THREE.CylinderGeometry(.2, .13, .15, 4).rotateY(Math.PI / 4), M.mug, .02, .23, 0); tray.scale.set(1.35, 1, 1); g.add(tray);
  const heap = ball(.13, M.sand, .02, .3, 0); heap.scale.set(1.35, .55, .95); g.add(heap);
  const wheel = new THREE.Group(); wheel.position.set(.25, .085, 0);
  wheel.add(mesh(new THREE.CylinderGeometry(.085, .085, .055, 16).rotateX(Math.PI / 2), M.dark), ball(.028, M.curb, 0, 0, .035, false), box(.11, .018, .062, M.curb, 0, 0, 0, false));
  g.add(wheel);
  for (const z of [-.11, .11]) g.add(rod([.25, .09, z * .4], [-.14, .19, z], .014, M.slate), rod([-.14, .19, z], [-.38, .26, z * 1.25], .014, M.slate),
    rod([-.38, .26, z * 1.25], [-.46, .275, z * 1.3], .022, M.dark, false), rod([-.12, .19, z], [-.15, 0, z * 1.15], .014, M.slate));
  const grips = [-1, 1].map(k => { const o = new THREE.Object3D(); o.position.set(-.42, .268, k * .14); g.add(o); return o; });
  g.userData = { wheel, heap, grips };
  return g;
}

function brickStack() {
  const g = new THREE.Group(), list = [];
  for (let r = 0; r < 3; r++) for (let i = 0; i < 2 - (r === 2); i++) for (let k = 0; k < 2; k++) list.push([-.11 + i * .215, .11 + r * .1, -.056 + k * .112]);
  g.add(box(.5, .05, .3, M.plank, 0, .025, 0), bricks(list));
  const foot = [.52, .02, .08], head = [.17, .62, .02];
  g.add(rod(foot, head, .018, M.bar), rod(head, [.09, .66, .01], .018, M.bar), rod([.09, .66, .01], [.07, .61, .01], .012, M.bar, false), rod(foot, [.58, .008, .1], .012, M.steel, false));
  return g;
}

function houseOf(key, roll) {
  let seen = {}; try { seen = JSON.parse(localStorage.getItem('siteHouses')) || {}; } catch {}
  if (!HOUSES[seen[key]]) {
    const used = HOUSES.map((_, i) => Object.values(seen).filter(v => v === i).length), pool = used.flatMap((n, i) => n === Math.min(...used) ? [i] : []);
    seen[key] = pool[roll * pool.length | 0]; try { localStorage.setItem('siteHouses', JSON.stringify(seen)); } catch {}
  }
  return HOUSES[seen[key]];
}

const HUT_SEATS = 4, SEAT_GAP = .75, HUT_W = HUT_SEATS * SEAT_GAP + .75, TABLE = .4;
const seatX = i => (i - (HUT_SEATS - 1) / 2) * SEAT_GAP - TABLE / 2;
const HUT_BACK = -.62, HUT_FRONT = .2, RIDGE = { y: 2.08, z: -.35 }, EAVE = { y: 1.65, half: .6 };
function restHut() {
  const g = new THREE.Group(), w = HUT_W / 2, mid = (HUT_BACK + HUT_FRONT) / 2;
  g.add(box(HUT_W + .16, .02, 1.12, M.plank, 0, .008, mid, false));
  for (let i = 1; i < 6; i++) g.add(box(HUT_W + .16, .004, .012, M.crate, 0, .019, HUT_BACK - .15 + i * .187, false));
  for (const x of [-w, w]) for (const z of [HUT_BACK, HUT_FRONT]) {
    g.add(rod([x, 0, z], [x, 1.75, z], .038, M.bamboo), box(.13, .05, .13, M.stone, x, .025, z, false));
    for (const y of [.45, .95, 1.4]) g.add(mesh(new THREE.CylinderGeometry(.045, .045, .025, 8), M.wood, x, y, z, false));
  }
  for (let x = -w + .14; x < w - .1; x += .15) g.add(rod([x, .02, HUT_BACK], [x, .55, HUT_BACK], .017, M.bamboo, false));
  for (const y of [.2, .56]) g.add(rod([-w, y, HUT_BACK], [w, y, HUT_BACK], .022, M.wood, false));
  for (const x of [-w, w]) g.add(rod([x, .42, HUT_BACK], [x, .42, HUT_FRONT], .022, M.wood, false), rod([x, .02, HUT_BACK], [x, .42, HUT_FRONT], .012, M.bamboo, false));
  for (const z of [HUT_BACK, HUT_FRONT]) g.add(rod([-w - .05, 1.63, z], [w + .05, 1.63, z], .028, M.bamboo));
  const rise = RIDGE.y - EAVE.y, len = Math.hypot(EAVE.half, rise) + .04, a = Math.atan2(rise, EAVE.half), span = HUT_W + .36;
  for (const k of [-1, 1]) {
    const slope = new THREE.Group(); slope.position.set(0, (RIDGE.y + EAVE.y) / 2, RIDGE.z + k * EAVE.half / 2); slope.rotation.x = k * a; g.add(slope);
    slope.add(box(span, .05, len, M.thatch, 0, 0, 0));
    for (let i = 0; i < 3; i++) slope.add(box(span + .02 + i * .015, .03, len / 3 + .03, i % 2 ? M.thatch : M.straw, 0, .062 - i * .008, k * (i - 1) * len / 3));
  }
  const fringe = new THREE.InstancedMesh(new THREE.ConeGeometry(.045, .13, 5).rotateX(Math.PI), M.straw, 2 * 44), o = new THREE.Object3D();
  for (let i = 0; i < fringe.count; i++) {
    const n = i % 44, k = i < 44 ? -1 : 1;
    o.position.set(-span / 2 + .04 + n * (span - .08) / 43, EAVE.y - .05 - (n % 3) * .012, RIDGE.z + k * (EAVE.half + .02)); o.updateMatrix(); fringe.setMatrixAt(i, o.matrix);
  }
  fringe.castShadow = true; g.add(fringe);
  g.add(rod([-span / 2 - .06, RIDGE.y + .07, RIDGE.z], [span / 2 + .06, RIDGE.y + .07, RIDGE.z], .045, M.bamboo));
  for (const x of [-w - .12, w + .12]) for (const k of [-1, 1])
    g.add(rod([x, EAVE.y, RIDGE.z + k * EAVE.half * .95], [x, RIDGE.y + .2, RIDGE.z - k * .15], .018, M.wood, false));
  const bench = HUT_W - TABLE - .22, bx = -TABLE / 2;
  g.add(box(bench, .05, .3, M.crate, bx, .115, -.04), box(bench - .08, .008, .26, M.straw, bx, .144, -.04, false));
  for (const x of [-bench / 2 + .1, 0, bench / 2 - .1]) g.add(box(.07, .1, .26, M.wood, bx + x, .05, -.04));
  const tx = w - .27;
  g.add(box(.34, .035, .34, M.wood, tx, .22, 0), box(.07, .2, .07, M.crate, tx, .11, 0));
  g.add(mesh(new THREE.CylinderGeometry(.052, .052, .17, 12), M.flask, tx - .04, .325, -.05), mesh(new THREE.CylinderGeometry(.042, .052, .04, 12), M.white, tx - .04, .43, -.05, false));
  for (const [x, z] of [[.09, .02], [.02, .1]]) g.add(mesh(new THREE.CylinderGeometry(.034, .029, .06, 10), M.mug, tx + x, .27, z, false));
  const hat = mesh(new THREE.ConeGeometry(.2, .11, 18), M.straw, w - .3, .78, HUT_BACK + .05); hat.rotation.x = Math.PI / 2; g.add(hat);
  g.add(rod([w - .3, .8, HUT_BACK], [w - .3, 1.63, HUT_BACK], .005, M.dark, false));
  const lx = -w + .2;
  g.add(rod([lx, 1.63, HUT_FRONT], [lx, 1.49, HUT_FRONT], .006, M.dark, false), ball(.07, M.bulb, lx, 1.42, HUT_FRONT, false),
    box(.09, .025, .09, M.dark, lx, 1.49, HUT_FRONT, false), box(.06, .02, .06, M.dark, lx, 1.35, HUT_FRONT, false));
  return g;
}

function addYard(g, w, d, key, side) {
  const { dir } = g.userData, rnd = seeded(key), s = side || (rnd() < .5 ? -1 : 1);
  const z = dir * (d / 2 - (dir > 0 ? 1.15 : 1.55));
  if (!side) g.userData.bar.position.x = -s * (w / 2 - .7);
  const put = (o, x, dz, ry = 0) => { o.position.set(x, .1, z - dir * dz); o.rotation.y = ry; g.add(o); return o; };
  const house = put(new THREE.Group(), s * (w / 2 - 1.9), 0);
  house.add(box(HW + .16, .07, HD + .16, M.base, 0, .035, 0));
  houseOf(key, rnd())(house, rnd);
  house.scale.set(HOUSE_K, HOUSE_K * (dir > 0 ? .85 : 1), HOUSE_K);
  put(RIG.scaffold(), house.position.x + s * SCAFFOLD_OUT, 0, s > 0 ? 0 : Math.PI);
  const cr = put(RIG.crane(), side ? CRANE_SPARE_X : s * (w / 2 - 3.45), -.5);
  const base = Math.atan2(dir * .5, house.position.x - cr.position.x); cr.userData.set(base, 1.9, .95);
  const mx = put(mixer(), -s * (w / 2 - 1.5), .15, s > 0 ? Math.PI + .35 : -.35);
  if (side) { put(brickStack(), -s * .62, -.38, rnd() - .5); put(wheelbarrow(), -s * .12, .46, rnd() * 5); }
  else { const hut = g.userData.hut = put(restHut(), -s * .75, 0); hut.position.z = dir * (d / 2 - 1.45); }
  g.userData.works = { crane: cr, drum: mx.userData.drum, base, t: rnd() * 9 };
  const green = seeded('cây' + key);
  for (const [k, size] of [[-s, 1.5], [s, 1.15]]) GARDEN.plant(g, k * (w / 2 - .42), .11, dir * (d / 2 - .38), green, { size });
  if (w === LOT_W) hedge(g, d, dir, green, [[-w / 2, -w / 2 + .9], [w / 2 - .9, w / 2]]);
}

function work(g, dt, busy) {
  const u = g.userData.works; if (!u || !busy) return;
  const t = (u.t += dt);
  u.crane.userData.set(u.base + Math.sin(t * .3) * .8, 1.9 + Math.sin(t * .47) * .75, 1.05 + Math.sin(t * .8) * .3);
  u.drum.rotation.y += 3.4 * dt;
}

function raincoat(c, mat) {
  const parts = [], wear = (parent, m) => { m.visible = false; parent.add(m); parts.push(m); };
  wear(c.body, mesh(new THREE.CylinderGeometry(.228, .295, .39, 18, 1, true), mat, 0, .145, 0));
  wear(c.body, mesh(new THREE.TorusGeometry(.2, .035, 8, 20).rotateX(Math.PI / 2), mat, 0, .335, 0, false));
  for (const [arm, el] of [[c.armL, c.elbowL], [c.armR, c.elbowR]]) {
    wear(arm, mesh(new THREE.CylinderGeometry(.088, .08, ARM_UP + .02, 12), mat, 0, -ARM_UP / 2, 0, false));
    wear(el, mesh(new THREE.CylinderGeometry(.08, .076, ARM_FORE - .02, 12), mat, 0, -ARM_FORE / 2 + .01, 0, false));
  }
  wear(c.head, mesh(new THREE.SphereGeometry(.39, 24, 18, Math.PI * .95, Math.PI * 1.1, Math.PI * .3, Math.PI * .42), mat, 0, .28, -.02, false));
  return parts;
}

function buildStation(s) {
  const h = hue(s.id || s.title), st = new THREE.Group(), shirt = shirtOf(h), zm = zoneOf(h);

  const zone = new THREE.Group(); zone.position.set(ZONE_X, .101, ZONE_Z);
  const fill = mesh(new THREE.ShapeGeometry(rrect(ZONE_W, ZONE_D, .28), 6).rotateX(-Math.PI / 2), zm.fill); fill.castShadow = false; zone.add(fill);
  const ring = rrect(ZONE_W, ZONE_D, .28); ring.holes.push(rrect(ZONE_W - .1, ZONE_D - .1, .23, new THREE.Path()));
  zone.add(mesh(new THREE.ShapeGeometry(ring, 6).rotateX(-Math.PI / 2), zm.ring, 0, .002, 0, false));
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = px * (ZONE_W / 2 - .12), z = pz * (ZONE_D / 2 - .12);
    zone.add(mesh(new THREE.CylinderGeometry(.025, .03, .26, 8), M.white, x, .13, z), mesh(new THREE.SphereGeometry(.05, 10, 8), shirt, x, .28, z)); }
  st.add(zone);

  st.add(mesh(new THREE.BoxGeometry(.38, .14, .32), M.crate, SEAT_X, .17, SEAT_Z - .04));
  const tea = new THREE.Group(); tea.position.set(SEAT_X - .44, .1, SEAT_Z - .12);
  tea.add(mesh(new THREE.BoxGeometry(.24, .16, .24), M.crate, 0, .08, 0));
  tea.add(mesh(new THREE.CylinderGeometry(.055, .055, .2, 14), M.flask, -.04, .26, -.03), mesh(new THREE.CylinderGeometry(.045, .055, .05, 14), M.white, -.04, .385, -.03));
  const mug = new THREE.Group(); mug.position.set(.06, .2, .05);
  mug.add(mesh(new THREE.CylinderGeometry(.045, .038, .075, 14), M.mug), mesh(new THREE.CircleGeometry(.04, 14).rotateX(-Math.PI / 2), M.tea, 0, .033, 0, false));
  tea.add(mug); st.add(tea);

  const pit = new THREE.Group(); pit.position.set(.38, .105, .14);
  const hole = mesh(new THREE.CylinderGeometry(.42, .39, .03, 8), M.soil); hole.scale.set(1.12, 1, .9); hole.castShadow = false; pit.add(hole);
  const pebGeo = new THREE.DodecahedronGeometry(.08, 0);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, p = mesh(pebGeo, M.rim, Math.cos(a) * .45, .03, Math.sin(a) * .37);
    p.scale.set(1.2, .55, 1.1); p.rotation.y = i; pit.add(p); }
  st.add(pit);
  const pile = new THREE.Group(); pile.position.set(.82, .1, -.52);
  for (const [mx, my, mz, mr] of [[0, .11, 0, .23], [-.14, .07, .1, .16], [.15, .07, .08, .17], [.03, .08, -.13, .16]]) {
    const l = mesh(new THREE.SphereGeometry(mr, 12, 10), M.soil, mx, my * .65, mz); l.scale.y = .68; pile.add(l); }
  st.add(pile);

  const c = { root: new THREE.Group() }; c.root.scale.setScalar(WORKER_K);
  c.root.position.set(-.2, .1, .14);
  const leg = x => { const p = new THREE.Group(); p.position.set(x, .24, 0);
    p.add(mesh(new THREE.CylinderGeometry(.085, .078, .18, 14), M.pants, 0, -.08, 0));
    const boot = mesh(new THREE.SphereGeometry(.098, 14, 12), M.boot, 0, -.18, .025); boot.scale.set(.98, .76, 1.28); p.add(boot);
    c.root.add(p); return p; };
  c.legL = leg(.11); c.legR = leg(-.11);

  c.body = new THREE.Group(); c.body.position.set(0, .25, 0); c.root.add(c.body);
  c.body.add(mesh(new THREE.CylinderGeometry(.19, .22, .34, 18), shirt, 0, .17, 0));
  c.body.add(mesh(new THREE.CylinderGeometry(.205, .235, .3, 18), M.vest, 0, .17, 0));
  c.body.add(mesh(new THREE.CylinderGeometry(.224, .232, .055, 18), M.stripe, 0, .12, 0, false));
  for (const sx of [-.09, .09]) c.body.add(mesh(new THREE.BoxGeometry(.042, .28, .43), M.stripe, sx, .18, 0, false));
  c.body.add(mesh(new THREE.BoxGeometry(.075, .29, .05), shirt, 0, .17, .198, false));

  const arm = side => { const p = new THREE.Group(); p.position.set(side * .23, .29, 0);
    p.add(mesh(new THREE.SphereGeometry(.078, 12, 12), shirt, 0, 0, 0, false));
    p.add(mesh(new THREE.CylinderGeometry(.068, .062, ARM_UP, 12), M.skin, 0, -ARM_UP / 2, 0));
    const el = new THREE.Group(); el.position.set(0, -ARM_UP, 0); p.add(el);
    el.add(mesh(new THREE.SphereGeometry(.058, 12, 10), M.skin, 0, 0, 0, false));
    el.add(mesh(new THREE.CylinderGeometry(.062, .056, ARM_FORE, 12), M.skin, 0, -ARM_FORE / 2, 0));
    el.userData.glove = mesh(new THREE.SphereGeometry(.078, 14, 12), M.glove, 0, -ARM_FORE - .02, 0); el.add(el.userData.glove);
    p.userData.elbow = el; c.body.add(p); return p; };
  c.armL = arm(1); c.armR = arm(-1);
  c.elbowL = c.armL.userData.elbow; c.elbowR = c.armR.userData.elbow;
  c.gloveL = c.elbowL.userData.glove; c.gloveR = c.elbowR.userData.glove;
  c.mug = mug; c.cup = mug.clone(); c.cup.position.set(0, -.2, .05); c.cup.scale.setScalar(1.5); c.cup.visible = false; c.elbowR.add(c.cup);

  c.head = new THREE.Group(); c.head.position.set(0, .36, 0); c.body.add(c.head);
  const skull = mesh(new THREE.SphereGeometry(.35, 28, 24), M.skin, 0, .28, 0); skull.scale.set(1.05, .96, 1); c.head.add(skull);
  for (const ex of [-.355, .355]) c.head.add(mesh(new THREE.SphereGeometry(.07, 12, 12), M.skin, ex, .26, 0, false));
  const eye = x => { const e = new THREE.Group(); e.position.set(x, .27, .315);
    const iris = mesh(new THREE.SphereGeometry(.054, 16, 14), M.eye, 0, 0, 0, false); iris.scale.set(.92, 1.14, .45); e.add(iris);
    e.add(mesh(new THREE.SphereGeometry(.02, 10, 10), M.shine, .016, .022, .022, false));
    e.add(mesh(new THREE.SphereGeometry(.009, 8, 8), M.shine, -.014, -.018, .022, false));
    c.head.add(e); return e; };
  c.eyeL = eye(.125); c.eyeR = eye(-.125);
  for (const bx of [-.195, .195]) { const b = mesh(new THREE.SphereGeometry(.05, 12, 10), M.blush, bx, .2, .305, false);
    b.scale.set(1.25, .72, .35); b.rotation.y = bx > 0 ? .35 : -.35; c.head.add(b); }
  c.mouth = mesh(new THREE.TorusGeometry(.036, .011, 8, 16, Math.PI), M.mouth, 0, .195, .338, false);
  c.mouth.rotation.x = Math.PI; c.head.add(c.mouth);
  const tuft = mesh(new THREE.ConeGeometry(.06, .14, 8), M.hair, .05, .42, .32, false); tuft.rotation.set(.7, 0, -.35); c.head.add(tuft);
  c.sweat = new THREE.Group();
  c.sweat.add(mesh(new THREE.SphereGeometry(.032, 10, 10), M.sweat, 0, 0, 0, false), mesh(new THREE.ConeGeometry(.031, .06, 10), M.sweat, 0, .035, 0, false));
  c.sweat.position.set(-.32, .35, .22); c.head.add(c.sweat);

  const hat = new THREE.Group(); hat.position.set(0, .38, -.01); hat.rotation.x = -.12;
  hat.add(mesh(new THREE.SphereGeometry(.395, 28, 18, 0, Math.PI * 2, 0, Math.PI * .52), M.hat));
  hat.add(mesh(new THREE.BoxGeometry(.09, .08, .56), M.hat, 0, .36, .02));
  const brim = mesh(new THREE.CylinderGeometry(.415, .435, .045, 28), M.hat, 0, .02, .05); brim.scale.set(1, 1, 1.14); hat.add(brim);
  const badge = mesh(new THREE.CircleGeometry(.055, 16), M.vest, 0, .17, .38, false); badge.rotation.x = -.32; hat.add(badge);
  c.head.add(hat);
  st.add(c.root);
  c.rainwear = raincoat(c, coats[Math.abs(h) % coats.length]);

  c.jack = buildJack(); c.bit = c.jack.userData.bit;
  c.jackGripL = c.jack.userData.gripL; c.jackGripR = c.jack.userData.gripR;
  c.jack.position.set(JACK_AT.x, .1, JACK_AT.z); st.add(c.jack);
  c.shovel = buildShovel(); c.dirt = c.shovel.userData.dirt; st.add(c.shovel);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(ZONE_W, 1.4, ZONE_D), M.hit); hit.position.set(ZONE_X, .7, ZONE_Z); st.add(hit);
  hit.userData.station = st;

  st.userData = { s, c, hit, seat: null, inHut: false, mode: '', t: Math.random() * 40, blinkTimer: Math.random() * 2, blinking: false,
    lastSweat: -1, lastPuff: -1, drip: Math.random(), act: '', particles: [], pit: [pit, pile], kits: {} };
  return st;
}

const SEAT = [SEAT_X, SEAT_Z], FRONT = [-.35, .78], LEFT = [-.82, 0], BACK_L = [-.75, -.7], BACK_M = [.18, -.76], FRONT_R = [.8, .74],
  PACE_A = [-.2, .76], PACE_B = [.6, .76], ENTRY = new THREE.Vector3(-.95, .1, .86),
  SPOT = { wait: PACE_A, rest: SEAT },
  STROLL = [{ path: [SEAT, FRONT, LEFT, BACK_L, BACK_M] }, { pause: 2.2, act: 'look' }, { path: [BACK_M, BACK_L, LEFT, FRONT, FRONT_R] },
    { pause: 2.4, act: 'stretch' }, { path: [FRONT_R, FRONT, SEAT] }];
const STROLL_SPEED = .55, TRAVEL_SPEED = .8;
const segLen = (p, i) => Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
const pathLen = p => p.reduce((sum, _, i) => i ? sum + segLen(p, i) : 0, 0);
function pathAt(p, s) {
  for (let i = 1; i < p.length; i++) {
    const len = segLen(p, i);
    if (len > 0 && s <= len) { const [ax, az] = p[i - 1], [bx, bz] = p[i]; return { x: lerp(ax, bx, s / len), z: lerp(az, bz, s / len), yaw: Math.atan2(bx - ax, bz - az) }; }
    s -= len;
  }
  return null;
}
function walkPose(c, at, s, dt) {
  const ph = s * 11, sw = Math.sin(ph), turn = Math.atan2(Math.sin(at.yaw - c.root.rotation.y), Math.cos(at.yaw - c.root.rotation.y));
  c.root.position.set(at.x, .1 + Math.abs(Math.cos(ph)) * .035, at.z); c.root.rotation.y += turn * Math.min(1, dt * 12);
  c.body.position.set(0, .25, 0); c.body.scale.set(1, 1, 1); c.body.rotation.set(.09, sw * .07, sw * .045); c.head.rotation.set(0, 0, -sw * .05);
  c.legL.rotation.set(sw * .7, 0, 0); c.legR.rotation.set(-sw * .7, 0, 0);
  c.armL.rotation.set(-sw * .6, 0, .14); c.armR.rotation.set(sw * .6, 0, -.14); c.elbowL.rotation.set(-.3, 0, 0); c.elbowR.rotation.set(-.3, 0, 0);
  c.cup.visible = false; c.mug.visible = true; c.mouth.scale.set(1.1, 1.1, 1);
}
function route(fromStance, pos, stance) {
  const a = [pos.x, pos.z], p = [a];
  if (fromStance === 'rest' && Math.hypot(a[0] - SEAT_X, a[1] - SEAT_Z) < .1) p.push(FRONT);
  if (stance === 'rest' && a[0] < -.4 && a[1] < -.3) p.push(LEFT);
  if (stance === 'rest' || fromStance === 'new') p.push(FRONT);
  p.push(...ACTIONS[stance]?.via || [], ACTIONS[stance]?.at || SPOT[stance]);
  return p;
}

function seatSpot(st) {
  const h = st.parent.userData.hut.position;
  return [h.x + seatX(st.userData.seat) - st.position.x, h.z - st.position.z + .04];
}
function hutPath(st) {
  const { hut, dir, d } = st.parent.userData, [x, z] = seatSpot(st), hx = hut.position.x - st.position.x;
  const gap = ZONE_X + (hx > ZONE_X ? 1 : -1) * CELL_X / 2, aisle = dir * (d / 2 - 2.4) - st.position.z, front = z + .46;
  const p = [FRONT, [gap, FRONT[1]], [gap, aisle]];
  if (dir > 0) { const end = hx + (gap > hx ? 1 : -1) * (HUT_W / 2 + .25); p.push([end, aisle], [end, front]); }
  p.push([x, front], [x, z]);
  return p;
}
const nearest = (p, a) => p.reduce((best, q, i) => Math.hypot(q[0] - a[0], q[1] - a[1]) < Math.hypot(p[best][0] - a[0], p[best][1] - a[1]) ? i : best, 0);
function pathTo(st, from, stance) {
  const a = [from.pos.x, from.pos.z], p = hutPath(st);
  const out = from.hut, i = out ? nearest(p, a) : 0;
  if (stance === 'hut') return [a, ...p.slice(i)];
  return [a, ...p.slice(0, i + 1).reverse(), ...route('hut', { x: FRONT[0], z: FRONT[1] }, stance).slice(1)];
}

function kitOf(st, mode) {
  const u = st.userData; if (u.kits[mode]) return u.kits[mode];
  const kit = u.kits[mode] = ACTIONS[mode].build(st);
  if (kit.props) st.add(kit.props);
  for (const o of kit.held) if (!o.parent) st.add(o);
  return kit;
}
function hideTools(st) {
  const u = st.userData; u.c.jack.visible = u.c.shovel.visible = false;
  for (const kit of Object.values(u.kits)) for (const o of kit.held) o.visible = false;
}
function dress(st) {
  const u = st.userData, A = ACTIONS[u.mode], kit = A && kitOf(st, u.mode);
  for (const k of Object.values(u.kits)) if (k.props) k.props.visible = k === kit;
  for (const o of u.pit) o.visible = !A || !!A.pit;
  hideTools(st);
  A?.reset?.(st, kit);
  return kit;
}

function settle(st) {
  const u = st.userData, c = u.c, A = ACTIONS[u.mode], kit = dress(st);
  c.cup.visible = false; c.mug.visible = true; c.body.scale.set(1, 1, 1); c.eyeL.scale.y = c.eyeR.scale.y = 1;
  c.root.scale.setScalar(WORKER_K); c.body.position.set(0, .25, 0); c.body.rotation.set(0, 0, 0); c.head.rotation.set(0, 0, 0);
  for (const p of [c.armL, c.armR, c.elbowL, c.elbowR, c.legL, c.legR]) p.rotation.set(0, 0, 0);
  const [x, z] = u.stance === 'wait' ? SPOT.wait : u.stance === 'hut' ? seatSpot(st) : A?.at || SPOT.rest; c.root.position.set(x, .1, z);
  c.root.rotation.y = A ? A.yaw : .42; c.mouth.scale.set(...(A?.mouth || [1.25, 1.25]), 1);
  for (const o of kit?.held || []) o.visible = true;
}

const whereIs = st => { const u = st.userData; return { stance: u.stance, pos: u.c.root.position.clone(), yaw: u.c.root.rotation.y, hut: u.stance === 'hut' || !!u.go?.hut }; };

function setMode(st, mode) {
  const u = st.userData, c = u.c, stance = u.s.waiting ? 'wait' : mode; if (u.stance === stance) return;
  const from = u.from || (u.stance && whereIs(st));
  u.from = null; u.mode = mode; u.stance = stance; u.act = '';
  settle(st);
  if (!from) return;
  if (from.stance !== stance || (u.go && (u.go.hut || stance === 'hut'))) {
    const hut = from.hut || stance === 'hut';
    u.go = { path: hut ? pathTo(st, from, stance) : route(from.stance, from.pos, stance), s: 0, hut };
  }
  if (!u.go) return;
  hideTools(st); c.root.position.copy(from.pos); c.root.rotation.y = from.yaw;
}

function travel(st, dt) {
  const u = st.userData, c = u.c, at = pathAt(u.go.path, u.go.s += dt * TRAVEL_SPEED);
  if (!at) { u.go = null; u.t = 0; u.beat = -1; settle(st); return; }
  c.sweat.visible = false;
  walkPose(c, at, u.go.s, dt);
}

const puffGeo = new THREE.SphereGeometry(.072, 10, 10), cubeGeo = new THREE.BoxGeometry(.068, .068, .068);
const sparkGeo = new THREE.OctahedronGeometry(.042, 0), sweatGeo = new THREE.SphereGeometry(.026, 8, 8);
const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfef08a }), sweatDropMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
const leafGeo = new THREE.SphereGeometry(.055, 8, 6), leafMats = [std(0xf59e0b), std(0xef4444), std(0x84cc16)];
const V = (x, y, z) => new THREE.Vector3(x, y, z), R = () => Math.random() - .5;
const DROPS = { water: [sweatGeo, sweatDropMat, 2, -.3, 1], grit: [cubeGeo, M.stone, 3, .5, .55],
  plaster: [cubeGeo, M.plaster, 2, .15, .45], sand: [cubeGeo, M.sand, 4, .35, .75] };
const NAME_H = .9, NAME_MAX_W = 5, NAME_LIFT = .5, NAME_TILT = .32, WALK_HALF = (LOT_FRONT - MAIN_W / 2) / 2;
const nameSign = (name, maxW) => {
  const PX = 200, LINE = 14, BOLT = 22, PAD = 76, ink = '#4a2c17', h = hue(name), cv = document.createElement('canvas'), x = cv.getContext('2d');
  const f = px => `900 ${px}px ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif`;
  let px = 136; x.font = f(px);
  const room = maxW / NAME_H * PX - PAD * 2, tw0 = x.measureText(name).width; if (tw0 > room) { px = Math.floor(px * room / tw0); x.font = f(px); }
  const cw = Math.max(PX * 2, Math.ceil(x.measureText(name).width) + PAD * 2), r = PX / 2 - LINE / 2;
  cv.width = cw; cv.height = PX; x.font = f(px); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineCap = 'round';
  roundRect(x, LINE / 2, LINE / 2, cw - LINE, PX - LINE, r); x.fillStyle = `hsl(${h} 90% 74%)`; x.fill(); x.lineWidth = LINE; x.strokeStyle = ink; x.stroke();
  x.save(); x.clip(); x.fillStyle = 'rgba(255,255,255,.45)'; roundRect(x, PX * .3, LINE + 10, cw - PX * .6, 16, 8); x.fill(); x.restore();
  for (const bx of [PX * .26, cw - PX * .26]) { x.beginPath(); x.arc(bx, PX / 2, BOLT / 2, 0, Math.PI * 2); x.fillStyle = '#fbbf24'; x.fill(); x.lineWidth = 6; x.stroke(); }
  x.lineWidth = 18; x.strokeText(name, cw / 2, PX / 2 + 4); x.fillStyle = '#fff'; x.fillText(name, cw / 2, PX / 2 + 4);
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const w = cw / PX * NAME_H, mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: .5 }), sign = new THREE.Group(), board = new THREE.Group();
  sign.userData.mat = mat; sign.rotation.order = 'YXZ';
  board.position.y = NAME_LIFT + NAME_H / 2; board.rotation.x = -NAME_TILT;
  board.add(mesh(roundFrame(w + .14, NAME_H + .14, NAME_H / 2 + .07), M.wood, 0, 0, 0));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, NAME_H), mat); face.position.z = .075; face.userData.gname = true; board.add(face);
  const hat = new THREE.Group(); hat.position.set(-w / 2 + NAME_H * .55, NAME_H / 2 + .14, 0); hat.rotation.z = .25; hat.scale.setScalar(1.6);
  hat.add(mesh(new THREE.SphereGeometry(.16, 18, 12, 0, Math.PI * 2, 0, Math.PI * .52), M.hat), mesh(new THREE.BoxGeometry(.04, .035, .22), M.hat, 0, .145, 0));
  const brim = mesh(new THREE.CylinderGeometry(.17, .18, .022, 18), M.hat, 0, .01, .02); brim.scale.z = 1.15; hat.add(brim); board.add(hat);
  sign.add(mesh(new THREE.CylinderGeometry(.08, .1, NAME_LIFT + .2, 12), M.crate, 0, (NAME_LIFT + .2) / 2, -.05),
    mesh(new THREE.CylinderGeometry(.17, .2, .1, 16), M.concrete, 0, .05, -.05), board);
  return sign;
};
let zMat = null;
const zSprite = () => {
  if (!zMat) { const cv = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = cv.getContext('2d');
    x.font = '900 52px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 8; x.strokeStyle = '#fff';
    x.strokeText('Z', 32, 34); x.fillStyle = '#6366f1'; x.fillText('Z', 32, 34);
    zMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }); }
  return new THREE.Sprite(zMat.clone());
};

function spawn(st, pos, kind) {
  const list = st.userData.particles, add = (m, vel, gravity, type, maxLife) => { m.position.copy(pos); st.add(m);
    const p = { m, vel, gravity, type, age: 0, maxLife }; list.push(p); return p; };
  if (kind === 'steam') return add(new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .6, depthWrite: false })),
    V(R() * .08, .3 + Math.random() * .1, R() * .08), 0, 'steam', 1.4);
  if (kind === 'puff') return add(new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .5, depthWrite: false })),
    V(R() * .05, .1 + Math.random() * .06, R() * .05), 0, 'puff', .9);
  if (kind === 'zzz') { const m = zSprite(); m.scale.setScalar(.12); return add(m, V(.12, .28, R() * .05), 0, 'zzz', 2.2); }
  if (kind === 'leaf') { const m = mesh(leafGeo, leafMats[Math.random() * 3 | 0], 0, 0, 0, false); m.scale.set(1, .35, .75);
    return add(m, V(1.35 + Math.random() * .5, -.05, R() * .3), 0, 'leaf', 4); }
  if (kind === 'fly') {
    const core = new THREE.Mesh(sweatGeo, new THREE.MeshBasicMaterial({ color: 0xfef9c3, transparent: true, depthWrite: false })),
      halo = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xbef264, transparent: true, opacity: .4, depthWrite: false, blending: THREE.AdditiveBlending })),
      grp = new THREE.Group();
    core.scale.setScalar(2.4); halo.scale.setScalar(1.7); grp.add(core, halo);
    const p = add(grp, V(R() * .26, R() * .16, R() * .26), 0, 'fly', 3 + Math.random() * 1.4);
    p.core = core; p.halo = halo; p.ph = Math.random() * 6.3; return;
  }
  if (kind === 'sweat') {
    for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(sweatGeo, sweatDropMat); m.scale.set(.8, 1.3, .8);
      add(m, V(R() * 1.1 - .3, 1.2 + Math.random() * .5, R() * 1.1), -5.5, 'solid', .5); }
    return;
  }
  if (DROPS[kind]) {
    const [geo, mat, n, lift, size] = DROPS[kind];
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(geo, mat); m.scale.setScalar(size);
      add(m, V(R() * .45, lift + Math.random() * .35, R() * .45), -4.5, 'solid', .5); }
    return;
  }
  for (let i = 0, n = kind === 'drill' ? 5 : 6; i < n; i++) {
    if (i % 2 === 0) add(new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: sky.wet > MUDDY ? MUD_DUST : kind === 'drill' ? 0xf8fafc : 0xfde68a, transparent: true, opacity: .85 })),
      V(R() * .9, .55 + Math.random() * .55, R() * .9), .25, 'dust', .52);
    else if (kind === 'drill') add(new THREE.Mesh(sparkGeo, sparkMat), V(R() * 2.1, 1.6 + Math.random() * 1.1, R() * 2.1), -7.2, 'solid', .45);
    else add(new THREE.Mesh(cubeGeo, M.soil), V(.35 + R() * 1.1, 1.5 + Math.random() * .9, -.35 + R() * 1.1), -7.5, 'solid', .65);
  }
}

function stepParticles(st, dt) {
  const list = st.userData.particles;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if ((p.age += dt) >= p.maxLife) { st.remove(p.m);
      if (p.halo) { p.core.material.dispose(); p.halo.material.dispose(); }
      else if (p.type !== 'solid' && p.type !== 'leaf') p.m.material.dispose();
      list.splice(i, 1); continue; }
    p.vel.y += p.gravity * dt; p.m.position.addScaledVector(p.vel, dt);
    if (p.type === 'solid' && p.m.position.y < .13) { p.m.position.y = .13; p.vel.y *= -.35; }
    if (p.type === 'dust') { const k = p.age / p.maxLife, s = .65 + k * 1.45; p.m.scale.set(s, s, s); p.m.material.opacity = .85 * (1 - k); }
    else if (p.type === 'steam') { const k = p.age / p.maxLife, s = .35 + k * .9; p.m.scale.set(s, s, s); p.m.material.opacity = .6 * (1 - k); p.m.position.x += Math.sin(p.age * 6) * .002; }
    else if (p.type === 'puff') { const k = p.age / p.maxLife, sc = .1 + k * .3; p.m.scale.set(sc, sc, sc); p.m.material.opacity = .5 * (1 - k); }
    else if (p.type === 'leaf') { p.m.rotation.x += 3.2 * dt; p.m.rotation.y += 4.4 * dt; p.m.position.y += Math.sin(p.age * 5) * .005; }
    else if (p.type === 'fly') { const fade = Math.sin(p.age / p.maxLife * Math.PI), pulse = .55 + .45 * Math.sin(p.age * 9 + p.ph);
      p.core.material.opacity = fade * (.65 + .35 * pulse); p.halo.material.opacity = fade * .5 * pulse;
      p.halo.scale.setScalar(.8 + pulse * .5);
      p.m.position.x += Math.cos(p.age * 2.2 + p.ph) * .18 * dt; p.m.position.y += Math.sin(p.age * 3.4 + p.ph) * .2 * dt; }
    else if (p.type === 'zzz') { const k = p.age / p.maxLife, s = .12 + k * .16; p.m.scale.set(s, s, s); p.m.material.opacity = 1 - k * k; p.m.position.x += Math.sin(p.age * 4) * .003; }
    else { p.m.rotation.x += 7 * dt; p.m.rotation.z += 7 * dt; }
  }
}

function animate(st, dt) {
  const u = st.userData, c = u.c, t = (u.t += dt);

  u.blinkTimer += dt;
  if (!u.blinking && u.blinkTimer > 2.6 + Math.sin(t) * .5) { u.blinking = true; u.blinkTimer = 0; }
  if (u.blinking) {
    if (u.blinkTimer < .13) c.eyeL.scale.y = c.eyeR.scale.y = .1;
    else { c.eyeL.scale.y = c.eyeR.scale.y = 1; u.blinking = false; u.blinkTimer = 0; }
  } else c.eyeL.scale.y = c.eyeR.scale.y = 1;

  const outside = !(u.stance === 'hut' && !u.go), coated = outside && sky.rain > COAT_RAIN, gale = outside ? Math.max(0, sky.wind - GALE) : 0;
  for (const m of c.rainwear) m.visible = coated;
  c.root.rotation.z = gale * (.2 + Math.sin(t * 2.3) * .12 + Math.sin(t * 7.1) * .05);
  if (outside && sky.rain > DRIP_RAIN && (u.drip += dt) > .45) { u.drip = 0; spawn(st, V(c.root.position.x + R() * .5, .86, c.root.position.z + R() * .5), 'water'); }

  if (u.go) { travel(st, dt); c.body.rotation.x += gale * .5; stepParticles(st, dt); return; }

  const A = ACTIONS[u.mode];
  if (A) {
    c.sweat.visible = !!A.sweat;
    if (A.sweat) {
      c.sweat.position.y = .36 - ((t * .25) % .08);
      const tick = Math.floor(t / 1.8);
      if (tick !== u.lastSweat) { u.lastSweat = tick; spawn(st, V(c.root.position.x, .92, c.root.position.z), 'sweat'); }
    }
    A.tick(st, u.kits[u.mode], t, dt);
  } else if (!u.s.waiting) idle(st, t, dt);
  else {
    const phase = t % 6.5, bob = Math.abs(Math.sin(t * 3.8)), waving = phase < 3.2;
    const lane = Math.floor(t / 6.5) % 2 ? [PACE_B, PACE_A] : [PACE_A, PACE_B], s = (phase - 5) * STROLL_SPEED;
    u.act = ''; c.cup.visible = false; c.mug.visible = true; c.body.scale.set(1, 1, 1); c.body.rotation.x = 0; c.head.rotation.y = 0;
    if (phase >= 5) { c.sweat.visible = false; walkPose(c, pathAt(lane, s) || { x: lane[1][0], z: lane[1][1], yaw: .42 }, s, dt); stepParticles(st, dt); return; }
    c.root.position.set(lane[0][0], .1 + bob * .025, lane[0][1]); c.root.rotation.y = .42;
    c.body.rotation.z = Math.sin(t * 3.8) * .06;
    c.head.rotation.z = Math.sin(t * 3.8) * .1; c.head.rotation.x = Math.sin(t * 1.9) * .05;
    c.legL.rotation.x = Math.sin(t * 3.8) * .12; c.legR.rotation.x = -Math.sin(t * 3.8) * .12;
    c.armL.rotation.set(.1, 0, .55); c.elbowL.rotation.set(-.35, 0, 0);
    if (waving) { c.sweat.visible = false; c.armR.rotation.set(-.2, 0, -2.45 + Math.sin(t * 11) * .35);
      c.elbowR.rotation.set(0, 0, -.3 + Math.sin(t * 11 + .5) * .22); }
    else { c.sweat.visible = true; c.sweat.position.y = .35; c.armR.rotation.set(-1.95, .4 + Math.sin((phase - 3.2) * 5) * .35, -.55);
      c.elbowR.rotation.set(-.5, 0, 0); }
  }
  stepParticles(st, dt);
}

const _w = new THREE.Vector3(), _w2 = new THREE.Vector3();
const localOf = (st, obj, dy = 0) => st.worldToLocal(obj.getWorldPosition(_w)).add(V(0, dy, 0));
function stroll(st, time, dt) {
  const u = st.userData, c = u.c; let walked = 0;
  for (const leg of STROLL) {
    const span = leg.pause || pathLen(leg.path) / STROLL_SPEED;
    if (time >= span) { time -= span; walked += leg.path ? pathLen(leg.path) : 0; continue; }
    u.act = 'stroll';
    if (leg.path) { const s = time * STROLL_SPEED; walkPose(c, pathAt(leg.path, s) || { x: leg.path.at(-1)[0], z: leg.path.at(-1)[1], yaw: c.root.rotation.y }, walked + s, dt); return true; }
    const k = Math.sin(time / leg.pause * Math.PI);
    c.root.position.y = .1; c.root.rotation.y += (.6 - c.root.rotation.y) * Math.min(1, dt * (leg.act === 'stretch' ? 6 : 0)); c.body.rotation.set(0, 0, 0); c.legL.rotation.set(0, 0, 0); c.legR.rotation.set(0, 0, 0);
    c.elbowL.rotation.set(-.2, 0, 0); c.elbowR.rotation.set(-.2, 0, 0);
    if (leg.act === 'look') { c.armL.rotation.set(0, 0, .14); c.armR.rotation.set(0, 0, -.14); c.head.rotation.set(-.08, Math.sin(time * 2.9) * .75, 0); }
    else { c.armL.rotation.set(0, 0, .14 + k * 2.4); c.armR.rotation.set(0, 0, -.14 - k * 2.4); c.body.rotation.x = -k * .16; c.head.rotation.set(-k * .22, 0, 0);
      if (k > .6) c.eyeL.scale.y = c.eyeR.scale.y = .15; }
    return true;
  }
  return false;
}
const STROLL_TIME = STROLL.reduce((sum, l) => sum + (l.pause || pathLen(l.path) / STROLL_SPEED), 0);

function idle(st, t, dt) {
  const u = st.userData, c = u.c, inHut = u.stance === 'hut', asleep = Date.now() - u.s.updated > SLEEP_AFTER, now = t % (inHut ? 16 : 16 + STROLL_TIME);
  const [sx, sz] = inHut ? seatSpot(st) : SEAT;
  c.sweat.visible = false;
  if (!asleep && now >= 16 && stroll(st, now - 16, dt)) return;
  const act = u.act = asleep ? 'sleep' : now < 9 ? 'tea' : 'sit';
  c.cup.visible = act === 'tea'; c.mug.visible = act !== 'tea'; c.body.scale.set(1, 1, 1);
  c.root.position.set(sx, .06, sz); c.root.rotation.y = inHut ? .2 : .55;
  c.body.rotation.set(-.08, 0, 0); c.armL.rotation.set(-.75, 0, .12);
  c.elbowL.rotation.set(-.4, 0, 0); c.elbowR.rotation.set(-.4, 0, 0);

  if (act === 'tea') {
    const p = (t % 4.5) / 4.5, k = p < .4 ? Math.sin(p / .4 * Math.PI) : 0;
    c.legL.rotation.x = c.legR.rotation.x = -1.35;
    c.armR.rotation.set(lerp(-.85, -2.15, k), 0, lerp(.25, .6, k)); c.elbowR.rotation.set(lerp(-.4, -.1, k), 0, 0);
    c.cup.rotation.x = -(c.armR.rotation.x + c.elbowR.rotation.x) - .35 * k;
    c.head.rotation.set(-.25 * k, .15 * (1 - k), 0);
    if (k > .55) c.eyeL.scale.y = c.eyeR.scale.y = .25;
    c.mouth.scale.set(1.1, 1.1, 1);
    const tick = Math.floor(t / .55);
    if (k < .1 && tick !== u.lastPuff) { u.lastPuff = tick; spawn(st, localOf(st, c.cup, .06), 'steam'); }
  } else if (act === 'sit') {
    const sw = Math.sin(t * 3);
    c.legL.rotation.x = -1.35 + sw * .25; c.legR.rotation.x = -1.35 - sw * .25;
    c.armR.rotation.set(-.75, 0, -.12);
    c.head.rotation.set(Math.sin(t * 1.3) * .06, Math.sin(t * .8) * .55, Math.sin(t * 1.1) * .05);
    c.root.position.y = .06 + Math.abs(sw) * .008; c.mouth.scale.set(1.25, 1.25, 1);
  } else {
    const br = Math.sin(t * 1.6);
    c.legL.rotation.x = c.legR.rotation.x = -1.35;
    c.body.rotation.set(.12 + br * .02, 0, .06); c.body.scale.set(1 + br * .015, 1 + br * .025, 1 + br * .015);
    c.head.rotation.set(.24 + br * .04, 0, .22); c.armR.rotation.set(-.4, 0, -.05); c.armL.rotation.set(-.4, 0, .05);
    c.elbowL.rotation.set(-.55, 0, 0); c.elbowR.rotation.set(-.55, 0, 0);
    c.eyeL.scale.y = c.eyeR.scale.y = .1; c.mouth.scale.set(.55, .55, 1);
    const tick = Math.floor(t / 1.3);
    if (tick !== u.lastPuff) { u.lastPuff = tick; spawn(st, localOf(st, c.head, .75), 'zzz'); }
  }
}

const ACTIONS = createActions({ THREE, M, std, mesh, box, ball, rod, bricks, wheelbarrow, V, lerp, smoothstep,
  reach, gripIn, walkPose, pathAt, pathLen, spawn, ARM_FORE, WALK_SPEED: STROLL_SPEED, LEFT, BACK_L, BACK_M, SHOVEL_AT, JACK_AT });

const CRITTERS = createCritters({ THREE, M, std, mesh, box, ball, spawn });
const ROADS = createRoads({ THREE, M, std, mesh, box, rod, V, spawn, stepParticles, streetLamp, beamMat, glowing, GARDEN, seeded });

const TOWN = createTown({ THREE, M, std, mesh, box, ball, rod, GARDEN, seeded });
soaked.push(...TOWN.soaked.map(m => ({ m, dry: m.color.clone() })));

const DEMO_TODAY = { cost: 12.4, commits: 7 };
const EMPTY_W = 5.2, LEAN = V(1.16, .58, .1);
function buildEmptyLot(slot) {
  const w = EMPTY_W, d = lotDepth(1), g = buildLot(d, slotDir(slot)), tape = [];
  addYard(g, w, d, 'vắng', 1);
  g.userData.bar.position.x = -w / 2 + .78;
  paintName(g, 'tạm nghỉ');
  g.add(cone(-w / 2 + .62, d / 2 - .88, .2), cone(w / 2 - .55, d / 2 - .98, -.3));

  const a = V(-w / 2 + .62, .46, d / 2 - .88), b = V(w / 2 - .55, .46, d / 2 - .98), n = 18;
  const yaw = -Math.atan2(b.z - a.z, b.x - a.x), seg = new THREE.BoxGeometry(a.distanceTo(b) / n * 1.1, .05, .008);
  for (const end of [a, b]) { const r = mesh(new THREE.TorusGeometry(.072, .014, 8, 14), M.dash, end.x, end.y - .02, end.z, false); r.rotation.x = Math.PI / 2; g.add(r); }
  for (let i = 0; i < n; i++) {
    const u = (i + .5) / n, m = mesh(seg, i % 3 ? M.dash : M.dark);
    m.position.lerpVectors(a, b, u).y -= Math.sin(u * Math.PI) * .09; m.rotation.y = yaw;
    g.add(m); tape.push({ m, u, yaw, y: m.position.y, z: m.position.z });
  }

  const sz = -d / 2 + .36, hat = new THREE.Group(); hat.position.set(-.62, .185, sz); hat.rotation.set(.08, .52, -.06);
  hat.add(mesh(new THREE.SphereGeometry(.19, 18, 12, 0, Math.PI * 2, 0, Math.PI * .52), M.hat));
  const brim = mesh(new THREE.CylinderGeometry(.2, .215, .025, 18), M.hat, 0, .01, .025); brim.scale.z = 1.15; hat.add(brim);
  const badge = mesh(new THREE.CircleGeometry(.032, 12), M.vest, 0, .085, .184, false); badge.rotation.x = -.32; hat.add(badge);
  g.add(hat);

  const box = new THREE.Group(); box.position.set(.34, .185, sz); box.rotation.y = -.32;
  box.add(mesh(new THREE.BoxGeometry(.28, .15, .17), M.flask, 0, .075, 0));
  const lid = mesh(new THREE.CylinderGeometry(.085, .085, .28, 14), M.flask, 0, .15, 0); lid.rotation.z = Math.PI / 2; box.add(lid);
  box.add(mesh(new THREE.BoxGeometry(.045, .045, .02), M.steel, 0, .13, .09, false));
  const grip = mesh(new THREE.TorusGeometry(.042, .011, 8, 14, Math.PI), M.steel, 0, .225, 0, false); box.add(grip);
  g.add(box);

  const flask = new THREE.Group(); flask.position.set(-.08, .185, sz);
  flask.add(mesh(new THREE.CylinderGeometry(.052, .048, .15, 14), M.mug, 0, .075, 0),
    mesh(new THREE.CylinderGeometry(.055, .055, .026, 14), M.steel, 0, .155, 0, false));
  g.add(flask);

  const pile = new THREE.Group(); pile.position.set(.55, .11, .45); g.add(pile);
  for (const [mx, my, mz, mr] of [[0, .11, 0, .3], [-.19, .07, .13, .21], [.2, .07, .1, .22], [.04, .08, -.17, .21]]) {
    const l = mesh(new THREE.SphereGeometry(mr, 12, 10), M.soil, mx, my * .65, mz); l.scale.y = .68; pile.add(l); }
  const shovel = buildShovel(); shovel.position.set(.52, .56, .42); shovel.rotation.set(LEAN.x, LEAN.y, LEAN.z); g.add(shovel);

  const jack = buildJack(); jack.position.set(-w / 2 + 1.1, .12, -d / 2 + 1.02); jack.rotation.set(-.2, .42, .4); g.add(jack);

  const flood = floodlight(); flood.position.set(-.45, .1, 1.05); flood.rotation.y = Math.atan2(1, -.6); g.add(flood);

  const lamp = new THREE.PointLight(0xffedd5, 0, w * 2.2); lamp.position.set(.3, 2.4 + w * .25, .6);
  restingLife(g, slot);
  Object.assign(g.userData, { tape, shovel, lamp, flask: V(flask.position.x, .36, flask.position.z), leafT: 0, steamT: 0 });
  return g;
}

const swing = (isl, t) => { isl.userData.bar.userData.sign.rotation.x = (Math.sin(t * 2.4) * .14 + Math.sin(t * 5.3) * .05) * (1 + sky.wind * 3.5); };

function fireflies(g, dt, w, d) {
  const u = g.userData;
  if (S.night && !sky.rain && (u.flyT += dt) > .8) { u.flyT = 0; spawn(g, V(R() * w * .9, .35 + Math.random() * .9, R() * d * .9), 'fly'); }
  if (u.particles.length) stepParticles(g, dt);
}

function quiet(g, dt, t) {
  const u = g.userData;
  swing(g, t);
  const sway = Math.sin(t * 2.5) * .022 + Math.sin(t * 6.1) * .008;
  u.shovel.rotation.set(LEAN.x + sway, LEAN.y, LEAN.z + sway * .6);
  for (const s of u.tape) {
    const env = Math.sin(s.u * Math.PI), w = t * 5.4 - s.u * 7.5;
    s.m.position.set(s.m.position.x, s.y + Math.cos(t * 4.2 - s.u * 5) * .024 * env, s.z + Math.sin(w) * .055 * env);
    s.m.rotation.set(Math.sin(t * 6.2 - s.u * 8) * .38 * env, s.yaw + Math.cos(w) * .14 * env, 0);
  }
  if ((u.leafT += dt) > .85) { u.leafT = 0; spawn(g, V(-EMPTY_W / 2 - .4, .3 + Math.random() * .6, R() * u.d * .9), 'leaf'); }
  if ((u.steamT += dt) > .55) { u.steamT = 0; spawn(g, u.flask, 'steam'); }
  fireflies(g, dt, EMPTY_W, u.d);
}

let S = null;

export function mount(stage, { onOpen, onAssign, onWeather } = {}) {
  if (S) return;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.useLegacyLights = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, .1, 400), world = new THREE.Group();
  scene.add(world);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xfde68a, .85), sun = new THREE.DirectionalLight(0xfffbeb, .95);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.001;
  const fill = new THREE.DirectionalLight(0xbae6fd, .45);
  scene.add(hemi, sun, sun.target, fill);
  const rain = createRain({ THREE }); scene.add(rain.g);
  const birds = CRITTERS.flocks(); scene.add(birds.g);
  const board = createBoard({ THREE, M, mesh, box }); scene.add(board.g);
  const pick = kindOf(QUERY.get('weather')) ? QUERY.get('weather') : savedWeather(), now = Date.now(), kind = kindOf(pick) || weatherAt(now);
  const wx = { ...kind }, wet = pick ? Math.min(1, kind.rain * 2) : wetAt(now);
  Object.assign(sky, { rain: wx.rain, wind: wx.wind, wet });

  S = { stage, board, today: {}, running: 0, rain, birds, pick, kind, wx, onWeather, flash: 0, lit: false, renderer, scene, camera, world, hemi, sun, fill, onOpen, onAssign, lots: [], signs: [], islands: [], stations: [], tasks: [], sig: null, quiet: null, road: null, town: null, view: null, raf: 0,
    night: (() => { try { return localStorage.getItem('siteNight') !== '0'; } catch { return true; } })(),
    cam: { yaw: .78, pitch: .62, dist: 12, target: new THREE.Vector3() }, eye: null, keys: new Set(), home: null,
    mouse: { x: 0, y: 0, moved: false, inside: false }, hovered: null, last: performance.now(),
    labels: stage.querySelector('.site-labels'), tip: stage.querySelector('.site-tip') };

  const el = renderer.domElement;
  let drag = null, moved = 0, isPan = false;
  const pointers = new Map();
  let pinch = null;
  const { minPan, maxPan } = S.pan = { minPan: new THREE.Vector3(-2.2, -0.1, -2.2), maxPan: new THREE.Vector3(2.2, 2.0, 2.2) };

  function panCamera(dx, dy) {
    const s = S.cam.dist * 0.001, { yaw, pitch } = S.cam;
    S.cam.target.x -= dx * s * Math.cos(yaw);
    S.cam.target.z += dx * s * Math.sin(yaw);
    S.cam.target.x += dy * s * Math.sin(yaw) * Math.sin(pitch);
    S.cam.target.z += dy * s * Math.cos(yaw) * Math.sin(pitch);
    S.cam.target.clamp(minPan, maxPan);
  }

  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { isPan = e.button === 2 || e.shiftKey; drag = { x: e.clientX, y: e.clientY }; moved = 0; pinch = null; }
    else if (pointers.size === 2) {
      drag = null;
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(b.x - a.x, b.y - a.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }
  });
  el.addEventListener('pointerup', e => {
    el.releasePointerCapture(e.pointerId);
    const wasClick = pointers.size === 1 && !isPan && moved < 4;
    pointers.delete(e.pointerId); pinch = null;
    if (pointers.size === 0) {
      if (wasClick) {
        const r = el.getBoundingClientRect(), { station: st, task } = hitAt(e.clientX - r.left, e.clientY - r.top) || {};
        if (st?.userData.s.project) S.onOpen?.(st.userData.s); else if (task?.s.project) S.onAssign?.(task.s);
      }
      drag = null;
    } else if (pointers.size === 1) { const [rem] = [...pointers.values()]; drag = { x: rem.x, y: rem.y }; isPan = false; }
  });
  el.addEventListener('pointermove', e => {
    const r = el.getBoundingClientRect(); Object.assign(S.mouse, { x: e.clientX - r.left, y: e.clientY - r.top, moved: true, inside: true });
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()], dist = Math.hypot(b.x - a.x, b.y - a.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch) { S.cam.dist = Math.min(S.home ? S.home.dist * 2.5 : 80, Math.max(1.35, S.cam.dist * (pinch.dist / dist))); panCamera(mx - pinch.mid.x, my - pinch.mid.y); }
      pinch = { dist, mid: { x: mx, y: my } }; return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (isPan) { panCamera(dx, dy); } else { S.cam.yaw -= dx * .006; S.cam.pitch = Math.min(1.35, Math.max(.15, S.cam.pitch + dy * .005)); }
    drag = { x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointerleave', () => { S.mouse.inside = false; S.mouse.moved = true; });
  el.addEventListener('wheel', e => {
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    if (dy < 0 && S.cam.dist <= 1.5) {
      const r = el.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, S.camera);
      S.cam.target.addScaledVector(ray.ray.direction, Math.min(.5, -dy * .006)).clamp(minPan, maxPan);
    } else S.cam.dist = Math.min(S.home ? S.home.dist * 2.5 : 80, Math.max(1.35, S.cam.dist * Math.exp(Math.max(-.5, Math.min(.5, dy * .004)))));
  }, { passive: false });
  S.ac = new AbortController();
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"]') || !stage.offsetParent) return;
    if (!KEYS[e.code]) return;
    e.preventDefault(); S.keys.add(e.code);
  }, { signal: S.ac.signal });
  addEventListener('keyup', e => S.keys.delete(e.code), { signal: S.ac.signal });
  addEventListener('blur', () => S.keys.clear(), { signal: S.ac.signal });
  el.addEventListener('dblclick', () => { if (S.home) Object.assign(S.cam, S.home, { target: S.home.target.clone() }); });

  S.ro = new ResizeObserver(resize); S.ro.observe(stage);
  resize(); theme(); S.raf = requestAnimationFrame(loop);
  onWeather?.(weatherState());
}

export function unmount() {
  if (!S) return;
  cancelAnimationFrame(S.raf); S.ro.disconnect(); S.ac.abort(); S.road?.dispose(); S.town?.dispose(); S.rain.dispose(); S.board.dispose();
  S.renderer.dispose(); S.renderer.domElement.remove();
  S.labels.replaceChildren(); S.tip.hidden = true;
  S = null;
}

export function toggleNight() {
  if (!S) return false;
  S.night = !S.night; try { localStorage.setItem('siteNight', S.night ? '1' : '0'); } catch {}
  theme(); return S.night;
}
export const isNight = () => !!S?.night;

export { KINDS };
export function setToday(stats) {
  if (!S) return;
  S.today = DEMO !== null ? DEMO_TODAY : stats || {};
  S.board.set({ ...S.today, running: S.running });
}
const savedWeather = () => { try { const id = localStorage.getItem('siteWeather'); return kindOf(id) ? id : ''; } catch { return ''; } };
export const weatherState = () => ({ pick: S?.pick || '', kind: S?.kind || KINDS[0] });
export function setWeather(id) {
  if (!S) return;
  S.pick = kindOf(id) ? id : '';
  try { localStorage.setItem('siteWeather', S.pick); } catch {}
  forecast();
}
function forecast() {
  const kind = kindOf(S.pick) || weatherAt(Date.now());
  if (kind === S.kind) return;
  S.kind = kind; S.onWeather?.(weatherState());
}
function weather(dt, t) {
  forecast();
  const w = easeWeather(S.wx, S.kind, 1 - Math.exp(-dt / (S.pick ? 1.2 : 6)));
  if (w.rain < .005) w.rain = 0;
  sky.rain = w.rain; sky.wind = w.wind; sky.wet = stepWet(sky.wet, w.rain, dt);
  S.flash = S.rain.update(dt, t, w, sky.wet, S.night);
  if (S.lit !== (S.night || w.dim > LIT_DIM)) theme();
  light();
  for (const { m, dry } of soaked) m.color.copy(dry).multiplyScalar(1 - sky.wet * .32);
}
function light() {
  const n = S.night, { dim } = S.wx, flash = S.flash;
  S.hemi.color.setHex(n ? 0x3b82f6 : 0xffffff); S.hemi.groundColor.setHex(n ? 0x1e293b : 0xd6c7a1);
  if (!n) { S.hemi.color.lerp(GREY.sky, dim); S.hemi.groundColor.lerp(GREY.ground, dim); }
  S.hemi.intensity = (n ? .38 : .62) * (1 - dim * (n ? .2 : .46)) + flash * .6;
  S.sun.color.setHex(n ? 0x93c5fd : 0xfff4e0); if (!n) S.sun.color.lerp(GREY.sun, dim);
  S.sun.intensity = (n ? .32 : .8) * (1 - dim * .8) + flash * .2;
  S.fill.intensity = (n ? .18 : .28) * (1 - dim * .5);
  const tint = n ? .62 : 1 - dim * .28; for (const sg of S.signs) sg.userData.mat.color.setScalar(tint);
  sky.clear.copy(n ? SKY.night : SKY.day).lerp(SKY.flash, flash * .4);
  S.renderer.setClearColor(sky.clear, Math.min(1, dim * (n ? .7 : .95) + flash * .15));
  S.stage.classList.toggle('gloomy', !n && dim > DARK_SKY_DIM);
}
function shelter() {
  const { cols, reach } = S.road, { x0, x1 } = roadSpan(cols);
  const roofs = S.lots.filter(g => g.userData.hut).map(g => { const h = g.userData.hut.position;
    return { x: g.position.x + h.x, z: g.position.z + h.z + RIDGE.z, halfX: HUT_W / 2 + .2, halfZ: EAVE.half + .04, ridge: h.y + RIDGE.y + .1, eave: h.y + EAVE.y + .06 }; });
  const land = townBlocks(cols).flatMap(({ a, b }) => [-1, 1].map(dir => ({ x: (a + b) / 2, z: dir * (LOT_FRONT + reach[dir]) / 2, w: b - a, d: reach[dir] - LOT_FRONT, y: .095 })));
  const surfaces = [{ x: (x0 + x1) / 2, z: 0, w: x1 - x0, d: MAIN_W, y: .08 }, ...land,
    ...S.lots.map(g => ({ x: g.position.x, z: g.position.z, w: g.userData.w - .4, d: g.userData.d - .4, y: .128 }))];
  S.birds.layout({ x0: x0 - FADE, x1: x1 + FADE, reach: LOT_FRONT + lotDepth(1) });
  S.rain.layout({ area: { x0: x0 - FADE, x1: x1 + FADE, z0: -reach[-1], z1: reach[1] }, roofs, surfaces });
}

export function update(sessions) {
  if (!S) return;
  if (DEMO !== null) sessions = demoSessions();
  S.running = sessions.filter(s => s.running).length;
  setToday(S.today);
  const list = [...sessions].sort((a, b) => (b.running || b.waiting) - (a.running || a.waiting) || b.updated - a.updated).slice(0, MAX_WORKERS);
  const by = new Map();
  for (const s of list) { const k = s.project || s.cwd || s.name; if (!by.has(k)) by.set(k, { key: k, name: s.name, items: [] }); by.get(k).items.push(s); }
  const groups = [...by.values()];
  const sig = groups.map(g => g.key + ':' + g.items.map(s => s.id).sort().join(',')).sort().join('|');
  if (sig !== S.sig) { S.sig = sig; build(groups); }
  else for (const st of S.stations) st.userData.s = list.find(s => s.id === st.userData.s.id) || st.userData.s;
  seatHuts();
  for (const st of S.stations) { const u = st.userData, txt = u.s.title || 'Session'; setMode(st, stanceMode(st)); if (u.tag.textContent !== txt) u.tag.textContent = txt;
    u.tag.classList.toggle('run', !!u.s.running); u.tag.classList.toggle('wait', !!u.s.waiting); }
  for (const isl of S.islands) {
    isl.items = isl.items.map(s => list.find(x => x.id === s.id) || s);
    const w = isl.items.filter(s => s.waiting).length;
    isl.label.innerHTML = w ? `<i>${w} cần duyệt</i>` : '';
    isl.empty = !w;
  }
  S.road.traffic.setBusy(S.islands.filter(isl => isl.items.some(s => s.running)).map(isl => isl.slot));
  S.empty = !list.length; S.seen = true;
}

function seatHuts() {
  for (const isl of S.islands) {
    const mine = S.stations.filter(st => st.parent === isl.g), by = new Map(mine.map(st => [st.userData.s.id, st.userData]));
    const ids = mine.map(st => st.userData.s).filter(wantsHut).sort((a, b) => a.updated - b.updated).map(s => s.id);
    const seats = assignSeats(ids, Object.fromEntries(ids.filter(id => by.get(id).inHut).map(id => [id, by.get(id).seat])), HUT_SEATS);
    for (const [id, u] of by) { u.inHut = id in seats; u.seat = seats[id] ?? u.seat; }
  }
}
const stanceMode = st => st.userData.inHut ? 'hut' : modeOf(st.userData.s);

let plan = null; const here = new Set();
function planFor(groups) {
  if (!plan) { try { plan = JSON.parse(localStorage.getItem('siteLots')); } catch {} plan = { slots: {}, cells: {}, ...plan }; }
  const slots = assignSlots(groups.map(g => g.key), plan.slots, here);
  here.clear();
  for (const g of groups) { here.add(g.key); plan.slots[g.key] = slots.get(g.key); plan.cells[g.key] = assignCells(g.items.map(s => s.id), plan.cells[g.key]); }
  try { localStorage.setItem('siteLots', JSON.stringify(plan)); } catch {}
  return slots;
}

function placeLot(g, slot) {
  const { d, dir } = g.userData;
  g.userData.slot = slot;
  g.position.set(colX(slotCol(slot)), 0, dir * (LOT_FRONT + d / 2)); S.world.add(g); S.lots.push(g);
}
const depthOn = dir => Math.max(lotDepth(1), ...S.lots.filter(g => g.userData.dir === dir).map(g => g.userData.d));
const rowsOf = (group, cells) => Math.floor(Math.max(...group.items.map(s => cells[s.id])) / COLS) + 1;
function settleTown() {
  const { g: sign, width } = S.board, { cols, reach } = S.road;
  sign.position.set(colX(1), 0, -(LOT_FRONT + depthOn(-1) + BOARD_GAP));
  const lots = S.lots.map(g => ({ slot: g.userData.slot, w: g.userData.w, depth: g.userData.d }));
  const cells = townCells(cols, reach, lots, { x: sign.position.x, z: -sign.position.z, w: width });
  const key = JSON.stringify(cells);
  if (S.town?.key === key) return;
  if (S.town) { S.scene.remove(S.town.g); S.town.dispose(); }
  S.town = { key, ...TOWN.build(cells) }; S.scene.add(S.town.g);
}

function build(groups) {
  const before = new Map(S.stations.map(st => [st.userData.s.id, st.userData]));
  S.world.traverse(o => { o.geometry?.dispose(); if (o.userData.gname) { o.material.map.dispose(); o.material.dispose(); } if (o.isInstancedMesh) o.dispose(); });
  for (const g of S.lots) S.world.remove(g);
  for (const isl of S.islands) if (isl.lamp) S.scene.remove(isl.lamp);
  if (S.quiet) S.scene.remove(S.quiet.userData.lamp);
  S.quiet = null; S.lots = []; S.signs = []; S.islands = []; S.stations = []; S.tasks = []; S.hoverTask = null; S.labels.replaceChildren(); S.hovered = null;

  const slots = planFor(groups), taken = new Set(slots.values()), cols = columnsFor(taken);
  const deepest = dir => lotDepth(Math.max(1, ...groups.filter(g => slotDir(slots.get(g.key)) === dir).map(g => rowsOf(g, plan.cells[g.key]))));
  const reach = reachFor(deepest(-1), deepest(1));
  if (S.road?.cols !== cols || S.road.reach[-1] !== reach[-1] || S.road.reach[1] !== reach[1]) {
    if (S.road) { S.scene.remove(S.road.g); S.road.dispose(); }
    S.road = ROADS.build(cols, reach); S.scene.add(S.road.g);
  }
  if (!groups.length) {
    const slot = slotAt(0); taken.add(slot);
    S.quiet = buildEmptyLot(slot); placeLot(S.quiet, slot);
    S.quiet.userData.lamp.position.add(S.quiet.position); S.scene.add(S.quiet.userData.lamp);
  }
  for (let slot = 0; slot < cols * 2; slot++) if (!taken.has(slot)) placeLot(buildVacant(slot), slot);

  groups.forEach((group, i) => {
    const slot = slots.get(group.key), cells = plan.cells[group.key], dir = slotDir(slot);
    const rows = rowsOf(group, cells), d = lotDepth(rows);
    const t = { ...group, slot, w: LOT_W, d }, g = buildLot(d, dir, false, hue(group.name));
    addYard(g, LOT_W, d, t.key);
    lotLife(g, t.key, slot, rows);
    paintName(g, t.name);
    S.tasks.push(addTaskBoard(g, t.items.find(s => s.project) || t.items[0]));
    placeLot(g, slot);
    const centre = cell => ({ cell, x: (cell % COLS - (COLS - 1) / 2) * CELL_X - dir * (DRIVE_W - .2) / 2, y: .11, z: g.userData.front + dir * (APRON + CELL_Z * ((cell / COLS | 0) + .5)) });
    const used = new Set(t.items.map(s => cells[s.id]));
    g.add(TOWN.yard(Array.from({ length: rows * COLS }, (_, i) => i).filter(i => !used.has(i)).map(centre), t.key));
    t.items.forEach(s => {
      const st = buildStation(s), at = centre(cells[s.id]);
      st.position.set(at.x - ZONE_X, 0, at.z - ZONE_Z);
      const u = st.userData, old = before.get(s.id);
      if (old) { u.t = old.t; u.go = old.go; u.seat = old.seat; u.inHut = old.inHut; u.from = whereIs({ userData: old }); }
      else if (S.seen) u.from = { stance: 'new', pos: ENTRY, yaw: Math.PI / 2 };
      g.add(st); S.stations.push(st);
      const tag = st.userData.tag = Object.assign(document.createElement('div'), { className: 'site-name', textContent: s.title || 'Session' });
      tag.style.setProperty('--c', `hsl(${hue(s.id || s.title)} 72% 58%)`); S.labels.append(tag);
    });
    if (i < MAX_LAMPS) { t.lamp = new THREE.PointLight(0xffedd5, 0, Math.max(t.w, t.d) * 1.6);
      t.lamp.position.set(g.position.x + .3, 3.8, g.position.z + .6); S.scene.add(t.lamp); }
    t.g = g;
    t.label = Object.assign(document.createElement('div'), { className: 'site-lab' }); S.labels.append(t.label);
    S.islands.push(t);
  });
  seatHuts(); for (const st of S.stations) setMode(st, stanceMode(st));
  settleTown(); theme(); frame(); shelter();
}

function theme() {
  if (!S) return;
  S.stage.classList.toggle('night', S.night);
  const n = S.lit = S.night || S.wx.dim > LIT_DIM;
  M.stripe.emissiveIntensity = n ? .85 : .2;
  M.bulb.emissiveIntensity = n ? 1.6 : .08; M.head.emissiveIntensity = n ? 1.9 : .15;
  M.tail.emissiveIntensity = n ? 1.6 : .35; M.cap.emissiveIntensity = n ? 1.1 : .15; M.win.emissiveIntensity = n ? .95 : 0; TOWN.light(n);
  S.scene.traverse(o => { if (o.userData.glow) o.visible = n; });
  for (const isl of S.islands) if (isl.lamp) isl.lamp.intensity = n ? 1.05 : 0;
  if (S.quiet) S.quiet.userData.lamp.intensity = n ? 1.05 : 0;
  light();
}

function frame(force) {
  const north = depthOn(-1), south = depthOn(1), key = `${S.road.cols}|${north}|${south}`;
  if (!force && key === S.view) return place();
  S.view = key;
  const left = colX(0) - LOT_W / 2, right = colX(S.road.cols - 1) + LOT_W / 2, { x0, x1 } = roadSpan(S.road.cols);
  const ends = [x0 - FADE * .55, x1 + FADE * .55].map(x => V(x, 0, 0));
  const { g: sign, width, top } = S.board, signZ = sign.position.z;
  for (const k of [-.5, .5]) ends.push(V(colX(1) + k * width, top, signZ), V(colX(1) + k * width, 0, signZ));
  const yaw = .5, pitch = .74, target = V((left + right) / 2, .45, (south - north) / 2), { dist } = fitView(yaw, pitch, target, left, right, north, south, ends);
  Object.assign(S.cam, { yaw, pitch, dist: Math.max(5.5, dist), target });
  S.home = { ...S.cam, target: S.cam.target.clone() };
  S.eye = { ...S.cam, target: S.cam.target.clone() };
  S.pan.minPan.set(x0 - FADE / 2, -.1, -S.road.reach[-1]); S.pan.maxPan.set(x1 + FADE / 2, 2, S.road.reach[1]);
  const d = Math.max(x1 - x0, north + south) * .6 + 3, sc = S.sun.shadow.camera;
  sc.left = sc.bottom = -d; sc.right = sc.top = d; sc.near = 1; sc.far = d * 6; sc.updateProjectionMatrix();
  place();
}

function fitView(yaw, pitch, target, xMin, xMax, north, south, extra) {
  const fwd = V(-Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw));
  const right = new THREE.Vector3().crossVectors(fwd, UP).normalize(), up = new THREE.Vector3().crossVectors(right, fwd);
  const tv = Math.tan(S.camera.fov * Math.PI / 360) * .97, th = tv * S.camera.aspect;
  const pts = [...extra];
  for (const x of [xMin - CRANE_OVERHANG, xMax + CRANE_OVERHANG]) for (const z of [CRANE_INSET - north - LOT_FRONT, south + LOT_FRONT - CRANE_INSET]) pts.push(V(x, CRANE_TOP, z));
  for (const x of [xMin, xMax]) for (const z of [-north - LOT_FRONT, south + LOT_FRONT]) for (const y of [-.6, 1.4]) pts.push(V(x, y, z));
  const q = new THREE.Vector3();
  const rel = () => pts.map(p => { q.subVectors(p, target); return [q.dot(right), q.dot(up), q.dot(fwd)]; });
  const need = list => Math.max(...list.map(([a, b, c]) => Math.max(Math.abs(a) / th, Math.abs(b) / tv) - c));
  for (let i = 0; i < 4; i++) {
    const list = rel(), dist = need(list), xs = list.map(([a, , c]) => a / (dist + c)), ys = list.map(([, b, c]) => b / (dist + c));
    target.addScaledVector(right, (Math.min(...xs) + Math.max(...xs)) / 2 * dist).addScaledVector(up, (Math.min(...ys) + Math.max(...ys)) / 2 * dist);
  }
  return { dist: need(rel()) };
}

const KEYS = { KeyW: [0, -1, 0], ArrowUp: [0, -1, 0], KeyS: [0, 1, 0], ArrowDown: [0, 1, 0], KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0], KeyE: [0, 0, 1], KeyQ: [0, 0, -1] };
const camBusy = () => {
  const e = S.eye, c = S.cam; if (!e) return false;
  return S.keys.size > 0 || Math.abs(e.yaw - c.yaw) > 1e-4 || Math.abs(e.pitch - c.pitch) > 1e-4 || Math.abs(e.dist / c.dist - 1) > 1e-4 || e.target.distanceToSquared(c.target) > 1e-8;
};
function glide(dt) {
  if (!S.eye) return;
  const c = S.cam, e = S.eye;
  if (S.keys.size) {
    let x = 0, z = 0, y = 0;
    for (const code of S.keys) { const k = KEYS[code]; x += k[0]; z += k[1]; y += k[2]; }
    const s = Math.max(2.4, c.dist * 1.2) * dt;
    c.target.x += (x * Math.cos(c.yaw) + z * Math.sin(c.yaw)) * s;
    c.target.z += (-x * Math.sin(c.yaw) + z * Math.cos(c.yaw)) * s;
    c.target.y += y * s * .75;
    c.target.clamp(S.pan.minPan, S.pan.maxPan);
  }
  if (!camBusy()) return;
  const k = 1 - Math.exp(-dt * 14);
  e.yaw = lerp(e.yaw, c.yaw, k); e.pitch = lerp(e.pitch, c.pitch, k); e.dist *= (c.dist / e.dist) ** k; e.target.lerp(c.target, k);
  if (!camBusy()) Object.assign(e, c, { target: e.target.copy(c.target) });
  place();
}

function place() {
  const { yaw, pitch, dist, target } = S.eye;
  S.camera.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch), target.z + dist * Math.cos(pitch) * Math.cos(yaw));
  S.camera.lookAt(target);
  S.camera.updateMatrixWorld();
  const k = Math.max(1, S.home ? S.home.dist / 7 : 1);
  S.sun.position.set(target.x + 5 * k, 9 * k, target.z + 6 * k); S.sun.target.position.copy(target); S.sun.target.updateMatrixWorld();
  S.fill.position.set(target.x - 5 * k, 3 * k, target.z - 4 * k);
}

function resize() {
  if (!S) return;
  const w = S.stage.clientWidth, h = S.stage.clientHeight; if (!w || !h) return;
  S.camera.aspect = w / h; S.camera.updateProjectionMatrix(); S.renderer.setSize(w, h);
  S.last = 0;
  if (S.road) frame(true);
}

function follow(st) {
  const { hit, c, stance, go } = st.userData, away = stance === 'hut' || !!go?.hut;
  hit.position.set(away ? c.root.position.x : ZONE_X, .7, away ? c.root.position.z : ZONE_Z);
  hit.scale.set(away ? SEAT_GAP / ZONE_W : 1, 1, away ? .8 / ZONE_D : 1);
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const hitAt = (x, y) => { ndc.set(x / S.stage.clientWidth * 2 - 1, -(y / S.stage.clientHeight) * 2 + 1); ray.setFromCamera(ndc, S.camera);
  return ray.intersectObjects([...S.stations.map(st => st.userData.hit), ...S.tasks], false)[0]?.object.userData || null; };
function pick() {
  const m = S.mouse; if (!m.moved) return; m.moved = false;
  const { station: st = null, task = null } = (m.inside && hitAt(m.x, m.y)) || {};
  if (task !== S.hoverTask) {
    S.hoverTask?.panel.scale.setScalar(1);
    S.hoverTask = task; task?.panel.scale.setScalar(1.12);
  }
  if (st !== S.hovered) {
    if (S.hovered) { S.hovered.userData.c.root.scale.setScalar(WORKER_K); S.hovered.userData.tag.classList.remove('hot'); }
    S.hovered = st; if (st) { st.userData.c.root.scale.setScalar(WORKER_K * 1.12); st.userData.tag.classList.add('hot'); }
  }
  S.renderer.domElement.style.cursor = (task ? task.s : st?.userData.s)?.project ? 'pointer' : '';
  const tip = S.tip;
  if (task) {
    tip.innerHTML = `<b>Bảng giao việc</b><span>${esc(task.s.name)}</span>${task.s.project ? '<div class="m">bấm để giao việc cho session mới</div>' : ''}`;
    return showTip(m);
  }
  if (!st) return tip.hidden = true;
  const s = st.userData.s, A = ACTIONS[st.userData.mode], { stance, go, act } = st.userData;
  const doing = { stroll: 'đang đi dạo — rảnh', tea: 'đang uống trà nóng — rảnh', sit: 'đang ngồi nghỉ — rảnh', sleep: 'đang ngủ gật — rảnh lâu' }[act] || 'đang nghỉ';
  const rest = go?.hut ? (stance === 'hut' ? 'đang đi vào chòi nghỉ' : 'đang từ chòi quay về') : stance === 'hut' ? `trong chòi · ${doing}` : doing;
  tip.innerHTML = `<b>${esc(s.title || 'Session')}</b>`
    + `<span class="${s.running ? 'live' : s.waiting ? 'warn' : ''}">${s.waiting ? 'đang vẫy — cần duyệt' : go?.hut ? rest : A ? `${s.running ? '● ' : ''}${A.label} — ${s.running ? A.why : 'vừa xong'}` : rest}</span>`
    + (s.last ? `<p>${esc(s.last.replace(/^⚡ 80\/20 · concise · fast\s*/, '').replace(/[*_`#>|]+/g, ''))}</p>` : '')
    + `<div class="m">${esc(s.name)} · ${ago(s.updated)}${s.model ? ` · ${esc(s.model)}` : ''}${s.cost ? ` · $${s.cost.toFixed(2)}` : ''}</div>`
    + (s.project ? '<div class="m">bấm để xem & chat</div>' : '');
  showTip(m);
}
function showTip(m) {
  const tip = S.tip;
  tip.hidden = false;
  tip.style.left = Math.min(m.x + 16, S.stage.clientWidth - tip.offsetWidth - 10) + 'px';
  tip.style.top = Math.min(m.y + 16, S.stage.clientHeight - tip.offsetHeight - 10) + 'px';
}

const _p = new THREE.Vector3();
const FPS = 30, FPS_BLUR = 10, TAG_Y = .95, SEATED_TAG_Y = .55;
function loop(now) {
  if (!S) return;
  if (!camBusy() && now - S.last < 1000 / (document.hasFocus() ? FPS : FPS_BLUR) - 4) { S.raf = requestAnimationFrame(loop); return; }
  const dt = Math.min((now - S.last) / 1000, .1), t = now / 1000; S.last = now;
  glide(dt);
  const glow = .5 + .5 * Math.sin(t * 6);
  weather(dt, t);
  M.beacon.emissiveIntensity = (S.lit ? .8 : .35) + glow * 1.5;
  const W = S.stage.clientWidth, H = S.stage.clientHeight;
  if (S.quiet) quiet(S.quiet, dt, t);
  for (const isl of S.islands) {
    swing(isl.g, t); fireflies(isl.g, dt, isl.w, isl.d);
    work(isl.g, dt, isl.items.some(s => s.running));
    _p.set(isl.g.position.x, -.3, isl.g.position.z + isl.d / 2).project(S.camera);
    isl.label.style.display = _p.z < 1 && !isl.empty ? '' : 'none';
    isl.label.style.transform = `translate(${(_p.x * .5 + .5) * W}px, ${(-_p.y * .5 + .5) * H}px) translate(-50%, 0)`;
  }
  const air = { night: S.night, rain: sky.rain };
  for (const g of S.lots) { GARDEN.sway(g, t, sky.wind); CRITTERS.update(g, dt, t, air); }
  for (const g of S.lots) if (!g.userData.works && g.userData.particles.length) stepParticles(g, dt);
  if (S.town) GARDEN.sway(S.town.g, t, sky.wind);
  S.birds.update(dt, t, air);
  if (S.eye) for (const n of S.signs) n.rotation.y = S.eye.yaw;
  S.board.update(t);
  S.road?.update(dt, t, S.lit, sky);
  for (const st of S.stations) {
    animate(st, dt);
    follow(st);
    const u = st.userData, tag = u.tag; u.c.head.getWorldPosition(_p);
    if (u.anchor) u.anchor.lerp(_p, 1 - Math.exp(-dt * 5)); else u.anchor = _p.clone();
    const seated = u.stance === 'hut' && !u.go; tag.classList.toggle('seated', seated);
    _p.copy(u.anchor); _p.y += seated ? SEATED_TAG_Y : TAG_Y; _p.project(S.camera);
    tag.style.display = _p.z < 1 ? '' : 'none'; tag.style.zIndex = st === S.hovered ? 3000 : Math.round((1 - _p.z) * 1000) + (st.userData.s.waiting ? 1000 : 0);
    tag.style.transform = `translate(${(_p.x * .5 + .5) * W}px, ${(-_p.y * .5 + .5) * H}px) translate(-50%, -100%)`;
  }
  pick();
  S.renderer.render(S.scene, S.camera);
  S.raf = requestAnimationFrame(loop);
}
