const W = 1024, H = 360, PITCH = 6, BOARD_W = 9, BOARD_H = BOARD_W * H / W, LIFT = 2.1, TILT = -.22;
const CELLS = [
  { label: 'ĐANG CHẠY', color: '#4ade80', text: s => `${s.running}` },
  { label: 'CHI PHÍ', color: '#fbbf24', text: s => s.cost == null ? '—' : `$${s.cost < 1000 ? s.cost.toFixed(2) : Math.round(s.cost)}` },
  { label: 'COMMIT', color: '#38bdf8', text: s => s.commits == null ? '—' : `${s.commits}` },
];

export default function createBoard({ THREE, M, mesh, box }) {
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8;
  const face = new THREE.MeshBasicMaterial({ map: tex });
  const g = new THREE.Group(), panel = new THREE.Group();
  g.add(box(BOARD_W + .9, .14, 1.5, M.base, 0, .02, 0), box(BOARD_W + .6, .06, 1.2, M.grass, 0, .11, 0, false));
  for (const side of [-1, 1]) {
    const px = side * BOARD_W * .36;
    g.add(mesh(new THREE.CylinderGeometry(.1, .13, LIFT + .5, 12), M.rim, px, (LIFT + .5) / 2, -.18), box(.5, .16, .5, M.concrete, px, .18, -.18));
  }
  panel.position.y = LIFT + BOARD_H / 2; panel.rotation.x = TILT; g.add(panel);
  panel.add(box(BOARD_W + .3, BOARD_H + .3, .22, M.dark, 0, 0, 0), box(BOARD_W + .5, .12, .4, M.orange, 0, BOARD_H / 2 + .2, .06));
  for (const side of [1, -1]) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), face);
    screen.position.z = side * .116; screen.rotation.y = side > 0 ? 0 : Math.PI; panel.add(screen);
  }
  const lamps = Array.from({ length: 7 }, (_, i) => {
    const m = mesh(new THREE.SphereGeometry(.075, 10, 8), M.beacon, (i - 3) * BOARD_W / 6.4, BOARD_H / 2 + .32, .06, false); panel.add(m); return m;
  });

  let stats = { running: 0 }, drawn = '', lit = true;
  function glow(text, px, cx, cy, color, maxW) {
    x.font = `900 ${px}px system-ui, sans-serif`; x.fillStyle = color; x.shadowColor = color; x.shadowBlur = px * .22;
    x.fillText(text, cx, cy, maxW);
  }
  function draw() {
    const key = CELLS.map(c => c.text(stats)).join('|') + (stats.running ? lit : '');
    if (key === drawn) return;
    drawn = key;
    x.shadowBlur = 0; x.fillStyle = '#05070d'; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    glow('★  CÔNG TRƯỜNG HÔM NAY  ★', 46, W / 2, 54, '#fb7185', W - 60);
    const cw = W / CELLS.length;
    CELLS.forEach((c, i) => {
      const cx = cw * (i + .5);
      glow(c.text(stats), 130, cx, 188, c.color, cw - 36);
      glow(c.label, 42, cx, 304, '#e2e8f0', cw - 36);
    });
    if (stats.running && lit) { x.beginPath(); x.arc(40, 188, 13, 0, Math.PI * 2); x.fillStyle = x.shadowColor = '#4ade80'; x.shadowBlur = 20; x.fill(); }
    x.shadowBlur = 0; x.fillStyle = 'rgba(5,7,13,.55)';
    for (let i = 0; i < W; i += PITCH) x.fillRect(i, 0, 1.6, H);
    for (let i = 0; i < H; i += PITCH) x.fillRect(0, i, W, 1.6);
    for (const i of [1, 2]) { x.fillStyle = '#334155'; x.fillRect(cw * i - 2, 110, 4, H - 134); }
    tex.needsUpdate = true;
  }
  draw();

  return {
    g, width: BOARD_W + .9, top: LIFT + BOARD_H + .5,
    set(next) { stats = next; draw(); },
    update(t) {
      lit = t % 1.2 < .8; draw();
      lamps.forEach((m, i) => m.scale.setScalar(stats.running && (i + (t * 5 | 0)) % 3 === 0 ? 1.35 : .85));
    },
    dispose() { g.traverse(o => o.geometry?.dispose()); tex.dispose(); face.dispose(); },
  };
}
