const WALK = .55, RUN = 1.5, SHELTER_RAIN = .08, TURN = 10;
const BIRDS = 7, BIRD_SPEED = 2.3, FLOCKS = 2;

export default function createCritters({ THREE, M, std, mesh, box, ball, spawn }) {
  const coat = color => std(color, { roughness: .8 });
  const COATS = { dog: [coat(0xd99a5b), coat(0xf1e4cf), coat(0x6b4a35)], cat: [coat(0xf08a3c), coat(0x8b93a3), coat(0xf5f0e6)] };
  const NOSE = coat(0x1f2937), CREAM = coat(0xfff7e8), PINK = coat(0xf59ab0);
  const WINGS = [0xfb923c, 0xf472b6, 0x60a5fa, 0xfde047].map(color => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  const BIRD = coat(0x4b5a73), BEAK = coat(0xf59e0b);
  const memory = new Map();

  function pet(kind, tone) {
    const g = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), tail = new THREE.Group(), fur = COATS[kind][tone];
    const dog = kind === 'dog', len = dog ? .26 : .22;
    const torso = ball(.1, fur, 0, 0, 0); torso.scale.set(.92, .9, len / .15); body.add(torso, ball(.065, CREAM, 0, -.02, len * .42, false));
    head.position.set(0, .09, len * .72);
    head.add(ball(.09, fur, 0, 0, 0));
    for (const k of [-1, 1]) {
      head.add(ball(.014, NOSE, k * .036, .018, .08, false));
      if (dog) { const ear = ball(.038, COATS.dog[2], k * .085, .015, -.005); ear.scale.set(.55, 1.5, .9); ear.rotation.z = k * .35; head.add(ear); }
      else { const ear = mesh(new THREE.ConeGeometry(.034, .075, 4), fur, k * .05, .092, 0); ear.rotation.z = -k * .25; head.add(ear, ball(.012, PINK, k * .047, .082, .018, false)); }
    }
    const muzzle = ball(dog ? .046 : .032, CREAM, 0, -.025, .075, false); muzzle.scale.z = dog ? 1.25 : .8; head.add(muzzle, ball(.016, dog ? NOSE : PINK, 0, -.012, dog ? .132 : .104, false));
    tail.position.set(0, .04, -len * .72);
    const stick = mesh(new THREE.CylinderGeometry(.016, .025, dog ? .15 : .26, 8), fur, 0, dog ? .07 : .12, 0); tail.add(stick, ball(.022, dog ? fur : CREAM, 0, dog ? .15 : .255, 0, false));
    body.add(head, tail);
    const legs = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, z]) => {
      const leg = new THREE.Group(); leg.position.set(x * .055, -.03, z * len * .45);
      leg.add(mesh(new THREE.CylinderGeometry(.022, .02, .12, 8), fur, 0, -.06, 0), ball(.026, CREAM, 0, -.12, .008, false)); body.add(leg); return leg;
    });
    g.add(body); g.scale.setScalar(dog ? 1.35 : 1.15);
    return { g, body, head, tail, legs };
  }

  function kennel(g, [x, z], roof) {
    const k = new THREE.Group(); k.position.set(x, .11, z);
    for (const s of [-1, 1]) k.add(box(.04, .38, .56, M.wood, s * .27, .19, 0));
    k.add(box(.58, .38, .04, M.wood, 0, .19, -.28), box(.58, .025, .58, M.plank, 0, .012, 0, false));
    for (const s of [-1, 1]) { const slope = box(.42, .045, .68, roof, s * .165, .49, 0); slope.rotation.z = -s * .62; k.add(slope); }
    k.add(box(.06, .05, .7, M.dark, 0, .615, 0, false));
    g.add(k);
    return { path: [[x, z + .65], [x, z + .02]], y: .13 };
  }

  const pick = (list, last) => { let i = Math.random() * list.length | 0; if (list.length > 1 && i === last) i = (i + 1) % list.length; return i; };

  function addPet(g, { id, kind, tone, spots, shelter }) {
    const model = pet(kind, tone);
    let s = memory.get(id);
    if (!s) { const i = pick(spots); s = { x: spots[i][0], z: spots[i][1], yaw: Math.random() * 6.3, mode: 'sit', left: 1 + Math.random() * 4, spot: i, path: [], home: null, t: Math.random() * 9, zzz: 0 }; memory.set(id, s); }
    s.home = null; s.path = []; s.fresh = true; if (s.mode === 'walk') s.mode = 'sit';
    g.add(model.g);
    (g.userData.pets ||= []).push({ ...model, kind, s, spots, shelter });
  }

  function think(p, dt, rain) {
    const { s, spots, shelter, kind } = p, wet = rain > SHELTER_RAIN;
    if (s.fresh) { s.fresh = false; if (wet) { const [x, z] = shelter.path.at(-1); Object.assign(s, { x, z, mode: 'sit', home: shelter }); } }
    if (wet && !s.home) { s.home = shelter; s.path = [...shelter.path]; s.mode = 'walk'; }
    else if (!wet && s.home) { s.path = s.home.path.slice(0, -1).reverse(); s.home = null; s.mode = 'walk'; s.left = 0; if (!s.path.length) s.mode = 'sit'; }
    if (s.mode === 'walk') {
      const [tx, tz] = s.path[0], dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz), move = (s.home ? RUN : WALK) * dt;
      if (d > .001) { const yaw = Math.atan2(dx, dz); s.yaw += Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw)) * Math.min(1, dt * TURN); }
      if (d > move) { s.x += dx / d * move; s.z += dz / d * move; return; }
      s.x = tx; s.z = tz; s.path.shift();
      if (s.path.length) return;
      const doze = !s.home && Math.random() < (kind === 'cat' ? .45 : .18);
      s.mode = doze ? 'sleep' : 'sit'; s.left = doze ? 9 + Math.random() * 14 : 2 + Math.random() * 5;
      return;
    }
    if (s.home || (s.left -= dt) > 0) return;
    s.spot = pick(spots, s.spot); s.path = [spots[s.spot]]; s.mode = 'walk';
  }

  function pose(p, dt) {
    const { s, g, body, head, tail, legs, kind, shelter } = p, t = (s.t += dt), dog = kind === 'dog';
    const walking = s.mode === 'walk', asleep = s.mode === 'sleep', stride = t * (s.home ? 17 : 10);
    const inside = s.home && !walking;
    g.position.set(s.x, inside ? shelter.y : .108, s.z); g.rotation.y = s.yaw;
    body.position.y = walking ? .165 + Math.abs(Math.sin(stride)) * .02 : asleep ? .07 : .13;
    body.rotation.x = walking || asleep ? 0 : -.42;
    body.scale.y = asleep ? 1 + Math.sin(t * 2.2) * .045 : 1;
    legs.forEach((leg, i) => {
      leg.visible = !asleep;
      leg.rotation.x = walking ? Math.sin(stride + (i % 2) * Math.PI) * .65 : i < 2 ? .42 : -1.15;
    });
    head.rotation.set(asleep ? .35 : walking ? 0 : .42, walking || asleep ? 0 : Math.sin(t * .9) * .6, asleep ? .35 : 0);
    head.position.y = asleep ? .015 : .09;
    if (dog) tail.rotation.set(asleep ? -1.7 : -.55, 0, asleep ? 0 : Math.sin(t * (walking ? 14 : 8)) * .5);
    else tail.rotation.set(asleep ? -1.75 : walking ? -.35 : -1.25, 0, asleep ? .3 : Math.sin(t * 2.4) * .4);
  }

  function butterflies(g, anchors) {
    for (const [x, z] of anchors) {
      const fly = new THREE.Group(), mat = WINGS[Math.random() * WINGS.length | 0];
      const wings = [-1, 1].map(k => {
        const hinge = new THREE.Group(), wing = new THREE.Mesh(new THREE.CircleGeometry(.075, 8).rotateX(-Math.PI / 2), mat);
        wing.position.x = k * .068; wing.scale.z = .8; hinge.add(wing); fly.add(hinge); return hinge;
      });
      fly.add(box(.02, .02, .11, NOSE, 0, 0, 0, false));
      fly.scale.setScalar(1.35); g.add(fly);
      (g.userData.butterflies ||= []).push({ fly, wings, x, z, ph: Math.random() * 20 });
    }
  }

  function update(g, dt, t, { night, rain }) {
    for (const p of g.userData.pets || []) {
      think(p, dt, rain); pose(p, dt);
      if (p.s.mode === 'sleep' && (p.s.zzz += dt) > 1.6) { p.s.zzz = 0; spawn(g, p.g.position.clone().setY(.34), 'zzz'); }
    }
    for (const b of g.userData.butterflies || []) {
      b.fly.visible = !night && !rain;
      if (!b.fly.visible) continue;
      const a = t + b.ph, x = b.x + Math.sin(a * .53) * .8 + Math.sin(a * 1.7) * .18, z = b.z + Math.cos(a * .41) * .6 + Math.sin(a * 1.3) * .2;
      b.fly.rotation.y = Math.atan2(x - b.fly.position.x, z - b.fly.position.z);
      b.fly.position.set(x, .58 + Math.sin(a * 1.9) * .2 + Math.sin(a * 6) * .04, z);
      b.wings.forEach((w, i) => w.rotation.z = (i ? 1 : -1) * (.25 + Math.abs(Math.sin(a * 13)) * 1.05));
    }
  }

  function flocks() {
    const g = new THREE.Group(), wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .07, .3, 0, -.05, 0, 0, -.07], 3));
    wingGeo.computeVertexNormals();
    const wingMat = new THREE.MeshBasicMaterial({ color: BIRD.color, side: THREE.DoubleSide });
    const bird = () => {
      const b = new THREE.Group(), body = ball(.07, BIRD, 0, 0, 0, false); body.scale.set(.75, .7, 1.8);
      const wings = [1, -1].map(k => { const w = new THREE.Mesh(wingGeo, wingMat); w.scale.x = k; b.add(w); return w; });
      b.add(body, ball(.045, BIRD, 0, .03, .13, false), mesh(new THREE.ConeGeometry(.018, .06, 6).rotateX(Math.PI / 2), BEAK, 0, .025, .19, false));
      return { b, wings };
    };
    const list = Array.from({ length: FLOCKS }, (_, i) => {
      const group = new THREE.Group(), birds = Array.from({ length: BIRDS - i * 2 }, (_, n) => {
        const o = bird(), rank = Math.ceil(n / 2), side = n % 2 ? 1 : -1;
        o.b.position.set(side * rank * .48, (n % 3) * .08, -rank * .42); o.ph = n * 1.3; group.add(o.b); return o;
      });
      g.add(group);
      return { group, birds, dir: i ? -1 : 1, s: .25 + i * .3, z: 0, y: 4.4 };
    });
    let x0 = -20, x1 = 20, reach = 6;
    const route = f => { f.z = (Math.random() - .5) * 2 * reach; f.y = 3.8 + Math.random() * 1.6; };
    list.forEach(route);
    return {
      g,
      layout(next) { ({ x0, x1, reach } = next); },
      update(dt, t, { night, rain }) {
        g.visible = !night && !rain;
        if (!g.visible) return;
        for (const f of list) {
          if ((f.s += dt * BIRD_SPEED / (x1 - x0)) > 1) { f.s = -Math.random() * .5; f.dir = -f.dir; route(f); }
          f.group.visible = f.s >= 0;
          f.group.position.set(f.dir > 0 ? x0 + (x1 - x0) * f.s : x1 - (x1 - x0) * f.s, f.y + Math.sin(t * .7 + f.dir) * .2, f.z + Math.sin(f.s * 7) * 1.2);
          f.group.rotation.y = f.dir * Math.PI / 2;
          for (const { b, wings, ph } of f.birds) {
            const glide = Math.sin(t * .8 + ph) > .65, flap = glide ? .18 : Math.sin(t * 9 + ph) * .75;
            b.scale.setScalar(1.25); wings[0].rotation.z = flap; wings[1].rotation.z = -flap;
          }
        }
      },
    };
  }

  return { addPet, kennel, butterflies, update, flocks };
}
