// Công trường: view con của Dashboard. Cả cảnh là kit "Construction Site" của Polyfork
// (CC BY 4.0), mỗi session là một công nhân lấy từ chính dàn nhân vật trong kit,
// các session cùng project đứng chung một khu. Một scene, một canvas.
import * as THREE from '/vendor/three.module.js';
import { GLTFLoader } from '/vendor/GLTFLoader.js';
import { mergeGeometries } from '/vendor/BufferGeometryUtils.js';
import { clone as cloneSkinned } from '/vendor/SkeletonUtils.js';

const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = x => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const hash = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
// cùng công thức với hub → mũ của công nhân trùng màu avatar session ở dashboard
const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? 'vừa xong' : s < 3600 ? `${s / 60 | 0} phút trước` : `${s / 3600 | 0} giờ trước`; };
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .8, ...o });
const V = (x, y, z) => new THREE.Vector3(x, y, z), R = () => Math.random() - .5;
const mesh = (geo, mat, x = 0, y = 0, z = 0, shadow = true) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  if (shadow) m.castShadow = m.receiveShadow = true; return m;
};

// running → khoan · chờ duyệt → vẫy tay gọi · vừa xong (<15') → xúc đất · còn lại → nghỉ
const modeOf = s => s.running ? 'drill' : s.waiting ? 'wave' : Date.now() - s.updated < 15 * 60e3 ? 'shovel' : 'rest';

// ───────────── chỗ đứng trên công trường ─────────────
// toạ độ mét theo hệ của mô hình, dò sẵn trên mặt bằng: không đè lên xe, giàn giáo và không
// bị vật gì che khi nhìn từ góc mặc định. Mỗi mảng là một khu; project xếp vào khu theo thứ tự này.
const ZONES = [
  [[16.5, 20.2], [21.4, 19.6], [23.5, 18], [23, 21.8], [23.6, 15.5], [25.6, 20], [23, 24.5]],               // vỉa hè đông
  [[9, 11], [6.5, 11], [11.5, 11], [4.5, 12.5], [-1.5, 11]],                                              // sân giữa
  [[27, 5], [24.5, 5], [27, 2.5], [27, 7.5], [29.5, 5], [24.5, 2.5], [24.5, 7.5], [29.5, 2.5]],             // cổng đông
  [[6, 29.5], [3.5, 29.5], [8.5, 29.5], [11, 29.5], [1, 28.5], [13.5, 29.5], [1.5, 31], [-1, 30]],          // đường nam
  [[-14.5, 12.5], [-14, 10], [-14.5, 15], [-17, 14], [-19.5, 14], [-15.5, 8]],                             // sân tây
  [[-20, 20], [-17.5, 20], [-22.5, 20], [-15, 20], [-25, 20], [-23.5, 17.5], [-23.5, 22.5]],                // vỉa hè tây
  [[-17, 29], [-19.5, 29], [-13.5, 29.5], [-15.5, 31], [-15, 27.5], [-22, 29.5], [-11.5, 31]],              // đường tây nam
  [[24.5, -4.5], [24.5, -7], [24.5, -2], [24.5, -9.5], [20, -7], [20, -9.5]],                              // cổng đông bắc
];
const GROUND = .08, SCALE = 1.7, FACING = .6, MAX_WORKERS = 40;
// góc nhìn toàn cảnh khi công trường vắng người
const OVERVIEW = { x: 0, y: 3, z: 6, r: 34 };

// project → khu: ưu tiên một khu trống đủ chỗ, không đủ thì tràn sang khu kế
function assign(groups) {
  const free = ZONES.map(z => [...z]), used = new Set();
  return groups.map(g => {
    const slots = [], need = g.items.length;
    let k = free.findIndex((z, i) => !used.has(i) && z.length >= need);
    while (slots.length < need) {
      if (k < 0) k = free.findIndex((z, i) => !used.has(i) && z.length);
      if (k < 0) k = free.findIndex(z => z.length);
      if (k < 0) break;
      used.add(k); slots.push(...free[k].splice(0, need - slots.length)); k = -1;
    }
    return slots;
  });
}

// ───────────── nạp mô hình: tải một lần, dùng lại cho mọi lần mount ─────────────
let kit = null;
const loadKit = () => kit ||= new GLTFLoader().loadAsync('/vendor/construction-site.glb').then(prepare).catch(e => { kit = null; throw e; });

const PEOPLE = /^(site-manager|surveyor|crane-banksman|groundworker|steel-erector)/;
function prepare(gltf) {
  const model = gltf.scene, root = model.children[0];
  model.updateMatrixWorld(true);
  // người đứng sẵn trong kit làm khuôn cho công nhân rồi dọn đi: trên công trường ai cũng là một session
  const people = root.children.filter(c => PEOPLE.test(c.name));
  for (const p of people) {
    root.remove(p); p.position.set(0, 0, 0); p.quaternion.identity();
    p.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }
      // đồ cầm tay có sẵn sẽ chồng lên xẻng, máy khoan, cốc trà
      if (/^attach-(left|right)hand(_\d+)?$/.test(o.name)) o.visible = false; });
  }
  const find = (re, from = root) => { const out = []; from.traverse(o => { if (re.test(o.name)) out.push(o); }); return out; };
  // phần chuyển động: cần cẩu quay, bồn trộn quay, đèn chớp
  const crane = find(/^turntable/, find(/^tower-crane$/)[0] || new THREE.Group())[0];
  const rope = find(/^hoist-rope/)[0]; if (crane && rope) crane.attach(rope);
  const truck = find(/^concrete-mixer-truck/)[0], drum = truck && find(/^drum(_\d+)?$/, truck)[0];
  const beaconMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .4, emissive: 0xff8a00, emissiveIntensity: .2 });
  const beacons = find(/^beacon-lamp/).flatMap(o => o.isMesh ? [o] : o.children.filter(c => c.isMesh));
  for (const b of beacons) b.material = beaconMat;

  // gộp toàn bộ phần đứng yên theo thông số vật liệu: ~700 draw call còn vài cái
  model.updateMatrixWorld(true);
  const moving = new Set(); for (const o of [crane, drum, ...beacons]) o?.traverse(c => moving.add(c));
  const buckets = new Map(), merged = [];
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    o.castShadow = o.receiveShadow = true;
    const m = o.material;
    if (moving.has(o) || m.transparent || m.map || m.emissive?.getHex()) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    // vật bị lật gương (scale âm) thì đảo lại chiều tam giác, không là mất mặt
    if (o.matrixWorld.determinant() < 0) for (const a of Object.values(g.attributes))
      for (let i = 0; i < a.count; i += 3) for (let k = 0; k < a.itemSize; k++) {
        const x = a.array[(i + 1) * a.itemSize + k]; a.array[(i + 1) * a.itemSize + k] = a.array[(i + 2) * a.itemSize + k]; a.array[(i + 2) * a.itemSize + k] = x; }
    const key = [m.roughness, m.metalness, m.side, m.flatShading, Object.keys(g.attributes).sort(), g.attributes.color?.itemSize].join('|');
    if (!buckets.has(key)) buckets.set(key, { m, list: [] });
    buckets.get(key).list.push(g); merged.push(o);
  });
  for (const o of merged) o.removeFromParent();
  for (const { m, list } of buckets.values()) { model.add(mesh(mergeGeometries(list), m)); list.forEach(g => g.dispose()); }
  return { model, people, crane, craneYaw: crane?.rotation.y || 0, drum, beaconMat };
}

// ───────────── công nhân: nhân vật trong kit + IK hai khớp ─────────────
const BONES = ['Hips', 'Spine', 'Spine2', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
function rigOf(body) {
  const b = {}, rest = [];
  body.traverse(o => { const n = o.name.replace(/_\d+$/, ''); if (BONES.includes(n) && !b[n]) b[n] = o; });
  body.updateMatrixWorld(true);
  const inv = body.getWorldQuaternion(new THREE.Quaternion()).invert();
  for (const o of Object.values(b)) rest.push({ o, q: o.quaternion.clone(), p: o.position.clone() });
  // hướng bàn chân lúc đứng, để sau khi gập gối bàn chân vẫn đặt phẳng
  const flat = {}; for (const n of ['LeftFoot', 'RightFoot']) flat[n] = inv.clone().multiply(b[n].getWorldQuaternion(new THREE.Quaternion()));
  return { body, b, rest, flat };
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _a = V(), _b = V(), _c = V(), _t = V(), _u = V(), _v = V(), _e = V(), _d1 = V(), _d2 = V();
// xoay một xương thêm phép quay q cho trong hệ world
function turnWorld(bone, q) {
  bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.premultiply(_q2).premultiply(q).premultiply(_q2.invert());
  bone.updateMatrixWorld(true);
}
// gập quanh một trục tính theo hệ của công nhân (x = bên trái, y = lên, z = trước mặt)
function bend(rig, name, x, y = 0, z = 0) {
  rig.body.getWorldQuaternion(_q3);
  for (const [ang, axis] of [[y, [0, 1, 0]], [x, [1, 0, 0]], [z, [0, 0, 1]]])
    if (ang) turnWorld(rig.b[name], _q.setFromAxisAngle(_d1.set(...axis).applyQuaternion(_q3), ang));
}
function aim(bone, child, to) {
  bone.getWorldPosition(_d1); child.getWorldPosition(_d2).sub(_d1).normalize();
  _d1.subVectors(to, _d1).normalize();
  turnWorld(bone, _q.setFromUnitVectors(_d2, _d1));
}
// định lý cosin: đặt khuỷu/gối sao cho đầu chi chạm target. target và pole theo hệ công nhân.
function reach(rig, upper, lower, end, target, pole) {
  const { body, b } = rig;
  body.localToWorld(_t.copy(target));
  b[upper].getWorldPosition(_a); b[lower].getWorldPosition(_b); b[end].getWorldPosition(_c);
  const l1 = _a.distanceTo(_b), l2 = _b.distanceTo(_c);
  _u.subVectors(_t, _a);
  const d = Math.min(Math.max(_u.length(), Math.abs(l1 - l2) + .01), (l1 + l2) * .999);
  _u.normalize();
  _v.copy(pole).applyQuaternion(body.getWorldQuaternion(_q3)); _v.addScaledVector(_u, -_v.dot(_u)).normalize();
  const cos = Math.min(Math.max((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1), 1);
  _e.copy(_a).addScaledVector(_u, l1 * cos).addScaledVector(_v, l1 * Math.sqrt(1 - cos * cos));
  _t.copy(_a).addScaledVector(_u, d);
  aim(b[upper], b[lower], _e);
  aim(b[lower], b[end], _t);
}
const POLE = { L: V(.7, -.4, -.6), R: V(-.7, -.4, -.6), knee: V(0, .2, 1) };
const hand = (rig, side, p) => reach(rig, side + 'Arm', side + 'ForeArm', side + 'Hand', p, side === 'Left' ? POLE.L : POLE.R);
function foot(rig, side, p) {
  reach(rig, side + 'UpLeg', side + 'Leg', side + 'Foot', p, POLE.knee);
  const f = rig.b[side + 'Foot'];
  rig.body.getWorldQuaternion(_q3).multiply(rig.flat[side + 'Foot']);
  f.quaternion.copy(f.parent.getWorldQuaternion(_q2).invert().multiply(_q3));
}

// ───────────── đạo cụ (đơn vị mét, theo hệ của công nhân) ─────────────
let P = null;
const mats = () => P ||= {
  yellow: std(0xf5b301, { roughness: .45 }), dark: std(0x1f2937), steel: std(0x9ca3af, { metalness: .6, roughness: .35 }),
  wood: std(0xa8672a), crate: std(0x8a5a2b), soil: std(0x6b4a2f, { roughness: 1 }), rubble: std(0x6b7280, { flatShading: true }),
  mug: std(0x0ea5e9, { roughness: .35 }),
};
function buildJack() {
  const M = mats(), g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(.025, .025, .52, 10).rotateZ(Math.PI / 2), M.dark, 0, 1.0, 0));
  g.add(mesh(new THREE.CylinderGeometry(.11, .095, .46, 14), M.yellow, 0, .72, 0));
  g.add(mesh(new THREE.CylinderGeometry(.065, .045, .2, 12), M.dark, 0, .4, 0));
  g.add(mesh(new THREE.CylinderGeometry(.028, .006, .34, 10), M.steel, 0, .15, 0));
  return g;
}
// gốc ở tay sau, cán chạy dọc +z, lưỡi ở đầu cán
function buildShovel() {
  const M = mats(), g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(.022, .022, 1.0, 10).rotateX(Math.PI / 2), M.wood, 0, 0, .4));
  g.add(mesh(new THREE.TorusGeometry(.06, .018, 8, 14).rotateX(Math.PI / 2), M.dark, 0, 0, -.14));
  g.add(mesh(new THREE.BoxGeometry(.24, .025, .3), M.steel, 0, 0, 1.03));
  const dirt = mesh(new THREE.DodecahedronGeometry(.11, 0), M.soil, 0, .07, 1.03); dirt.scale.y = .6; g.add(dirt);
  g.userData.dirt = dirt;
  return g;
}
function heap(x, z, r, mat = mats().soil) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  for (const [dx, dz, k] of [[0, 0, 1], [-.7, .35, .65], [.7, .25, .7], [.1, -.65, .6]]) {
    const m = mesh(new THREE.DodecahedronGeometry(r * k, 1), mat, dx * r, r * k * .2, dz * r); m.scale.y = .55; g.add(m); }
  return g;
}
function bangSprite() {
  const cv = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = cv.getContext('2d');
  x.fillStyle = '#f59e0b'; x.beginPath(); x.arc(32, 32, 28, 0, 7); x.fill(); x.lineWidth = 5; x.strokeStyle = '#fff'; x.stroke();
  x.font = '900 40px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.fillText('!', 32, 35);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.setScalar(.42); return s;
}

function buildStation(s, people) {
  const M = mats(), key = s.id || s.title, h = hash(key), color = new THREE.Color().setHSL(hue(key) / 360, .75, .55);
  const st = new THREE.Group(); st.scale.setScalar(SCALE);
  st.rotation.y = FACING + ((h % 100) / 100 - .5) * .7;
  // vòng màu dưới chân: nhìn từ xa vẫn thấy ai là ai
  const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .95, depthWrite: false }),
    discMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .28, depthWrite: false });
  st.add(mesh(new THREE.RingGeometry(.64, .74, 40).rotateX(-Math.PI / 2), ringMat, 0, .045, 0, false),
    mesh(new THREE.CircleGeometry(.64, 40).rotateX(-Math.PI / 2), discMat, 0, .04, 0, false));

  const turn = new THREE.Group(); st.add(turn);
  const body = cloneSkinned(people[h % people.length]); turn.add(body);
  const hatMat = std(color, { roughness: .35 });
  body.traverse(o => { if (/^attach-hat(_\d+)?$/.test(o.name)) o.traverse(m => { if (m.isMesh) m.material = hatMat; }); });

  const jack = buildJack(); jack.position.set(0, 0, .5); turn.add(jack);
  const rubble = heap(0, .55, .13, M.rubble); st.add(rubble);
  const shovel = buildShovel(); turn.add(shovel);
  const digPile = heap(0, .95, .2), dropPile = heap(.95, .05, .24); st.add(digPile, dropPile);
  const crate = mesh(new THREE.BoxGeometry(.5, .42, .42), M.crate, 0, .21, -.12); st.add(crate);
  const mug = mesh(new THREE.CylinderGeometry(.05, .043, .11, 12), M.mug); turn.add(mug);
  const bang = bangSprite(); st.add(bang);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 1.4), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 1.1; hit.userData.station = st; st.add(hit);

  st.userData = { s, hit, turn, rig: rigOf(body), jack, rubble, shovel, digPile, dropPile, crate, mug, bang, own: [ringMat, discMat, hatMat, bang.material],
    mode: '', act: '', t: (h % 1000) / 100, last: -1, particles: [] };
  return st;
}

function setMode(st, mode) {
  const u = st.userData; if (u.mode === mode) return;
  u.mode = mode; u.act = ''; u.last = -1;
  u.jack.visible = u.rubble.visible = mode === 'drill';
  u.shovel.visible = u.digPile.visible = u.dropPile.visible = mode === 'shovel';
  u.crate.visible = mode === 'rest'; u.mug.visible = false; u.bang.visible = mode === 'wave';
}

// ───────────── hạt: bụi, đất, hơi trà, chữ Z ─────────────
const puffGeo = new THREE.SphereGeometry(.072, 8, 8), cubeGeo = new THREE.BoxGeometry(.07, .07, .07);
let zTex = null;
const zSprite = () => {
  if (!zTex) { const cv = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = cv.getContext('2d');
    x.font = '900 52px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 8; x.strokeStyle = '#fff';
    x.strokeText('Z', 32, 34); x.fillStyle = '#6366f1'; x.fillText('Z', 32, 34);
    zTex = new THREE.CanvasTexture(cv); zTex.colorSpace = THREE.SRGBColorSpace; }
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex, transparent: true, depthWrite: false }));
};
function spawn(st, pos, kind) {
  const add = (m, vel, gravity, type, maxLife) => { m.position.copy(pos); st.add(m); st.userData.particles.push({ m, vel, gravity, type, age: 0, maxLife }); };
  const puff = (color, opacity) => new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  if (kind === 'steam') return add(puff(0xffffff, .6), V(R() * .08, .3, R() * .08), 0, 'steam', 1.2);
  if (kind === 'zzz') return add(zSprite(), V(.14, .3, R() * .05), 0, 'zzz', 2.2);
  for (let i = 0; i < 5; i++) {
    if (i % 2 === 0) add(puff(kind === 'drill' ? 0xd6d3d1 : 0xb08a62, .8), V(R() * .9, .35 + Math.random() * .5, R() * .9), .2, 'dust', .6);
    else add(new THREE.Mesh(cubeGeo, kind === 'drill' ? mats().rubble : mats().soil),
      kind === 'drill' ? V(R() * 2, 1.4 + Math.random(), R() * 2) : V(.5 + R() * .6, 1 + Math.random(), R() * .6), -7.5, 'solid', .6);
  }
}
function stepParticles(st, dt) {
  const list = st.userData.particles;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if ((p.age += dt) >= p.maxLife) { st.remove(p.m); if (p.type !== 'solid') p.m.material.dispose(); list.splice(i, 1); continue; }
    p.vel.y += p.gravity * dt; p.m.position.addScaledVector(p.vel, dt);
    const k = p.age / p.maxLife;
    if (p.type === 'solid') { if (p.m.position.y < .04) { p.m.position.y = .04; p.vel.y *= -.35; } p.m.rotation.x += 7 * dt; p.m.rotation.z += 7 * dt; }
    else if (p.type === 'dust') { p.m.scale.setScalar(.8 + k * 1.8); p.m.material.opacity = .8 * (1 - k); }
    else if (p.type === 'steam') { p.m.scale.setScalar(.3 + k * .6); p.m.material.opacity = .6 * (1 - k); }
    else { p.m.scale.setScalar(.14 + k * .18); p.m.material.opacity = 1 - k * k; p.m.position.x += Math.sin(p.age * 4) * .003; }
  }
}

// ───────────── hoạt ảnh ─────────────
// mỗi frame đưa xương về tư thế gốc, gập thân/hông trước rồi IK tay chân tới điểm đích
const _hl = V(), _hr = V(), _fl = V(), _fr = V(), _w = V();
function animate(st, dt) {
  const u = st.userData, rig = u.rig, t = (u.t += dt);
  for (const r of rig.rest) { r.o.quaternion.copy(r.q); r.o.position.copy(r.p); }
  u.turn.rotation.y = 0;
  _fl.set(.15, .09, .02); _fr.set(-.15, .09, .02);
  // hạ hông: đổi độ dời theo hệ công nhân sang hệ của xương cha
  const hips = (dy, dz) => { const h = rig.b.Hips; st.updateMatrixWorld(true);
    h.getWorldPosition(_w); rig.body.worldToLocal(_w); _w.y += dy; _w.z += dz; h.parent.worldToLocal(rig.body.localToWorld(_w)); h.position.copy(_w); };
  const ready = () => st.updateMatrixWorld(true);
  const legs = () => { foot(rig, 'Left', _fl); foot(rig, 'Right', _fr); };
  const arms = () => { hand(rig, 'Left', _hl); hand(rig, 'Right', _hr); };

  if (u.mode === 'drill') {
    const freq = 24, vib = Math.sin(t * freq), up = Math.abs(vib) * .035;
    _fl.set(.22, .09, .05); _fr.set(-.22, .09, -.08);
    hips(-.1 + up * .5, 0); ready(); legs();
    bend(rig, 'Spine', .3 + vib * .025); bend(rig, 'Head', -.15 - vib * .04, 0, Math.sin(t * 6) * .05);
    u.jack.position.y = up; u.jack.rotation.z = vib * .02;
    _hl.set(.22, 1.0 + up, .5); _hr.set(-.22, 1.0 + up, .5); arms();
    const step = Math.floor(t * freq / (Math.PI * 4));
    if (step !== u.last) { u.last = step; spawn(st, V(0, .08, .55), 'drill'); }

  } else if (u.mode === 'shovel') {
    // xúc đống đất trước mặt → xoay người hất sang đống bên cạnh → quay lại
    const cycle = 2.4, p = (t % cycle) / cycle, idx = Math.floor(t / cycle);
    let k, yaw, lean;
    if (p < .4) { k = smoothstep(p / .4); yaw = 0; lean = lerp(.2, .62, k);
      _hr.set(-.2, lerp(1.1, .88, k), lerp(.08, .22, k)); _hl.set(.06, lerp(.85, .58, k), lerp(.4, .5, k)); u.shovel.userData.dirt.visible = k > .75; }
    else if (p < .72) { k = smoothstep((p - .4) / .32); yaw = 1.5 * k; lean = lerp(.62, .05, k);
      _hr.set(-.2, lerp(.88, 1.1, k), lerp(.22, .12, k)); _hl.set(lerp(.06, .12, k), lerp(.58, 1.22, k), .5);
      u.shovel.userData.dirt.visible = k < .85;
      if (k > .85 && u.last !== idx) { u.last = idx; spawn(st, V(.9, .75, .1), 'shovel'); } }
    else { k = smoothstep((p - .72) / .28); yaw = 1.5 * (1 - k); lean = lerp(.05, .2, k);
      _hr.set(-.2, 1.1, lerp(.12, .08, k)); _hl.set(lerp(.12, .06, k), lerp(1.22, .85, k), lerp(.5, .4, k)); u.shovel.userData.dirt.visible = false; }
    u.turn.rotation.y = yaw; _fl.set(.2, .09, .16); _fr.set(-.2, .09, -.14);
    hips(-.08 - lean * .12, -lean * .12); ready(); legs();
    bend(rig, 'Spine', lean); bend(rig, 'Head', -lean * .5); arms();
    // xẻng đi qua đúng hai bàn tay
    u.turn.worldToLocal(rig.b.RightHand.getWorldPosition(u.shovel.position));
    u.shovel.lookAt(rig.b.LeftHand.getWorldPosition(_w));

  } else if (u.mode === 'wave') {
    const s = Math.sin(t * 8), hop = Math.abs(Math.sin(t * 4)) * .04;
    hips(-.05 + hop, 0); ready(); legs();
    bend(rig, 'Spine', 0, 0, Math.sin(t * 4) * .06); bend(rig, 'Head', -.12);
    _hr.set(-.5 + s * .22, 1.95, .12); _hl.set(.34, .95, .08); arms();
    u.bang.position.set(0, 2.35 + Math.sin(t * 5) * .06, 0);

  } else {
    const act = u.act = Date.now() - u.s.updated > 35 * 60e3 ? 'sleep' : t % 16 < 9 ? 'tea' : 'sit';
    const sw = act === 'sit' ? Math.sin(t * 3) * .12 : 0;
    _fl.set(.16, .09 + Math.max(0, sw), .46 + sw); _fr.set(-.16, .09 + Math.max(0, -sw), .46 - sw);
    hips(-.37, -.08); ready(); legs();
    _hl.set(.2, .64, .28); _hr.set(-.2, .64, .28);
    u.mug.visible = act === 'tea';
    if (act === 'tea') {
      // nhấp một ngụm rồi hạ cốc xuống đùi, hơi trà bốc lên khi cốc ở dưới
      const q = (t % 4.5) / 4.5, k = q < .4 ? Math.sin(q / .4 * Math.PI) : 0;
      bend(rig, 'Spine', .05); bend(rig, 'Head', -.28 * k);
      _hr.set(lerp(-.2, -.08, k), lerp(.72, 1.02, k), lerp(.36, .24, k)); arms();
      u.turn.worldToLocal(rig.b.RightHand.getWorldPosition(u.mug.position)); u.mug.position.y += .06; u.mug.position.z += .06;
      const tick = Math.floor(t / .6);
      if (k < .1 && tick !== u.last) { u.last = tick; spawn(st, V(u.mug.position.x, u.mug.position.y + .08, u.mug.position.z), 'steam'); }
    } else if (act === 'sit') {
      bend(rig, 'Spine', .08); bend(rig, 'Head', Math.sin(t * 1.3) * .08, Math.sin(t * .8) * .6); arms();
    } else {
      const br = Math.sin(t * 1.6);
      bend(rig, 'Spine', .34 + br * .03, 0, .07); bend(rig, 'Head', .42 + br * .04, 0, .22); arms();
      const tick = Math.floor(t / 1.3);
      if (tick !== u.last) { u.last = tick; spawn(st, V(.1, 1.45, .25), 'zzz'); }
    }
  }
  stepParticles(st, dt);
}

// ───────────── mount / update / unmount: index.html điều khiển vòng đời ─────────────
let S = null; // mọi thứ của một lần mount; null khi view đang ẩn
const MIN_DIST = 6, MAX_DIST = 190;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function mount(stage, { onOpen } = {}) {
  if (S) return;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, .5, 900), crew = new THREE.Group();
  scene.add(crew);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7560, 1.7), sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
  sun.position.set(28, 55, 42); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -.0004; sun.shadow.normalBias = .04;
  Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 5, far: 180 });
  const fill = new THREE.DirectionalLight(0xbae6fd, .7); fill.position.set(-35, 25, -30);
  // đèn công trường chỉ sáng về đêm: tháp đèn, sân hai bên, cổng, khu lán
  const lamps = [[1.3, 9, 12], [-9, 7, 14], [13, 7, 15], [26, 7, 4], [8, 8, 27], [-17, 7, 25], [16, 7, 36], [-1, 9, -3]]
    .map(([x, y, z]) => { const l = new THREE.PointLight(0xffd9a0, 0, 34, 1.4); l.position.set(x, y, z); scene.add(l); return l; });
  scene.add(hemi, sun, fill);

  const note = Object.assign(document.createElement('div'), { className: 'site-load', textContent: 'Đang dựng công trường…' });
  stage.append(note);

  const mine = S = { stage, renderer, scene, camera, crew, hemi, sun, fill, lamps, note, onOpen, kit: null, pending: null,
    groups: [], stations: [], sig: null, raf: 0, craneT: 0, touched: false,
    night: (() => { try { return localStorage.getItem('siteNight') !== '0'; } catch { return true; } })(),
    cam: { yaw: .55, pitch: .75, dist: 100, target: V(0, 0, 0) }, home: null,
    mouse: { x: 0, y: 0, moved: false, inside: false }, hovered: null, last: performance.now(),
    labels: stage.querySelector('.site-labels'), tip: stage.querySelector('.site-tip') };

  controls(renderer.domElement);
  S.ro = new ResizeObserver(resize); S.ro.observe(stage);
  resize(); theme(); frame(); S.raf = requestAnimationFrame(loop);

  loadKit().then(k => {
    if (S !== mine) return;
    S.kit = k; scene.add(k.model); note.remove();
    if (S.pending) update(S.pending);
  }).catch(e => { console.error(e); note.textContent = 'Không tải được mô hình công trường — thử khởi động lại server rồi tải lại trang.'; });
}

function controls(el) {
  let drag = null, moved = 0, isPan = false, pinch = null; // pinch: { dist, mid } khi kẹp 2 ngón tay
  const pointers = new Map();
  const zoom = k => { S.cam.dist = clamp(S.cam.dist * k, MIN_DIST, MAX_DIST); };
  // dịch target theo mặt phẳng màn hình: đạo hàm từ góc yaw/pitch để tính right & screen-up trong world
  function pan(dx, dy) {
    const s = S.cam.dist * .0012, { yaw, pitch, target } = S.cam;
    target.x -= dx * s * Math.cos(yaw) + dy * s * Math.sin(yaw) / Math.max(.5, Math.sin(pitch));
    target.z += dx * s * Math.sin(yaw) - dy * s * Math.cos(yaw) / Math.max(.5, Math.sin(pitch));
    target.set(clamp(target.x, -38, 38), target.y, clamp(target.z, -35, 46));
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
  el.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); pinch = drag = null; });
  el.addEventListener('pointermove', e => {
    const r = el.getBoundingClientRect(); Object.assign(S.mouse, { x: e.clientX - r.left, y: e.clientY - r.top, moved: true, inside: true });
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()], dist = Math.hypot(b.x - a.x, b.y - a.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch) { zoom(pinch.dist / dist); pan(mx - pinch.mid.x, my - pinch.mid.y); S.touched = true; }
      pinch = { dist, mid: { x: mx, y: my } }; place(); return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved >= 4) S.touched = true;
    if (isPan) pan(dx, dy); else { S.cam.yaw -= dx * .006; S.cam.pitch = clamp(S.cam.pitch + dy * .005, .15, 1.45); }
    drag = { x: e.clientX, y: e.clientY }; place();
  });
  el.addEventListener('pointerleave', () => { S.mouse.inside = false; S.mouse.moved = true; });
  el.addEventListener('wheel', e => { e.preventDefault(); zoom(1 + Math.sign(e.deltaY) * .1); S.touched = true; place(); }, { passive: false });
  el.addEventListener('dblclick', () => { S.touched = false; frame(); });
}

function clearCrew() {
  for (const st of S.stations) {
    for (const p of st.userData.particles) if (p.type !== 'solid') p.m.material.dispose();
    for (const m of st.userData.own) m.dispose();
    // lưới của nhân vật dùng chung với khuôn trong kit, chỉ bộ xương là của riêng từng người
    st.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); else if (o.isMesh) o.geometry.dispose(); });
  }
  S.crew.clear(); S.stations = []; S.groups = []; S.labels.replaceChildren(); S.hovered = null; S.tip.hidden = true; S.mouse.moved = true;
}

export function unmount() {
  if (!S) return;
  cancelAnimationFrame(S.raf); S.ro.disconnect();
  clearCrew(); S.note.remove();
  if (S.kit) S.scene.remove(S.kit.model);
  S.renderer.dispose(); S.renderer.forceContextLoss(); S.renderer.domElement.remove();
  S.tip.hidden = true;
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
  if (!S.kit) { S.pending = sessions; return; }
  const list = [...sessions].sort((a, b) => b.running - a.running || b.updated - a.updated).slice(0, MAX_WORKERS);
  const by = new Map();
  for (const s of list) { const k = s.project || s.cwd || s.name; if (!by.has(k)) by.set(k, { key: k, name: s.name, items: [] }); by.get(k).items.push(s); }
  // xếp theo tên và id chứ không theo giờ cập nhật, để công nhân không nhảy chỗ mỗi lần refresh
  const groups = [...by.values()].sort((a, b) => String(a.key).localeCompare(String(b.key)));
  for (const g of groups) g.items.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const sig = groups.map(g => g.key + ':' + g.items.map(s => s.id).join(',')).join('|');
  if (sig !== S.sig) { S.sig = sig; build(groups); }
  for (const st of S.stations) {
    const u = st.userData; u.s = list.find(s => s.id === u.s.id) || u.s;
    setMode(st, modeOf(u.s));
    const txt = u.s.title || 'Session'; if (u.tag.textContent !== txt) u.tag.textContent = txt;
  }
  for (const g of S.groups) {
    const items = g.stations.map(st => st.userData.s), n = items.filter(s => s.running).length, w = items.filter(s => s.waiting).length;
    const html = `<b>${esc(g.name)}</b><i class="${n ? 'live' : ''}">${n ? `● ${n} đang chạy · ` : ''}${w ? `${w} cần duyệt · ` : ''}${items.length} session</i>`;
    if (g.html !== html) g.label.innerHTML = g.html = html;
  }
}

function build(groups) {
  clearCrew();
  const slots = assign(groups);
  groups.forEach((g, i) => {
    const stations = g.items.slice(0, slots[i].length).map((s, j) => {
      const st = buildStation(s, S.kit.people), [x, z] = slots[i][j];
      st.position.set(x, GROUND, z); S.crew.add(st); S.stations.push(st);
      // biển tên trên đầu, viền trái cùng màu mũ
      const tag = st.userData.tag = Object.assign(document.createElement('div'), { className: 'site-name', textContent: s.title || 'Session' });
      tag.style.setProperty('--c', `hsl(${hue(s.id || s.title)} 75% 55%)`); S.labels.append(tag);
      return st;
    });
    if (!stations.length) return;
    const at = stations.reduce((v, st) => v.add(st.position), V(0, 0, 0)).divideScalar(stations.length); at.y = 6.4;
    const label = Object.assign(document.createElement('div'), { className: 'site-lab' }); S.labels.append(label);
    S.groups.push({ name: g.name, stations, at, label });
  });
  if (!S.touched) frame();
}

function theme() {
  if (!S) return;
  const n = S.night;
  S.stage.classList.toggle('night', n);
  S.hemi.color.setHex(n ? 0x6d8cd9 : 0xffffff); S.hemi.groundColor.setHex(n ? 0x1e293b : 0x8a7560); S.hemi.intensity = n ? .55 : 1.7;
  S.sun.color.setHex(n ? 0x93b4fd : 0xfff4e0); S.sun.intensity = n ? .4 : 2.4;
  S.fill.intensity = n ? .2 : .7;
  for (const l of S.lamps) l.intensity = n ? 38 : 0;
}

// ───────────── camera: orbit tự viết, khỏi vendor thêm OrbitControls ─────────────
// góc mặc định: ôm lấy các công nhân (kèm một vành công trường xung quanh), vắng người thì toàn cảnh
function frame() {
  if (!S) return;
  let { x, y, z, r } = OVERVIEW;
  if (S.stations.length) {
    const b = new THREE.Box3(); for (const st of S.stations) b.expandByPoint(st.position);
    const c = b.getCenter(V(0, 0, 0)), sz = b.getSize(V(0, 0, 0));
    x = c.x; y = 1.5; z = c.z; r = Math.max(9, Math.hypot(sz.x, sz.z) / 2 + 3);
  }
  const half = S.camera.fov * Math.PI / 360;
  const dist = clamp(r / Math.tan(Math.min(half, Math.atan(Math.tan(half) * S.camera.aspect))) * (S.stations.length ? .9 : 1.05), 22, MAX_DIST);
  Object.assign(S.cam, { yaw: .55, pitch: .75, dist, target: V(x, y, z) });
  place();
}

function place() {
  const { yaw, pitch, dist, target } = S.cam;
  S.camera.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch), target.z + dist * Math.cos(pitch) * Math.cos(yaw));
  S.camera.lookAt(target);
}

function resize() {
  if (!S) return;
  const w = S.stage.clientWidth, h = S.stage.clientHeight; if (!w || !h) return;
  S.camera.aspect = w / h; S.camera.updateProjectionMatrix(); S.renderer.setSize(w, h);
  if (!S.touched) frame();
}

// ───────────── hover → tooltip, click → mở session ─────────────
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const hitAt = (x, y) => { ndc.set(x / S.stage.clientWidth * 2 - 1, -(y / S.stage.clientHeight) * 2 + 1); ray.setFromCamera(ndc, S.camera);
  return ray.intersectObjects(S.stations.map(st => st.userData.hit), false)[0]?.object.userData.station || null; };
function pick() {
  const m = S.mouse; if (!m.moved) return; m.moved = false;
  const st = m.inside ? hitAt(m.x, m.y) : null;
  if (st !== S.hovered) {
    if (S.hovered) { S.hovered.scale.setScalar(SCALE); S.hovered.userData.tag.classList.remove('hot'); }
    S.hovered = st; if (st) { st.scale.setScalar(SCALE * 1.15); st.userData.tag.classList.add('hot'); }
  }
  S.renderer.domElement.style.cursor = st?.userData.s.project ? 'pointer' : '';
  const tip = S.tip; if (!st) return tip.hidden = true;
  const s = st.userData.s, mode = st.userData.mode;
  tip.innerHTML = `<b>${esc(s.title || 'Session')}</b>`
    + `<span class="${s.running ? 'live' : s.waiting ? 'warn' : ''}">${s.running ? '● đang khoan — đang chạy' : s.waiting ? 'đang vẫy — cần duyệt' : mode === 'shovel' ? 'đang xúc đất — vừa xong' : { tea: 'đang uống trà nóng — rảnh', sit: 'đang ngồi nghỉ — rảnh', sleep: 'đang ngủ gật — rảnh lâu' }[st.userData.act] || 'đang nghỉ'}</span>`
    + (s.last ? `<p>${esc(s.last.replace(/^⚡ 80\/20 · concise · fast\s*/, '').replace(/[*_`#>|]+/g, ''))}</p>` : '')
    + `<div class="m">${esc(s.name)} · ${ago(s.updated)}${s.model ? ` · ${esc(s.model)}` : ''}${s.cost ? ` · $${s.cost.toFixed(2)}` : ''}</div>`
    + (s.project ? '<div class="m">bấm để mở session</div>' : '');
  tip.hidden = false;
  tip.style.left = Math.min(m.x + 16, S.stage.clientWidth - tip.offsetWidth - 10) + 'px';
  tip.style.top = Math.min(m.y + 16, S.stage.clientHeight - tip.offsetHeight - 10) + 'px';
}

// chiếu điểm 3D lên màn hình; thẻ nào đè lên thẻ đã đặt thì đẩy lên trên nó
function layout(items) {
  const W = S.stage.clientWidth, H = S.stage.clientHeight, placed = [];
  for (const it of items) { it.p.project(S.camera); it.x = (it.p.x * .5 + .5) * W; it.y = (-it.p.y * .5 + .5) * H; }
  // thẻ thấp nhất trên màn hình (gần mắt nhất) giữ đúng chỗ
  for (const it of items.sort((a, b) => a.rank - b.rank || b.y - a.y)) {
    const el = it.el; el.style.display = it.p.z < 1 ? '' : 'none'; if (it.p.z >= 1) continue;
    const w = el.offsetWidth, h = el.offsetHeight;
    let y = it.y, o;
    while ((o = placed.find(r => Math.abs(r.x - it.x) < (r.w + w) / 2 && y > r.y - r.h && y - h < r.y))) y = o.y - o.h - 2;
    placed.push({ x: it.x, y, w, h });
    el.style.transform = `translate(${it.x}px, ${y}px) translate(-50%, -100%)`;
  }
}

function loop(now) {
  if (!S) return;
  const dt = Math.min((now - S.last) / 1000, .05), t = now / 1000; S.last = now;
  const k = S.kit;
  if (k) {
    // có session đang chạy thì công trường chạy theo: cẩu tháp lia, bồn bê tông quay
    if (S.stations.some(st => st.userData.mode === 'drill')) {
      S.craneT += dt;
      if (k.crane) k.crane.rotation.y = k.craneYaw + Math.sin(S.craneT * .12) * .7;
      if (k.drum) k.drum.rotateZ(dt * 1.4);
    }
    k.beaconMat.emissiveIntensity = (Math.sin(t * 6) > 0 ? 1 : .1) * (S.night ? 2.5 : .8);
  }
  const items = S.stations.map(st => {
    animate(st, dt);
    // tên bám theo đầu (kể cả khi ngồi / gục ngủ)
    const p = st.userData.rig.b.Head.getWorldPosition(V(0, 0, 0)); p.y += .6;
    st.userData.tag.style.zIndex = st === S.hovered ? 3000 : 1;
    return { el: st.userData.tag, p, rank: 0 };
  });
  for (const g of S.groups) { g.label.style.zIndex = 2000; items.push({ el: g.label, p: g.at.clone(), rank: 1 }); }
  S.camera.updateMatrixWorld();
  layout(items);
  pick();
  S.renderer.render(S.scene, S.camera);
  S.raf = requestAnimationFrame(loop);
}
