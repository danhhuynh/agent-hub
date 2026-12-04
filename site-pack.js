export const HEAVY = .8, WARM = .5;
export const loadOf = s => s.ctx ? Math.min(1, s.ctx.used / s.ctx.full) : 0;
export const loadColor = load => load >= HEAVY ? '#ef4444' : load >= WARM ? '#f59e0b' : '#22c55e';

const HIP = .25, STOOP = .42, SMALL = .65, BIG = 2.15, BACK = -.19, COATED_BACK = -.27;

export default function createPack({ THREE, M, std, mesh, box }) {
  const mats = new Map(), matOf = color => mats.get(color) || mats.set(color, std(color, { roughness: .6 })).get(color);
  const sack = new THREE.SphereGeometry(.16, 18, 14).translate(0, 0, -.12), pocket = new THREE.SphereGeometry(.085, 12, 10).translate(0, -.06, -.25),
    roll = new THREE.CylinderGeometry(.065, .065, .34, 12).rotateZ(Math.PI / 2).translate(0, .18, -.13);

  function attach(c) {
    c.torso = new THREE.Group(); c.root.add(c.torso); c.torso.add(c.body);
    const g = new THREE.Group(); g.position.set(0, .15, BACK); c.body.add(g);
    const bag = mesh(sack, matOf(loadColor(0))); bag.scale.set(1.1, 1, .9);
    const front = mesh(pocket, matOf(loadColor(0)));
    const extra = new THREE.Group(); extra.add(mesh(roll, M.straw), box(.03, .15, .03, M.dark, -.09, .18, -.13, false), box(.03, .15, .03, M.dark, .09, .18, -.13, false));
    g.add(bag, front, extra, box(.2, .025, .03, M.dark, 0, .05, -.255, false));
    c.pack = { g, bag, front, extra };
  }

  function haul(st, load, t, dt, seated) {
    const u = st.userData, c = u.c, { g, bag, front, extra } = c.pack, heavy = load >= HEAVY;
    g.visible = load > 0;
    g.position.z = c.rainwear[0].visible ? COATED_BACK : BACK;
    const size = SMALL + (BIG - SMALL) * load;
    g.scale.set(size, size, size * (1 + (heavy ? Math.sin(t * 5) * .03 : 0)));
    bag.material = front.material = matOf(loadColor(load));
    extra.visible = heavy;
    u.stoop = (u.stoop || 0) + ((heavy && !seated ? STOOP : 0) - (u.stoop || 0)) * Math.min(1, dt * 6);
    c.torso.rotation.x = u.stoop;
    c.torso.position.set(0, HIP * (1 - Math.cos(u.stoop)), -HIP * Math.sin(u.stoop));
    if (heavy && !seated) { c.sweat.visible = true; c.sweat.position.y = .36 - ((t * .25) % .08); }
  }

  return { attach, haul };
}
