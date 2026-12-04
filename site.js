// Công trường: view con của Dashboard. Mỗi project là một lô đất mặt tiền trên phố công trường,
// mỗi session là một công nhân chibi. Rig, đạo cụ, hạt và hoạt ảnh port từ bản Gemini dựng
// (1 công nhân, biến global) sang factory: mỗi session một rig riêng, cùng một scene.
// Một scene duy nhất, không phải canvas mỗi tile: browser chỉ cho ~16 WebGL context.
// Việc thợ hồ (trộn vữa, trát tường, xây gạch…) nằm ở site-actions.js.
// Đường, đèn giao thông và xe nằm ở site-road.js; bố cục lô và luật chạy xe ở site-street.js.
import * as THREE from '/vendor/three.module.js';
import createActions from '/site-actions.js';
import createRoads from '/site-road.js';
import { LOT_W, LOT_FRONT, GATE_IN, DRIVE_W, ARM_SOLID, FADE, colX, slotCol, slotDir, slotAt, roadSpan, assignSlots,
  assignCells, assignSeats, columnsFor } from '/site-street.js';

// bản Gemini viết cho r128: màu hex coi là linear và đèn kiểu legacy — giữ y như vậy
// để ra đúng tông pastel của bản gốc thay vì màu đậm hơn của color management r152+
THREE.ColorManagement.enabled = false;

const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = x => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// cùng công thức với hub → áo trong của công nhân trùng màu avatar session ở dashboard
const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? 'vừa xong' : s < 3600 ? `${s / 60 | 0} phút trước` : `${s / 3600 | 0} giờ trước`; };
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, ...o });

// ô của một công nhân trong lô, và giới hạn để cảnh không quá nặng
// công nhân thu nhỏ cho cân với đồ vật xung quanh; mọi chỗ đặt root.scale phải dùng hằng này
const WORKER_K = .8;
// ô rộng hơn vùng làm việc (ZONE) để các session trong lô có khoảng thở
const CELL_X = 4.1, CELL_Z = 3.5, ZONE_W = 3, ZONE_D = 2.6, ZONE_X = .1, ZONE_Z = -.1,
  SEAT_X = -.4, SEAT_Z = .5,
  // dải sân phía sau mỗi lô, chừa chỗ cho nhà đang xây và máy móc
  YARD = 2.1,
  // lô: bề ngang cố định COLS công nhân một hàng, đông thêm thì nối hàng ra phía sau
  COLS = 3, APRON = .9, BACK = YARD + .55,
  // xúc đất: đứng giữa hố (.38, .14) và đống đất (.82, -.52)
  SHOVEL_AT = { x: .02, z: -.12 },
  // máy khoan đứng trong tầm với của công nhân đứng ở (-.18, .14), vẫn nằm trong lòng hố
  JACK_AT = { x: .16, z: .14 }, MAX_WORKERS = 40, MAX_LAMPS = 8;
// đang chạy → việc theo tool vừa dùng (server phân loại thành s.act), không rõ thì khoan
const RUN_ACT = { edit: 'plaster', write: 'brick', shell: 'mortar', ship: 'barrow', read: 'plan' };
// giữ mỗi việc tối thiểu từng này để công nhân không đổi liên tục theo từng tool
const HOLD = 20e3, held = new Map(); // id → { mode, at, running }
// ngừng làm quá REST_AFTER là rảnh: bỏ xẻng, vào chòi ngồi; quá SLEEP_AFTER thì ngủ gật
const REST_AFTER = 15 * 60e3, SLEEP_AFTER = 35 * 60e3;
const wantsHut = s => !s.demo && !s.running && !s.waiting && Date.now() - s.updated >= REST_AFTER;
// chờ duyệt → vẫy tay gọi · vừa xong (<15') → xúc đất và quét dọn luân phiên · còn lại → nghỉ
function modeOf(s) {
  if (s.demo) return s.demo;
  const now = Date.now(), idle = now - s.updated, running = !!s.running, h = held.get(s.id);
  const want = running ? RUN_ACT[s.act] || 'drill' : s.waiting || idle >= REST_AFTER ? 'rest' : (idle / 150e3 | 0) % 2 ? 'sweep' : 'shovel';
  if (running && h?.running && h.mode !== want && now - h.at < HOLD) return h.mode;
  if (h?.mode !== want || h.running !== running) held.set(s.id, { mode: want, at: now, running });
  return want;
}
// ?demo trên URL: bỏ qua session thật, mỗi hành động một công nhân (?demo=mortar,plaster để chọn).
// ?demo=lots dựng 6 project giả; ?demo=lots:1,6,2 chọn số session của từng project
// ?demo=hut: session ngừng làm lâu mau khác nhau để xem chòi nghỉ, một người sắp tròn 15' sẽ tự đi vào
const DEMO = new URLSearchParams(location.search).get('demo');
const DEMO_NAMES = ['demo-shop', 'demo-api', 'demo-web', 'demo-app', 'demo-docs', 'demo-data', 'demo-ops', 'demo-lab'];
function demoLots(counts) {
  const jobs = Object.keys(ACTIONS);
  return counts.flatMap((n, p) => Array.from({ length: n }, (_, i) => {
    const k = jobs[(p * 2 + i) % jobs.length];
    return { id: `${DEMO_NAMES[p]}-${i}`, title: ACTIONS[k].title, cwd: DEMO_NAMES[p], name: DEMO_NAMES[p], updated: Date.now(), running: true, demo: k };
  }));
}
const T0 = Date.now();
// số phút đã ngừng làm của từng session; 0 = đang chạy
const demoHut = () => [[0, 5, 14.75, 18, 40], [16, 22, 28, 37, 50, 52], [0, 25]].flatMap((list, p) => list.map((min, i) => ({
  id: `${DEMO_NAMES[p]}-${i}`, title: min ? `nghỉ ${Math.round(min)}'` : 'đang chạy', cwd: DEMO_NAMES[p], name: DEMO_NAMES[p], updated: T0 - min * 60e3, running: !min })));
const demoSessions = () => DEMO === 'hut' ? demoHut() : DEMO.startsWith('lots') ? demoLots((DEMO.split(':')[1] || '3,2,4,1,2,3').split(',').slice(0, DEMO_NAMES.length).map(Number))
  : (DEMO || Object.keys(ACTIONS).join(',')).split(',').filter(k => ACTIONS[k])
  .map(k => ({ id: 'demo-' + k, title: ACTIONS[k].title, cwd: 'demo', name: 'demo', updated: Date.now(), running: true, demo: k }));

// ───────────── vật liệu dùng chung (giữ nguyên bảng màu Gemini) ─────────────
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
  // công trình và máy móc phía sau: tông nhạt hơn đồ của công nhân để không giành mắt với session
  concrete: std(0x8d9bb0, { roughness: .9 }), brick: std(0xb4705c, { roughness: .9 }), plaster: std(0xcdbd9e, { roughness: .85 }),
  roof: std(0x9a5348, { roughness: .8 }), plank: std(0xa97f52, { roughness: .85 }), rebar: std(0x9a6b58, { roughness: .6, metalness: .3 }),
  rig: std(0xd49a2a, { roughness: .55 }), sand: std(0xc29a62, { roughness: .95 }), bar: std(0xa8433a, { roughness: .4, metalness: .4 }),
  win: std(0xa9cfe0, { emissive: 0xfbbf24, emissiveIntensity: 0, roughness: .25 }),
  // nền lô màu đất để tách khỏi nhựa đường; lô trống thì cỏ mọc
  ground: std(0x8a6f55, { roughness: .95 }), meadow: std(0x4d8456, { roughness: .95 }), apron: std(0x293548, { roughness: .85 }), drive: std(0x6b7789, { roughness: .9 }),
  // ba vật liệu phát sáng ban đêm: bóng đèn đường/đèn pha, đèn pha xe, chóp cọc tiêu
  bulb: std(0xfef3c7, { emissive: 0xfbbf24, emissiveIntensity: .08, roughness: .15 }),
  head: std(0xfef9c3, { emissive: 0xfef08a, emissiveIntensity: .15, roughness: .1 }),
  cap: std(0xfef08a, { emissive: 0xfacc15, emissiveIntensity: .15, roughness: .25 }),
};
// luồng sáng hình nón: cộng màu nên chồng nhau càng sáng, không ghi depth để không che vật phía sau.
// ponytail: chỉ bật/tắt visible theo ngày-đêm, không thêm PointLight nào — số đèn thật giữ nguyên cho nhẹ shader.
const glowMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: .12, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
const beamMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: .18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
// mọi nón sáng đều đánh dấu để theme() bật tắt một lượt
const glowing = m => (m.userData.glow = true, m);
const glowCone = (r, h, mat) => glowing(new THREE.Mesh(new THREE.ConeGeometry(r, h, 16, 1, true).translate(0, -h / 2, 0), mat));
const shirtCache = new Map();
// ô làm việc tô nhạt theo màu áo → nhìn sàn là biết ô của ai
const zoneCache = new Map();
const zoneOf = h => zoneCache.get(h) || zoneCache.set(h, {
  fill: std(new THREE.Color().setHSL(h / 360, .65, .74), { roughness: .9, transparent: true, opacity: .75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
  ring: std(new THREE.Color().setHSL(h / 360, .7, .55), { roughness: .6, polygonOffset: true, polygonOffsetFactor: -2 }) }).get(h);
const shirtOf = h => shirtCache.get(h) || shirtCache.set(h, std(new THREE.Color().setHSL(h / 360, .72, .58), { roughness: .7 })).get(h);

const mesh = (geo, mat, x = 0, y = 0, z = 0, shadow = true) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  if (shadow) m.castShadow = m.receiveShadow = true; return m;
};

// tay 2 khớp: vai → bắp tay → khuỷu → cẳng tay → găng. Chiều dài cố định nên khi
// với tới đạo cụ tay chỉ gập khuỷu chứ không co ngắn lại ("cụt tay")
const ARM_UP = .14, ARM_FORE = .14, ARM_REACH = ARM_UP + ARM_FORE - .004;
const _ikD = new THREE.Vector3(), _ikU = new THREE.Vector3(), _ikV = new THREE.Vector3(),
  _ikA = new THREE.Vector3(), _ikB = new THREE.Vector3(), _ikT = new THREE.Vector3(),
  _DOWN = new THREE.Vector3(0, -1, 0), _qA = new THREE.Quaternion(), _qB = new THREE.Quaternion(), _qI = new THREE.Quaternion();
// pole vector: hướng khuỷu tay chếch ra ngoài và ra sau, không cho khuỷu đâm vào sườn
const POLE_L = new THREE.Vector3(.95, -.3, -.25), POLE_R = new THREE.Vector3(-.95, -.3, -.25);
// định lý cosin: góc vai + góc khuỷu để găng tay chạm đúng target (toạ độ trong hệ c.body)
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
// điểm nắm trên đạo cụ (con của st) → toạ độ trong hệ c.body để đưa vào reach()
const gripIn = (c, obj) => c.body.worldToLocal(obj.getWorldPosition(_ikT));

// tile bo góc của Gemini: extrude rồi lật xuống, mặt trên nằm ở y = 0
const rrect = (w, d, r, s = new THREE.Shape()) => { const hw = w / 2, hd = d / 2;
  s.moveTo(-hw + r, -hd); s.lineTo(hw - r, -hd); s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r); s.quadraticCurveTo(hw, hd, hw - r, hd); s.lineTo(-hw + r, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - r); s.lineTo(-hw, -hd + r); s.quadraticCurveTo(-hw, -hd, -hw + r, -hd); return s; };
function roundedTile(w, d, thick, r) {
  const g = new THREE.ExtrudeGeometry(rrect(w, d, r), { depth: thick, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: .05, bevelThickness: .05 });
  g.rotateX(Math.PI / 2); return g;
}

// ───────────── lô đất mặt tiền của một project ─────────────
// toạ độ trong lô: gốc ở giữa lô; dir = chiều từ đường ra sau lô theo z (-1 lô phía bắc, +1 phía nam).
// Chỉ bố cục lật theo dir, công nhân và nhà vẫn quay mặt về +z phía camera
const lotDepth = rows => APRON + rows * CELL_Z + BACK;
function buildLot(d, dir, vacant) {
  const w = LOT_W, g = new THREE.Group(), front = -dir * d / 2, back = dir * d / 2;
  const gate = dir * (w / 2 - GATE_IN);   // phía bắc cổng bên trái, phía nam bên phải
  g.add(mesh(roundedTile(w - .1, d - .1, .46, .2), M.earth, 0, -.18, 0));
  // đá lấm tấm trên mặt cắt đất, rải theo chu vi
  const stoneGeo = new THREE.DodecahedronGeometry(.1, 0);
  for (let i = 0, n = Math.round((w + d) * 1.1); i < n; i++) {
    const side = i % 4, k = ((i * .618) % 1) * .8 - .4, st = mesh(stoneGeo, M.stone, 0, -.36 - (i % 3) * .05, 0, false);
    if (side < 2) st.position.set(k * w, st.position.y, (side ? 1 : -1) * (d / 2 - .02));
    else st.position.set((side === 2 ? 1 : -1) * (w / 2 - .02), st.position.y, k * d);
    st.scale.set(1.2, .8, .7); g.add(st);
  }
  g.add(mesh(roundedTile(w - .04, d - .04, .12, .22), M.base, 0, -.05, 0));
  g.add(mesh(roundedTile(w, d, .12, .22), vacant ? M.meadow : M.ground, 0, .05, 0));

  // dải mặt tiền sơn tên project, và lối bê tông cho xe vào cổng
  g.add(box(w - .16, .012, APRON - .1, M.apron, 0, .104, front + dir * APRON / 2));
  g.add(box(DRIVE_W - .2, .014, 2.7, M.drive, gate, .106, front + dir * 1.37));
  for (const k of [-.24, .24]) g.add(box(.09, .016, 2.5, M.apron, gate + k, .107, front + dir * 1.3, false));

  // rào thấp dọc mặt tiền, chừa cổng
  const rail = (a, b) => {
    for (let i = 0, n = Math.ceil((b - a) / .9); i <= n; i++) g.add(mesh(new THREE.CylinderGeometry(.028, .032, .26, 8), M.white, a + (b - a) * i / n, .23, front + dir * .08));
    for (const y of [.22, .32]) g.add(box(b - a, .028, .022, M.orange, (a + b) / 2, y, front + dir * .08, false));
  };
  for (const [a, b] of [[-w / 2 + .14, gate - DRIVE_W / 2], [gate + DRIVE_W / 2, w / 2 - .14]]) if (b - a > .3) rail(a, b);
  for (const k of [-1, 1]) {
    const x = gate + k * (DRIVE_W / 2 + .02);
    g.add(mesh(new THREE.CylinderGeometry(.055, .065, .56, 10), M.orange, x, .38, front + dir * .1), ball(.066, M.beacon, x, .71, front + dir * .1, false));
  }

  // phía sau lô: bó vỉa + dải cỏ, kèm cụm cỏ và bông hoa vàng
  const bz = back - dir * .36;
  g.add(mesh(new THREE.BoxGeometry(w - .55, .11, .46), M.curb, 0, .13, bz));
  g.add(mesh(new THREE.BoxGeometry(w - .75, .05, .32), M.grass, 0, .19, bz + dir * .02));
  g.add(mesh(new THREE.ConeGeometry(.1, .2, 6), M.tuft, -w / 2 + .62, .28, bz + dir * .02, false));
  g.add(mesh(new THREE.SphereGeometry(.05, 10, 10), M.flower, -w / 2 + .74, .25, bz - dir * .02, false));

  const bar = barricade(); bar.position.set(-w / 2 + .78, .1, back - dir * .94); g.add(bar);
  g.add(cone(gate - dir * (DRIVE_W / 2 + .35), front + dir * 1.2, .2));

  // đĩa bóng mờ dưới lô — cả con phố nổi lơ lửng
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: .28 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -.88; shadow.scale.set(w * .6, d * .62, 1);
  // đom đóm bay trên lô dùng chung hệ hạt của trạm, nên lô cũng cần danh sách hạt riêng
  g.userData = { w, d, dir, front, shadow, bar, particles: [], flyT: 0 };
  return g;
}
// chữ trên dải mặt tiền, né phần lối xe vào
function paintName(g, text) {
  const { w, d, dir, front } = g.userData, n = groundName(text, w - DRIVE_W - .4);
  n.position.set(-dir * (DRIVE_W / 2), .125, front + dir * APRON / 2); g.add(n);
}
// lô chưa có project: cỏ mọc, vài tảng đá và đống đất chờ khởi công
function buildVacant(slot) {
  const d = lotDepth(1), g = buildLot(d, slotDir(slot), true), rnd = seeded('trống' + slot), w = LOT_W - 1.6;
  for (let i = 0; i < 26; i++) g.add(mesh(new THREE.ConeGeometry(.07 + rnd() * .06, .15 + rnd() * .14, 6), M.tuft, (rnd() - .5) * w, .17, (rnd() - .5) * (d - 2.2), false));
  for (let i = 0; i < 5; i++) { const st = mesh(new THREE.DodecahedronGeometry(.1 + rnd() * .14, 0), M.stone, (rnd() - .5) * w, .14, (rnd() - .5) * (d - 2.2)); st.rotation.set(rnd() * 3, rnd() * 3, 0); g.add(st); }
  for (let i = 0; i < 9; i++) g.add(ball(.045, M.flower, (rnd() - .5) * w, .13, (rnd() - .5) * (d - 2.2), false));
  const pile = ball(.5, M.soil, 1.6, .1, 0); pile.scale.set(1.2, .5, 1); g.add(pile);
  const pallet = brickStack(); pallet.position.set(-1.4, .1, .1); pallet.rotation.y = .4; g.add(pallet);
  paintName(g, 'đất trống');
  return g;
}

function cone(x, z, rotY) {
  const c = new THREE.Group(); c.position.set(x, .1, z); c.rotation.y = rotY;
  c.add(mesh(new THREE.CylinderGeometry(.2, .22, .055, 16), M.orange, 0, .028, 0));
  c.add(mesh(new THREE.CylinderGeometry(.062, .155, .36, 16), M.orange, 0, .22, 0));
  c.add(mesh(new THREE.CylinderGeometry(.092, .122, .1, 16), M.white, 0, .23, 0, false));
  c.add(mesh(new THREE.SphereGeometry(.062, 12, 10), M.orange, 0, .4, 0, false));
  // chóp phản quang trên đỉnh, ban đêm tự phát sáng để thấy mép công trường
  c.add(mesh(new THREE.SphereGeometry(.046, 12, 10), M.cap, 0, .455, 0, false));
  return c;
}

// cột đèn đường cổ ngỗng trên vỉa hè: bóng phát sáng + luồng sáng nón rọi xuống lòng đường
function streetLamp() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(.09, .12, .09, 14), M.rim, 0, .045, 0));
  g.add(mesh(new THREE.TorusGeometry(.082, .02, 8, 14), M.rim, 0, .1, 0, false).rotateX(Math.PI / 2));
  g.add(mesh(new THREE.CylinderGeometry(.04, .052, 1.3, 12), M.rim, 0, .7, 0));
  // nửa vòng xuyến làm cổ ngỗng: xoay sang mặt phẳng zy nên vắt từ đỉnh cột ra trước đúng .44
  const neck = mesh(new THREE.TorusGeometry(.22, .032, 8, 16, Math.PI), M.rim, 0, 1.35, .22);
  neck.rotation.y = -Math.PI / 2; g.add(neck);
  g.add(mesh(new THREE.ConeGeometry(.17, .13, 16), M.rim, 0, 1.33, .44));
  g.add(mesh(new THREE.SphereGeometry(.082, 14, 12), M.bulb, 0, 1.26, .44, false));
  const cone = glowCone(.62, 1.2, glowMat); cone.position.set(0, 1.26, .44); g.add(cone);
  return g;
}

// đèn pha ba chân bỏ quên ở công trường, hai pha chụm xuống chỗ đang đào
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
  // biển chấm than móc dưới thanh rào, treo lủng lẳng nên đung đưa được theo gió
  const sign = new THREE.Group(); sign.position.set(-.06, .3, .05);
  for (const hx of [-.07, .07]) sign.add(mesh(new THREE.CylinderGeometry(.008, .008, .05, 8), M.slate, hx, -.02, 0, false));
  sign.add(mesh(new THREE.BoxGeometry(.22, .15, .02), M.yellow, 0, -.1, 0),
    mesh(new THREE.BoxGeometry(.026, .062, .026), M.dark, 0, -.082, .012, false),
    mesh(new THREE.BoxGeometry(.026, .024, .026), M.dark, 0, -.138, .012, false));
  b.add(sign); b.userData.sign = sign;
  return b;
}

// đạo cụ dựng riêng: công nhân cầm, mà công trường vắng người cũng bày ra được
function buildJack() {
  const g = new THREE.Group();
  // ghi-đông nằm ngang trước mặt công nhân (trục z) để hai tay nắm hai đầu, không bắt chéo
  const handle = mesh(new THREE.CylinderGeometry(.028, .028, .42, 12), M.slate, 0, .55, 0); handle.rotation.x = Math.PI / 2; g.add(handle);
  g.add(mesh(new THREE.CylinderGeometry(.115, .1, .28, 16), M.yellow, 0, .39, 0));
  g.add(mesh(new THREE.CylinderGeometry(.068, .048, .15, 14), M.slate, 0, .2, 0));
  const bit = mesh(new THREE.ConeGeometry(.04, .2, 12), M.steel, 0, .08, 0); bit.rotation.x = Math.PI; g.add(bit);
  // công nhân xoay yaw π/2 nên tay trái nằm phía -z của máy khoan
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

// ───────────── sân sau: nhà đang xây dở, giàn giáo, cẩu, máy trộn hồ, xe rùa, xà beng ─────────────
// ngẫu nhiên nhưng gieo theo tên project: dựng lại cảnh thì mọi thứ vẫn y chỗ cũ
function seeded(key) {
  let h = 2166136261;
  for (const ch of String(key)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return () => { h = Math.imul(h ^ h >>> 15, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
const box = (w, h, d, mat, x, y, z, shadow) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, shadow);
const ball = (r, mat, x, y, z, shadow) => mesh(new THREE.SphereGeometry(r, 12, 10), mat, x, y, z, shadow);
// thanh tròn nối hai điểm: cột, giằng chéo, tay cầm, xà beng
const UP = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, mat, shadow) {
  const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat, 0, 0, 0, shadow);
  m.position.set(...a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// gạch xây dùng InstancedMesh: cả bức tường chỉ tốn một draw call
function bricks(list) {
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(.2, .095, .1), M.brick, list.length), o = new THREE.Object3D();
  list.forEach(([x, y, z, ry = 0], i) => { o.position.set(x, y, z); o.rotation.y = ry; o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.castShadow = m.receiveShadow = true; return m;
}

const HOUSE_K = 1.4; // phóng nhà + giàn giáo cho cân với công nhân
const HW = 1.35, HD = .95; // mặt bằng nhà
const HOUSES = [
  // khung bê tông: một sàn đã đổ, tầng trên mới dựng vài cột còn thò thép chờ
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
    // cây chống sàn + lưới thép sàn + xô bê tông + bó thép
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
  // tường gạch xây dở: đỉnh tường lởm chởm, chừa ô cửa sổ phía sau và cửa ra vào phía trước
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
    // khung cửa sổ + lanh tô + khung cửa ra vào + gạch rơi + khay vữa
    for (const x of [-.23, .21]) g.add(box(.03, .3, .045, M.plank, x, .38, -HD / 2 + .01, false));
    g.add(box(.54, .045, .12, M.concrete, -.01, .6, -HD / 2), box(.015, .29, .02, M.plank, -.01, .38, -HD / 2 + .02, false), box(.42, .015, .02, M.plank, -.01, .38, -HD / 2 + .02, false));
    for (const x of [-.44, -.01]) g.add(box(.045, .38, .06, M.plank, x, .29, HD / 2));
    g.add(box(.5, .045, .06, M.plank, -.225, .5, HD / 2));
    const loose = []; for (let i = 0; i < 5; i++) loose.push([HW / 2 + .1 + rnd() * .1, .05, -.3 + rnd() * .6, rnd() * 3]); g.add(bricks(loose));
    g.add(box(.26, .03, .2, M.plank, -HW / 2 - .16, .015, HD / 2 - .2), box(.2, .025, .15, M.sand, -HW / 2 - .16, .04, HD / 2 - .2, false), rod([-HW / 2 - .1, .06, HD / 2 - .15], [-HW / 2 - .02, .1, HD / 2 - .05], .008, M.steel, false));
  },
  // nhà đang lợp mái: tường tô xong, vì kèo đã gác, ngói mới lợp được một bên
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
    // hàng ngói, thanh mè phần chưa lợp, diềm mái, ống khói, khung cửa, thang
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

// giàn giáo ôm hông nhà: chân ống thép, sàn ván hai tầng, giằng chéo mặt ngoài
function scaffold(len = 1.05) {
  const g = new THREE.Group(), xs = [-.15, .15], zs = [-len / 2, 0, len / 2];
  for (const x of xs) for (const z of zs) g.add(rod([x, 0, z], [x, 1.2, z], .018, M.steel));
  for (const y of [.5, .95]) {
    g.add(box(.33, .035, len + .06, M.plank, 0, y, 0));
    for (const x of xs) g.add(rod([x, y + .2, -len / 2], [x, y + .2, len / 2], .012, M.steel, false));
  }
  g.add(rod([.15, 0, -len / 2], [.15, .5, 0], .011, M.steel, false), rod([.15, .5, 0], [.15, .95, len / 2], .011, M.steel, false));
  // chi tiết: đế cột, khớp nối, tay vịn giữa + ván chân, giằng hai đầu và mặt trong, xô vữa, ván tựa
  for (const x of xs) for (const z of zs) { g.add(box(.06, .012, .06, M.steel, x, .006, z, false)); for (const y of [.5, .95]) g.add(ball(.026, M.dark, x, y, z, false)); }
  for (const y of [.5, .95]) for (const x of xs) {
    g.add(rod([x, y + .1, -len / 2], [x, y + .1, len / 2], .01, M.steel, false), box(.016, .05, len + .04, M.plank, x + Math.sign(x) * .01, y + .045, 0, false));
  }
  for (const z of [-len / 2, len / 2]) for (const [y0, y1] of [[0, .5], [.5, .95]]) g.add(rod([-.15, y0, z], [.15, y1, z], .009, M.steel, false), rod([.15, y0, z], [-.15, y1, z], .009, M.steel, false));
  g.add(rod([-.15, 0, -len / 2], [-.15, .5, 0], .011, M.steel, false), rod([-.15, .5, 0], [-.15, .95, len / 2], .011, M.steel, false));
  for (const x of xs) for (const z of zs) g.add(rod([x, 1.2, z], [x, 1.26, z], .02, M.yellow, false));
  g.add(mesh(new THREE.CylinderGeometry(.045, .038, .06, 10), M.yellow, -.06, .98, len / 4, false), box(.16, .02, .05, M.plank, .06, .978, -len / 4, false));
  for (const x of [.19, .31]) g.add(rod([x + .03, 0, len / 2 + .02], [x - .08, .62, len / 2 + .02], .012, M.plank, false));
  for (let i = 1; i < 5; i++) g.add(rod([.22 - i * .022, i * .12, len / 2 + .02], [.34 - i * .022, i * .12, len / 2 + .02], .009, M.plank, false));
  return g;
}

// cẩu tháp mini: cần quay và tời lên xuống, chỉ chạy khi lô có session đang chạy
function crane() {
  const g = new THREE.Group(), H = 1.95;
  g.add(box(.3, .09, .3, M.concrete, 0, .045, 0));
  for (const x of [-.045, .045]) for (const z of [-.045, .045]) g.add(rod([x, .08, z], [x, H, z], .014, M.rig));
  for (let i = 0; i < 6; i++) { const y = .12 + i * .3, k = i % 2 ? 1 : -1;
    g.add(rod([-.045, y, .045 * k], [.045, y + .3, .045 * k], .008, M.rig, false), rod([.045 * k, y, -.045], [.045 * k, y + .3, .045], .008, M.rig, false)); }
  const jib = new THREE.Group(); jib.position.y = H; g.add(jib);
  jib.add(box(1.42, .06, .07, M.rig, .36, .03, 0), box(.2, .14, .16, M.slate, -.28, -.02, 0), box(.13, .13, .13, M.plaster, .08, -.07, .08),
    rod([0, .06, 0], [0, .3, 0], .016, M.rig), rod([0, .3, 0], [1.02, .06, 0], .006, M.dark, false), rod([0, .3, 0], [-.34, .06, 0], .006, M.dark, false));
  const cable = mesh(new THREE.CylinderGeometry(.006, .006, 1, 6).translate(0, -.5, 0), M.dark, .92, 0, 0, false);
  const load = new THREE.Group(); load.position.x = .92;
  load.add(box(.22, .03, .17, M.plank, 0, 0, 0), bricks([[-.05, .065, -.03], [.05, .065, .04], [0, .16, 0]]),
    rod([-.09, .02, 0], [0, .2, 0], .005, M.dark, false), rod([.09, .02, 0], [0, .2, 0], .005, M.dark, false));
  jib.add(cable, load);
  const set = (swing, drop) => { jib.rotation.y = swing; cable.scale.y = drop - .2; load.position.y = -drop; };
  g.userData = { set };
  return g;
}

// máy trộn hồ: thùng nghiêng trên khung hai bánh, thùng quay khi lô có việc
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

// xe rùa chở cát
function wheelbarrow() {
  const g = new THREE.Group();
  const tray = mesh(new THREE.CylinderGeometry(.2, .13, .15, 4).rotateY(Math.PI / 4), M.mug, .02, .23, 0); tray.scale.set(1.35, 1, 1); g.add(tray);
  const heap = ball(.13, M.sand, .02, .3, 0); heap.scale.set(1.35, .55, .95); g.add(heap);
  const wheel = new THREE.Group(); wheel.position.set(.25, .085, 0);
  wheel.add(mesh(new THREE.CylinderGeometry(.085, .085, .055, 16).rotateX(Math.PI / 2), M.dark), ball(.028, M.curb, 0, 0, .035, false), box(.11, .018, .062, M.curb, 0, 0, 0, false));
  g.add(wheel);
  for (const z of [-.11, .11]) g.add(rod([.25, .09, z * .4], [-.14, .19, z], .014, M.slate), rod([-.14, .19, z], [-.38, .26, z * 1.25], .014, M.slate),
    rod([-.38, .26, z * 1.25], [-.46, .275, z * 1.3], .022, M.dark, false), rod([-.12, .19, z], [-.15, 0, z * 1.15], .014, M.slate));
  // trái trước, phải sau: mũi xe +x thì tay trái công nhân ở phía -z
  const grips = [-1, 1].map(k => { const o = new THREE.Object3D(); o.position.set(-.42, .268, k * .14); g.add(o); return o; });
  g.userData = { wheel, heap, grips };
  return g;
}

// chồng gạch trên pallet, xà beng dựng tựa bên cạnh
function brickStack() {
  const g = new THREE.Group(), list = [];
  for (let r = 0; r < 3; r++) for (let i = 0; i < 2 - (r === 2); i++) for (let k = 0; k < 2; k++) list.push([-.11 + i * .215, .11 + r * .1, -.056 + k * .112]);
  g.add(box(.5, .05, .3, M.plank, 0, .025, 0), bricks(list));
  const foot = [.52, .02, .08], head = [.17, .62, .02];
  g.add(rod(foot, head, .018, M.bar), rod(head, [.09, .66, .01], .018, M.bar), rod([.09, .66, .01], [.07, .61, .01], .012, M.bar, false), rod(foot, [.58, .008, .1], .012, M.steel, false));
  return g;
}

// mỗi project bốc một kiểu nhà rồi nhớ luôn trong trình duyệt; ưu tiên kiểu đang ít dùng để các lô không giống hệt nhau
function houseOf(key, roll) {
  let seen = {}; try { seen = JSON.parse(localStorage.getItem('siteHouses')) || {}; } catch {}
  if (!HOUSES[seen[key]]) {
    const used = HOUSES.map((_, i) => Object.values(seen).filter(v => v === i).length), pool = used.flatMap((n, i) => n === Math.min(...used) ? [i] : []);
    seen[key] = pool[roll * pool.length | 0]; try { localStorage.setItem('siteHouses', JSON.stringify(seen)); } catch {}
  }
  return HOUSES[seen[key]];
}

// chòi nghỉ: sàn ván, cột tre, vách lửng sau lưng, mái lá hai dốc, ghế dài, bàn trà, đèn lồng.
// Mái chỉ đua ra trước tới ngang mặt người ngồi nên nhìn chếch từ trên vẫn thấy mặt
const HUT_SEATS = 4, SEAT_GAP = .75, HUT_W = HUT_SEATS * SEAT_GAP + .75, TABLE = .4; // TABLE: bề ngang chừa cho bàn trà
const seatX = i => (i - (HUT_SEATS - 1) / 2) * SEAT_GAP - TABLE / 2;
const HUT_BACK = -.62, HUT_FRONT = .2, RIDGE = { y: 2.08, z: -.35 }, EAVE = { y: 1.65, half: .6 };
function restHut() {
  const g = new THREE.Group(), w = HUT_W / 2, mid = (HUT_BACK + HUT_FRONT) / 2;
  g.add(box(HUT_W + .16, .02, 1.12, M.plank, 0, .008, mid, false));
  for (let i = 1; i < 6; i++) g.add(box(HUT_W + .16, .004, .012, M.crate, 0, .019, HUT_BACK - .15 + i * .187, false));
  // cột tre có đốt, kê trên đá tảng
  for (const x of [-w, w]) for (const z of [HUT_BACK, HUT_FRONT]) {
    g.add(rod([x, 0, z], [x, 1.75, z], .038, M.bamboo), box(.13, .05, .13, M.stone, x, .025, z, false));
    for (const y of [.45, .95, 1.4]) g.add(mesh(new THREE.CylinderGeometry(.045, .045, .025, 8), M.wood, x, y, z, false));
  }
  // vách lửng phía sau + tay vịn hai đầu
  for (let x = -w + .14; x < w - .1; x += .15) g.add(rod([x, .02, HUT_BACK], [x, .55, HUT_BACK], .017, M.bamboo, false));
  for (const y of [.2, .56]) g.add(rod([-w, y, HUT_BACK], [w, y, HUT_BACK], .022, M.wood, false));
  for (const x of [-w, w]) g.add(rod([x, .42, HUT_BACK], [x, .42, HUT_FRONT], .022, M.wood, false), rod([x, .02, HUT_BACK], [x, .42, HUT_FRONT], .012, M.bamboo, false));
  for (const z of [HUT_BACK, HUT_FRONT]) g.add(rod([-w - .05, 1.63, z], [w + .05, 1.63, z], .028, M.bamboo));
  // mái lá: mỗi dốc một tấm lót, ba lớp lá chồng nhau và hàng tua rủ ở diềm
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
  // đầu hồi: hai thanh kèo bắt chéo nhô khỏi nóc
  for (const x of [-w - .12, w + .12]) for (const k of [-1, 1])
    g.add(rod([x, EAVE.y, RIDGE.z + k * EAVE.half * .95], [x, RIDGE.y + .2, RIDGE.z - k * .15], .018, M.wood, false));
  // ghế dài trải chiếu
  const bench = HUT_W - TABLE - .22, bx = -TABLE / 2;
  g.add(box(bench, .05, .3, M.crate, bx, .115, -.04), box(bench - .08, .008, .26, M.straw, bx, .144, -.04, false));
  for (const x of [-bench / 2 + .1, 0, bench / 2 - .1]) g.add(box(.07, .1, .26, M.wood, bx + x, .05, -.04));
  // bàn trà ở đầu ghế: ấm, hai cái cốc
  const tx = w - .27;
  g.add(box(.34, .035, .34, M.wood, tx, .22, 0), box(.07, .2, .07, M.crate, tx, .11, 0));
  g.add(mesh(new THREE.CylinderGeometry(.052, .052, .17, 12), M.flask, tx - .04, .325, -.05), mesh(new THREE.CylinderGeometry(.042, .052, .04, 12), M.white, tx - .04, .43, -.05, false));
  for (const [x, z] of [[.09, .02], [.02, .1]]) g.add(mesh(new THREE.CylinderGeometry(.034, .029, .06, 10), M.mug, tx + x, .27, z, false));
  // nón lá treo trên vách, đèn lồng treo ở diềm trước sáng lên khi trời tối
  const hat = mesh(new THREE.ConeGeometry(.2, .11, 18), M.straw, w - .3, .78, HUT_BACK + .05); hat.rotation.x = Math.PI / 2; g.add(hat);
  g.add(rod([w - .3, .8, HUT_BACK], [w - .3, 1.63, HUT_BACK], .005, M.dark, false));
  const lx = -w + .2;
  g.add(rod([lx, 1.63, HUT_FRONT], [lx, 1.49, HUT_FRONT], .006, M.dark, false), ball(.07, M.bulb, lx, 1.42, HUT_FRONT, false),
    box(.09, .025, .09, M.dark, lx, 1.49, HUT_FRONT, false), box(.06, .02, .06, M.dark, lx, 1.35, HUT_FRONT, false));
  return g;
}

// bày sân sau của một lô; side = phía đặt nhà (+1 phải, -1 trái)
function addYard(g, w, d, key, side) {
  const { dir } = g.userData, rnd = seeded(key), s = side || (rnd() < .5 ? -1 : 1);
  // lô phía nam có sân sau nằm gần camera: đẩy sát mép sau hơn cho đỡ che công nhân
  const z = dir * (d / 2 - (dir > 0 ? 1.15 : 1.55));
  if (!side) g.userData.bar.position.x = -s * (w / 2 - .7);
  // dz dương = nhích về phía đường
  const put = (o, x, dz, ry = 0) => { o.position.set(x, .1, z - dir * dz); o.rotation.y = ry; g.add(o); return o; };
  const house = put(new THREE.Group(), s * (w / 2 - 1.9), 0);
  house.add(box(HW + .16, .07, HD + .16, M.base, 0, .035, 0));
  houseOf(key, rnd())(house, rnd);
  house.scale.set(HOUSE_K, HOUSE_K * (dir > 0 ? .85 : 1), HOUSE_K);
  const sc = scaffold(); sc.position.x = s * (HW / 2 + .22); if (s < 0) sc.scale.x = -1; house.add(sc);
  const cr = put(crane(), s * (w / 2 - 3.1), -.5);
  const base = Math.atan2(-.55, s * .8); cr.userData.set(base, .45);
  const mx = put(mixer(), -s * (w / 2 - 1.5), .15, s > 0 ? Math.PI + .35 : -.35);
  // lô có người thì giữa sân là chòi nghỉ; công trường vắng (cho sẵn side, hẹp hơn) bày gạch và xe rùa
  if (side) { put(brickStack(), -s * .62, -.38, rnd() - .5); put(wheelbarrow(), -s * .12, .46, rnd() * 5); }
  else { const hut = g.userData.hut = put(restHut(), -s * .75, 0); hut.position.z = dir * (d / 2 - 1.45); }
  g.userData.works = { crane: cr, drum: mx.userData.drum, base, t: rnd() * 9 };
}

// session trong lô đang chạy thì cẩu quay, máy trộn quay; không ai chạy thì đứng im
function work(g, dt, busy) {
  const u = g.userData.works; if (!u || !busy) return;
  const t = (u.t += dt);
  u.crane.userData.set(u.base + Math.sin(t * .45) * .75, .5 + Math.sin(t * .9) * .2);
  u.drum.rotation.y += 3.4 * dt;
}

// ───────────── chỗ làm của một công nhân: rig + dụng cụ + hố + đống đất ─────────────
// toạ độ giữ nguyên hệ của Gemini (gốc = tâm tile cũ, mặt đường y = .10), nên các
// con số trong hoạt ảnh bên dưới dùng lại được nguyên văn
function buildStation(s) {
  const h = hue(s.id || s.title), st = new THREE.Group(), shirt = shirtOf(h), zm = zoneOf(h);

  // ô riêng: nền nhạt + viền đậm + 4 cọc góc
  const zone = new THREE.Group(); zone.position.set(ZONE_X, .101, ZONE_Z);
  const fill = mesh(new THREE.ShapeGeometry(rrect(ZONE_W, ZONE_D, .28), 6).rotateX(-Math.PI / 2), zm.fill); fill.castShadow = false; zone.add(fill);
  const ring = rrect(ZONE_W, ZONE_D, .28); ring.holes.push(rrect(ZONE_W - .1, ZONE_D - .1, .23, new THREE.Path()));
  zone.add(mesh(new THREE.ShapeGeometry(ring, 6).rotateX(-Math.PI / 2), zm.ring, 0, .002, 0, false));
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = px * (ZONE_W / 2 - .12), z = pz * (ZONE_D / 2 - .12);
    zone.add(mesh(new THREE.CylinderGeometry(.025, .03, .26, 8), M.white, x, .13, z), mesh(new THREE.SphereGeometry(.05, 10, 8), shirt, x, .28, z)); }
  st.add(zone);

  // góc nghỉ: thùng gỗ làm ghế + thùng nhỏ đặt bình trà và cốc
  st.add(mesh(new THREE.BoxGeometry(.38, .14, .32), M.crate, SEAT_X, .17, SEAT_Z - .04));
  const tea = new THREE.Group(); tea.position.set(SEAT_X - .44, .1, SEAT_Z - .12);
  tea.add(mesh(new THREE.BoxGeometry(.24, .16, .24), M.crate, 0, .08, 0));
  tea.add(mesh(new THREE.CylinderGeometry(.055, .055, .2, 14), M.flask, -.04, .26, -.03), mesh(new THREE.CylinderGeometry(.045, .055, .05, 14), M.white, -.04, .385, -.03));
  const mug = new THREE.Group(); mug.position.set(.06, .2, .05);
  mug.add(mesh(new THREE.CylinderGeometry(.045, .038, .075, 14), M.mug), mesh(new THREE.CircleGeometry(.04, 14).rotateX(-Math.PI / 2), M.tea, 0, .033, 0, false));
  tea.add(mug); st.add(tea);

  // hố nhựa đường bị khoan + viền sỏi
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

  // vai đặt ngoài mép áo phản quang để bắp tay không bị thân áo nuốt khi xoay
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
  // cốc treo dưới cẳng tay phải nên nó theo cả khuỷu tay chứ không chỉ theo vai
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

  c.jack = buildJack(); c.bit = c.jack.userData.bit;
  c.jackGripL = c.jack.userData.gripL; c.jackGripR = c.jack.userData.gripR;
  c.jack.position.set(JACK_AT.x, .1, JACK_AT.z); st.add(c.jack);
  c.shovel = buildShovel(); c.dirt = c.shovel.userData.dirt; st.add(c.shovel);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(ZONE_W, 1.4, ZONE_D), M.hit); hit.position.set(ZONE_X, .7, ZONE_Z); st.add(hit);
  hit.userData.station = st;

  st.userData = { s, c, hit, seat: null, inHut: false, mode: '', t: Math.random() * 40, blinkTimer: Math.random() * 2, blinking: false,
    lastSweat: -1, lastPuff: -1, act: '', particles: [], pit: [pit, pile], kits: {} };
  return st;
}

// ───────────── đi lại: mọi đường đi nằm gọn trong ô của công nhân, toạ độ [x, z] ─────────────
const SEAT = [SEAT_X, SEAT_Z], FRONT = [-.35, .78], LEFT = [-.82, 0], BACK_L = [-.75, -.7], BACK_M = [.18, -.76], FRONT_R = [.8, .74],
  PACE_A = [-.2, .76], PACE_B = [.6, .76], ENTRY = new THREE.Vector3(-.95, .1, .86),
  SPOT = { wait: PACE_A, rest: SEAT },
  // rảnh thì đi một vòng: ra sau ngó nghiêng, vòng lên trước vươn vai rồi về ghế
  STROLL = [{ path: [SEAT, FRONT, LEFT, BACK_L, BACK_M] }, { pause: 2.2, act: 'look' }, { path: [BACK_M, BACK_L, LEFT, FRONT, FRONT_R] },
    { pause: 2.4, act: 'stretch' }, { path: [FRONT_R, FRONT, SEAT] }];
const STROLL_SPEED = .55, TRAVEL_SPEED = .8;
const segLen = (p, i) => Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
const pathLen = p => p.reduce((sum, _, i) => i ? sum + segLen(p, i) : 0, 0);
// vị trí và hướng mặt sau khi đi được quãng s; hết đường thì trả null
function pathAt(p, s) {
  for (let i = 1; i < p.length; i++) {
    const len = segLen(p, i);
    if (len > 0 && s <= len) { const [ax, az] = p[i - 1], [bx, bz] = p[i]; return { x: lerp(ax, bx, s / len), z: lerp(az, bz, s / len), yaw: Math.atan2(bx - ax, bz - az) }; }
    s -= len;
  }
  return null;
}
// bước chân theo quãng đường đi được nên không bị trượt chân; quay người từ từ ở khúc cua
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
  // đứng dậy khỏi ghế hay về ghế đều vòng qua phía trước, khỏi đi xuyên thùng gỗ
  if (fromStance === 'rest' && Math.hypot(a[0] - SEAT_X, a[1] - SEAT_Z) < .1) p.push(FRONT);
  if (stance === 'rest' && a[0] < -.4 && a[1] < -.3) p.push(LEFT);
  if (stance === 'rest' || fromStance === 'new') p.push(FRONT);
  p.push(...ACTIONS[stance]?.via || [], ACTIONS[stance]?.at || SPOT[stance]);
  return p;
}

// chỗ ngồi trong chòi, toạ độ trong hệ của ô
function seatSpot(st) {
  const h = st.parent.userData.hut.position;
  return [h.x + seatX(st.userData.seat) - st.position.x, h.z - st.position.z + .04];
}
// đường từ góc nghỉ của ô vào ghế trong chòi: ra khe giữa hai ô, đi dọc khe tới sân sau, rồi vào từ phía trước ghế
function hutPath(st) {
  const { hut, dir, d } = st.parent.userData, [x, z] = seatSpot(st), hx = hut.position.x - st.position.x;
  const gap = ZONE_X + (hx > ZONE_X ? 1 : -1) * CELL_X / 2, aisle = dir * (d / 2 - 2.4) - st.position.z, front = z + .46;
  const p = [FRONT, [gap, FRONT[1]], [gap, aisle]];
  // lô phía nam: mặt chòi quay ra sau lô, phải vòng qua đầu chòi
  if (dir > 0) { const end = hx + (gap > hx ? 1 : -1) * (HUT_W / 2 + .25); p.push([end, aisle], [end, front]); }
  p.push([x, front], [x, z]);
  return p;
}
// đoạn đường còn lại để vào chòi (hoặc đã đi để ra), tính từ chỗ đang đứng
const nearest = (p, a) => p.reduce((best, q, i) => Math.hypot(q[0] - a[0], q[1] - a[1]) < Math.hypot(p[best][0] - a[0], p[best][1] - a[1]) ? i : best, 0);
function pathTo(st, from, stance) {
  const a = [from.pos.x, from.pos.z], p = hutPath(st);
  // đang ở ngoài ô của mình (trong chòi hoặc giữa đường) thì đi tiếp / quay lại theo đúng lối đó
  const out = from.hut, i = out ? nearest(p, a) : 0;
  if (stance === 'hut') return [a, ...p.slice(i)];
  return [a, ...p.slice(0, i + 1).reverse(), ...route('hut', { x: FRONT[0], z: FRONT[1] }, stance).slice(1)];
}

// bộ đạo cụ của một việc, dựng lần đầu công nhân làm tới rồi giữ lại
function kitOf(st, mode) {
  const u = st.userData; if (u.kits[mode]) return u.kits[mode];
  const kit = u.kits[mode] = ACTIONS[mode].build(st);
  if (kit.props) st.add(kit.props);
  // đồ cầm tay đặt trong hệ của ô, trừ món đã gắn sẵn lên thân / tay
  for (const o of kit.held) if (!o.parent) st.add(o);
  return kit;
}
function hideTools(st) {
  const u = st.userData; u.c.jack.visible = u.c.shovel.visible = false;
  for (const kit of Object.values(u.kits)) for (const o of kit.held) o.visible = false;
}
// bày đạo cụ của việc đang làm, cất đạo cụ của việc khác
function dress(st) {
  const u = st.userData, A = ACTIONS[u.mode], kit = A && kitOf(st, u.mode);
  for (const k of Object.values(u.kits)) if (k.props) k.props.visible = k === kit;
  for (const o of u.pit) o.visible = !A || !!A.pit;
  hideTools(st);
  A?.reset?.(st, kit);
  return kit;
}

// tư thế gốc khi đã tới chỗ làm
function settle(st) {
  const u = st.userData, c = u.c, A = ACTIONS[u.mode], kit = dress(st);
  c.cup.visible = false; c.mug.visible = true; c.body.scale.set(1, 1, 1); c.eyeL.scale.y = c.eyeR.scale.y = 1;
  c.root.scale.setScalar(WORKER_K); c.body.position.set(0, .25, 0); c.body.rotation.set(0, 0, 0); c.head.rotation.set(0, 0, 0);
  for (const p of [c.armL, c.armR, c.elbowL, c.elbowR, c.legL, c.legR]) p.rotation.set(0, 0, 0);
  const [x, z] = u.stance === 'wait' ? SPOT.wait : u.stance === 'hut' ? seatSpot(st) : A?.at || SPOT.rest; c.root.position.set(x, .1, z);
  c.root.rotation.y = A ? A.yaw : .42; c.mouth.scale.set(...(A?.mouth || [1.25, 1.25]), 1);
  for (const o of kit?.held || []) o.visible = true;
}

// chỗ và tư thế hiện tại; hut = đang ngồi trong chòi hoặc đang trên đường ra vào chòi
const whereIs = st => { const u = st.userData; return { stance: u.stance, pos: u.c.root.position.clone(), yaw: u.c.root.rotation.y, hut: u.stance === 'hut' || !!u.go?.hut }; };

// đổi việc thì đi bộ tới chỗ mới thay vì nhảy cóc. u.from là chỗ cũ khi cảnh vừa được dựng lại
function setMode(st, mode) {
  const u = st.userData, c = u.c, stance = u.s.waiting ? 'wait' : mode; if (u.stance === stance) return;
  const from = u.from || (u.stance && whereIs(st));
  u.from = null; u.mode = mode; u.stance = stance; u.act = '';
  settle(st);
  if (!from) return;
  // đang đi dính tới chòi mà cảnh dựng lại thì tính lại đường: sân sau có thể đã lùi ra xa
  if (from.stance !== stance || (u.go && (u.go.hut || stance === 'hut'))) {
    const hut = from.hut || stance === 'hut';
    u.go = { path: hut ? pathTo(st, from, stance) : route(from.stance, from.pos, stance), s: 0, hut };
  }
  if (!u.go) return;
  hideTools(st); c.root.position.copy(from.pos); c.root.rotation.y = from.yaw;
}

// đang trên đường tới chỗ làm; tới nơi thì bắt đầu chu kỳ từ đầu
function travel(st, dt) {
  const u = st.userData, c = u.c, at = pathAt(u.go.path, u.go.s += dt * TRAVEL_SPEED);
  if (!at) { u.go = null; u.t = 0; u.beat = -1; settle(st); return; }
  c.sweat.visible = false;
  walkPose(c, at, u.go.s, dt);
}

// ───────────── hạt hoạt hình: bụi, sao, cục đất, giọt mồ hôi ─────────────
const puffGeo = new THREE.SphereGeometry(.072, 10, 10), cubeGeo = new THREE.BoxGeometry(.068, .068, .068);
const sparkGeo = new THREE.OctahedronGeometry(.042, 0), sweatGeo = new THREE.SphereGeometry(.026, 8, 8);
const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfef08a }), sweatDropMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
// lá khô bay ngang công trường vắng: vật liệu dùng chung nên đừng dispose khi hạt chết
const leafGeo = new THREE.SphereGeometry(.055, 8, 6), leafMats = [std(0xf59e0b), std(0xef4444), std(0x84cc16)];
const V = (x, y, z) => new THREE.Vector3(x, y, z), R = () => Math.random() - .5;
const DROPS = { water: [sweatGeo, sweatDropMat, 2, -.3, 1], grit: [cubeGeo, M.stone, 3, .5, .55],
  plaster: [cubeGeo, M.plaster, 2, .15, .45], sand: [cubeGeo, M.sand, 4, .35, .75] };
// tên project sơn lên dải mặt tiền của lô, như chữ kẻ trên mặt đường
const groundName = (name, w) => {
  const H = .4, PX = 160, up = name.toUpperCase(), cv = document.createElement('canvas'), x = cv.getContext('2d'), f = px => `800 ${px}px system-ui, sans-serif`;
  let px = 112; x.font = f(px); x.letterSpacing = '6px';
  const maxW = w / H * PX, tw0 = x.measureText(up).width; if (tw0 > maxW) { px = Math.floor(px * maxW / tw0); x.font = f(px); }
  const tw = Math.ceil(x.measureText(up).width) + 24; cv.width = tw; cv.height = PX; x.font = f(px); x.letterSpacing = '6px';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = 'rgba(248,250,252,.9)'; x.fillText(up, tw / 2, PX / 2 + 4);
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(tw / PX * H, H), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.userData.gname = true; return m;
};
let zMat = null; // chữ Z vẽ bằng canvas, tạo lần đầu cần tới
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
  if (kind === 'zzz') return add(zSprite(), V(.12, .28, R() * .05), 0, 'zzz', 2.2);
  if (kind === 'leaf') { const m = mesh(leafGeo, leafMats[Math.random() * 3 | 0], 0, 0, 0, false); m.scale.set(1, .35, .75);
    return add(m, V(1.35 + Math.random() * .5, -.05, R() * .3), 0, 'leaf', 4); }
  if (kind === 'fly') {
    // đom đóm hai lớp: lõi trắng vàng đặc + hào quang cộng màu to hơn, cả hai cùng nhấp nháy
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
  // giọt nước, vụn vữa, cát: rơi rồi nảy trên mặt đường
  if (DROPS[kind]) {
    const [geo, mat, n, lift, size] = DROPS[kind];
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(geo, mat); m.scale.setScalar(size);
      add(m, V(R() * .45, lift + Math.random() * .35, R() * .45), -4.5, 'solid', .5); }
    return;
  }
  for (let i = 0, n = kind === 'drill' ? 5 : 6; i < n; i++) {
    if (i % 2 === 0) add(new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: kind === 'drill' ? 0xf8fafc : 0xfde68a, transparent: true, opacity: .85 })),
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

// ───────────── hoạt ảnh — nguyên văn bản Gemini, đổi state global sang state từng rig ─────────────
function animate(st, dt) {
  const u = st.userData, c = u.c, t = (u.t += dt);

  u.blinkTimer += dt;
  if (!u.blinking && u.blinkTimer > 2.6 + Math.sin(t) * .5) { u.blinking = true; u.blinkTimer = 0; }
  if (u.blinking) {
    if (u.blinkTimer < .13) c.eyeL.scale.y = c.eyeR.scale.y = .1;
    else { c.eyeL.scale.y = c.eyeR.scale.y = 1; u.blinking = false; u.blinkTimer = 0; }
  // ngủ / nhấp trà tự nhắm mắt ở dưới, nên mỗi frame mở mắt lại trước
  } else c.eyeL.scale.y = c.eyeR.scale.y = 1;

  if (u.go) { travel(st, dt); stepParticles(st, dt); return; }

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
    // chờ duyệt: ra mép ô vẫy tay gọi, lau mồ hôi "phù!", rồi sốt ruột đi sang đầu kia vẫy tiếp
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

// ───────────── rảnh: ra góc nghỉ — uống trà nóng, ngồi đung đưa chân, rảnh lâu thì ngủ gật ─────────────
const _w = new THREE.Vector3(), _w2 = new THREE.Vector3();
const localOf = (st, obj, dy = 0) => st.worldToLocal(obj.getWorldPosition(_w)).add(V(0, dy, 0));
// đi dạo: trả về false khi đã hết vòng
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
    // nhấp một ngụm rồi hạ cốc xuống đùi, hơi trà bốc lên khi cốc ở dưới
    const p = (t % 4.5) / 4.5, k = p < .4 ? Math.sin(p / .4 * Math.PI) : 0;
    c.legL.rotation.x = c.legR.rotation.x = -1.35;
    // cốc nằm dưới cẳng tay nên bù cả góc vai lẫn góc khuỷu để miệng cốc luôn ngửa lên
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

// ───────────── việc thợ hồ: định nghĩa ở site-actions.js, dùng chung đồ nghề của file này ─────────────
const ACTIONS = createActions({ THREE, M, std, mesh, box, ball, rod, bricks, wheelbarrow, V, lerp, smoothstep,
  reach, gripIn, walkPose, pathAt, pathLen, spawn, ARM_FORE, WALK_SPEED: STROLL_SPEED, LEFT, BACK_L, BACK_M, SHOVEL_AT, JACK_AT });

// ───────────── phố công trường: định nghĩa ở site-road.js, dùng chung đồ nghề của file này ─────────────
const ROADS = createRoads({ THREE, M, std, mesh, box, rod, V, spawn, stepParticles, streetLamp, beamMat, glowing });

// ───────────── công trường vắng người: dựng khi không có session nào trong 60' ─────────────
const EMPTY_W = 5.2, LEAN = V(1.16, .58, .1);
function buildEmptyLot(slot) {
  // đạo cụ bày gọn trong khoảng EMPTY_W giữa lô; toạ độ z tính cho lô phía bắc
  const w = EMPTY_W, d = lotDepth(1), g = buildLot(d, slotDir(slot)), tape = [];
  addYard(g, w, d, 'vắng', 1);
  g.userData.bar.position.x = -w / 2 + .78;
  paintName(g, 'tạm nghỉ');
  g.add(cone(-w / 2 + .62, d / 2 - .88, .2), cone(w / 2 - .55, d / 2 - .98, -.3));

  // dây cảnh báo vàng-đen căng giữa hai cọc tiêu, võng xuống ở giữa như dây thật
  const a = V(-w / 2 + .62, .46, d / 2 - .88), b = V(w / 2 - .55, .46, d / 2 - .98), n = 18;
  const yaw = -Math.atan2(b.z - a.z, b.x - a.x), seg = new THREE.BoxGeometry(a.distanceTo(b) / n * 1.1, .05, .008);
  for (const end of [a, b]) { const r = mesh(new THREE.TorusGeometry(.072, .014, 8, 14), M.dash, end.x, end.y - .02, end.z, false); r.rotation.x = Math.PI / 2; g.add(r); }
  for (let i = 0; i < n; i++) {
    const u = (i + .5) / n, m = mesh(seg, i % 3 ? M.dash : M.dark);
    m.position.lerpVectors(a, b, u).y -= Math.sin(u * Math.PI) * .09; m.rotation.y = yaw;
    g.add(m); tape.push({ m, u, yaw, y: m.position.y, z: m.position.z });
  }

  // đồ nghề bỏ lại trên vỉa hè: mũ bảo hộ úp, hộp đồ nghề, bình giữ nhiệt còn bốc khói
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

  // ụ đất giữa công trường, xẻng cắm thẳng trên đỉnh
  const pile = new THREE.Group(); pile.position.set(.55, .11, .45); g.add(pile);
  for (const [mx, my, mz, mr] of [[0, .11, 0, .3], [-.19, .07, .13, .21], [.2, .07, .1, .22], [.04, .08, -.17, .21]]) {
    const l = mesh(new THREE.SphereGeometry(mr, 12, 10), M.soil, mx, my * .65, mz); l.scale.y = .68; pile.add(l); }
  const shovel = buildShovel(); shovel.position.set(.52, .56, .42); shovel.rotation.set(LEAN.x, LEAN.y, LEAN.z); g.add(shovel);

  // máy khoan dựng tựa vào thanh rào chắn, mũi khoan hổng khỏi mặt đường
  const jack = buildJack(); jack.position.set(-w / 2 + 1.1, .12, -d / 2 + 1.02); jack.rotation.set(-.2, .42, .4); g.add(jack);

  // đèn pha ba chân quay về phía ụ đất, để qua đêm vẫn rọi chỗ đang đào dở
  const flood = floodlight(); flood.position.set(-.45, .1, 1.05); flood.rotation.y = Math.atan2(1, -.6); g.add(flood);

  // đèn công trường bỏ quên: ban đêm vẫn soi đống đồ nghề, không thì cảnh tối thui
  const lamp = new THREE.PointLight(0xffedd5, 0, w * 2.2); lamp.position.set(.3, 2.4 + w * .25, .6);   // build() cộng thêm vị trí lô
  Object.assign(g.userData, { tape, shovel, lamp, flask: V(flask.position.x, .36, flask.position.z), leafT: 0, steamT: 0 });
  return g;
}

// gió thổi qua: biển báo đung đưa — dùng cho cả lô có người lẫn công trường vắng
const swing = (isl, t) => { isl.userData.bar.userData.sign.rotation.x = Math.sin(t * 2.4) * .14 + Math.sin(t * 5.3) * .05; };

// đom đóm lập loè quanh lô khi bật chế độ đêm; ban ngày vẫn phải bước hạt cho đàn cũ tan hết
function fireflies(g, dt, w, d) {
  const u = g.userData;
  if (S.night && (u.flyT += dt) > .8) { u.flyT = 0; spawn(g, V(R() * w * .9, .35 + Math.random() * .9, R() * d * .9), 'fly'); }
  if (u.particles.length) stepParticles(g, dt);
}

function quiet(g, dt, t) {
  const u = g.userData;
  swing(g, t);
  // xẻng cắm trên ụ đất khẽ rung trong gió
  const sway = Math.sin(t * 2.5) * .022 + Math.sin(t * 6.1) * .008;
  u.shovel.rotation.set(LEAN.x + sway, LEAN.y, LEAN.z + sway * .6);
  // sóng gió chạy dọc dây cảnh báo: hai đầu buộc vào cọc nên biên độ lớn nhất ở giữa
  for (const s of u.tape) {
    const env = Math.sin(s.u * Math.PI), w = t * 5.4 - s.u * 7.5;
    s.m.position.set(s.m.position.x, s.y + Math.cos(t * 4.2 - s.u * 5) * .024 * env, s.z + Math.sin(w) * .055 * env);
    s.m.rotation.set(Math.sin(t * 6.2 - s.u * 8) * .38 * env, s.yaw + Math.cos(w) * .14 * env, 0);
  }
  // lá khô tạt ngang và hơi nóng từ bình giữ nhiệt; đom đóm do fireflies() lo
  if ((u.leafT += dt) > .85) { u.leafT = 0; spawn(g, V(-EMPTY_W / 2 - .4, .3 + Math.random() * .6, R() * u.d * .9), 'leaf'); }
  if ((u.steamT += dt) > .55) { u.steamT = 0; spawn(g, u.flask, 'steam'); }
  fireflies(g, dt, EMPTY_W, u.d);
}

// ───────────── mount / update / unmount: index.html điều khiển vòng đời ─────────────
let S = null; // mọi thứ của một lần mount; null khi view đang ẩn

export function mount(stage, { onOpen } = {}) {
  if (S) return;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.useLegacyLights = true;          // xem ghi chú ColorManagement ở đầu file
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

  S = { stage, renderer, scene, camera, world, hemi, sun, fill, onOpen, lots: [], islands: [], stations: [], sig: null, quiet: null, road: null, view: null, raf: 0,
    night: (() => { try { return localStorage.getItem('siteNight') !== '0'; } catch { return true; } })(),
    cam: { yaw: .78, pitch: .62, dist: 12, target: new THREE.Vector3() }, home: null,
    mouse: { x: 0, y: 0, moved: false, inside: false }, hovered: null, last: performance.now(),
    labels: stage.querySelector('.site-labels'), tip: stage.querySelector('.site-tip') };

  const el = renderer.domElement;
  let drag = null, moved = 0, isPan = false;
  const pointers = new Map();
  let pinch = null; // { dist, mid } khi kẹp 2 ngón tay
  const { minPan, maxPan } = S.pan = { minPan: new THREE.Vector3(-2.2, -0.1, -2.2), maxPan: new THREE.Vector3(2.2, 2.0, 2.2) };   // frame() nới theo cỡ phố

  // kéo trượt target dọc mặt đường (XZ, không đổi độ cao): right & forward tính từ yaw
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
  // raycast ngay tại điểm thả: không trông vào hover, vì click nhanh có thể chưa kịp qua một frame
  el.addEventListener('pointerup', e => {
    el.releasePointerCapture(e.pointerId);
    const wasClick = pointers.size === 1 && !isPan && moved < 4;
    pointers.delete(e.pointerId); pinch = null;
    if (pointers.size === 0) {
      if (wasClick) { const r = el.getBoundingClientRect(), st = hitAt(e.clientX - r.left, e.clientY - r.top); if (st?.userData.s.project && S.onOpen) S.onOpen(st.userData.s); }
      drag = null;
    } else if (pointers.size === 1) { const [rem] = [...pointers.values()]; drag = { x: rem.x, y: rem.y }; isPan = false; }
  });
  el.addEventListener('pointermove', e => {
    const r = el.getBoundingClientRect(); Object.assign(S.mouse, { x: e.clientX - r.left, y: e.clientY - r.top, moved: true, inside: true });
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()], dist = Math.hypot(b.x - a.x, b.y - a.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch) { S.cam.dist = Math.min(S.home ? S.home.dist * 2.5 : 80, Math.max(1.35, S.cam.dist * (pinch.dist / dist))); panCamera(mx - pinch.mid.x, my - pinch.mid.y); }
      pinch = { dist, mid: { x: mx, y: my } }; place(); return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (isPan) { panCamera(dx, dy); } else { S.cam.yaw -= dx * .006; S.cam.pitch = Math.min(1.35, Math.max(.15, S.cam.pitch + dy * .005)); }
    drag = { x: e.clientX, y: e.clientY }; place();
  });
  el.addEventListener('pointerleave', () => { S.mouse.inside = false; S.mouse.moved = true; });
  el.addEventListener('wheel', e => {
    e.preventDefault();
    // đã sát điểm xoay mà vẫn lăn tới: đẩy cả target theo hướng con trỏ thay vì kẹt cứng ở dist tối thiểu
    if (e.deltaY < 0 && S.cam.dist <= 1.5) {
      const r = el.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, S.camera);
      S.cam.target.addScaledVector(ray.ray.direction, .25).clamp(minPan, maxPan);
    } else S.cam.dist = Math.min(S.home ? S.home.dist * 2.5 : 80, Math.max(1.35, S.cam.dist * (1 + Math.sign(e.deltaY) * .1)));
    place();
  }, { passive: false });
  // WASD / mũi tên đi trên mặt đường theo hướng nhìn, Q/E hạ/nâng; giữ phím = keydown lặp
  S.ac = new AbortController();
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"]') || !stage.offsetParent) return;
    const k = { KeyW: [0, -1, 0], ArrowUp: [0, -1, 0], KeyS: [0, 1, 0], ArrowDown: [0, 1, 0], KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0], KeyE: [0, 0, 1], KeyQ: [0, 0, -1] }[e.code];
    if (!k) return;
    e.preventDefault();
    const s = Math.max(.08, S.cam.dist * .04), { yaw } = S.cam;
    S.cam.target.x += (k[0] * Math.cos(yaw) + k[1] * Math.sin(yaw)) * s;
    S.cam.target.z += (-k[0] * Math.sin(yaw) + k[1] * Math.cos(yaw)) * s;
    S.cam.target.y += k[2] * s * .75;
    S.cam.target.clamp(minPan, maxPan); place();
  }, { signal: S.ac.signal });
  el.addEventListener('dblclick', () => { if (S.home) { Object.assign(S.cam, S.home, { target: S.home.target.clone() }); place(); } });

  S.ro = new ResizeObserver(resize); S.ro.observe(stage);
  resize(); theme(); S.raf = requestAnimationFrame(loop);
}

export function unmount() {
  if (!S) return;
  cancelAnimationFrame(S.raf); S.ro.disconnect(); S.ac.abort(); S.road?.dispose();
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

// sessions: [{ id, title, project, name, updated, running, waiting, last, model, cost }]
export function update(sessions) {
  if (!S) return;
  if (DEMO !== null) sessions = demoSessions();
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
    // chỉ báo việc cần người duyệt; đang chạy đã thấy qua công nhân nên không có pill, không có gì để báo thì ẩn
    isl.label.innerHTML = w ? `<i>${w} cần duyệt</i>` : '';
    isl.empty = !w;
  }
  // xe bồn chỉ ghé những lô đang có session chạy
  S.road.traffic.setBusy(S.islands.filter(isl => isl.items.some(s => s.running)).map(isl => isl.slot));
  S.empty = !list.length; S.seen = true;
}

// chia ghế chòi của từng lô, ai ngừng lâu hơn được vào trước; hết ghế thì nghỉ tại ô
function seatHuts() {
  for (const isl of S.islands) {
    const mine = S.stations.filter(st => st.parent === isl.g), by = new Map(mine.map(st => [st.userData.s.id, st.userData]));
    const ids = mine.map(st => st.userData.s).filter(wantsHut).sort((a, b) => a.updated - b.updated).map(s => s.id);
    // chỉ người đang ngồi mới giữ ghế: ai quay lại sau khi ghế cũ đã có chủ thì lấy ghế trống, không đẩy chủ mới đi
    const seats = assignSeats(ids, Object.fromEntries(ids.filter(id => by.get(id).inHut).map(id => [id, by.get(id).seat])), HUT_SEATS);
    for (const [id, u] of by) { u.inHut = id in seats; u.seat = seats[id] ?? u.seat; }
  }
}
// ghế cũ (u.seat) còn giữ sau khi rời chòi để tính đường đi ra
const stanceMode = st => st.userData.inHut ? 'hut' : modeOf(st.userData.s);

// project nào ở lô nào, session nào ở ô nào: nhớ trong trình duyệt để tải lại trang vẫn y chỗ cũ
let plan = null; const here = new Set();
function planFor(groups) {
  if (!plan) { try { plan = JSON.parse(localStorage.getItem('siteLots')); } catch {} plan = { slots: {}, cells: {}, ...plan }; }
  const slots = assignSlots(groups.map(g => g.key), plan.slots, here);
  here.clear();
  for (const g of groups) { here.add(g.key); plan.slots[g.key] = slots.get(g.key); plan.cells[g.key] = assignCells(g.items.map(s => s.id), plan.cells[g.key]); }
  try { localStorage.setItem('siteLots', JSON.stringify(plan)); } catch {}
  return slots;
}

// đặt lô vào đúng slot: mép trước cố định cạnh đường, lô sâu thêm thì chỉ lùi ra sau
function placeLot(g, slot) {
  const { d, dir, shadow } = g.userData;
  g.position.set(colX(slotCol(slot)), 0, dir * (LOT_FRONT + d / 2)); S.world.add(g); S.lots.push(g);
  shadow.position.x = g.position.x; shadow.position.z = g.position.z; S.scene.add(shadow);
}

function build(groups) {
  // dựng lại cảnh vẫn nhớ ai đang đứng đâu, để người đổi việc đi bộ sang thay vì hiện ra tại chỗ mới
  const before = new Map(S.stations.map(st => [st.userData.s.id, st.userData]));
  // trả bộ nhớ GPU của cảnh cũ; geometry dùng chung sẽ tự nạp lại ở lần vẽ sau
  S.world.traverse(o => { o.geometry?.dispose(); if (o.userData.gname) { o.material.map.dispose(); o.material.dispose(); } if (o.isInstancedMesh) o.dispose(); });
  for (const g of S.lots) { S.world.remove(g); S.scene.remove(g.userData.shadow); }
  for (const isl of S.islands) if (isl.lamp) S.scene.remove(isl.lamp);
  if (S.quiet) S.scene.remove(S.quiet.userData.lamp);
  S.quiet = null; S.lots = []; S.islands = []; S.stations = []; S.labels.replaceChildren(); S.hovered = null;

  const slots = planFor(groups), taken = new Set(slots.values()), cols = columnsFor(taken);
  // con phố đứng ngoài S.world: session ra vào không làm đường dựng lại, xe vẫn chạy tiếp
  if (S.road?.cols !== cols) {
    if (S.road) { S.scene.remove(S.road.g); S.road.dispose(); }
    S.road = ROADS.build(cols); S.scene.add(S.road.g);
  }
  // không ai làm việc: một lô với đạo cụ bỏ lại, các lô khác để trống
  if (!groups.length) {
    const slot = slotAt(0); taken.add(slot);
    S.quiet = buildEmptyLot(slot); placeLot(S.quiet, slot);
    S.quiet.userData.lamp.position.add(S.quiet.position); S.scene.add(S.quiet.userData.lamp);
  }
  for (let slot = 0; slot < cols * 2; slot++) if (!taken.has(slot)) placeLot(buildVacant(slot), slot);

  groups.forEach((group, i) => {
    const slot = slots.get(group.key), cells = plan.cells[group.key], dir = slotDir(slot);
    const rows = Math.floor(Math.max(...group.items.map(s => cells[s.id])) / COLS) + 1, d = lotDepth(rows);
    const t = { ...group, slot, w: LOT_W, d }, g = buildLot(d, dir);
    addYard(g, LOT_W, d, t.key);
    paintName(g, t.name);
    placeLot(g, slot);
    t.items.forEach(s => {
      const st = buildStation(s), cell = cells[s.id], cx = cell % COLS, row = (cell / COLS) | 0;
      // hàng 0 sát mặt đường, hàng sau nối dần ra phía sau; chừa dải bên cổng cho xe
      st.position.set((cx - (COLS - 1) / 2) * CELL_X - dir * (DRIVE_W - .2) / 2 - ZONE_X, 0, g.userData.front + dir * (APRON + CELL_Z * (row + .5)) - ZONE_Z);
      const u = st.userData, old = before.get(s.id);
      if (old) { u.t = old.t; u.go = old.go; u.seat = old.seat; u.inHut = old.inHut; u.from = whereIs({ userData: old }); }
      else if (S.seen) u.from = { stance: 'new', pos: ENTRY, yaw: Math.PI / 2 };   // session mới: đi vào ô
      g.add(st); S.stations.push(st);
      // biển tên trên đầu, viền trái cùng màu áo
      const tag = st.userData.tag = Object.assign(document.createElement('div'), { className: 'site-name', textContent: s.title || 'Session' });
      tag.style.setProperty('--c', `hsl(${hue(s.id || s.title)} 72% 58%)`); S.labels.append(tag);
    });
    // đèn công trường về đêm: một đèn mỗi lô, có trần để shader không quá nặng
    if (i < MAX_LAMPS) { t.lamp = new THREE.PointLight(0xffedd5, 0, Math.max(t.w, t.d) * 1.6);
      t.lamp.position.set(g.position.x + .3, 3.8, g.position.z + .6); S.scene.add(t.lamp); }
    t.g = g;
    t.label = Object.assign(document.createElement('div'), { className: 'site-lab' }); S.labels.append(t.label);
    S.islands.push(t);
  });
  // xếp chỗ khi cả lô đã dựng xong: ghế chòi chia theo lô
  seatHuts(); for (const st of S.stations) setMode(st, stanceMode(st));
  theme(); frame();
}

function theme() {
  if (!S) return;
  const n = S.night;
  S.stage.classList.toggle('night', n);
  S.hemi.color.setHex(n ? 0x3b82f6 : 0xffffff); S.hemi.groundColor.setHex(n ? 0x1e293b : 0xfde68a); S.hemi.intensity = n ? .38 : .85;
  S.sun.color.setHex(n ? 0x93c5fd : 0xfffbeb); S.sun.intensity = n ? .32 : .95;
  S.fill.intensity = n ? .18 : .45;
  M.stripe.emissiveIntensity = n ? .85 : .2;
  // bóng đèn, đèn pha xe, chóp cọc tiêu sáng lên và các luồng sáng nón hiện ra khi trời tối
  M.bulb.emissiveIntensity = n ? 1.6 : .08; M.head.emissiveIntensity = n ? 1.9 : .15;
  M.tail.emissiveIntensity = n ? 1.6 : .35; M.cap.emissiveIntensity = n ? 1.1 : .15; M.win.emissiveIntensity = n ? .95 : 0;
  S.scene.traverse(o => { if (o.userData.glow) o.visible = n; });
  for (const { userData: { shadow } } of S.lots) { shadow.material.color.setHex(n ? 0x020617 : 0x7dd3fc); shadow.material.opacity = n ? .45 : .28; }
  for (const isl of S.islands) if (isl.lamp) isl.lamp.intensity = n ? 1.05 : 0;
  if (S.quiet) S.quiet.userData.lamp.intensity = n ? 1.05 : 0;
}

// ───────────── camera: orbit tự viết, khỏi vendor thêm OrbitControls ─────────────
function frame(force) {
  // góc nhìn mặc định chỉ đặt lại khi cỡ phố đổi (thêm cột, lô sâu thêm), không giật theo từng session
  const depth = dir => Math.max(lotDepth(1), ...S.lots.filter(g => g.userData.dir === dir).map(g => g.userData.d));
  const north = depth(-1), south = depth(1), key = `${S.road.cols}|${north}|${south}`;
  if (!force && key === S.view) return place();
  S.view = key;
  const left = colX(0) - LOT_W / 2, right = colX(S.road.cols - 1) + LOT_W / 2, { x0, x1 } = roadSpan(S.road.cols);
  // khung hình lấy cả một khúc đường tan dần ở hai đầu trục chính, để thấy xe chui ra từ hư không
  const ends = [x0 - FADE * .55, x1 + FADE * .55].map(x => V(x, 0, 0));
  const yaw = .5, pitch = .74, target = V((left + right) / 2, .45, (south - north) / 2), { dist } = fitView(yaw, pitch, target, left, right, north, south, ends);
  Object.assign(S.cam, { yaw, pitch, dist: Math.max(5.5, dist), target });
  S.home = { ...S.cam, target: S.cam.target.clone() };
  S.pan.minPan.set(x0 - FADE / 2, -.1, -Math.max(north + LOT_FRONT, ARM_SOLID)); S.pan.maxPan.set(x1 + FADE / 2, 2, Math.max(south + LOT_FRONT, ARM_SOLID));
  const d = Math.max(x1 - x0, north + south) * .6 + 3, sc = S.sun.shadow.camera;
  sc.left = sc.bottom = -d; sc.right = sc.top = d; sc.near = 1; sc.far = d * 6; sc.updateProjectionMatrix();
  place();
}

// khoảng cách nhỏ nhất để mọi điểm mốc (góc lô, đầu công nhân) nằm trong khung,
// đồng thời dịch target cho hình nằm giữa. Chỉnh target tại chỗ.
function fitView(yaw, pitch, target, xMin, xMax, north, south, extra) {
  const fwd = V(-Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw));
  const right = new THREE.Vector3().crossVectors(fwd, UP).normalize(), up = new THREE.Vector3().crossVectors(right, fwd);
  const tv = Math.tan(S.camera.fov * Math.PI / 360) * .97, th = tv * S.camera.aspect;
  const pts = [...extra];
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

function place() {
  const { yaw, pitch, dist, target } = S.cam;
  S.camera.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch), target.z + dist * Math.cos(pitch) * Math.cos(yaw));
  S.camera.lookAt(target);
  // label HTML được chiếu trước khi render: không cập nhật ma trận ngay thì chúng dùng camera của frame trước, xoay là giật
  S.camera.updateMatrixWorld();
  // nắng và đèn phụ đi theo tâm cảnh, giữ đúng hướng chiếu của bản Gemini (5, 9, 6)
  const k = Math.max(1, S.home ? S.home.dist / 7 : 1);
  S.sun.position.set(target.x + 5 * k, 9 * k, target.z + 6 * k); S.sun.target.position.copy(target); S.sun.target.updateMatrixWorld();
  S.fill.position.set(target.x - 5 * k, 3 * k, target.z - 4 * k);
}

function resize() {
  if (!S) return;
  const w = S.stage.clientWidth, h = S.stage.clientHeight; if (!w || !h) return;
  S.camera.aspect = w / h; S.camera.updateProjectionMatrix(); S.renderer.setSize(w, h);
  S.last = 0; // setSize xoá canvas: vẽ lại ngay frame kế, không chờ trần FPS
  if (S.road) frame(true);
}

// ───────────── hover → tooltip, click → mở session ─────────────
// vùng bấm là cả ô; công nhân rời ô vào chòi thì vùng bấm thu lại đi theo người
function follow(st) {
  const { hit, c, stance, go } = st.userData, away = stance === 'hut' || !!go?.hut;
  hit.position.set(away ? c.root.position.x : ZONE_X, .7, away ? c.root.position.z : ZONE_Z);
  hit.scale.set(away ? SEAT_GAP / ZONE_W : 1, 1, away ? .8 / ZONE_D : 1);
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const hitAt = (x, y) => { ndc.set(x / S.stage.clientWidth * 2 - 1, -(y / S.stage.clientHeight) * 2 + 1); ray.setFromCamera(ndc, S.camera);
  return ray.intersectObjects(S.stations.map(st => st.userData.hit), false)[0]?.object.userData.station || null; };
function pick() {
  const m = S.mouse; if (!m.moved) return; m.moved = false;
  const st = m.inside ? hitAt(m.x, m.y) : null;
  if (st !== S.hovered) {
    if (S.hovered) { S.hovered.userData.c.root.scale.setScalar(WORKER_K); S.hovered.userData.tag.classList.remove('hot'); }
    S.hovered = st; if (st) { st.userData.c.root.scale.setScalar(WORKER_K * 1.12); st.userData.tag.classList.add('hot'); }
  }
  S.renderer.domElement.style.cursor = st?.userData.s.project ? 'pointer' : '';
  const tip = S.tip; if (!st) return tip.hidden = true;
  const s = st.userData.s, A = ACTIONS[st.userData.mode], { stance, go, act } = st.userData;
  const doing = { stroll: 'đang đi dạo — rảnh', tea: 'đang uống trà nóng — rảnh', sit: 'đang ngồi nghỉ — rảnh', sleep: 'đang ngủ gật — rảnh lâu' }[act] || 'đang nghỉ';
  const rest = go?.hut ? (stance === 'hut' ? 'đang đi vào chòi nghỉ' : 'đang từ chòi quay về') : stance === 'hut' ? `trong chòi · ${doing}` : doing;
  tip.innerHTML = `<b>${esc(s.title || 'Session')}</b>`
    + `<span class="${s.running ? 'live' : s.waiting ? 'warn' : ''}">${s.waiting ? 'đang vẫy — cần duyệt' : go?.hut ? rest : A ? `${s.running ? '● ' : ''}${A.label} — ${s.running ? A.why : 'vừa xong'}` : rest}</span>`
    + (s.last ? `<p>${esc(s.last.replace(/^⚡ 80\/20 · concise · fast\s*/, '').replace(/[*_`#>|]+/g, ''))}</p>` : '')
    + `<div class="m">${esc(s.name)} · ${ago(s.updated)}${s.model ? ` · ${esc(s.model)}` : ''}${s.cost ? ` · $${s.cost.toFixed(2)}` : ''}</div>`
    + (s.project ? '<div class="m">bấm để mở session</div>' : '');
  tip.hidden = false;
  tip.style.left = Math.min(m.x + 16, S.stage.clientWidth - tip.offsetWidth - 10) + 'px';
  tip.style.top = Math.min(m.y + 16, S.stage.clientHeight - tip.offsetHeight - 10) + 'px';
}

const _p = new THREE.Vector3();
// trần FPS cho đỡ nóng máy: 30 khi cửa sổ đang focus, 10 khi không
const FPS = 30, FPS_BLUR = 10;
function loop(now) {
  if (!S) return;
  // trừ hao 4ms: rAF lệch nhịp một chút thì không bị rớt sang frame sau
  if (now - S.last < 1000 / (document.hasFocus() ? FPS : FPS_BLUR) - 4) { S.raf = requestAnimationFrame(loop); return; }
  const dt = Math.min((now - S.last) / 1000, .1), t = now / 1000; S.last = now;
  const glow = .5 + .5 * Math.sin(t * 6);
  M.beacon.emissiveIntensity = (S.night ? .8 : .35) + glow * 1.5;
  const W = S.stage.clientWidth, H = S.stage.clientHeight;
  if (S.quiet) quiet(S.quiet, dt, t);
  for (const isl of S.islands) {
    swing(isl.g, t); fireflies(isl.g, dt, isl.w, isl.d);
    work(isl.g, dt, isl.items.some(s => s.running));
    // biển trạng thái treo dưới mép lô phía camera — không đè lên đầu công nhân
    _p.set(isl.g.position.x, -.3, isl.g.position.z + isl.d / 2).project(S.camera);
    isl.label.style.display = _p.z < 1 && !isl.empty ? '' : 'none';
    isl.label.style.transform = `translate(${(_p.x * .5 + .5) * W}px, ${(-_p.y * .5 + .5) * H}px) translate(-50%, 0)`;
  }
  S.road?.update(dt, t, S.night);
  for (const st of S.stations) {
    animate(st, dt);
    follow(st);
    // tên bám theo đầu (kể cả khi ngồi / gục ngủ); gần camera hơn thì nằm trên
    // neo được làm mượt trong toạ độ thế giới để tên không rung theo nhịp khoan; xoay camera vẫn bám tức thì
    const u = st.userData, tag = u.tag; u.c.head.getWorldPosition(_p);
    if (u.anchor) u.anchor.lerp(_p, 1 - Math.exp(-dt * 5)); else u.anchor = _p.clone();
    _p.copy(u.anchor); _p.y += .95; _p.project(S.camera);
    // ghế trong chòi sát nhau: biển tên xếp bậc theo pixel nên zoom xa tới đâu cũng không đè lên nhau
    const lift = u.stance === 'hut' && !u.go ? u.seat * 26 : 0;
    tag.style.display = _p.z < 1 ? '' : 'none'; tag.style.zIndex = st === S.hovered ? 3000 : Math.round((1 - _p.z) * 1000) + (st.userData.s.waiting ? 1000 : 0);
    tag.style.transform = `translate(${(_p.x * .5 + .5) * W}px, ${(-_p.y * .5 + .5) * H - lift}px) translate(-50%, -100%)`;
  }
  pick();
  S.renderer.render(S.scene, S.camera);
  S.raf = requestAnimationFrame(loop);
}
