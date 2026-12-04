const SWAY = .018, GUST = .13;

export default function createGarden({ THREE, M, std, mesh, box, rod }) {
  const flat = color => std(color, { roughness: .9, flatShading: true });
  const G = {
    leaf: flat(0x3f9b52), lime: flat(0x6fbf4a), pine: flat(0x2f7d5b), frond: flat(0x4caf50),
    blaze: flat(0xef5a3c), pink: flat(0xf48fb1), trunk: std(0x8b5a3c, { roughness: .95 }), palm: std(0xa89274, { roughness: .95 }),
  };
  const foliage = [G.leaf, G.lime, G.pine, G.frond, G.blaze, G.pink];
  const clump = (r, mat, x, y, z, squash = 1) => {
    const m = mesh(new THREE.IcosahedronGeometry(r, 1), mat, x, y, z); m.scale.y = squash; m.rotation.y = x * 7 + z * 11; return m;
  };

  const SPECIES = {
    round(crown, rnd) {
      const mat = rnd() < .5 ? G.leaf : G.lime;
      crown.add(rod([0, 0, 0], [0, .62, 0], .06, G.trunk, true),
        clump(.36, mat, 0, .86, 0), clump(.25, mat, .25, .72, .08), clump(.24, mat, -.23, .76, -.07), clump(.22, mat, .02, 1.12, .03));
    },
    pine(crown) {
      crown.add(rod([0, 0, 0], [0, .35, 0], .055, G.trunk, true));
      for (const [r, h, y] of [[.4, .52, .5], [.31, .46, .8], [.21, .42, 1.1]]) crown.add(mesh(new THREE.ConeGeometry(r, h, 8), G.pine, 0, y, 0));
    },
    flame(crown, rnd) {
      crown.add(rod([0, 0, 0], [0, .6, 0], .07, G.trunk, true), rod([0, .48, 0], [.32, .9, .06], .035, G.trunk, true), rod([0, .52, 0], [-.3, .92, -.05], .035, G.trunk, true));
      for (const [r, x, y, z] of [[.34, 0, 1.08, 0], [.28, .38, .96, .08], [.28, -.37, .98, -.06], [.24, .08, .98, .3], [.23, -.06, 1, -.3]]) crown.add(clump(r, G.leaf, x, y, z, .62));
      const bloom = rnd() < .75 ? G.blaze : G.pink;
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4, k = .12 + (i % 4) * .13;
        crown.add(clump(.085 + (i % 3) * .018, bloom, Math.cos(a) * k, 1.27 - k * .42, Math.sin(a) * k * .8, .7));
      }
    },
    coconut(crown, rnd) {
      const lean = .1 + rnd() * .14, at = k => [lean * k * k, k * 1.4, 0];
      for (let i = 0; i < 6; i++) crown.add(rod(at(i / 6), at((i + 1) / 6), .062 - i * .005, i % 2 ? G.palm : G.trunk, true));
      const head = new THREE.Group(); head.position.set(...at(1)); crown.add(head);
      for (let i = 0; i < 7; i++) {
        const frond = new THREE.Group(); frond.rotation.y = i / 7 * Math.PI * 2 + rnd() * .3; head.add(frond);
        const inner = mesh(new THREE.ConeGeometry(.1, .4, 4).rotateZ(-Math.PI / 2), G.frond, .18, .04, 0), outer = mesh(new THREE.ConeGeometry(.085, .42, 4).rotateZ(-Math.PI / 2), G.frond, .5, -.07, 0);
        inner.scale.y = outer.scale.y = .22; inner.rotation.z = .24; outer.rotation.z = -.52; frond.add(inner, outer);
      }
      for (let i = 0; i < 3; i++) head.add(clump(.066, i ? G.lime : G.palm, Math.cos(i * 2.1) * .07, -.07, Math.sin(i * 2.1) * .07));
    },
  };
  const KINDS = Object.keys(SPECIES);

  function plant(g, x, y, z, rnd, { kind = KINDS[rnd() * KINDS.length | 0], size = 1 } = {}) {
    const tree = new THREE.Group(), crown = new THREE.Group();
    tree.position.set(x, y, z); tree.rotation.y = rnd() * Math.PI * 2; tree.scale.setScalar(size * (.9 + rnd() * .2));
    SPECIES[kind](crown, rnd); tree.add(crown); g.add(tree);
    (g.userData.sway ||= []).push({ crown, ph: rnd() * 6.3 });
    return tree;
  }

  function bush(g, x, y, z, rnd, size = 1) {
    const b = new THREE.Group(), mat = rnd() < .5 ? G.leaf : G.lime;
    b.position.set(x, y, z); b.rotation.y = rnd() * Math.PI * 2; b.scale.setScalar(size);
    b.add(clump(.14, mat, 0, .06, 0, .85), clump(.1, mat, .13, .035, .02, .85), clump(.095, mat, -.12, .035, -.03, .85));
    if (rnd() < .55) {
      const bloom = [G.blaze, G.pink, M.flower][rnd() * 3 | 0];
      for (const [px, py, pz] of [[0, .19, .02], [.15, .12, .05], [-.12, .12, -.04], [.03, .13, .11]]) b.add(clump(.034, bloom, px, py, pz));
    }
    g.add(b);
  }

  function bench(g, x, y, z, ry = 0) {
    const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = ry;
    for (const k of [-.3, .3]) b.add(box(.05, .17, .24, M.slate, k, .085, 0), box(.04, .26, .035, M.slate, k, .28, -.115));
    for (const k of [-.075, 0, .075]) b.add(box(.78, .025, .062, M.wood, 0, .18, k));
    for (const k of [.3, .39]) b.add(box(.78, .062, .022, M.wood, 0, k, -.12));
    g.add(b);
  }

  function sway(g, t, wind) {
    for (const { crown, ph } of g.userData.sway || []) {
      const amp = SWAY + wind * wind * GUST;
      crown.rotation.z = -wind * wind * .17 + Math.sin(t * (1.3 + wind * 2.4) + ph) * amp;
      crown.rotation.x = Math.sin(t * (1.1 + wind * 3.1) + ph * 1.7) * amp * .6;
    }
  }

  return { plant, bush, bench, sway, foliage };
}
