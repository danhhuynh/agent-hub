// Hành động làm việc của công nhân: mỗi mục trong bảng trả về là một việc thợ hồ.
// site.js lo đi lại, nghỉ ngơi, vẫy gọi và truyền bộ đồ nghề dùng chung vào qua `k`.
//
// Một hành động gồm:
//   at, yaw, mouth   chỗ đứng, hướng và miệng khi vừa tới nơi
//   via              điểm phải đi vòng qua để khỏi xuyên góc nghỉ
//   pit              có dùng hố + đống đất của ô không (không thì ẩn đi lấy chỗ)
//   build(st)        → { props: đạo cụ bày trên ô, held: đồ cầm tay (ẩn khi đang đi) }
//   reset(st, kit)   đưa đạo cụ về đầu chu kỳ
//   tick(st, kit, t, dt)
// Tiến độ (số viên gạch, mảng vữa…) đều suy ra từ t, không cộng dồn.
export default function createActions(k) {
  const { THREE, M, std, mesh, box, ball, rod, bricks, wheelbarrow, V, lerp, smoothstep,
    reach, gripIn, walkPose, pathAt, pathLen, spawn, ARM_FORE, WALK_SPEED, LEFT, BACK_L, BACK_M, SHOVEL_AT, JACK_AT } = k;

  const mat = {
    mortar: std(0x6f7886, { roughness: .95 }), wet: std(0x8f877a, { roughness: .35 }), dry: std(0xc3b393, { roughness: .9 }),
    bag: std(0xd6c7a1, { roughness: .9 }), water: std(0x38bdf8, { roughness: .1, transparent: true, opacity: .85 }),
    straw: std(0xd9a441, { roughness: .95 }), tape: std(0xfacc15, { roughness: .4 }), tin: std(0x475569, { side: THREE.DoubleSide }),
  };
  const group = (...kids) => { const g = new THREE.Group(); if (kids.length) g.add(...kids); return g; };
  const at = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o; };
  const seg = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));      // tiến độ 0→1 của đoạn [a, b]
  const ease = (t, a, b) => smoothstep(seg(t, a, b));
  const turnTo = (a, b, x) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * x; // xoay theo cung ngắn
  const yawTo = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[1]);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _l = new THREE.Vector3(), _r = new THREE.Vector3();
  // toạ độ của một vật / một điểm trên thân → hệ của ô
  const inSt = (st, obj, out = new THREE.Vector3()) => st.worldToLocal(obj.getWorldPosition(out));
  const fromBody = (st, c, x, y, z, out = new THREE.Vector3()) => st.worldToLocal(c.body.localToWorld(out.set(x, y, z)));
  const sync = st => st.updateWorldMatrix(true, true);
  const hands = (c, l, r) => { reach(c, true, _l.set(...l)); reach(c, false, _r.set(...r)); };
  // đồ cán dài (xẻng, chổi) nằm giữa hai găng, đầu chĩa về điểm aim
  function wield(st, c, tool, aim) {
    sync(st);
    const grip = inSt(st, c.gloveL, _a).add(inSt(st, c.gloveR, _b)).multiplyScalar(.5);
    tool.position.copy(grip); tool.lookAt(st.localToWorld(_b.copy(aim))); tool.translateZ(.12);
  }
  // đứng thẳng, tay chân buông: mỗi khung hình dựng lại tư thế từ đây nên không sót góc của khung trước
  function stand(c, x, z, yaw) {
    c.root.position.set(x, .1, z); c.root.rotation.y = yaw;
    c.body.position.set(0, .25, 0); c.body.scale.set(1, 1, 1); c.body.rotation.set(0, 0, 0); c.head.rotation.set(0, 0, 0);
    for (const p of [c.armL, c.armR, c.elbowL, c.elbowR, c.legL, c.legR]) p.rotation.set(0, 0, 0);
    c.cup.visible = false; c.mug.visible = true;
  }
  const shuffle = (c, phase, amp = .5) => { c.legL.rotation.x = Math.sin(phase) * amp; c.legR.rotation.x = -Math.sin(phase) * amp;
    c.root.position.y += Math.abs(Math.cos(phase)) * .025 * amp * 2; };
  const every = (u, key, value) => { if (u[key] === value) return false; u[key] = value; return true; }; // mỗi nhịp bắn hạt một lần

  // đồ lặt vặt dùng lại ở nhiều việc
  const sandHeap = (r = .24) => { const m = mesh(new THREE.ConeGeometry(r, r * .8, 14), M.sand, 0, r * .4, 0); return group(m); };
  const bucket = (fill = mat.water) => {
    const g = group(mesh(new THREE.CylinderGeometry(.095, .075, .15, 14, 1, true), mat.tin, 0, .075, 0),
      mesh(new THREE.CircleGeometry(.074, 14).rotateX(-Math.PI / 2), M.slate, 0, .004, 0, false),
      mesh(new THREE.CircleGeometry(.087, 14).rotateX(-Math.PI / 2), fill, 0, .125, 0, false),
      mesh(new THREE.TorusGeometry(.095, .008, 6, 18, Math.PI), M.steel, 0, .15, 0, false));
    return g;
  };
  const trowel = () => group(box(.13, .17, .014, M.steel, 0, 0, 0), box(.03, .03, .05, M.slate, 0, 0, .03, false), box(.04, .11, .035, M.wood, 0, 0, .06, false));

  // ───────────── khoan nhựa đường ─────────────
  const drill = {
    title: 'Khoan', label: 'đang khoan', why: 'đang chạy', at: [-.1, .14], yaw: Math.PI / 2, mouth: [.85, .7], pit: true, sweat: true,
    build: st => ({ held: [st.userData.c.jack] }),
    tick(st, kit, t) {
      const u = st.userData, c = u.c, freq = 24, vib = Math.sin(t * freq), bounce = Math.abs(vib);
      stand(c, ...this.at, this.yaw);
      c.root.position.y = .1 + bounce * .048;
      c.body.rotation.x = .18 + vib * .04;
      c.head.rotation.x = -.06 - vib * .07; c.head.rotation.z = Math.sin(t * 6) * .05;
      c.legL.rotation.x = -.18 + bounce * .1; c.legR.rotation.x = .14 - bounce * .1;
      c.jack.position.set(JACK_AT.x, .1 + bounce * .055, JACK_AT.z); c.jack.rotation.z = -.08 + vib * .03;
      c.bit.position.y = .08 - bounce * .035;
      // găng tay bám đúng hai đầu ghi-đông đang rung, khuỷu tay tự gập theo
      sync(st);
      reach(c, true, gripIn(c, c.jackGripL)); reach(c, false, gripIn(c, c.jackGripR));
      if (every(u, 'beat', Math.floor(t * freq / (Math.PI * 2)))) spawn(st, V(JACK_AT.x + .02, .14, JACK_AT.z), 'drill');
    },
  };

  // ───────────── xúc đất ─────────────
  const DIG_AT = [SHOVEL_AT.x, SHOVEL_AT.z], YAW_PIT = Math.atan2(.36, .26), YAW_PILE = Math.atan2(.8, -.4);
  // xúc vài nhát thì vác xẻng đi một lượt
  const HAUL = [DIG_AT, BACK_L, BACK_M, BACK_L, DIG_AT], DIG_TIME = 6.3;
  const DIG_TOP = V(.42, .45, .2), DIG_LOW = V(.44, .02, .2), THROW = V(.95, .75, -.62), aimAt = new THREE.Vector3();
  // điểm nắm của hai găng tay (hệ toạ độ c.body): khép trước ngực để cán xẻng lọt đúng giữa,
  // tay phải thấp hơn một chút vì nắm đốc chữ D. Ra ngoài tầm với thì IK tự duỗi thẳng tay.
  const G_TOP_L = V(.11, .17, .16), G_TOP_R = V(-.11, .12, .13), G_LOW_L = V(.1, .03, .19), G_LOW_R = V(-.11, 0, .14),
    G_UP_L = V(.12, .3, .14), G_UP_R = V(-.12, .24, .1), gl = new THREE.Vector3(), gr = new THREE.Vector3();
  // vác xẻng trên vai đi một lượt ra phía sau ô rồi quay lại hố
  function haul(st, s, dt) {
    const c = st.userData.c, p = pathAt(HAUL, s) || { x: DIG_AT[0], z: DIG_AT[1], yaw: YAW_PIT };
    walkPose(c, p, s, dt); c.dirt.visible = false;
    sync(st);
    reach(c, false, gr.set(-.2, .2, .17));
    c.shovel.position.copy(fromBody(st, c, -.25, .33, -.07, _a));
    c.shovel.lookAt(c.body.localToWorld(_b.set(-.27, .56, -.5)));
  }
  const shovel = {
    title: 'Xúc đất', label: 'đang xúc đất', why: 'vừa xong', at: DIG_AT, yaw: YAW_PIT, mouth: [.95, .9], pit: true, sweat: true,
    build: st => ({ held: [st.userData.c.shovel] }),
    tick(st, kit, t, dt) {
      const u = st.userData, c = u.c, round = DIG_TIME + pathLen(HAUL) / WALK_SPEED, now = t % round;
      if (now >= DIG_TIME) return haul(st, (now - DIG_TIME) * WALK_SPEED, dt);
      // xúc ở hố → xoay người hất sang đống đất → quay lại; xẻng luôn nằm trong hai tay và chĩa về điểm đang xúc
      const cycle = 2.1, p = (now % cycle) / cycle, idx = Math.floor(t / round) * 10 + Math.floor(now / cycle);
      let yaw, bend, hop = 0;
      if (p < .4) {
        const x = smoothstep(p / .4);
        yaw = YAW_PIT; bend = lerp(.12, .5, x); aimAt.copy(DIG_TOP).lerp(DIG_LOW, x);
        gl.copy(G_TOP_L).lerp(G_LOW_L, x); gr.copy(G_TOP_R).lerp(G_LOW_R, x);
        c.dirt.visible = x > .7;
      } else if (p < .72) {
        const x = smoothstep((p - .4) / .32); hop = Math.sin(x * Math.PI) * .06;
        yaw = lerp(YAW_PIT, YAW_PILE, x); bend = lerp(.5, -.08, x); aimAt.copy(DIG_LOW).lerp(THROW, x);
        gl.copy(G_LOW_L).lerp(G_UP_L, x); gr.copy(G_LOW_R).lerp(G_UP_R, x);
        if (x > .85 && every(u, 'beat', idx)) { c.dirt.visible = false; sync(st); spawn(st, inSt(st, c.dirt), 'shovel'); }
      } else {
        const x = smoothstep((p - .72) / .28);
        yaw = lerp(YAW_PILE, YAW_PIT, x); bend = lerp(-.08, .12, x); aimAt.copy(THROW).lerp(DIG_TOP, x);
        gl.copy(G_UP_L).lerp(G_TOP_L, x); gr.copy(G_UP_R).lerp(G_TOP_R, x);
        c.dirt.visible = false;
      }
      stand(c, ...DIG_AT, yaw); c.root.position.y = .1 + hop; c.mouth.scale.set(.95, .9, 1);
      c.body.rotation.x = bend; c.head.rotation.x = -bend * .45;
      c.legL.rotation.x = hop * 3; c.legR.rotation.x = -hop * 3;
      reach(c, true, gl); reach(c, false, gr);
      wield(st, c, c.shovel, aimAt);
    },
  };

  // ───────────── trộn vữa: kéo đẩy xẻng trong hộc, thỉnh thoảng châm thêm xô nước ─────────────
  const TROUGH = [.52, .14], PAIL = [-.02, -.42], MIX_T = 7, POUR_T = 3.6;
  const mortar = {
    title: 'Trộn vữa', label: 'đang trộn vữa', why: 'chạy lệnh', at: [-.08, .14], yaw: Math.PI / 2, mouth: [.95, .9], sweat: true,
    build(st) {
      const tray = at(group(box(.6, .03, .68, M.slate, 0, .015, 0), box(.52, .05, .6, mat.mortar, 0, .045, 0)), TROUGH[0], .1, TROUGH[1]);
      for (const s of [-1, 1]) tray.add(box(.035, .11, .68, M.slate, s * .3, .055, 0), box(.6, .11, .035, M.slate, 0, .055, s * .34));
      const lumps = [[-.12, -.14], [.1, -.06], [-.04, .12], [.14, .17], [.02, -.2]].map(([x, z], i) => {
        const l = ball(.075 + (i % 2) * .02, mat.mortar, x, .07, z, false); l.scale.y = .45; l.userData.home = [x, z]; tray.add(l); return l; });
      const bags = at(group(), .98, .1, -.56, .35);
      for (const [x, y, z, r] of [[-.08, .055, 0, 0], [.1, .055, .14, .5], [0, .165, .05, -.2]]) {
        const b = at(group(box(.34, .11, .22, mat.bag, 0, 0, 0), box(.09, .114, .224, M.flask, 0, 0, 0, false)), x, y, z, r); bags.add(b); }
      const sand = at(sandHeap(.27), .38, .1, -.72);
      const pail = at(bucket(), PAIL[0], .1, PAIL[1]);
      return { props: group(tray, bags, sand, pail), held: [st.userData.c.shovel], lumps, pail };
    },
    reset(st, kit) { kit.pail.position.set(PAIL[0], .1, PAIL[1]); kit.pail.rotation.set(0, 0, 0); },
    tick(st, kit, t) {
      const u = st.userData, c = u.c, now = t % (MIX_T + POUR_T);
      c.dirt.visible = false;
      if (now < MIX_T) {
        this.reset(st, kit);
        const push = (Math.sin(now * 3.6) + 1) / 2, side = Math.sin(now * 1.15) * .17;
        stand(c, ...this.at, this.yaw - side * .5);
        c.body.rotation.x = .2 + push * .24; c.head.rotation.x = -.1 - push * .08; c.mouth.scale.set(.95, .9, 1);
        c.legL.rotation.x = -.22; c.legR.rotation.x = .2 - push * .14;
        hands(c, [.1, .13 - push * .06, .14 + push * .11], [-.11, .08 - push * .05, .09 + push * .11]);
        const tip = aimAt.set(lerp(.34, .68, push), .17, TROUGH[1] + side);
        wield(st, c, c.shovel, tip);
        // mẻ vữa bị lưỡi xẻng đùn qua đùn lại
        kit.lumps.forEach((l, i) => { const [x, z] = l.userData.home, near = Math.max(0, 1 - Math.hypot(x + TROUGH[0] - tip.x, z + TROUGH[1] - tip.z) / .3);
          l.position.set(x + (push - .5) * .09 * near, .07 + near * .025 * Math.sin(t * 8 + i), z + side * .2 * near); });
        if (every(u, 'beat', Math.floor(now * 3.6 / (Math.PI * 2) + .25))) spawn(st, V(.6, .24, TROUGH[1] + side), 'grit');
        return;
      }
      // cắm tạm xẻng vào hộc, quay sang nhấc xô, đổ nước, đặt lại
      const p = now - MIX_T, lift = ease(p, .3, 1.1) - ease(p, 2.7, 3.4), tilt = ease(p, 1.2, 1.7) - ease(p, 2.3, 2.7);
      const toPail = yawTo(this.at, PAIL), face = turnTo(turnTo(this.yaw, toPail, ease(p, 0, .5)), this.yaw + .1, ease(p, .9, 1.4) - ease(p, 2.8, 3.1));
      stand(c, ...this.at, turnTo(face, this.yaw, ease(p, 3.2, 3.6))); c.mouth.scale.set(1.1, 1.1, 1);
      const reaching = ease(p, 0, .5) - ease(p, 3.2, 3.6);
      c.body.rotation.x = reaching * lerp(.55, .2, lift); c.head.rotation.x = .1;
      hands(c, [.13, lerp(.02, .14, lift), .24], [-.13, lerp(.02, .14, lift), .24]);
      c.shovel.position.set(.7, .5, .38); c.shovel.rotation.set(1.5, 0, -.2);
      sync(st);
      const held = fromBody(st, c, 0, .06 + tilt * .05, .31, _a);
      kit.pail.position.set(PAIL[0], .1, PAIL[1]).lerp(held, lift);
      kit.pail.rotation.set(0, c.root.rotation.y * lift, 0); kit.pail.rotateX(tilt * 1.5);
      if (tilt > .6 && every(u, 'beat', Math.floor(t / .08))) spawn(st, fromBody(st, c, 0, .12, .48, _b), 'water');
    },
  };

  // ───────────── trát tường: đứng nghiêng bên tường, tay phải đỡ bàn hồ, tay trái vuốt bay từ dưới lên ─────────────
  const WALL_Z = -.62, FACE = WALL_Z + .05, COLS = 4, COL_T = 2.6, ADMIRE_T = 2.6, colX = i => .175 + i * .25;
  const plaster = {
    title: 'Trát tường', label: 'đang trát tường', why: 'sửa file', at: [colX(0) - .06, FACE + .46], yaw: Math.PI / 2 + .35, mouth: [1.15, 1.15], sweat: true,
    build(st) {
      const c = st.userData.c, wall = [];
      for (let r = 0; r < 9; r++) for (let i = 0; i < 5 + r % 2; i++) {
        const x = r % 2 ? .05 + i * .2 : .15 + i * .2; wall.push([x, .15 + r * .1, WALL_Z, 0, r % 2 && (i === 0 || i === 5) ? .5 : 1]); }
      const w = bricks(wall.map(b => b.slice(0, 4)));
      // hàng so le: hai viên đầu mút chỉ dài một nửa cho tường thẳng mép
      const o = new THREE.Object3D(); wall.forEach(([x, y, z, , sx], i) => { if (sx === 1) return; o.position.set(x + (x < .5 ? .05 : -.05), y, z); o.scale.set(sx, 1, 1); o.updateMatrix(); w.setMatrixAt(i, o.matrix); });
      const props = group(w, box(1.04, .03, .13, M.concrete, .55, 1.065, WALL_Z), box(1, .3, .016, mat.dry, .55, .25, FACE + .006));
      const strips = Array.from({ length: COLS }, (_, i) => { const m = mesh(new THREE.BoxGeometry(.252, .55, .016).translate(0, .275, 0), mat.wet, colX(i), .4, FACE + .007, false); m.receiveShadow = true; props.add(m); return m; });
      const pail = at(bucket(mat.mortar), 1.12, .1, -.2);
      props.add(pail, at(sandHeap(.18), 1.05, .1, .42), at(group(box(.3, .1, .2, mat.bag, 0, .05, 0), box(.08, .104, .204, M.flask, 0, .05, 0, false)), .62, .1, .5, -.4));
      const blade = trowel();
      const grip = new THREE.Object3D(); grip.position.z = .07; blade.add(grip);
      // bàn hồ cầm tay phải, có cục vữa chờ trét
      const dab = ball(.055, mat.wet, 0, .03, 0, false); dab.scale.y = .6;
      const hawk = at(group(box(.17, .016, .17, M.wood, 0, 0, 0), rod([0, -.01, 0], [0, -.08, 0], .014, M.slate, false), dab), -.17, .18, .22);
      c.body.add(hawk);
      return { props, held: [blade, hawk], blade, grip, hawk, dab, strips };
    },
    reset(st, kit) { for (const s of kit.strips) { s.scale.y = .001; s.visible = false; } },
    tick(st, kit, t) {
      const u = st.userData, c = u.c, round = COLS * COL_T + ADMIRE_T, now = t % round, i = Math.min(COLS - 1, now / COL_T | 0), p = now - i * COL_T;
      const admiring = now >= COLS * COL_T;
      const prev = i ? colX(i - 1) : colX(0), step = admiring ? 1 : ease(p, 0, .6);
      let x = lerp(prev, colX(i), step) - .06;
      const up = ease(p, .75, 2.05), top = admiring ? 1 : up;
      kit.strips.forEach((s, n) => {
        const h = n < i || (admiring && n === i) ? 1 : n === i ? Math.max(0, (lerp(.43, .86, top) + .085 - .4) / .545) * seg(p, .7, .8) : 0;
        s.visible = h > .001; s.scale.y = Math.min(1, Math.max(.001, h)); s.material = n < i || admiring ? mat.dry : mat.wet;
      });
      if (admiring) {
        // xong mảng tường: lùi một bước ngắm rồi quệt mồ hôi
        const a = now - COLS * COL_T, back = ease(a, 0, .6) - ease(a, 2, ADMIRE_T);
        stand(c, lerp(x, colX(0) - .06, ease(a, 1.9, ADMIRE_T)), FACE + .46 + back * .16, turnTo(this.yaw, Math.PI * .8, back));
        if (a > 1.9) shuffle(c, a * 13, .4);
        c.head.rotation.set(-.12 * back, 0, Math.sin(a * 5) * .08 * back); c.mouth.scale.set(1.35, 1.35, 1);
        hands(c, [.2, .02, .08], [-.17, .11, .2]);
        sync(st);
        kit.blade.position.copy(inSt(st, c.gloveL, _a)); kit.blade.rotation.set(0, c.root.rotation.y, 0);
        kit.dab.visible = false;
        return;
      }
      stand(c, x, FACE + .46, this.yaw); c.mouth.scale.set(1.15, 1.15, 1);
      if (i && p < .6) shuffle(c, p * 14, .4);
      const stroke = seg(p, .75, 2.05) > 0 && p < 2.2, swipe = ease(p, .45, .75) - ease(p, 2.1, 2.5);
      c.root.position.y += swipe * lerp(-.045, .035, up);
      c.body.rotation.x = swipe * lerp(.16, -.06, up); c.body.rotation.z = -swipe * .07;
      c.head.rotation.set(lerp(.12, -.16, up) * swipe + .14 * (1 - swipe), lerp(-.25, .4, swipe), 0);
      hands(c, [.2, .1, .15], [-.17, .11, .2]);
      sync(st);
      // bay đi giữa bàn hồ (nằm ngang, múc vữa) và mặt tường (dựng đứng, vuốt lên)
      const hawkAt = inSt(st, kit.hawk, _a); hawkAt.y += .07;
      const onWall = _b.set(colX(i) + Math.sin(p * 9) * .018 * (stroke ? 1 : 0), lerp(.43, .86, up), FACE + .035);
      kit.blade.position.copy(hawkAt).lerp(onWall, swipe);
      kit.blade.rotation.set(lerp(-Math.PI / 2, -.12 + up * .2, swipe), lerp(c.root.rotation.y - Math.PI / 2, 0, swipe), 0);
      sync(st);
      reach(c, true, gripIn(c, kit.grip));
      kit.dab.visible = p < .55 || p > 2.45;
      if (stroke && every(u, 'beat', Math.floor(t / .28))) spawn(st, V(onWall.x, onWall.y - .12, FACE + .06), 'plaster');
    },
  };

  // ───────────── xây gạch: quay lại pallet lấy viên, đặt lên tường, gõ bay cho phẳng ─────────────
  const LAY_X = .62, PALLET = [.16, -.8], GRAB = [.18, -.42], BRICK_T = 3.2, BASE = 8, SLOTS = [];
  for (let r = 0; r < 5; r++) for (let i = 0; i < 4; i++) SLOTS.push([LAY_X, .15 + r * .1, -.32 + i * .212 + (r % 2) * .07, Math.PI / 2]);
  const LAID = SLOTS.length - BASE, standAt = n => [.18, SLOTS[BASE + n][2] - .14];
  const brick = {
    title: 'Xây gạch', label: 'đang xây gạch', why: 'viết file mới', at: standAt(0), yaw: Math.PI / 2, mouth: [.95, .9], sweat: true,
    build(st) {
      const c = st.userData.c, wall = bricks(SLOTS); wall.count = BASE; wall.frustumCulled = false;
      const pallet = at(group(box(.46, .05, .32, M.plank, 0, .025, 0)), PALLET[0], .1, PALLET[1]);
      const spare = []; for (let r = 0; r < 2; r++) for (let i = 0; i < 2; i++) for (let n = 0; n < 2 - (r && i); n++) spare.push([-.11 + i * .215, .1 + r * .1, -.06 + n * .12]);
      pallet.add(bricks(spare));
      const tub = at(group(box(.3, .07, .26, M.slate, 0, .035, 0), box(.26, .02, .22, mat.mortar, 0, .075, 0, false)), .42, .1, .66, .3);
      const props = group(box(.14, .012, .9, mat.mortar, LAY_X, .106, .01, false), wall, pallet, tub, at(sandHeap(.19), 1.02, .1, -.55), at(bucket(mat.mortar), 1.08, .1, .3));
      const inHand = box(.2, .095, .1, M.brick, 0, 0, 0);
      const knife = trowel(); knife.scale.set(.75, .8, 1); knife.position.set(0, -ARM_FORE - .04, .09); knife.rotation.x = -1.2; c.elbowL.add(knife);
      return { props, held: [inHand, knife], inHand, wall };
    },
    reset(st, kit) { kit.wall.count = BASE; kit.inHand.visible = false; },
    tick(st, kit, t, dt) {
      const u = st.userData, c = u.c, round = LAID * BRICK_T + 2.4, now = t % round;
      if (now >= LAID * BRICK_T) {
        const a = now - LAID * BRICK_T;
        kit.wall.count = SLOTS.length; kit.inHand.visible = false;
        stand(c, ...standAt(LAID - 1), this.yaw - ease(a, 0, .5) * .5); c.mouth.scale.set(1.35, 1.35, 1);
        c.head.rotation.set(Math.sin(a * 7) * .12, 0, 0); c.armR.rotation.set(0, 0, -.14 - Math.sin(seg(a, .4, 2) * Math.PI) * 2.3);
        if (a > 1.6) kit.wall.count = BASE;
        return;
      }
      const n = now / BRICK_T | 0, p = now - n * BRICK_T, spot = standAt(n), slot = SLOTS[BASE + n];
      kit.wall.count = BASE + n + (p > 2.35 ? 1 : 0);
      // đi: chỗ đặt viên trước → pallet (0–.8s), cúi lấy (.8–1.2s), quay về chỗ viên mới (1.2–1.9s)
      const from = n ? standAt(n - 1) : spot, go = ease(p, 0, .8), back = ease(p, 1.2, 1.9);
      const x = lerp(lerp(from[0], GRAB[0], go), spot[0], back), z = lerp(lerp(from[1], GRAB[1], go), spot[1], back);
      const faceGrab = yawTo(GRAB, PALLET), face = turnTo(turnTo(this.yaw, faceGrab, ease(p, 0, .5)), this.yaw, ease(p, 1.3, 1.85));
      stand(c, x, z, face); c.mouth.scale.set(.95, .9, 1);
      if (p < .8 || (p > 1.2 && p < 1.9)) shuffle(c, p * 14, .45);
      const grab = ease(p, .6, 1) - ease(p, 1.05, 1.4), lay = ease(p, 1.9, 2.3) - ease(p, 2.95, 3.2);
      c.body.rotation.x = grab * .62 + lay * .34; c.head.rotation.x = -grab * .25 + lay * .06;
      const carrying = p > .98 && p < 2.35;
      kit.inHand.visible = carrying;
      const set = ease(p, 1.95, 2.32), tap = p > 2.4 && p < 2.95 ? Math.abs(Math.sin((p - 2.4) * 11.5)) : 0;
      hands(c, p > 2.35 ? [.1, .14 - lay * .05 + tap * .07, .2 + lay * .04] : [.11, .12 - grab * .1, .24], [-.11, .12 - grab * .1, .24]);
      sync(st);
      if (carrying) {
        const hold = fromBody(st, c, 0, .12 - grab * .1, .27, _a);
        kit.inHand.position.copy(hold).lerp(_b.set(slot[0], slot[1], slot[2]), set);
        kit.inHand.rotation.y = lerp(c.root.rotation.y, slot[3], set);
        sync(st);
        reach(c, false, gripIn(c, kit.inHand).add(_r.set(-.05, .03, 0)));
      }
      if (p > 2.35 && every(u, 'beat', n * 10 + Math.floor((p - 2.35) / .27))) spawn(st, V(slot[0] - .06, slot[1], slot[2]), 'plaster');
    },
  };

  // ───────────── đẩy xe rùa: xúc cát lên xe → đẩy ra bãi → lật đổ → kéo xe không về ─────────────
  const ROUTE = [[-.72, -.6], [-.28, -.6], [.08, -.4], [.28, -.06]], ROUTE_LEN = pathLen(ROUTE), PUSH_SPEED = .4;
  const LOAD_T = 4.2, MOVE_T = ROUTE_LEN / PUSH_SPEED, DUMP_T = 2.6;
  const LOAD_PILE = [-.52, -.98], START = ROUTE[0], END = ROUTE.at(-1);
  const START_YAW = yawTo(ROUTE[0], ROUTE[1]), END_YAW = yawTo(ROUTE.at(-2), END);
  const DUMP_AT = [END[0] + Math.sin(END_YAW) * .86, END[1] + Math.cos(END_YAW) * .86];
  const barrow = {
    title: 'Đẩy xe rùa', label: 'đang đẩy xe rùa', why: 'commit / push', at: START, yaw: START_YAW, via: [LEFT], mouth: [.95, .9], sweat: true,
    build(st) {
      const model = wheelbarrow(), { wheel, heap, grips } = model.userData;
      const load = group(); load.add(heap, box(.13, .065, .08, M.brick, -.07, .37, .05), box(.13, .065, .08, M.brick, .1, .36, -.06));
      load.position.set(0, 0, 0); model.add(load);
      // xe dựng theo mũi +x: xoay về +z, đặt trước mặt công nhân; lift xoay quanh trục bánh để nhấc càng
      const lift = at(group(at(model, -.25, -.085, 0)), .25, .085, 0), orient = at(group(lift), 0, 0, .52, -Math.PI / 2);
      orient.scale.setScalar(.85);
      const rig = group(orient);
      const source = at(sandHeap(.2), LOAD_PILE[0], .1, LOAD_PILE[1]), dumped = at(sandHeap(.2), DUMP_AT[0], .1, DUMP_AT[1]);
      dumped.add(box(.13, .065, .08, M.brick, .1, .06, .09), box(.13, .065, .08, M.brick, -.12, .04, -.04));
      const props = group(rig, source, dumped);
      this.park({ rig, lift }, START, START_YAW); load.visible = false; dumped.visible = false;
      return { props, held: [], rig, lift, load, dumped, wheel, grips };
    },
    park(kit, [x, z], yaw, tilt = 0) { kit.rig.position.set(x, .1, z); kit.rig.rotation.y = yaw; kit.lift.rotation.z = -tilt; },
    reset(st, kit) { this.park(kit, START, START_YAW); kit.load.visible = false; kit.dumped.visible = false; },
    grab(st, kit) { sync(st); const c = st.userData.c; reach(c, true, gripIn(c, kit.grips[0])); reach(c, false, gripIn(c, kit.grips[1])); },
    tick(st, kit, t, dt) {
      const u = st.userData, c = u.c, now = t % (LOAD_T + MOVE_T * 2 + DUMP_T);
      const cargo = (s, y = 0) => { kit.load.visible = s > .02; kit.load.scale.set(.6 + .4 * s, 1, .6 + .4 * s); kit.load.position.y = (s - 1) * .09 + y; };
      c.shovel.visible = false; c.dirt.visible = false;
      if (now < LOAD_T) {
        this.park(kit, START, START_YAW);
        const shoveling = now < 3.2;
        const fade = 1 - ease(now, 0, 1.2); kit.dumped.visible = fade > .05 && t > LOAD_T; kit.dumped.scale.setScalar(Math.max(.05, fade));
        if (shoveling) {
          // hai xẻng cát: xúc ở đống bên hông, xoay người hất vào thùng xe
          const p = (now % 1.6) / 1.6, toPile = yawTo(START, LOAD_PILE), swing = ease(p, .4, .68) - ease(p, .78, 1);
          stand(c, ...START, turnTo(toPile, START_YAW, swing));
          const bend = lerp(.46, .02, swing) - (ease(p, 0, .4) < 1 ? .28 * (1 - ease(p, 0, .4)) : 0);
          c.body.rotation.x = bend; c.head.rotation.x = -bend * .45;
          hands(c, [.11, lerp(.05, .26, swing), .18], [-.11, lerp(0, .2, swing), .13]);
          c.shovel.visible = true; c.dirt.visible = p > .3 && p < .66;
          const tray = _l.set(START[0] + Math.sin(START_YAW) * .5, .55, START[1] + Math.cos(START_YAW) * .5);
          wield(st, c, c.shovel, aimAt.set(LOAD_PILE[0], .12, LOAD_PILE[1]).lerp(tray, swing));
          if (p > .66 && every(u, 'beat', Math.floor(t / 1.6))) spawn(st, V(tray.x, .46, tray.z), 'sand');
          cargo(seg(now, 1.05, 2.8));
        } else {
          // cắm xẻng vào đống cát, khom xuống nắm càng xe
          const x = ease(now, 3.2, LOAD_T);
          stand(c, ...START, START_YAW); c.body.rotation.x = x * .2;
          c.shovel.visible = true; c.shovel.position.set(LOAD_PILE[0] + .02, .5, LOAD_PILE[1] + .04); c.shovel.rotation.set(1.25, .5, 0);
          this.park(kit, START, START_YAW, .28 * ease(now, 3.7, LOAD_T)); cargo(1);
          this.grab(st, kit);
        }
        return;
      }
      c.shovel.visible = true; c.shovel.position.set(LOAD_PILE[0] + .02, .5, LOAD_PILE[1] + .04); c.shovel.rotation.set(1.25, .5, 0);
      const pushing = now < LOAD_T + MOVE_T, pulling = now >= LOAD_T + MOVE_T + DUMP_T;
      if (pushing || pulling) {
        const run = (now - LOAD_T - (pulling ? MOVE_T + DUMP_T : 0)) * PUSH_SPEED, s = pulling ? ROUTE_LEN - run : run;
        const p = pathAt(ROUTE, Math.max(.001, Math.min(ROUTE_LEN - .001, s)));
        walkPose(c, p, s, dt);
        c.body.rotation.set(pushing ? .24 : .1, 0, Math.sin(s * 11) * .02); c.head.rotation.set(-.12, 0, 0);
        this.park(kit, [c.root.position.x, c.root.position.z], c.root.rotation.y, .28);
        kit.wheel.rotation.z = -s / .072;
        cargo(pushing ? 1 : 0, pushing ? Math.abs(Math.sin(s * 22)) * .006 : 0);
        kit.dumped.visible = pulling; kit.dumped.scale.setScalar(1);
        this.grab(st, kit);
        return;
      }
      // nhấc bổng càng, trút hết cát gạch xuống bãi rồi hạ xe
      const p = now - LOAD_T - MOVE_T, tip = ease(p, .2, .9) - ease(p, 1.8, 2.5), out = ease(p, .6, 1.3);
      stand(c, ...END, END_YAW); c.mouth.scale.set(.7, 1.1, 1);
      c.body.rotation.x = .2 - tip * .12; c.head.rotation.x = -.1; c.legL.rotation.x = -.25 * tip; c.legR.rotation.x = .25 * tip;
      this.park(kit, END, END_YAW, .28 + tip * .5);
      cargo(1 - out);
      kit.dumped.visible = out > .05; kit.dumped.scale.setScalar(Math.max(.05, out));
      this.grab(st, kit);
      if (p > .6 && p < 1.4 && every(u, 'beat', Math.floor(t / .12))) spawn(st, V(DUMP_AT[0], .3, DUMP_AT[1]), 'sand');
    },
  };

  // ───────────── xem bản vẽ, gãi đầu, kéo thước dây ─────────────
  let sheetMat = null; // bản vẽ vẽ bằng canvas, tạo lần đầu cần tới
  const blueprint = () => {
    if (!sheetMat) { const cv = Object.assign(document.createElement('canvas'), { width: 128, height: 96 }), x = cv.getContext('2d');
      x.fillStyle = '#2563eb'; x.fillRect(0, 0, 128, 96); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 1;
      for (let i = 8; i < 128; i += 12) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 96); x.moveTo(0, i); x.lineTo(128, i); x.stroke(); }
      x.strokeStyle = '#fff'; x.lineWidth = 3; x.strokeRect(18, 20, 92, 56); x.strokeRect(18, 20, 40, 30); x.strokeRect(78, 48, 32, 28);
      x.beginPath(); x.moveTo(14, 22); x.lineTo(64, 4); x.lineTo(114, 22); x.stroke();
      sheetMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), side: THREE.DoubleSide }); }
    return mesh(new THREE.PlaneGeometry(.42, .31), sheetMat, 0, 0, 0, false);
  };
  const STAKE = [1.02, .44];
  const plan = {
    title: 'Xem bản vẽ', label: 'đang xem bản vẽ', why: 'đọc code', at: [.2, .1], yaw: .62, mouth: [.8, .8],
    build(st) {
      const c = st.userData.c;
      const desk = at(group(box(.56, .04, .34, M.plank, 0, .34, 0)), .72, .1, -.55, -.45);
      for (const x of [-.22, .22]) desk.add(rod([x, .33, 0], [x, 0, -.14], .018, M.wood), rod([x, .33, 0], [x, 0, .14], .018, M.wood));
      const flat = blueprint(); flat.rotation.x = -Math.PI / 2; flat.position.set(-.06, .363, .01); flat.scale.setScalar(.75); desk.add(flat);
      for (const [x, z] of [[.18, -.07], [.19, .04]]) { const roll = mesh(new THREE.CylinderGeometry(.028, .028, .26, 10), M.mug, x, .39, z); roll.rotation.x = Math.PI / 2; desk.add(roll); }
      const stake = at(group(rod([0, 0, 0], [0, .34, 0], .022, M.wood), ball(.035, M.orange, 0, .36, 0, false)), STAKE[0], .1, STAKE[1]);
      // máy kinh vĩ ba chân ở góc sau
      const level = at(group(box(.1, .1, .13, M.yellow, 0, .55, 0), box(.05, .05, .09, M.dark, 0, .56, .1, false)), -.28, .1, -.82, .6);
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; level.add(rod([0, .52, 0], [Math.cos(a) * .17, 0, Math.sin(a) * .17], .014, M.wood)); }
      const sheet = blueprint(); sheet.position.set(0, .18, .31); sheet.rotation.x = .2; c.body.add(sheet);
      const reel = box(.075, .075, .05, M.orange, 0, 0, 0), tape = mesh(new THREE.BoxGeometry(.024, .006, 1), mat.tape, 0, 0, 0, false);
      return { props: group(desk, stake, level), held: [sheet, reel, tape], sheet, reel, tape };
    },
    reset(st, kit) { kit.reel.visible = kit.tape.visible = false; kit.sheet.visible = true; },
    tick(st, kit, t) {
      const c = st.userData.c, now = t % 12.5, toStake = yawTo(this.at, STAKE);
      const measure = ease(now, 6.8, 7.4) - ease(now, 10.4, 11);
      stand(c, ...this.at, turnTo(this.yaw, toStake, measure));
      c.mouth.scale.set(.8, .8, 1);
      const measuring = now > 7 && now < 10.8;
      kit.sheet.visible = !measuring; kit.reel.visible = kit.tape.visible = measuring;
      if (measuring) {
        const pull = ease(now, 7.5, 8.6) - ease(now, 10, 10.7);
        c.body.rotation.x = .22 + pull * .1; c.head.rotation.set(.16, Math.sin(now * 2) * .08, 0);
        c.legL.rotation.x = -.2; c.legR.rotation.x = .15;
        hands(c, [.1, .09, .27], [-.1, .09, .27]);
        sync(st);
        const hand = inSt(st, c.gloveL, _a).add(inSt(st, c.gloveR, _b)).multiplyScalar(.5), end = _b.set(STAKE[0], .45, STAKE[1]);
        kit.reel.position.copy(hand); kit.reel.rotation.y = c.root.rotation.y;
        end.lerpVectors(hand, end, Math.max(.05, pull));
        kit.tape.position.lerpVectors(hand, end, .5); kit.tape.scale.z = Math.max(.001, hand.distanceTo(end)); kit.tape.lookAt(st.localToWorld(_l.copy(end)));
        return;
      }
      const scratch = ease(now, 4.4, 4.9) - ease(now, 6.4, 6.8), happy = ease(now, 11, 11.4) - ease(now, 12, 12.5);
      c.body.rotation.x = .06;
      c.head.rotation.set(.3 - scratch * .38 - happy * .3 + Math.sin(now * 9) * .1 * happy, Math.sin(now * 1.7) * .22 * (1 - scratch) * (1 - happy), scratch * .16);
      kit.sheet.position.set(scratch * .08, .18 - scratch * .05, .31);
      hands(c, [.19 + scratch * .02, .13 - scratch * .06, .25], [-.19, .13, .25]);
      if (scratch > .02) reach(c, false, _r.set(lerp(-.19, -.37, scratch), lerp(.13, .47 + Math.sin(now * 22) * .025, scratch), lerp(.25, .12, scratch)));
      if (happy > .3) c.mouth.scale.set(1.35, 1.35, 1);
    },
  };

  // ───────────── quét dọn: vừa quét vừa lê bước, dồn xà bần về một đống ─────────────
  const SWEEP_TO = [.9, .2];
  const sweep = {
    title: 'Quét dọn', label: 'đang quét dọn', why: 'vừa xong', at: [.08, .06], yaw: Math.PI / 2, mouth: [1.15, 1.15], sweat: true,
    build() {
      const broom = group(), shaft = mesh(new THREE.CylinderGeometry(.019, .019, .72, 10), M.wood, 0, 0, .02); shaft.rotation.x = Math.PI / 2; broom.add(shaft, box(.27, .06, .06, M.flask, 0, 0, .38));
      for (let i = 0; i < 11; i++) { const x = -.125 + i * .025; broom.add(rod([x, -.02, .39], [x * 1.3, -.1, .45 + (i % 2) * .012], .007, mat.straw, false)); }
      const pile = at(group(sandHeap(.16)), SWEEP_TO[0], .1, SWEEP_TO[1]);
      for (const [x, z, m] of [[-.1, .1, M.stone], [.08, .11, M.brick], [.12, -.06, M.rim], [-.07, -.12, M.plank]]) pile.add(box(.075, .05, .06, m, x, .03, z));
      const chips = [[.52, -.2, M.stone], [.6, .06, M.brick], [.46, .34, M.rim], [.66, .44, M.plank], [.5, .12, M.stone], [.62, -.34, M.brick]].map(([x, z, m], i) => {
        const b = at(group(box(.05 + (i % 2) * .02, .035, .045, m, 0, 0, 0)), x, .12, z, i); b.userData.home = [x, z]; return b; });
      const pan = at(group(box(.24, .015, .2, M.mug, 0, .01, 0), box(.24, .06, .015, M.mug, 0, .04, -.1), rod([0, .05, -.1], [0, .2, -.2], .012, M.slate, false)), 1.05, .1, -.14, -1.2);
      const bin = at(group(mesh(new THREE.CylinderGeometry(.15, .13, .3, 16), M.rim, 0, .15, 0), mesh(new THREE.TorusGeometry(.15, .014, 8, 18).rotateX(Math.PI / 2), M.dark, 0, .3, 0, false)), .5, .1, -.72);
      return { props: group(pile, pan, bin, ...chips), held: [broom], broom, chips };
    },
    tick(st, kit, t) {
      const u = st.userData, c = u.c, phase = t * 3.3, s = Math.sin(phase), drift = Math.sin(t * .55);
      const x = this.at[0] + Math.sin(t * .27) * .06, z = this.at[1] + drift * .2;
      stand(c, x, z, this.yaw - s * .3); c.mouth.scale.set(1.15, 1.15, 1);
      shuffle(c, t * 3.3 * .5, .18);
      c.body.rotation.set(.24 + Math.cos(phase) * .03, -s * .18, 0); c.head.rotation.set(-.06, s * .14, 0);
      hands(c, [.12 - s * .07, .14, .17], [-.1 - s * .07, .06, .13]);
      const lift = Math.max(0, -Math.cos(phase)) * .09;
      wield(st, c, kit.broom, aimAt.set(x + .53 - Math.abs(s) * .05, .19 + lift, z + s * .36));
      // mẩu xà bần bị lưỡi chổi lùa nhích về phía đống rác
      kit.chips.forEach(b => { const [hx, hz] = b.userData.home, near = Math.max(0, 1 - Math.hypot(hx - aimAt.x, hz - aimAt.z) / .2);
        b.position.set(lerp(b.position.x, hx + near * .08, .2), .12 + near * .03, lerp(b.position.z, hz + near * s * .04, .2)); });
      if (Math.abs(s) > .85 && every(u, 'beat', Math.floor(phase / Math.PI))) spawn(st, V(aimAt.x, .17, aimAt.z), 'puff');
    },
  };

  return { drill, mortar, plaster, brick, barrow, plan, shovel, sweep };
}
