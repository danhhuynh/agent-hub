const SPAN = 2.8, TIGHT = 1.9, GROUND = .08;

export default function createTown({ THREE, M, std, mesh, box, ball, rod, GARDEN, seeded }) {
  const paint = color => std(color, { roughness: .85 });
  const WALLS = [0xa8a393, 0xa39289, 0x8d9ba0, 0x98a08c].map(paint);
  const ROOFS = [0x7d5a50, 0x4e6673, 0x66594f, 0x556650].map(paint);
  const AWNINGS = [0x8f6560, 0x5f7f8c, 0x9a8560].map(paint), TRIM = paint(0xb4b2a8);
  const PAVE = paint(0x85857c), WATER = std(0x4a86a8, { roughness: .12, metalness: .3 }), HAY = paint(0xae9858), VEG = paint(0x649a48), SOIL = paint(0x6e5844);
  const WIN = std(0x7f9aa8, { emissive: 0xfbbf24, emissiveIntensity: 0, roughness: .25 });
  const pick = (list, rnd) => list[rnd() * list.length | 0];

  const gableGeo = (w, d, h) => {
    const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, h); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
  };
  const pane = (g, x, y, z, rnd, w = .24, h = .24) => g.add(box(w + .05, h + .05, .03, TRIM, x, y, z, false), box(w, h, .05, rnd() < .22 ? WIN : M.slate, x, y, z, false));
  const windows = (g, w, d, xs, y, rnd) => {
    for (const x of xs) { pane(g, x, y, -d / 2, rnd); pane(g, x, y, d / 2, rnd); }
    for (const s of [-1, 1]) { const side = new THREE.Group(); side.position.set(s * w / 2, 0, 0); side.rotation.y = Math.PI / 2; pane(side, 0, y, 0, rnd); g.add(side); }
  };
  const fence = (g, w, z) => {
    for (let x = -w / 2; x <= w / 2 + .01; x += w / 8) if (Math.abs(x) > .22) g.add(box(.045, .2, .045, TRIM, x, .1, z, false));
    for (const s of [-1, 1]) g.add(box(w / 2 - .22, .035, .025, TRIM, s * (w / 4 + .11), .14, z, false));
  };
  const trees = (g, spots, rnd, size) => { for (const [x, z] of spots) GARDEN.plant(g, x + (rnd() - .5) * .25, 0, z + (rnd() - .5) * .25, rnd, { size: size * (.85 + rnd() * .3) }); };
  const tufts = (g, rnd, w, d, n) => {
    for (let i = 0; i < n; i++) {
      const x = (rnd() - .5) * w, z = (rnd() - .5) * d, roll = rnd();
      if (roll < .5) g.add(mesh(new THREE.ConeGeometry(.06 + rnd() * .05, .12 + rnd() * .12, 5), M.tuft, x, .07, z, false));
      else if (roll < .75) g.add(ball(.045, rnd() < .5 ? M.flower : M.blush, x, .04, z, false));
      else { const st = mesh(new THREE.DodecahedronGeometry(.07 + rnd() * .09, 0), M.stone, x, .04, z); st.rotation.set(rnd() * 3, rnd() * 3, 0); g.add(st); }
    }
  };

  function house(g, rnd, storeys = 1 + (rnd() < .35)) {
    const w = 1.5 + rnd() * .35, d = 1.15 + rnd() * .2, h = .72 * storeys, wall = pick(WALLS, rnd), roof = pick(ROOFS, rnd);
    g.add(box(w + .14, .06, d + .14, M.concrete, 0, .03, 0), box(w, h, d, wall, 0, .06 + h / 2, 0));
    g.add(mesh(gableGeo(w + .22, d + .28, .5 + rnd() * .15), roof, 0, .06 + h, 0));
    g.add(box(.15, .36, .15, M.brick, w * .28, h + .42, -d * .2));
    g.add(box(.3, .46, .04, M.crate, 0, .29, d / 2 + .01, false), box(.5, .05, .22, M.concrete, 0, .045, d / 2 + .14, false));
    for (let s = 0; s < storeys; s++) windows(g, w, d, s ? [-w * .3, 0, w * .3] : [-w * .3, w * .3], .42 + s * .72, rnd);
    g.add(box(.24, .012, .6, PAVE, 0, .006, d / 2 + .5, false));
    if (rnd() < .6) fence(g, 2.4, 1.3);
    for (const s of [-1, 1]) if (rnd() < .7) GARDEN.bush(g, s * (w / 2 + .22), .02, d / 2 - rnd() * .4, rnd, .9);
    if (rnd() < .45) trees(g, [[pick([-1.15, 1.15], rnd), -1]], rnd, .8);
  }
  function flats(g, rnd) {
    const w = 1.9, d = 1.4, storeys = 2 + (rnd() < .4), h = .6 * storeys, wall = pick(WALLS, rnd);
    g.add(box(w + .3, .06, d + .3, PAVE, 0, .03, 0), box(w, h, d, wall, 0, .06 + h / 2, 0), box(w + .12, .09, d + .12, M.concrete, 0, h + .1, 0));
    for (let s = 0; s < storeys; s++) {
      windows(g, w, d, s ? [-.58, 0, .58] : [-.58, .58], .38 + s * .6, rnd);
      if (s) g.add(box(w + .06, .045, .18, M.concrete, 0, .13 + s * .6, d / 2 + .08));
    }
    g.add(box(.34, .46, .04, M.slate, 0, .29, d / 2 + .01, false));
    g.add(mesh(new THREE.CylinderGeometry(.26, .26, .34, 12), M.steel, -.45, h + .4, -.2), box(.4, .26, .4, wall, .5, h + .27, .15));
    trees(g, [[1.3, .9]], rnd, .65);
  }
  function shop(g, rnd) {
    const w = 2, d = 1.1, wall = pick(WALLS, rnd), stripe = pick(AWNINGS, rnd);
    g.add(box(2.5, .03, 2.3, PAVE, 0, .015, .25, false), box(w, .86, d, wall, 0, .46, -.2), box(w + .12, .1, d + .12, pick(ROOFS, rnd), 0, .94, -.2));
    g.add(box(1.15, .4, .05, WIN, -.3, .36, .36, false), box(.34, .54, .05, M.crate, .65, .3, .36, false), box(1.5, .2, .08, M.dark, 0, 1.1, .25), box(1.2, .08, .1, TRIM, 0, 1.1, .26, false));
    for (let i = 0; i < 8; i++) { const s = box(w / 8, .035, .48, i % 2 ? TRIM : stripe, -w / 2 + (i + .5) * w / 8, .7, .55); s.rotation.x = .32; g.add(s); }
    for (const x of [-.7, -.35]) g.add(box(.26, .2, .22, M.wood, x, .13, .75), ball(.07, M.orange, x - .05, .26, .75, false), ball(.07, VEG, x + .07, .26, .77, false));
    trees(g, [[-1.15, -.9]], rnd, .75);
  }
  function grove(g, rnd) {
    trees(g, [[-.75, -.6], [.7, -.45], [-.2, .7], [.95, .85]].slice(0, 3 + (rnd() * 2 | 0)), rnd, 1.15);
    for (let i = 0; i < 4; i++) GARDEN.bush(g, (rnd() - .5) * 2.4, .02, (rnd() - .5) * 2.4, rnd, .8 + rnd() * .5);
    tufts(g, rnd, 2.6, 2.6, 8);
  }
  function farm(g, rnd) {
    for (let r = 0; r < 4; r++) {
      const z = -.8 + r * .48;
      g.add(box(1.7, .07, .3, SOIL, -.25, .035, z, false));
      for (let i = 0; i < 7; i++) g.add(ball(.065 + rnd() * .025, r % 3 === 2 ? M.orange : VEG, -.97 + i * .24, .09, z, false));
    }
    const bale = mesh(new THREE.CylinderGeometry(.27, .27, .42, 14).rotateZ(Math.PI / 2), HAY, .95, .27, .6);
    g.add(bale, mesh(new THREE.ConeGeometry(.32, .55, 12), HAY, 1, .27, -.35));
    g.add(rod([.9, 0, -1], [.9, .75, -1], .025, M.wood), rod([.65, .52, -1], [1.15, .52, -1], .02, M.wood), ball(.1, HAY, .9, .78, -1), mesh(new THREE.ConeGeometry(.17, .14, 10), M.crate, .9, .9, -1));
    fence(g, 2.5, 1.2);
  }
  function pond(g, rnd) {
    const water = mesh(new THREE.CylinderGeometry(.95, .95, .03, 22), WATER, 0, .02, 0, false); water.scale.z = .75; g.add(water);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, st = mesh(new THREE.DodecahedronGeometry(.09 + rnd() * .06, 0), M.stone, Math.cos(a) * 1, .05, Math.sin(a) * .76);
      st.rotation.set(rnd() * 3, rnd() * 3, 0); g.add(st);
    }
    for (let i = 0; i < 4; i++) { const pad = mesh(new THREE.CylinderGeometry(.1, .1, .012, 9), VEG, (rnd() - .5) * 1.2, .042, (rnd() - .5) * .8, false); g.add(pad); if (i < 2) g.add(ball(.04, M.blush, pad.position.x, .075, pad.position.z, false)); }
    for (let i = 0; i < 7; i++) g.add(rod([-.85 + i * .05, 0, -.55 - (i % 3) * .06], [-.87 + i * .06, .3 + rnd() * .2, -.56 - (i % 3) * .06], .012, M.tuft, false));
    GARDEN.bench(g, .3, 0, 1.15, Math.PI);
    trees(g, [[1.05, -.9]], rnd, .9);
  }
  function cafe(g, rnd) {
    g.add(box(2.4, .03, 2.1, PAVE, 0, .015, 0, false));
    for (const [x, z] of [[-.6, -.35], [.55, .4]]) {
      g.add(rod([x, 0, z], [x, .78, z], .022, M.steel), mesh(new THREE.ConeGeometry(.55, .24, 8), pick(AWNINGS, rnd), x, .84, z));
      g.add(mesh(new THREE.CylinderGeometry(.24, .24, .035, 14), TRIM, x, .3, z));
      for (const s of [-1, 1]) g.add(box(.17, .17, .17, M.wood, x + s * .4, .1, z));
    }
    trees(g, [[.95, -.85], [-1, .9]], rnd, .7);
  }
  function playground(g, rnd) {
    g.add(box(2.4, .025, 2.2, M.sand, 0, .012, 0, false));
    for (const x of [-1, -.15]) for (const s of [-1, 1]) g.add(rod([x, 0, -.4 + s * .3], [x, .82, -.4], .025, M.flask));
    g.add(rod([-1, .82, -.4], [-.15, .82, -.4], .028, M.flask));
    for (const x of [-.76, -.39]) { for (const k of [-.08, .08]) g.add(rod([x + k, .8, -.4], [x + k, .25, -.4], .006, M.dark, false)); g.add(box(.22, .03, .12, M.yellow, x, .25, -.4)); }
    const slide = box(.3, .04, 1.05, M.mug, .65, .33, .25); slide.rotation.x = .55; g.add(slide, box(.36, .05, .3, M.yellow, .65, .62, -.34));
    for (const x of [.5, .8]) g.add(rod([x, 0, -.47], [x, .78, -.47], .022, M.steel), rod([x, 0, -.2], [x, .62, -.22], .022, M.steel));
    g.add(ball(.11, M.orange, -.35, .13, .65));
    GARDEN.bench(g, -.65, 0, .95, Math.PI);
    if (rnd() < .6) trees(g, [[1.15, 1]], rnd, .7);
  }
  function tower(g, rnd) {
    for (const x of [-.4, .4]) for (const z of [-.4, .4]) g.add(rod([x * 1.25, 0, z * 1.25], [x, 1.5, z], .035, M.slate));
    for (const s of [-.45, .45]) g.add(rod([-.45, .75, s], [.45, .75, s], .018, M.slate), rod([s, .75, -.45], [s, .75, .45], .018, M.slate));
    g.add(mesh(new THREE.CylinderGeometry(.6, .6, .7, 16), M.mug, 0, 1.85, 0), mesh(new THREE.ConeGeometry(.68, .34, 16), M.slate, 0, 2.37, 0));
    trees(g, [[-1, .9], [1, .85]], rnd, .8);
    tufts(g, rnd, 2.5, 2.5, 6);
  }
  function flowers(g, rnd) {
    g.add(box(1.9, .06, .9, M.soil, 0, .03, 0, false));
    for (let i = 0; i < 22; i++) g.add(ball(.05 + rnd() * .025, pick([M.flower, M.blush, M.orange, M.white], rnd), (rnd() - .5) * 1.7, .1, (rnd() - .5) * .72, false));
    for (let i = 0; i < 5; i++) GARDEN.bush(g, (rnd() - .5) * 2.4, .02, pick([-.85, .85], rnd), rnd, .8);
    tufts(g, rnd, 2.6, 2.6, 7);
  }

  function meadow(g, rnd) {
    trees(g, [[(rnd() - .5) * 1.6, (rnd() - .5) * 1.6]], rnd, .9);
    for (let i = 0; i < 4; i++) GARDEN.bush(g, (rnd() - .5) * 2.4, .02, (rnd() - .5) * 2.4, rnd, .7 + rnd() * .5);
    tufts(g, rnd, 2.7, 2.7, 12);
  }

  const GREEN = [[grove, 34], [meadow, 28], [farm, 12], [pond, 8], [flowers, 8]];
  const MIX = [...GREEN, [house, 13], [shop, 3], [cafe, 3], [playground, 3], [tower, 2]];
  const NORTH = [...MIX, [flats, 3]];
  const LOW = [[flowers, 4], [farm, 2], [pond, 2], [cafe, 1], [playground, 1]];
  const draw = (list, rnd) => { let roll = rnd() * list.reduce((sum, [, w]) => sum + w, 0); return list.find(([, w]) => (roll -= w) < 0)[0]; };

  function strip(g, rnd, w, d) {
    const long = Math.max(w, d), short = Math.min(w, d);
    for (let at = -long / 2 + .45; at < long / 2 - .3; at += .75 + rnd() * .4) {
      const off = (rnd() - .5) * short * .3, x = w > d ? at : off, z = w > d ? off : at;
      if (rnd() < .45) GARDEN.plant(g, x, 0, z, rnd, { kind: rnd() < .5 ? 'pine' : 'round', size: Math.min(.75, short * .55) });
      else GARDEN.bush(g, x, .02, z, rnd, .85 + rnd() * .35);
    }
    tufts(g, rnd, w * .85, d * .85, Math.round(w * d * 1.2));
  }

  function pipes(g) {
    for (const [x, y] of [[-.26, .12], [0, .12], [.26, .12], [-.13, .34], [.13, .34], [0, .56]]) {
      g.add(mesh(new THREE.CylinderGeometry(.12, .12, 1.3, 12).rotateX(Math.PI / 2), M.concrete, x, y, 0));
      for (const z of [-.655, .655]) g.add(mesh(new THREE.CircleGeometry(.08, 12).rotateY(z > 0 ? 0 : Math.PI), M.dark, x, y, z, false));
    }
    for (const x of [-.42, .42]) g.add(box(.09, .09, 1, M.wood, x, .045, 0));
  }
  function heaps(g, rnd) {
    for (const [x, z, r, mat] of [[-.45, 0, .46, M.sand], [.4, .15, .36, M.stone], [.25, -.4, .27, M.soil]]) g.add(mesh(new THREE.ConeGeometry(r, r * (.8 + rnd() * .2), 11), mat, x, r * .4, z));
    g.add(rod([.75, 0, .45], [.62, .62, .3], .022, M.wood), box(.2, .22, .03, M.steel, .77, .08, .47));
  }
  function timber(g, rnd) {
    for (let i = 0; i < 3; i++) for (let k = 0; k < 4 - i; k++) g.add(box(1.4, .08, .14, k % 2 ? M.plank : M.wood, (rnd() - .5) * .1, .1 + i * .085, -.28 + k * .16 + i * .08));
    for (const x of [-.45, .45]) g.add(box(.1, .06, .7, M.crate, x, .03, -.04));
    for (let i = 0; i < 6; i++) g.add(rod([-.65, .03 + (i % 2) * .03, .46 + i * .035], [.65, .03 + (i % 2) * .03, .46 + i * .035], .013, M.rebar));
  }
  function blocks(g, rnd) {
    for (const [x, z] of [[-.38, -.1], [.38, .12]]) {
      g.add(box(.62, .07, .5, M.plank, x, .035, z));
      for (let r = 0, n = 2 + (rnd() * 3 | 0); r < n; r++) for (let i = 0; i < 3; i++) g.add(box(.18, .11, .44, M.brick, x - .2 + i * .2, .13 + r * .12, z));
    }
  }
  function barrels(g, rnd) {
    for (const [x, z] of [[-.45, -.15], [-.1, -.3], [-.25, .17]]) g.add(mesh(new THREE.CylinderGeometry(.16, .16, .42, 12), pick([M.mug, M.flask, M.rig], rnd), x, .21, z), mesh(new THREE.CylinderGeometry(.17, .17, .03, 12), M.slate, x, .31, z, false));
    for (const [x, y, z, s] of [[.42, .17, .1, .34], [.45, .46, .12, .24], [.2, .12, .45, .24]]) {
      g.add(box(s, s, s, M.crate, x, y, z), box(s + .02, .035, s + .02, M.wood, x, y, z, false));
    }
  }
  function cabin(g) {
    g.add(box(1.5, .06, .9, M.concrete, 0, .03, 0), box(1.4, .78, .8, M.mug, 0, .45, 0), box(1.52, .07, .92, M.white, 0, .875, 0));
    g.add(box(.3, .56, .03, M.white, -.38, .34, .41), box(.46, .28, .03, M.win, .27, .52, .41, false), box(.52, .035, .07, M.white, .27, .36, .42, false), box(.3, .18, .22, M.steel, .4, 1, -.1));
  }
  const SPARE = [pipes, heaps, timber, blocks, barrels, cabin];

  function yard(spots, key) {
    const g = new THREE.Group();
    for (const { x, y, z, cell } of spots) {
      const rnd = seeded(`kho${key}:${cell}`), pile = new THREE.Group(), side = new THREE.Group();
      pile.position.set(x + (rnd() - .5) * .5, y, z + (rnd() - .5) * .4); pile.rotation.y = (rnd() - .5) * .7;
      SPARE[(cell + (seeded('kho' + key)() * SPARE.length | 0)) % SPARE.length](pile, rnd);
      side.position.set(x + pick([-1.35, 1.35], rnd), y, z + (rnd() - .5) * 1.6);
      tufts(side, rnd, .6, .8, 4);
      g.add(pile, side);
    }
    bake(g);
    return g;
  }

  function bake(root) {
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert(), parts = new Map(), sources = new Set(), meshes = [];
    root.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const o of meshes) {
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(inverse.clone().multiply(o.matrixWorld));
      if (!parts.has(o.material)) parts.set(o.material, []);
      parts.get(o.material).push(geo); sources.add(o.geometry); o.removeFromParent();
    }
    for (const [material, list] of parts) {
      const merged = new THREE.BufferGeometry();
      for (const name of ['position', 'normal']) {
        const data = new Float32Array(list.reduce((sum, geo) => sum + geo.attributes[name].array.length, 0));
        list.reduce((at, geo) => (data.set(geo.attributes[name].array, at), at + geo.attributes[name].array.length), 0);
        merged.setAttribute(name, new THREE.BufferAttribute(data, 3));
      }
      root.add(mesh(merged, material));
      for (const geo of list) geo.dispose();
    }
    for (const geo of sources) geo.dispose();
  }

  function build(cells) {
    const g = new THREE.Group(), still = new THREE.Group();
    for (const c of cells) {
      const rnd = seeded(`xóm${c.x.toFixed(1)}:${c.z.toFixed(1)}`), plot = new THREE.Group();
      plot.position.set(c.x, GROUND, c.z); still.add(plot);
      if (Math.min(c.w, c.d) < TIGHT) strip(plot, rnd, c.w, c.d);
      else {
        const lot = new THREE.Group(), room = Math.min(c.w, c.d) / SPAN;
        lot.scale.setScalar(Math.min(1, room) * .9);
        lot.rotation.y = (c.dir > 0 ? Math.PI : 0) + (rnd() - .5) * .16;
        lot.position.set((rnd() - .5) * .2, 0, (rnd() - .5) * .2);
        draw(c.low ? LOW : c.beside ? GREEN : c.dir < 0 ? NORTH : MIX, rnd)(lot, rnd);
        plot.add(lot);
        tufts(plot, rnd, c.w * .95, c.d * .95, 4);
      }
    }
    still.updateWorldMatrix(true, true);
    for (const plot of [...still.children]) plot.traverse(o => {
      if (!o.userData.sway) return;
      for (const s of o.userData.sway) {
        const tree = s.crown.parent;
        g.attach(tree); bake(s.crown); (g.userData.sway ||= []).push(s);
      }
    });
    bake(still); g.add(still);
    return { g, dispose() { g.traverse(o => o.geometry?.dispose()); } };
  }

  return { build, yard, flowers, light: on => { WIN.emissiveIntensity = on ? .55 : 0; }, soaked: [PAVE, HAY, VEG, SOIL, TRIM, ...AWNINGS, ...ROOFS, ...WALLS] };
}
