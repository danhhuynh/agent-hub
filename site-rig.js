export default function createRig({ THREE, M, std, mesh, box, ball, bricks }) {
  const mat = {
    galv: std(0xb9c6d6, { metalness: .45, roughness: .38 }), deck: std(0x6f7f93, { metalness: .4, roughness: .55 }),
    crane: std(0xf5b301, { roughness: .45, metalness: .15 }), weight: std(0x9aa3ad, { roughness: .95 }),
  };
  const UP = new THREE.Vector3(0, 1, 0);

  function tubes(list, material, shadow = true) {
    const m = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), material, list.length), o = new THREE.Object3D(), d = new THREE.Vector3();
    list.forEach(([a, b, r], i) => {
      o.position.set(...a); d.set(...b).sub(o.position); o.position.addScaledVector(d, .5);
      o.scale.set(r, d.length(), r); o.quaternion.setFromUnitVectors(UP, d.normalize()); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
    });
    m.castShadow = m.receiveShadow = shadow; return m;
  }
  function slabs(list, material, shadow = true) {
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, list.length), o = new THREE.Object3D();
    list.forEach(([w, h, d, x, y, z], i) => { o.position.set(x, y, z); o.scale.set(w, h, d); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.castShadow = m.receiveShadow = shadow; return m;
  }

  let netMat = null;
  function netting() {
    if (netMat) return netMat;
    const cv = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), x = cv.getContext('2d');
    x.fillStyle = 'rgba(34,197,94,.28)'; x.fillRect(0, 0, 64, 64);
    x.strokeStyle = 'rgba(21,128,61,.95)'; x.lineWidth = 2;
    for (let i = 4; i < 64; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 64); x.moveTo(0, i); x.lineTo(64, i); x.stroke(); }
    const map = new THREE.CanvasTexture(cv); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(5, 4); map.anisotropy = 4;
    return netMat = new THREE.MeshStandardMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: .9 });
  }

  const LIFT = .7, LIFTS = 3, RAIL = .44, DEPTH = .23, BAY = .85, FOOT = .13;
  function scaffold() {
    const g = new THREE.Group(), zs = [-BAY, 0, BAY], xs = [-DEPTH, DEPTH], top = FOOT + LIFT * LIFTS;
    const frame = [], brace = [], jack = [], joint = [], deck = [], rib = [], toe = [], sole = [], plate = [];
    for (const x of xs) {
      sole.push([.13, .025, BAY * 2 + .22, x, .013, 0]);
      for (const z of zs) {
        plate.push([.1, .016, .1, x, .033, z]);
        jack.push([[x, .03, z], [x, FOOT, z], .013], [[x, .075, z], [x, .095, z], .032]);
        frame.push([[x, FOOT, z], [x, top + RAIL, z], .022]);
        for (let k = 1; k <= LIFTS; k++) joint.push([[x, FOOT + k * LIFT - .035, z], [x, FOOT + k * LIFT + .035, z], .031]);
      }
    }
    for (let k = 0; k < LIFTS; k++) {
      const y0 = FOOT + k * LIFT, y1 = y0 + LIFT;
      for (const z of zs) {
        frame.push([[-DEPTH, y1, z], [DEPTH, y1, z], .019], [[-DEPTH, y1 - .17, z], [DEPTH, y1 - .17, z], .013]);
        for (const x of [-.08, .08]) frame.push([[x, y1 - .17, z], [x, y1, z], .011]);
        for (const x of xs) frame.push([[x, y1 - .31, z], [x * .35, y1 - .17, z], .01]);
      }
      for (const z of [-BAY / 2, BAY / 2]) {
        for (const x of xs) brace.push([[x * 1.1, y0 + .09, z - BAY / 2], [x * 1.1, y1 - .09, z + BAY / 2], .009], [[x * 1.1, y1 - .09, z - BAY / 2], [x * 1.1, y0 + .09, z + BAY / 2], .009]);
        for (const x of [-.105, .105]) {
          deck.push([.195, .022, BAY - .045, x, y1 + .03, z]);
          for (const e of [-.09, .09]) rib.push([.012, .016, BAY - .045, x + e, y1 + .047, z]);
        }
      }
      toe.push([.018, .08, BAY * 2, DEPTH - .012, y1 + .082, 0]);
    }
    for (const y of [top + .23, top + RAIL]) {
      for (const x of xs) frame.push([[x, y, -BAY], [x, y, BAY], .014]);
      for (const z of [-BAY, BAY]) frame.push([[-DEPTH, y, z], [DEPTH, y, z], .014]);
    }
    const ladder = [];
    for (let k = 0; k < LIFTS; k++) {
      const y0 = k ? FOOT + k * LIFT + .04 : .02, y1 = FOOT + (k + 1) * LIFT + .2, z = BAY + .07, lean = k % 2 ? -1 : 1;
      const at = (t, side) => [lean * (t - .5) * .24 + side * .075, y0 + (y1 - y0) * t, z + k * .012];
      for (const side of [-1, 1]) ladder.push([at(0, side), at(1, side), .012]);
      for (let t = .1; t < .98; t += .13) ladder.push([at(t, -1), at(t, 1), .008]);
    }
    g.add(tubes(frame, mat.galv), tubes(brace, mat.galv, false), tubes(jack, M.yellow, false), tubes(joint, M.slate, false), tubes(ladder, M.orange),
      slabs(deck, mat.deck), slabs(rib, mat.galv, false), slabs(toe, M.plank, false), slabs(sole, M.plank), slabs(plate, M.slate, false));

    const net = new THREE.Mesh(new THREE.PlaneGeometry(BAY * 2 + .04, top + RAIL - FOOT - LIFT), netting());
    net.rotation.y = Math.PI / 2; net.position.set(DEPTH + .045, (top + RAIL + FOOT + LIFT) / 2, 0); g.add(net);

    g.add(mesh(new THREE.CylinderGeometry(.065, .052, .1, 12), M.mug, -.08, top + .095, .5), box(.2, .07, .26, M.sand, .02, top + .08, -.46),
      bricks([[-.06, FOOT + LIFT * 2 + .09, -.5, Math.PI / 2], [.07, FOOT + LIFT * 2 + .09, -.5, Math.PI / 2], [0, FOOT + LIFT * 2 + .185, -.5, Math.PI / 2]]));
    return g;
  }

  const MAST = 4.2, HALF = .17, STEP = .35, FIRST = .18, CHORD = .14, RIDGE = .5, JIB = 3.7, PANEL = .33, TAIL = 1.55, APEX = 1.12;
  function mastParts() {
    const chord = [], brace = [], ladder = [];
    const corners = [[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]];
    for (const [x, z] of corners) chord.push([[x, FIRST, z], [x, MAST, z], .027]);
    const n = Math.round((MAST - FIRST) / STEP), h = (MAST - FIRST) / n;
    for (let i = 0; i <= n; i++) corners.forEach(([x, z], f) => {
      const [nx, nz] = corners[(f + 1) % 4], y = FIRST + i * h;
      brace.push([[x, y, z], [nx, y, nz], .012]);
      if (i < n) brace.push(i % 2 ? [[x, y, z], [nx, y + h, nz], .012] : [[nx, y, nz], [x, y + h, z], .012]);
    });
    for (const x of [-.06, .06]) ladder.push([[x, FIRST, HALF - .06], [x, MAST, HALF - .06], .008]);
    for (let y = FIRST + .08; y < MAST; y += .13) ladder.push([[-.06, y, HALF - .06], [.06, y, HALF - .06], .006]);
    return [tubes(chord, mat.crane), tubes(brace, mat.crane), tubes(ladder, M.slate, false)];
  }
  function jibParts() {
    const chord = [], brace = [], rail = [], tie = [];
    const w = .14, end = JIB - .22;
    for (const z of [-w, w]) chord.push([[.14, CHORD, z], [JIB, CHORD, z], .024]);
    chord.push([[.3, RIDGE, 0], [end, RIDGE, 0], .024], [[.14, CHORD, 0], [.3, RIDGE, 0], .018]);
    for (const z of [-w, w]) chord.push([[end, RIDGE, 0], [JIB, CHORD, z], .018]);
    const n = Math.round((end - .3) / PANEL), p = (end - .3) / n;
    for (let i = 0; i <= n; i++) {
      const x = .3 + i * p, mid = x + p / 2;
      brace.push([[x, CHORD, -w], [x, CHORD, w], .01]);
      for (const z of [-w, w]) {
        brace.push([[x, CHORD, z], [x, RIDGE, 0], .008]);
        if (i < n) brace.push([[x, RIDGE, 0], [mid, CHORD, z], .01], [[mid, CHORD, z], [x + p, RIDGE, 0], .01]);
      }
      if (i < n) brace.push([[x, CHORD, -w], [x + p, CHORD, w], .008]);
    }
    const tw = .19;
    for (const z of [-tw, tw]) {
      chord.push([[0, CHORD, z], [-TAIL, CHORD, z], .028]);
      for (let x = -.3; x >= -TAIL; x -= .31) rail.push([[x, CHORD, z], [x, CHORD + .22, z], .008]);
      rail.push([[-.3, CHORD + .22, z], [-TAIL, CHORD + .22, z], .009]);
      tie.push([[0, APEX, 0], [-TAIL + .18, CHORD + .03, z * .8], .009]);
    }
    for (let x = 0; x >= -TAIL; x -= .31) brace.push([[x, CHORD, -tw], [x, CHORD, tw], .012]);
    rail.push([[-TAIL, CHORD + .22, -tw], [-TAIL, CHORD + .22, tw], .009]);
    for (const x of [-.14, .14]) for (const z of [-.14, .14]) chord.push([[x, .08, z], [x * .22, APEX, z * .22], .022]);
    for (const [y, k] of [[.4, .76], [.74, .48]]) {
      const a = .14 * k;
      brace.push([[-a, y, -a], [a, y, -a], .01], [[a, y, -a], [a, y, a], .01], [[a, y, a], [-a, y, a], .01], [[-a, y, a], [-a, y, -a], .01]);
    }
    tie.push([[0, APEX, 0], [JIB * .4, RIDGE, 0], .009], [[0, APEX, 0], [JIB * .76, RIDGE, 0], .009]);
    return [tubes(chord, mat.crane), tubes(brace, mat.crane), tubes(rail, mat.galv, false), tubes(tie, M.dark, false)];
  }
  function cabin() {
    const c = new THREE.Group(); c.position.set(.13, -.07, .36);
    c.add(box(.36, .07, .31, mat.crane, 0, 0, 0), box(.34, .26, .29, M.white, 0, .165, 0), box(.38, .045, .33, mat.crane, 0, .318, 0),
      box(.012, .19, .25, M.win, .172, .19, 0, false), box(.25, .15, .012, M.win, .035, .21, .146, false), box(.016, .2, .014, M.slate, .18, .19, 0, false));
    return c;
  }
  function hookLoad() {
    const g = new THREE.Group(), sling = [];
    g.add(box(.13, .15, .09, mat.crane, 0, 0, 0), box(.134, .03, .094, M.dark, 0, .025, 0, false), box(.134, .03, .094, M.dark, 0, -.035, 0, false));
    const hook = mesh(new THREE.TorusGeometry(.048, .015, 8, 14, Math.PI * 1.5), M.slate, 0, -.13, 0, false); hook.rotation.z = Math.PI * .75; g.add(hook);
    const floor = -.62;
    for (const x of [-.27, .27]) for (const z of [-.17, .17]) sling.push([[0, -.15, 0], [x, floor + .02, z], .006]);
    const stack = [];
    for (let r = 0; r < 2; r++) for (let i = 0; i < 2; i++) for (let k = 0; k < 2; k++) stack.push([-.105 + i * .21, floor + .075 + r * .1, -.056 + k * .112]);
    g.add(tubes(sling, M.dark, false), box(.58, .04, .38, M.plank, 0, floor, 0), bricks(stack));
    for (const x of [-.22, 0, .22]) g.add(box(.07, .045, .38, M.crate, x, floor - .042, 0));
    return g;
  }
  function crane() {
    const g = new THREE.Group();
    g.add(box(.78, .12, .78, M.concrete, 0, .06, 0));
    for (const z of [-.27, .27]) g.add(box(.68, .12, .17, mat.weight, 0, .185, z), box(.56, .11, .16, mat.weight, 0, .3, z));
    for (const x of [-HALF, HALF]) for (const z of [-HALF, HALF]) g.add(box(.1, .09, .1, M.slate, x, .16, z));
    g.add(...mastParts(), box(.44, .05, .44, mat.crane, 0, MAST, 0), mesh(new THREE.CylinderGeometry(.22, .22, .1, 20), M.slate, 0, MAST + .07, 0));

    const jib = new THREE.Group(); jib.position.y = MAST + .12; g.add(jib);
    jib.add(box(.42, .09, .42, mat.crane, 0, .045, 0), ...jibParts(), cabin(),
      box(TAIL - .5, .016, .3, mat.deck, -(TAIL - .5) / 2 - .22, CHORD + .025, 0, false),
      box(.3, .17, .24, M.slate, -.62, CHORD + .12, 0), mesh(new THREE.CylinderGeometry(.085, .085, .26, 14).rotateX(Math.PI / 2), M.dark, -.34, CHORD + .12, 0));
    for (let i = 0; i < 3; i++) jib.add(box(.13, .42, .46, mat.weight, -TAIL + .06 + i * .145, CHORD - .08, 0));
    jib.add(ball(.05, M.beacon, 0, APEX + .04, 0, false), ball(.038, M.beacon, JIB, CHORD + .055, 0, false));

    const trolley = new THREE.Group(); trolley.position.y = CHORD; jib.add(trolley);
    trolley.add(box(.24, .05, .34, M.slate, 0, -.065, 0));
    for (const x of [-.08, .08]) for (const z of [-.14, .14]) trolley.add(mesh(new THREE.CylinderGeometry(.036, .036, .03, 12).rotateX(Math.PI / 2), M.dark, x, -.035, z * 1.2, false));
    const rope = new THREE.CylinderGeometry(.007, .007, 1, 6).translate(0, -.5, 0);
    const cables = [-.045, .045].map(x => mesh(rope, M.dark, x, -.08, 0, false)), load = hookLoad();
    trolley.add(...cables, load);
    const set = (swing, reach, drop) => {
      jib.rotation.y = swing; trolley.position.x = reach; load.position.y = -drop;
      for (const c of cables) c.scale.y = drop - .15;
    };
    g.userData = { set };
    return g;
  }
  return { scaffold, crane };
}
