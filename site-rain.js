import { strikeGap } from '/site-weather.js';

const MAX_DROPS = 5000, DROPS_PER_AREA = 3.2, MAX_SPLASH = 240, MAX_LEAVES = 70, CEIL = 7, FLOOR = .1;
const FLASH_FADE = .3, BOLT_TIME = .18, BOLT_SEGMENTS = 9, FIRST_STRIKE = 1.5;

export default function createRain({ THREE }) {
  const g = new THREE.Group(), dummy = new THREE.Object3D();
  const rnd = (a, b) => a + Math.random() * (b - a);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const dropGeo = new THREE.BufferGeometry(), pos = new Float32Array(MAX_DROPS * 6), drops = new Float32Array(MAX_DROPS * 3);
  dropGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const dropMat = new THREE.LineBasicMaterial({ color: 0xbfdbfe, transparent: true, opacity: .6, depthWrite: false });
  const lines = new THREE.LineSegments(dropGeo, dropMat);

  const instanced = (geo, mat, n) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; return m;
  };
  const splashMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: .55, depthWrite: false });
  const splashes = instanced(new THREE.RingGeometry(.7, 1, 10).rotateX(-Math.PI / 2), splashMat, MAX_SPLASH);
  const splashAt = Array.from({ length: MAX_SPLASH }, () => ({ x: 0, y: 0, z: 0, age: Math.random() }));

  const puddleShape = new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2), rim = puddleShape.attributes.position;
  for (let i = 1; i < rim.count; i++) { const a = Math.atan2(rim.getZ(i), rim.getX(i)), k = 1 + Math.sin(a * 3) * .18 + Math.cos(a * 5) * .1; rim.setXYZ(i, rim.getX(i) * k, 0, rim.getZ(i) * k); }
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x7e9cbb, roughness: .08, metalness: .35, transparent: true, opacity: .6, depthWrite: false });
  let puddles = null, spots = [], shown = -1;

  const leafMat = new THREE.MeshBasicMaterial({ color: 0x84cc16 });
  const leaves = instanced(new THREE.SphereGeometry(.06, 6, 4).scale(1, .3, .7), leafMat, MAX_LEAVES);
  const leafAt = Array.from({ length: MAX_LEAVES }, () => ({ x: 0, y: 0, z: 0, spin: Math.random() * 6, k: rnd(.7, 1.3) }));

  const boltMat = new THREE.MeshBasicMaterial({ color: 0xf5f3ff }), bolt = new THREE.Group();
  const boltGeo = new THREE.CylinderGeometry(1, 1, 1, 5), UP = new THREE.Vector3(0, 1, 0);
  const segments = Array.from({ length: BOLT_SEGMENTS + 3 }, () => { const m = new THREE.Mesh(boltGeo, boltMat); bolt.add(m); return m; });
  bolt.visible = false;

  for (const o of [lines, splashes, leaves]) o.frustumCulled = false;
  g.add(lines, splashes, leaves, bolt);

  let area = { x0: -20, x1: 20, z0: -12, z1: 12 }, roofs = [], surfaces = [], placed = false, wait = FIRST_STRIKE, flash = 0, boltLeft = 0;

  const roofAt = (x, z) => {
    for (const r of roofs) {
      const dz = Math.abs(z - r.z);
      if (Math.abs(x - r.x) < r.halfX && dz < r.halfZ) return r.ridge - dz / r.halfZ * (r.ridge - r.eave);
    }
    return FLOOR;
  };
  const drop = (i, y) => { drops[i * 3] = rnd(area.x0, area.x1); drops[i * 3 + 1] = y; drops[i * 3 + 2] = rnd(area.z0, area.z1); };

  function pointOnSurface() {
    let roll = Math.random() * surfaces.reduce((sum, s) => sum + s.w * s.d, 0);
    const s = surfaces.find(s => (roll -= s.w * s.d) < 0) || surfaces[0];
    return { x: s.x + rnd(-.47, .47) * s.w, y: s.y, z: s.z + rnd(-.47, .47) * s.d };
  }

  function layout(next) {
    ({ area, roofs, surfaces } = next);
    for (let i = 0; i < MAX_DROPS; i++) drop(i, rnd(FLOOR, CEIL));
    for (const l of leafAt) Object.assign(l, { x: rnd(area.x0, area.x1), y: rnd(.4, 3.2), z: rnd(area.z0, area.z1) });
    if (puddles) { g.remove(puddles); puddles.dispose(); }
    spots = surfaces.flatMap(s => Array.from({ length: Math.round(s.w * s.d * .07) }, (_, i) => {
      const u = (i * .618 + s.x * .137 + 10) % 1, v = (i * .414 + s.z * .291 + 10) % 1;
      return { x: s.x + (u - .5) * s.w * .9, y: s.y - .012, z: s.z + (v - .5) * s.d * .8, r: .16 + (i * .273 % 1) * .3 };
    })).filter(p => roofAt(p.x, p.z) === FLOOR);
    puddles = instanced(puddleShape, puddleMat, Math.max(1, spots.length));
    puddles.renderOrder = 4; puddles.frustumCulled = false; g.add(puddles);
    shown = -1; placed = true;
  }

  function fallDrops(dt, w) {
    const size = (area.x1 - area.x0) * (area.z1 - area.z0), n = Math.round(w.rain * Math.min(MAX_DROPS, size * DROPS_PER_AREA));
    const vx = w.wind * 7, vy = -w.fall, len = w.streak / Math.hypot(vx, vy), width = area.x1 - area.x0;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      let x = drops[k] + vx * dt;
      const y = drops[k + 1] + vy * dt, z = drops[k + 2];
      if (x > area.x1) x -= width;
      if (y < roofAt(x, z)) drop(i, CEIL - Math.random()); else { drops[k] = x; drops[k + 1] = y; }
      const o = i * 6;
      pos[o] = drops[k]; pos[o + 1] = drops[k + 1]; pos[o + 2] = drops[k + 2];
      pos[o + 3] = drops[k] - vx * len; pos[o + 4] = drops[k + 1] - vy * len; pos[o + 5] = drops[k + 2];
    }
    dropGeo.setDrawRange(0, n * 2);
    dropGeo.attributes.position.needsUpdate = true;
  }

  function popSplashes(dt, w) {
    const n = surfaces.length ? Math.round(w.rain * MAX_SPLASH) : 0;
    for (let i = 0; i < n; i++) {
      const s = splashAt[i];
      if ((s.age += dt * 3.2) >= 1) { Object.assign(s, pointOnSurface()); s.age %= 1; }
      dummy.position.set(s.x, s.y, s.z); dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(roofAt(s.x, s.z) > FLOOR ? 0 : .02 + s.age * (.06 + w.rain * .05));
      dummy.updateMatrix(); splashes.setMatrixAt(i, dummy.matrix);
    }
    splashes.count = n; splashes.instanceMatrix.needsUpdate = true;
  }

  function fillPuddles(wet) {
    if (!puddles || Math.abs(wet - shown) < .01) return;
    shown = wet;
    const grow = Math.max(0, (wet - .2) / .8);
    spots.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.r * 20, 0); dummy.scale.set(p.r * grow * 1.3, 1, p.r * grow * .8);
      dummy.updateMatrix(); puddles.setMatrixAt(i, dummy.matrix);
    });
    puddles.count = grow > 0 ? spots.length : 0; puddles.instanceMatrix.needsUpdate = true;
  }

  function blowLeaves(dt, t, w) {
    const n = Math.round(Math.max(0, w.wind - .55) / .45 * MAX_LEAVES);
    for (let i = 0; i < n; i++) {
      const l = leafAt[i];
      l.x += w.wind * 6 * l.k * dt; l.y += Math.sin(t * 3 * l.k + l.spin) * 1.1 * dt; l.z += Math.cos(t * 2 + l.spin) * .8 * dt;
      if (l.x > area.x1) Object.assign(l, { x: area.x0, y: rnd(.4, 3.2), z: rnd(area.z0, area.z1) });
      l.y = Math.max(.15, Math.min(3.6, l.y));
      dummy.position.set(l.x, l.y, l.z); dummy.rotation.set(t * 7 * l.k, t * 5 + l.spin, t * 4); dummy.scale.setScalar(l.k);
      dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
    }
    leaves.count = n; leaves.instanceMatrix.needsUpdate = true;
  }

  function strike() {
    let x = rnd(area.x0 * .6, area.x1 * .6), y = CEIL + 1.5;
    const z = area.z0 + rnd(.5, 3), step = (y - 1.2) / BOLT_SEGMENTS;
    const link = (m, a, b, r) => {
      const d = b.clone().sub(a), len = d.length();
      m.position.copy(a).addScaledVector(d, .5); m.scale.set(r, len, r); m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    };
    const points = [new THREE.Vector3(x, y, z)];
    for (let i = 0; i < BOLT_SEGMENTS; i++) points.push(new THREE.Vector3(x += rnd(-.65, .65), y -= step, z + rnd(-.2, .2)));
    for (let i = 0; i < BOLT_SEGMENTS; i++) link(segments[i], points[i], points[i + 1], .05 * (1 - i / BOLT_SEGMENTS * .6));
    let tip = points[3];
    for (let i = BOLT_SEGMENTS; i < segments.length; i++) {
      const next = tip.clone().add(new THREE.Vector3(rnd(.25, .65), -rnd(.35, .7), 0));
      link(segments[i], tip, next, .022); tip = next;
    }
    flash = 1; boltLeft = BOLT_TIME;
  }

  function lightning(dt, w) {
    flash = Math.max(0, flash - dt / FLASH_FADE); boltLeft -= dt;
    if (!w.bolt || reduced.matches) { wait = FIRST_STRIKE; flash = 0; boltLeft = 0; }
    else if ((wait -= dt) <= 0) { wait = strikeGap(w); strike(); }
    bolt.visible = boltLeft > 0;
  }

  return {
    g, layout,
    update(dt, t, w, wet, night) {
      if (!placed) return 0;
      dropMat.color.setHex(night ? 0xbfdbfe : 0x5b7894); dropMat.opacity = .42 + w.rain * .3;
      splashMat.color.setHex(night ? 0x93c5fd : 0xf0f9ff);
      puddleMat.opacity = .35 + wet * .3;
      fallDrops(dt, w); popSplashes(dt, w); fillPuddles(wet); blowLeaves(dt, t, w); lightning(dt, w);
      return flash;
    },
    dispose() {
      for (const geo of [dropGeo, splashes.geometry, puddleShape, leaves.geometry, boltGeo]) geo.dispose();
      for (const mat of [dropMat, splashMat, puddleMat, leafMat, boltMat]) mat.dispose();
      for (const m of [splashes, leaves, puddles]) m?.dispose();
    },
  };
}
