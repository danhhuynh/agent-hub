import { MAIN_W, SIDE_W, WALK, SIDE_WALK, LOT_W, LOT_FRONT, DRIVE_W, FADE, STOP_BACK, POOL, colX, slotDir, gateX,
  ARMS, junctionsFor, roadSpan, lightAt, createTraffic, paceIn, visibility, townBlocks } from '/site-street.js';

export default function createRoads({ THREE, M, std, mesh, box, rod, V, spawn, stepParticles, streetLamp, beamMat, glowing, GARDEN, seeded }) {
  const ROAD_Y = .06, WALK_Y = .12, LAND_Y = .08, CAR_SCALE = 1.35;
  const STREET_TREES = [-4.2, .5, 2.9];
  const CAR_COLORS = [0xfb7185, 0x38bdf8, 0x34d399, 0xfbbf24, 0xc084fc];

  let carGeo = null;
  const extrude = (shape, depth, bevel) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSegments: 4, steps: 1, bevelSize: bevel, bevelThickness: bevel }).translate(0, 0, -depth / 2);
  function carGeos() {
    if (carGeo) return carGeo;
    const low = new THREE.Shape();
    low.moveTo(-.32, .06); low.lineTo(.32, .06); low.quadraticCurveTo(.38, .06, .38, .14); low.lineTo(.36, .22); low.quadraticCurveTo(.34, .26, .26, .26);
    low.lineTo(-.26, .26); low.quadraticCurveTo(-.35, .26, -.36, .19); low.lineTo(-.37, .12); low.quadraticCurveTo(-.37, .06, -.32, .06);
    const cab = new THREE.Shape();
    cab.moveTo(-.2, .24); cab.lineTo(.17, .24); cab.quadraticCurveTo(.13, .44, .02, .45); cab.lineTo(-.12, .45); cab.quadraticCurveTo(-.22, .44, -.23, .28); cab.closePath();
    const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    return carGeo = {
      low: extrude(low, .38, .045), cab: extrude(cab, .31, .038),
      wind: bx(.05, .13, .29), rear: bx(.04, .12, .27), side: bx(.24, .115, .392), bump: bx(.07, .055, .42),
      smile: new THREE.TorusGeometry(.042, .011, 8, 14, Math.PI), mirror: new THREE.SphereGeometry(.032, 10, 10),
      stem: new THREE.CylinderGeometry(.007, .009, .11, 8), tip: new THREE.SphereGeometry(.024, 10, 10),
      rim: new THREE.CylinderGeometry(.056, .056, .03, 14).rotateZ(Math.PI / 2), lens: new THREE.SphereGeometry(.046, 12, 10).scale(.55, 1, 1),
      tail: new THREE.SphereGeometry(.038, 12, 10).scale(.5, 1, 1),
      beam: new THREE.ConeGeometry(.22, .95, 16, 1, true).translate(0, -.475, 0),
      tire: new THREE.CylinderGeometry(.095, .095, .085, 16).rotateX(Math.PI / 2), hub: new THREE.CylinderGeometry(.052, .052, .092, 12).rotateX(Math.PI / 2),
      spoke: bx(.075, .02, .096),
      cream: std(0xfffbeb, { roughness: .3 }), glass: std(0x1e293b, { roughness: .12, metalness: .45 }), tipMat: std(0xfacc15, { emissive: 0xf59e0b, emissiveIntensity: .4 }),
    };
  }
  function buildCar(color) {
    const G = carGeos(), g = new THREE.Group(), pivot = new THREE.Group(), chassis = new THREE.Group();
    const paint = std(color, { roughness: .26, metalness: .08 }), beams = [];
    pivot.rotation.y = -Math.PI / 2; pivot.scale.setScalar(.7 * CAR_SCALE); g.add(pivot); pivot.add(chassis);
    chassis.add(mesh(G.low, paint), mesh(G.cab, G.cream), mesh(G.wind, G.glass, .135, .345, 0, false), mesh(G.rear, G.glass, -.205, .345, 0, false),
      mesh(G.side, G.glass, -.04, .345, 0, false), mesh(G.bump, M.white, .395, .095, 0, false), mesh(G.bump, M.white, -.385, .095, 0, false));
    chassis.children[2].rotation.z = .34; chassis.children[3].rotation.z = -.2;
    const smile = mesh(G.smile, G.glass, .422, .155, 0, false); smile.rotation.set(Math.PI, Math.PI / 2, 0); chassis.add(smile);
    const stem = mesh(G.stem, M.dark, -.08, .52, 0, false); stem.rotation.z = .22;
    chassis.add(stem, mesh(G.tip, G.tipMat, -.092, .58, 0, false), mesh(G.mirror, G.cream, .11, .28, .215, false), mesh(G.mirror, G.cream, .11, .28, -.215, false));
    for (const z of [-.135, .135]) {
      const beam = glowing(new THREE.Mesh(G.beam, beamMat)); beam.rotation.z = Math.PI / 2 - .11; beam.position.set(.43, .185, z); beams.push(beam);
      chassis.add(mesh(G.rim, M.white, .412, .185, z, false), mesh(G.lens, M.head, .426, .185, z, false), mesh(G.tail, M.tail, -.408, .175, z, false), beam);
    }
    const wheels = [];
    for (const [x, z] of [[.22, .215], [.22, -.215], [-.22, .215], [-.22, -.215]]) {
      const w = new THREE.Group(); w.position.set(x, .095, z); w.add(mesh(G.tire, M.dark), mesh(G.hub, M.white, 0, 0, 0, false), mesh(G.spoke, paint, 0, 0, 0, false));
      pivot.add(w); wheels.push(w);
    }
    g.userData = { paint, chassis, wheels, beams, radius: .095 * .7 * CAR_SCALE };
    return g;
  }
  function buildTruck() {
    const G = carGeos(), g = new THREE.Group(), pivot = new THREE.Group(), chassis = new THREE.Group(), beams = [];
    pivot.rotation.y = -Math.PI / 2; pivot.scale.setScalar(.8 * CAR_SCALE); g.add(pivot); pivot.add(chassis);
    chassis.add(box(1.08, .08, .34, M.slate, -.04, .15, 0), box(.27, .33, .42, M.orange, .38, .355, 0), box(.29, .04, .44, G.cream, .38, .54, 0),
      box(.02, .14, .34, G.glass, .518, .41, 0, false), box(.16, .12, .43, G.glass, .4, .42, 0, false), mesh(G.bump, M.white, .52, .15, 0, false), mesh(G.bump, M.white, -.57, .15, 0, false));
    const tilt = new THREE.Group(); tilt.position.set(-.19, .41, 0); tilt.rotation.z = -.2; chassis.add(tilt);
    const drum = new THREE.Group(); tilt.add(drum);
    const profile = [[.07, -.33], [.17, -.25], [.23, -.04], [.22, .1], [.13, .26], [0, .28]].map(([x, y]) => new THREE.Vector2(x, y));
    drum.add(mesh(new THREE.LatheGeometry(profile, 20).rotateZ(-Math.PI / 2), M.white));
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, p = (x, r, k) => [x, Math.cos(a + k) * r, Math.sin(a + k) * r];
      drum.add(rod(p(-.25, .178, 0), p(-.04, .236, .7), .024, M.orange, false), rod(p(-.04, .236, .7), p(.17, .192, 1.4), .024, M.orange, false)); }
    chassis.add(rod([-.47, .39, 0], [-.62, .24, 0], .035, M.steel, false));
    for (const z of [-.14, .14]) {
      const beam = glowing(new THREE.Mesh(G.beam, beamMat)); beam.rotation.z = Math.PI / 2 - .11; beam.position.set(.54, .24, z); beams.push(beam);
      chassis.add(mesh(G.lens, M.head, .525, .24, z, false), mesh(G.tail, M.tail, -.585, .16, z, false), beam);
    }
    const wheels = [];
    for (const x of [.36, -.2, -.43]) for (const z of [.21, -.21]) {
      const w = new THREE.Group(); w.position.set(x, .095, z); w.add(mesh(G.tire, M.dark), mesh(G.hub, M.white, 0, 0, 0, false), mesh(G.spoke, M.orange, 0, 0, 0, false));
      pivot.add(w); wheels.push(w);
    }
    g.userData = { chassis, wheels, drum, beams, radius: .095 * .8 * CAR_SCALE };
    return g;
  }

  function pooled(kind) {
    const g = kind === 'truck' ? buildTruck() : buildCar(CAR_COLORS[0]), copies = new Map(), meshes = [];
    g.traverse(o => {
      if (!o.isMesh || g.userData.beams.includes(o)) return;
      let m = copies.get(o.material);
      if (!m) { m = o.material.clone(); m.transparent = true; copies.set(o.material, m); }
      o.material = m; meshes.push(o);
    });
    g.userData.paint = copies.get(g.userData.paint);
    Object.assign(g.userData, { copies, meshes, kind, ph: Math.random() * 6, puffT: Math.random(), color: Math.random() * CAR_COLORS.length | 0 });
    g.visible = false;
    return g;
  }

  function fading(g, mat, x0, x1, z0, z1, top, thick, alpha, order) {
    const geo = new THREE.BoxGeometry(x1 - x0, thick, z1 - z0, Math.ceil((x1 - x0) / .5), 1, Math.ceil((z1 - z0) / .5));
    geo.translate((x0 + x1) / 2, top - thick / 2, (z0 + z1) / 2);
    const p = geo.attributes.position, c = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) c.set([1, 1, 1, Math.max(0, Math.min(1, alpha(p.getX(i), p.getZ(i))))], i * 4);
    geo.setAttribute('color', new THREE.BufferAttribute(c, 4));
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ roughness: mat.roughness, vertexColors: true, transparent: true, depthWrite: false }));
    m.material.color = mat.color;
    m.renderOrder = order; m.userData.own = true; g.add(m);
  }
  const slab = (batch, mat, x0, x1, z0, z1, top, thick) => {
    if (x1 - x0 < .01 || z1 - z0 < .01) return;
    if (!batch.has(mat)) batch.set(mat, []);
    batch.get(mat).push([(x0 + x1) / 2, top - thick / 2, (z0 + z1) / 2, x1 - x0, thick, z1 - z0]);
  };
  function flush(g, batch) {
    const o = new THREE.Object3D();
    for (const [mat, list] of batch) {
      const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
      list.forEach(([x, y, z, w, h, d], i) => { o.position.set(x, y, z); o.scale.set(w, h, d); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
      m.receiveShadow = true; g.add(m);
    }
  }
  const cut = (a, b, holes) => holes.sort((p, q) => p[0] - q[0]).reduce((out, [h0, h1]) => {
    const [s, e] = out.pop(); if (h0 > s) out.push([s, Math.min(h0, e)]); out.push([Math.max(h1, s), e]); return out;
  }, [[a, b]]).filter(([s, e]) => e - s > .01);

  function buildLand(g, batch, cols, reach) {
    const blocks = townBlocks(cols), { x0, x1 } = roadSpan(cols), near = MAIN_W / 2 + WALK;
    const alpha = (x, z) => 1 - Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, Math.abs(z) - reach)) / FADE;
    const edge = (a, b, p, q) => {
      fading(g, M.earth, a, b, p, q, LAND_Y - .1, .4, (x, z) => alpha(x, z) * .9, 1);
      fading(g, M.field, a, b, p, q, LAND_Y, .1, alpha, 2);
    };
    for (const { col, a, b } of blocks) for (const dir of ARMS) {
      const span = (p, q) => [dir * p, dir * q].sort((m, n) => m - n);
      slab(batch, M.field, a, b, ...span(near, reach), LAND_Y, .1);
      slab(batch, M.earth, a, b, ...span(near, reach), LAND_Y - .1, .4);
      edge(a, b, ...span(reach, reach + FADE));
      if (col === 0) { edge(a - FADE, a, ...span(near, reach)); edge(a - FADE, a, ...span(reach, reach + FADE)); }
      if (col === cols - 1) { edge(b, b + FADE, ...span(near, reach)); edge(b, b + FADE, ...span(reach, reach + FADE)); }
    }
  }

  function buildSurface(g, cols, reach) {
    const J = junctionsFor(cols), { x0, x1 } = roadSpan(cols), hm = MAIN_W / 2, hs = SIDE_W / 2, out = hm + WALK;
    const lineY = ROAD_Y + .006, batch = new Map();
    slab(batch, M.earth, x0, x1, -hm, hm, ROAD_Y - .08, .4);
    slab(batch, M.asphalt, x0, x1, -hm, hm, ROAD_Y, .08);
    for (const [a, b] of cut(x0, x1, J.map(j => [j.x - hs - .7, j.x + hs + .7]))) {
      for (let x = a + .2; x + .5 < b; x += .95) slab(batch, M.dash, x, x + .5, -.04, .04, lineY, .01, false);
      for (const z of [-hm + .1, hm - .1]) slab(batch, M.curb, a, b, z - .025, z + .025, lineY, .01, false);
    }
    for (const dir of [-1, 1]) {
      const holes = J.map(j => [j.x - hs, j.x + hs]);
      const gates = [...Array(cols * 2).keys()].filter(s => slotDir(s) === dir).map(s => [gateX(s) - DRIVE_W / 2 + .12, gateX(s) + DRIVE_W / 2 - .12]);
      const [z0, z1] = [dir * hm, dir * out].sort((p, q) => p - q);
      for (const [a, b] of cut(x0, x1, [...holes, ...gates])) { slab(batch, M.curb, a, b, z0, z1, WALK_Y, .14); slab(batch, M.earth, a, b, z0, z1, WALK_Y - .14, .32); }
      for (const [a, b] of gates) { slab(batch, M.base, a, b, z0, z1, ROAD_Y + .02, .1); slab(batch, M.earth, a, b, z0, z1, ROAD_Y - .08, .4); }
    }
    for (const [end, k] of [[x0, -1], [x1, 1]]) {
      const [a, b] = [end, end + k * FADE].sort((p, q) => p - q), al = x => 1 - Math.abs(x - end) / FADE;
      fading(g, M.earth, a, b, -out, out, ROAD_Y - .08, .4, x => al(x) * .9, 1);
      fading(g, M.asphalt, a, b, -hm, hm, ROAD_Y, .08, al, 2);
      for (const s of [-1, 1]) {
        fading(g, M.curb, a, b, ...[s * hm, s * out].sort((p, q) => p - q), WALK_Y, .14, al, 3);
        fading(g, M.curb, a, b, s * (hm - .1) - .025, s * (hm - .1) + .025, lineY, .01, al, 3);
      }
      for (let d = .25; d + .5 < FADE; d += .95) { const [p, q] = [end + k * d, end + k * (d + .5)].sort((m, n) => m - n); fading(g, M.dash, p, q, -.04, .04, lineY, .01, al, 3); }
    }
    for (const j of J) {
      for (const k of [-1, 1]) {
        const cx = j.x + k * (hs + .35);
        for (let z = -hm + .22; z < hm - .15; z += .3) slab(batch, M.white, cx - .2, cx + .2, z - .075, z + .075, lineY, .01, false);
        const sx = j.x + k * (hs + .1 + STOP_BACK + .04), [a, b] = [0, -k * (hm - .08)].sort((p, q) => p - q);
        slab(batch, M.white, sx - .04, sx + .04, a, b, lineY, .01, false);
      }
      for (const arm of ARMS) {
        const [near, far] = [arm * hm, arm * reach].sort((p, q) => p - q);
        slab(batch, M.earth, j.x - hs, j.x + hs, near, far, ROAD_Y - .08, .4);
        slab(batch, M.asphalt, j.x - hs, j.x + hs, near, far, ROAD_Y, .08);
        for (const s of [-1, 1]) {
          const [wa, wb] = [j.x + s * hs, j.x + s * (hs + SIDE_WALK)].sort((p, q) => p - q), [za, zb] = [arm * out, arm * reach].sort((p, q) => p - q);
          slab(batch, M.curb, wa, wb, za, zb, WALK_Y, .14); slab(batch, M.earth, wa, wb, za, zb, WALK_Y - .14, .32);
        }
        for (let d = out + .85; d + .5 < reach; d += .95) slab(batch, M.dash, j.x - .035, j.x + .035, ...[arm * d, arm * (d + .5)].sort((p, q) => p - q), lineY, .01, false);
        for (let x = j.x - hs + .2; x < j.x + hs - .1; x += .3) slab(batch, M.white, x - .075, x + .075, ...[arm * (hm + .06), arm * (out - .02)].sort((p, q) => p - q), lineY, .01, false);
        const sz = arm * (hm + .1 + STOP_BACK + .04), [a, b] = [j.x, j.x + arm * (hs - .08)].sort((p, q) => p - q);
        slab(batch, M.white, a, b, sz - .04, sz + .04, lineY, .01, false);
        const [fa, fb] = [arm * reach, arm * (reach + FADE)].sort((p, q) => p - q), al = (x, z) => 1 - (Math.abs(z) - reach) / FADE;
        fading(g, M.earth, j.x - hs - SIDE_WALK, j.x + hs + SIDE_WALK, fa, fb, ROAD_Y - .08, .4, (x, z) => al(x, z) * .9, 1);
        fading(g, M.asphalt, j.x - hs, j.x + hs, fa, fb, ROAD_Y, .08, al, 2);
        for (const s of [-1, 1]) fading(g, M.curb, ...[j.x + s * hs, j.x + s * (hs + SIDE_WALK)].sort((p, q) => p - q), fa, fb, WALK_Y, .14, al, 3);
        for (let d = .2; d + .5 < FADE; d += .95) fading(g, M.dash, j.x - .035, j.x + .035, ...[arm * (reach + d), arm * (reach + d + .5)].sort((p, q) => p - q), lineY, .01, al, 3);
      }
    }
    for (let s = 0; s < cols * 2; s++) {
      const dir = slotDir(s), lamp = streetLamp(); lamp.position.set(colX(s >> 1) - dir * 1.9, WALK_Y, dir * (hm + .24)); lamp.rotation.y = dir > 0 ? Math.PI : 0; g.add(lamp);
    }
    plantStreet(g, cols);
    buildLand(g, batch, cols, reach);
    flush(g, batch);
  }

  function plantStreet(g, cols) {
    const { x0, x1 } = roadSpan(cols), z = dir => dir * (MAIN_W / 2 + .27);
    const tree = (x, dir, rnd) => {
      g.add(box(.34, .02, .3, M.grass, x, WALK_Y + .01, z(dir)));
      GARDEN.plant(g, x, WALK_Y, z(dir), rnd, { kind: rnd() < .65 ? 'round' : 'flame', size: .74 });
    };
    for (let s = 0; s < cols * 2; s++) {
      const dir = slotDir(s), rnd = seeded('phố' + s);
      for (const offset of STREET_TREES) tree(colX(s >> 1) + dir * offset, dir, rnd);
    }
    for (const dir of ARMS) for (const [from, k] of [[colX(0) - LOT_W / 2, -1], [colX(cols - 1) + LOT_W / 2, 1]]) {
      const rnd = seeded(`ven${k}${dir}`);
      for (let d = 1.4; from + k * d > x0 && from + k * d < x1; d += 2.8) tree(from + k * d, dir, rnd);
    }
  }

  const LAMPS = { r: 0xff3b30, y: 0xffcc00, g: 0x22e06b };
  function buildLights(g, cols) {
    const sets = [];
    for (const j of junctionsFor(cols)) {
      const mats = {};
      for (const axis of ['main', 'side']) mats[axis] = Object.fromEntries(Object.keys(LAMPS).map(k => [k, { lens: new THREE.MeshBasicMaterial({ color: LAMPS[k] }),
        halo: new THREE.MeshBasicMaterial({ color: LAMPS[k], transparent: true, opacity: .45, depthWrite: false }) }]));
      const dx = SIDE_W / 2 + .18, dz = MAIN_W / 2 + .22;
      const posts = [['main', -dx, dz], ['main', dx, -dz], ['side', -dx, -dz - .12], ['side', dx, dz + .12]];
      for (const [axis, x, z] of posts) {
        const p = new THREE.Group(); p.position.set(j.x + x, WALK_Y, z);
        p.add(mesh(new THREE.CylinderGeometry(.075, .095, .07, 12), M.dark, 0, .035, 0), mesh(new THREE.CylinderGeometry(.032, .04, 1.2, 10), M.slate, 0, .64, 0));
        const head = new THREE.Group(); head.position.y = 1.5; head.rotation.y = axis === 'main' ? Math.PI / 2 : 0; p.add(head);
        head.add(box(.22, .62, .12, M.dark, 0, 0, 0), box(.27, .045, .24, M.yellow, 0, .35, 0));
        Object.keys(LAMPS).forEach((k, i) => { const y = .18 - i * .18;
          head.add(mesh(new THREE.SphereGeometry(.076, 14, 12).scale(1, 1, 1.75), mats[axis][k].lens, 0, y, 0, false),
            mesh(new THREE.SphereGeometry(.135, 14, 12).scale(1, .75, 1.35), mats[axis][k].halo, 0, y, 0, false)); });
        g.add(p);
      }
      sets.push({ j: j.i, mats, now: {} });
    }
    return sets;
  }
  const off = new THREE.Color(0x111827);
  function setLights(sets, t) {
    for (const s of sets) for (const axis of ['main', 'side']) {
      const on = lightAt(s.j, axis, t); if (s.now[axis] === on) continue;
      s.now[axis] = on;
      for (const [k, m] of Object.entries(s.mats[axis])) { m.lens.color.setHex(LAMPS[k]); if (k !== on) m.lens.color.lerp(off, .86); m.halo.visible = k === on; }
    }
  }

  function build(cols, reach) {
    const g = new THREE.Group(), traffic = createTraffic(cols, Math.random, reach);
    buildSurface(g, cols, reach);
    const lights = buildLights(g, cols), free = {}, used = new Map();
    for (const kind of ['car', 'truck']) free[kind] = Array.from({ length: POOL[kind] }, () => { const c = pooled(kind); g.add(c); return c; });
    Object.assign(g.userData, { particles: [] });

    function sync(dt, t, lit, wet) {
      for (const [id, m] of used) if (!traffic.cars.some(c => c.id === id)) { used.delete(id); m.visible = false; free[m.userData.kind].push(m); }
      for (const c of traffic.cars) {
        let m = used.get(c.id);
        if (!m) {
          m = free[c.kind].pop(); if (!m) continue;
          used.set(c.id, m);
          const u = m.userData; if (u.paint) u.paint.color.setHex(CAR_COLORS[u.color = (u.color + 1) % CAR_COLORS.length]);
        }
        const u = m.userData, k = visibility(c), inLot = c.plan && !c.done && Math.abs(c.z) > MAIN_W / 2;
        m.visible = k > .02;
        const y = !inLot ? ROAD_Y : Math.abs(c.z) < LOT_FRONT ? WALK_Y - .03 : .11;
        m.position.set(c.x, m.position.y && u.id === c.id ? m.position.y + (y - m.position.y) * Math.min(1, dt * 9) : y, c.z);
        u.id = c.id; m.rotation.y = Math.atan2(c.hx, c.hz);
        for (const [src, copy] of u.copies) { copy.opacity = k; if (copy.emissive && src !== u.paint) copy.emissiveIntensity = src.emissiveIntensity; }
        for (const o of u.meshes) o.castShadow = k > .6;
        for (const b of u.beams) b.visible = lit && k > .85;
        const moving = Math.min(1, Math.abs(c.v));
        u.chassis.position.y = Math.abs(Math.sin(t * 17 + u.ph)) * .015 * moving;
        u.chassis.rotation.set(Math.cos(t * 11 + u.ph) * .015 * moving, 0, Math.sin(t * 8.5 + u.ph) * .022 * moving);
        for (const w of u.wheels) w.rotation.z -= c.v / u.radius * dt;
        if (u.drum) u.drum.rotation.x += (c.state === 'park' ? 6.5 : 2.6) * dt;
        if (k > .9 && c.v > .5 && (u.puffT += dt) > .8 && g.userData.particles.length < 24) {
          u.puffT = 0; spawn(g, V(c.x - c.hx * (c.half + .05), ROAD_Y + .16, c.z - c.hz * (c.half + .05)), wet > .4 ? 'water' : 'puff');
        }
      }
    }
    for (let i = 0; i < 400; i++) traffic.update(.05);

    return { g, cols, reach, traffic,
      update(dt, t, lit, weather) { traffic.pace = paceIn(weather.rain); traffic.update(dt); setLights(lights, traffic.t); sync(dt, t, lit, weather.wet); stepParticles(g, dt); GARDEN.sway(g, t, weather.wind); },
      dispose() { g.traverse(o => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.userData.own) o.material.dispose(); o.userData.copies?.forEach(m => m.dispose()); }); for (const s of lights) for (const a of Object.values(s.mats)) for (const m of Object.values(a)) { m.lens.dispose(); m.halo.dispose(); } } };
  }
  return { build };
}
