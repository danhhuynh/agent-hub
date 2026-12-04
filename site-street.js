export const MAIN_W = 2.6, SIDE_W = 2, WALK = .45, SIDE_WALK = .35;
export const LANE = .62, SIDE_LANE = .48;
export const LOT_W = 12, LOT_GAP = SIDE_W + SIDE_WALK * 2, PITCH = LOT_W + LOT_GAP;
export const LOT_FRONT = MAIN_W / 2 + WALK;
export const GATE_IN = .8, DRIVE_W = 1.5;
export const CORE_COLS = 3;
export const ARM_SOLID = 16, FADE = 6.5, END_PAD = 9;
export const BOARD_GAP = 3.4;
const BACKLAND = 7.5;
export const reachFor = depth => Math.max(ARM_SOLID, LOT_FRONT + depth + BACKLAND);

export const slotCol = slot => slot >> 1;
export const slotDir = slot => slot % 2 ? 1 : -1;
export const colX = col => (col - 1) * PITCH;
export const gateX = slot => colX(slotCol(slot)) + slotDir(slot) * (LOT_W / 2 - GATE_IN);
const CORE_ORDER = [2, 0, 4, 3, 1, 5];
export const slotAt = i => i < CORE_ORDER.length ? CORE_ORDER[i] : i;

export function assignSlots(keys, memory, here = new Set()) {
  const out = new Map(), taken = new Set();
  const limit = Math.max(CORE_COLS * 2, keys.length + keys.length % 2);
  for (const k of [...keys].sort((a, b) => here.has(b) - here.has(a))) {
    const s = memory[k];
    if (Number.isInteger(s) && s >= 0 && s < limit && !taken.has(s)) { out.set(k, s); taken.add(s); }
  }
  for (const k of keys) {
    if (out.has(k)) continue;
    let i = 0; while (taken.has(slotAt(i))) i++;
    out.set(k, slotAt(i)); taken.add(slotAt(i)); memory[k] = slotAt(i);
  }
  return out;
}
export const columnsFor = slots => Math.max(CORE_COLS, ...[...slots].map(s => slotCol(s) + 1));

export function assignCells(ids, prev = {}) {
  const out = {}, used = new Set();
  for (const id of ids) if (Number.isInteger(prev[id]) && !used.has(prev[id])) { out[id] = prev[id]; used.add(prev[id]); }
  for (const id of ids) {
    if (id in out) continue;
    let c = 0; while (used.has(c)) c++;
    out[id] = c; used.add(c);
  }
  return out;
}

export function assignSeats(ids, prev, n) {
  const kept = Object.fromEntries(ids.filter(id => prev[id] < n).map(id => [id, prev[id]]));
  return Object.fromEntries(Object.entries(assignCells(ids, kept)).filter(([, seat]) => seat < n));
}

export const ARMS = [-1, 1];
export const junctionsFor = cols => Array.from({ length: cols - 1 }, (_, i) => ({ i, x: colX(i) + PITCH / 2 }));
export const roadSpan = cols => ({ x0: colX(0) - LOT_W / 2 - END_PAD, x1: colX(cols - 1) + LOT_W / 2 + END_PAD });

const GREEN = { main: 9, side: 6.5 }, YELLOW = 2, ALL_RED = 1.2;
const MAIN_PHASE = GREEN.main + YELLOW + ALL_RED, CYCLE = MAIN_PHASE + GREEN.side + YELLOW + ALL_RED;
export function lightAt(j, axis, t) {
  let p = (t + j * 7.3) % CYCLE;
  if (axis === 'side') p = (p - MAIN_PHASE + CYCLE) % CYCLE;
  return p < GREEN[axis] ? 'g' : p < GREEN[axis] + YELLOW ? 'y' : 'r';
}

export function makeRoute(a, b, corner, r = .7) {
  let pts = [a, b];
  if (corner) {
    const unit = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
    const i = unit(a, corner), o = unit(corner, b), from = [corner[0] - i[0] * r, corner[1] - i[1] * r], to = [corner[0] + o[0] * r, corner[1] + o[1] * r];
    pts = [a];
    for (let k = 0; k <= 10; k++) { const u = k / 10, v = 1 - u; pts.push([0, 1].map(n => v * v * from[n] + 2 * v * u * corner[n] + u * u * to[n])); }
    pts.push(b);
  }
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] };
}
export function pointAt(route, s) {
  const { pts, cum } = route, d = Math.min(Math.max(s, 0), route.len);
  let k = 1; while (k < pts.length - 1 && (cum[k] < d || cum[k] === cum[k - 1])) k++;
  const l = cum[k] - cum[k - 1] || 1, u = (d - cum[k - 1]) / l, [ax, az] = pts[k - 1], [bx, bz] = pts[k];
  return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, hx: (bx - ax) / l, hz: (bz - az) / l };
}

const BOX_X = SIDE_W / 2 + .1, BOX_Z = MAIN_W / 2 + .1;
export const STOP_BACK = .62;
const heading = p => Math.abs(p.hx) > Math.abs(p.hz) ? (p.hx > 0 ? 'E' : 'W') : (p.hz > 0 ? 'S' : 'N');
export function crossingsOf(route, junctions) {
  const out = [];
  for (const j of junctions) {
    let a = null, b = null;
    for (let s = 0; s <= route.len; s += .04) {
      const p = pointAt(route, s);
      if (Math.abs(p.x - j.x) < BOX_X && Math.abs(p.z) < BOX_Z) { a ??= s; b = s; }
    }
    if (a === null) continue;
    const i = pointAt(route, a), o = pointAt(route, b), side = o.hx * -i.hz + o.hz * i.hx, approach = heading(i);
    out.push({ j: j.i, sIn: a, sOut: b, approach, axis: approach === 'E' || approach === 'W' ? 'main' : 'side', turn: side > .5 ? 'right' : side < -.5 ? 'left' : 'straight' });
  }
  return out.sort((p, q) => p.sIn - q.sIn);
}
const compatible = (a, b) => a.approach === b.approach || (a.axis === b.axis && a.turn !== 'left' && b.turn !== 'left');

export function throughRoutes(cols, reach = ARM_SOLID) {
  const J = junctionsFor(cols), { x0, x1 } = roadSpan(cols), W = x0 - FADE + .5, E = x1 + FADE - .5, END = reach + FADE - .5;
  const out = [{ a: [W, LANE], b: [E, LANE], weight: 2 }, { a: [E, -LANE], b: [W, -LANE], weight: 2 }];
  for (const j of J) for (const arm of ARMS) {
    const inX = j.x + arm * SIDE_LANE, outX = j.x - arm * SIDE_LANE, far = arm * END;
    out.push({ a: [W, LANE], b: [outX, far], corner: [outX, LANE], r: arm > 0 ? .55 : .95 });
    out.push({ a: [E, -LANE], b: [outX, far], corner: [outX, -LANE], r: arm < 0 ? .55 : .95 });
    out.push({ a: [inX, far], b: [E, LANE], corner: [inX, LANE], r: arm < 0 ? .95 : .55 });
    out.push({ a: [inX, far], b: [W, -LANE], corner: [inX, -LANE], r: arm > 0 ? .95 : .55 });
    out.push({ a: [inX, far], b: [inX, -far] });
  }
  return out.map(o => { const route = makeRoute(o.a, o.b, o.corner, o.r); return { ...route, crossings: crossingsOf(route, J), fadeIn: true, fadeOut: true, weight: o.weight || 1.5 }; });
}

const GATE_R = .9, PARK_DEPTH = 1.9, BACK_OFF = .7;
export const HALF = { car: .4, truck: .62 };
export function visitPlan(slot, cols) {
  const J = junctionsFor(cols), { x0, x1 } = roadSpan(cols), dir = slotDir(slot), gx = gateX(slot);
  const go = dir, from = go > 0 ? x0 - FADE + .5 : x1 + FADE - .5, to = go > 0 ? x1 + FADE - .5 : x0 - FADE + .5, z = dir * LANE;
  const into = makeRoute([from, z], [gx, dir * (LOT_FRONT + PARK_DEPTH)], [gx, z], GATE_R);
  const back = Math.abs(gx - from) - GATE_R - BACK_OFF, backX = from + go * back;
  const exit = makeRoute([backX, z], [to, z]);
  const ends = [gx + go * (HALF.truck + .3), backX - go * (HALF.truck + .5)];
  return { into: { ...into, crossings: crossingsOf(into, J), fadeIn: true }, exit: { ...exit, crossings: crossingsOf(exit, J), fadeOut: true },
    sBack: back, zone: { z, go, lo: Math.min(...ends), hi: Math.max(...ends) } };
}

const SPEED = { car: 2, truck: 1.5 }, ACCEL = 2.4, BRAKE = 5, BACK_SPEED = .7, PARK_TIME = 6;
const LOOK = 1.7, GAP = .22, NEAR = .3, MAX_CARS = 12, MAX_VISITS = 2;
export const POOL = { car: MAX_CARS, truck: MAX_VISITS + 1 };
const RAIN_DRAG = .45;
export const paceIn = rain => 1 - rain * RAIN_DRAG;

export function createTraffic(cols, rnd = Math.random, reach = ARM_SOLID) {
  const routes = throughRoutes(cols, reach);
  const T = { t: 0, pace: 1, cars: [], inside: junctionsFor(cols).map(() => new Map()), busy: new Map(), spawnIn: 0, nextId: 1 };
  const place = c => Object.assign(c, pointAt(c.route, c.s));
  const clearAt = (x, z, d) => !T.cars.some(c => c.state !== 'park' && Math.hypot(c.x - x, c.z - z) < d);
  const add = (kind, route, extra) => {
    const c = { id: T.nextId++, kind, half: HALF[kind], route, s: 0, v: SPEED[kind], state: 'drive', wait: 0, ...extra };
    T.cars.push(place(c)); return c;
  };
  const LOAD = new Map();
  function spawn() {
    const w = routes.map(r => r.weight / (1 + T.cars.filter(c => c.route === r).length * 1.5) * (T.t - (LOAD.get(r) ?? -9) < 4 ? .1 : 1)), sum = w.reduce((p, q) => p + q, 0);
    let roll = rnd() * sum, k = 0;
    for (; k < w.length - 1; k++) if ((roll -= w[k]) < 0) break;
    const route = routes[k], [x, z] = route.pts[0];
    if (!clearAt(x, z, 3.2)) return;
    LOAD.set(route, T.t);
    add(T.cars.some(c => c.kind === 'truck' && !c.plan) ? 'car' : 'truck', route);
  }
  function visits(dt) {
    for (const b of T.busy.values()) b.in -= dt;
    for (const [slot, b] of [...T.busy].sort((p, q) => p[1].in - q[1].in)) {
      if (b.in > 0 || T.cars.filter(c => c.plan).length >= MAX_VISITS) return;
      if (T.cars.some(c => c.slot === slot)) continue;
      const plan = visitPlan(slot, cols), [x, z] = plan.into.pts[0];
      if (!clearAt(x, z, 2.4)) continue;
      add('truck', plan.into, { plan, slot }); b.in = 18 + rnd() * 18;
    }
  }
  T.setBusy = slots => {
    const on = new Set(slots);
    for (const s of T.busy.keys()) if (!on.has(s)) T.busy.delete(s);
    for (const s of on) if (!T.busy.has(s) && s < cols * 2) T.busy.set(s, { in: 2 + rnd() * 8 });
  };

  const EDGE = .03;
  const laneClear = (me, z) => !T.cars.some(c => c !== me && c.state !== 'park' && c.state !== 'wait'
    && Math.abs(c.z - z.z) < .45 && c.x + c.half > z.lo + EDGE && c.x - c.half < z.hi - EDGE);

  function room(c) {
    let free = Infinity;
    for (const x of c.route.crossings) {
      const inside = T.inside[x.j], stop = x.sIn - c.half - STOP_BACK;
      if (c.s - c.half > x.sOut) { inside.delete(c.id); continue; }
      if (c.s > stop + .001) continue;
      if (stop - c.s > .8) break;
      const light = lightAt(x.j, x.axis, T.t), held = inside.has(c.id);
      const go = (light === 'g' || (light === 'y' && held && stop - c.s < .35)) && [...inside].every(([id, o]) => id === c.id || compatible(o, x));
      if (go) inside.set(c.id, x);
      else { inside.delete(c.id); free = Math.min(free, stop - c.s); break; }
    }
    for (let k = c.half; k <= c.half + LOOK; k += .1) {
      if (c.s + k > c.route.len + c.half) break;
      const p = pointAt(c.route, c.s + k), px = p.x + p.hx * Math.max(0, c.s + k - c.route.len), pz = p.z + p.hz * Math.max(0, c.s + k - c.route.len);
      const hit = T.cars.some(o => {
        if (o === c || o.state === 'park' || o.state === 'wait') return false;
        if (o.state !== 'back' && p.hx * o.hx + p.hz * o.hz < -.5) return false;
        const along = Math.min(o.half, Math.max(-o.half, (px - o.x) * o.hx + (pz - o.z) * o.hz));
        return Math.hypot(px - o.x - o.hx * along, pz - o.z - o.hz * along) < NEAR;
      });
      if (hit) { free = Math.min(free, k - c.half - GAP); break; }
    }
    for (const o of T.cars) {
      if (o === c || (o.state !== 'wait' && o.state !== 'back')) continue;
      const z = o.plan.zone;
      if (Math.abs(c.z - z.z) > .3 || c.hx * z.go < .9) continue;
      const gap = z.go > 0 ? z.lo - (c.x + c.half) : (c.x - c.half) - z.hi;
      if (gap >= -EDGE) free = Math.min(free, gap);
    }
    return Math.max(0, free);
  }

  const release = c => { for (const m of T.inside) m.delete(c.id); };

  function step(c, dt) {
    if (c.state === 'park') { if ((c.wait += dt) >= PARK_TIME) { c.state = 'wait'; c.v = 0; } return true; }
    if (c.state === 'wait') { if (laneClear(c, c.plan.zone)) c.state = 'back'; return true; }
    if (c.state === 'back') {
      const back = BACK_SPEED * T.pace;
      c.v = -back; c.s -= back * dt;
      if (c.s <= c.plan.sBack) { release(c); c.route = c.plan.exit; c.s = 0; c.v = 0; c.state = 'drive'; c.done = true; }
      place(c); return true;
    }
    const free = room(c);
    c.v = Math.max(0, Math.min(c.v + ACCEL * dt, SPEED[c.kind] * T.pace, Math.sqrt(2 * BRAKE * free)));
    const move = Math.min(c.v * dt, free);
    c.s += move; place(c);
    if (c.s < c.route.len - .001) return true;
    if (c.plan && !c.done) { c.state = 'park'; c.wait = 0; c.v = 0; return true; }
    return false;
  }

  T.update = dt => {
    T.t += dt;
    if ((T.spawnIn -= dt) <= 0) {
      T.spawnIn = .9 + rnd() * 1.4;
      if (T.cars.filter(c => !c.plan).length < MAX_CARS) spawn();
    }
    visits(dt);
    for (let i = 0; i < T.cars.length; i++) {
      const c = T.cars[i];
      if (step(c, dt)) continue;
      release(c);
      T.cars.splice(i--, 1);
    }
  };
  return T;
}

export function visibility(c) {
  const a = c.route.fadeIn ? c.s / (FADE * .8) : 1, b = c.route.fadeOut ? (c.route.len - c.s) / (FADE * .8) : 1;
  return Math.min(1, Math.max(0, Math.min(a, b)));
}

const TOWN_CELL = 3.1, VERGE = .3, BOARD_DEPTH = 1.8;
export function townBlocks(cols) {
  const { x0, x1 } = roadSpan(cols), half = SIDE_W / 2 + SIDE_WALK, J = junctionsFor(cols);
  const edges = [x0, ...J.flatMap(j => [j.x - half, j.x + half]), x1];
  return Array.from({ length: cols }, (_, col) => ({ col, a: edges[col * 2], b: edges[col * 2 + 1] }));
}

export function townCells(cols, reach, lots, board) {
  const out = [];
  const fill = (dir, a, b, near, far, low = false, beside = false) => {
    const w = b - a, d = far - near;
    if (w < .6 || d < .6) return;
    const nx = Math.max(1, Math.round(w / TOWN_CELL)), nz = Math.max(1, Math.round(d / TOWN_CELL));
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++)
      out.push({ x: a + (i + .5) * w / nx, z: dir * (near + (k + .5) * d / nz), w: w / nx, d: d / nz, dir, low, beside: beside && (beside === 'all' || (beside === 'left' ? i === nx - 1 : beside === 'right' ? i === 0 : k === 0)) });
  };
  for (const { col, a, b } of townBlocks(cols)) for (const dir of ARMS) {
    const mid = colX(col), left = mid - LOT_W / 2, right = mid + LOT_W / 2, lot = lots.find(l => slotCol(l.slot) === col && slotDir(l.slot) === dir);
    const back = LOT_FRONT + lot.depth + VERGE;
    if (col === 0) fill(dir, a, left - VERGE, LOT_FRONT, reach, false, 'left');
    if (col === cols - 1) fill(dir, right + VERGE, b, LOT_FRONT, reach, false, 'right');
    if (lot.w < LOT_W) { fill(dir, left, mid - lot.w / 2 - VERGE, LOT_FRONT, back, false, 'all'); fill(dir, mid + lot.w / 2 + VERGE, right, LOT_FRONT, back, false, 'all'); }
    const sign = dir < 0 && Math.abs(board.x - mid) < LOT_W / 2;
    if (!sign) { fill(dir, left, right, back, reach, false, 'behind'); continue; }
    const front = board.z - BOARD_DEPTH / 2, rear = board.z + BOARD_DEPTH / 2;
    fill(dir, left, right, back, front, true);
    fill(dir, left, board.x - board.w / 2, front, rear, true);
    fill(dir, board.x + board.w / 2, right, front, rear, true);
    fill(dir, left, right, rear, reach);
  }
  return out;
}
