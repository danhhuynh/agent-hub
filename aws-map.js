const W = 196, H = 60, GX = 36, GY = 34, PAD = 40, WRAP = 6;
const COLOR = { user: '#3b48cc', edge: '#8c4fff', net: '#7b61ff', lb: '#8c4fff', sec: '#dd344c', compute: '#ed7100', db: '#3b48cc', cache: '#c925d1', storage: '#3f8624', app: '#e7157b', ops: '#e7157b', other: '#5a6b85' };
const TIER = { net: 0, lb: 1, compute: 2, db: 3, cache: 3 };
const TYPES = Object.fromEntries([
  ['cloudfront', 'CloudFront', 'CF', 'edge'], ['route53', 'Route 53', 'R53', 'edge'], ['waf', 'AWS WAF', 'WAF', 'sec'], ['acm', 'Certificate Manager', 'ACM', 'sec'],
  ['igw', 'Internet Gateway', 'IGW', 'net'], ['nat', 'NAT Gateway', 'NAT', 'net'], ['vpce', 'VPC Endpoint', 'VPCE', 'net'],
  ['alb', 'Application LB', 'ALB', 'lb'], ['nlb', 'Network LB', 'NLB', 'lb'], ['elb', 'Load Balancer', 'ELB', 'lb'], ['targetgroup', 'Target Group', 'TG', 'lb'],
  ['ecs', 'Amazon ECS', 'ECS', 'compute'], ['ecr', 'Amazon ECR', 'ECR', 'compute'], ['ec2', 'EC2 Instance', 'EC2', 'compute'], ['asg', 'Auto Scaling', 'ASG', 'compute'], ['lambda', 'AWS Lambda', 'λ', 'compute'],
  ['rdsproxy', 'RDS Proxy', 'PRX', 'db'], ['rds', 'Amazon RDS', 'RDS', 'db'], ['aurora', 'Aurora', 'AUR', 'db'], ['dynamodb', 'DynamoDB', 'DDB', 'db'], ['elasticache', 'ElastiCache', 'EC', 'cache'],
  ['s3', 'Amazon S3', 'S3', 'storage'], ['efs', 'Amazon EFS', 'EFS', 'storage'],
  ['sqs', 'Amazon SQS', 'SQS', 'app'], ['sns', 'Amazon SNS', 'SNS', 'app'], ['ses', 'Amazon SES', 'SES', 'app'], ['eventbridge', 'EventBridge', 'EVB', 'app'],
  ['secretsmanager', 'Secrets Manager', 'SEC', 'sec'], ['securitygroup', 'Security Group', 'SG', 'sec'], ['cloudwatch', 'CloudWatch', 'CW', 'ops'], ['reservedinstance', 'Reserved Instance', 'RI', 'other'],
].map(([k, label, abbr, cat]) => [k, { label, abbr, cat }]));
const ALIAS = { internetgateway: 'igw', natgateway: 'nat', vpcendpoint: 'vpce', tg: 'targetgroup', ecsservice: 'ecs', ecscluster: 'ecs', autoscaling: 'asg', autoscalinggroup: 'asg',
  redis: 'elasticache', secrets: 'secretsmanager', sg: 'securitygroup', ri: 'reservedinstance', wafv2: 'waf', webacl: 'waf', cloudfrontdistribution: 'cloudfront', hostedzone: 'route53' };
const ROUTE_COLORS = ['#2ee59d', '#38bdf8', '#f472b6', '#fbbf24', '#a78bfa', '#fb7185'];
const HIDE = new Set(['vpc', 'subnet', 'securitygroup', 'targetgroup', 'reservedinstance']);
const EDGE_LANE = new Set(['edge', 'sec']);

const norm = k => { const s = String(k).toLowerCase().replace(/[^a-z0-9]/g, ''), f = x => TYPES[x] || x === 'vpc' || x === 'subnet' ? x : ALIAS[x];
  return f(s) || (s.endsWith('s') && f(s.slice(0, -1))) || s; };
const metaOf = (t, raw) => TYPES[t] || { label: raw, abbr: String(raw).replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase(), cat: 'other' };
const str = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);

function parse(env) {
  const vpcs = new Map(), subnets = new Map(), all = [], byKey = new Map();
  for (const [raw, list] of Object.entries(env.resources || {})) {
    const t = norm(raw);
    for (const r of list) {
      const id = str(r.id || r.name || r.arn);
      if (t === 'vpc') vpcs.set(id, r); else if (t === 'subnet') subnets.set(id, r);
      const n = { r, raw, t, id, meta: metaOf(t, raw), name: str(r.name || r.id || '?'), sub: str(r.info || r.class || r.engine || r.type || '') };
      all.push(n);
      for (const k of [`${raw}/${id}`, `${t}/${id}`, id, n.name, str(r.arn)]) if (k && !byKey.has(k)) byKey.set(k, n);
    }
  }
  const nodes = all.filter(n => !HIDE.has(n.t));
  for (const n of nodes) {
    const sn = subnets.get(str(n.r.subnet)), az = Array.isArray(n.r.az) || n.r.multiAz ? '' : str(n.r.az || sn?.az);
    n.az = az; n.vpc = str(n.r.vpc || sn?.vpc); n.inVpc = !!(n.vpc || n.r.subnet || az);
    const sname = `${str(n.r.subnet)} ${str(sn?.name)} ${str(sn?.type)}`;
    n.pill = /public/i.test(sname) ? ['PUBLIC', '#4ade80', 'rgba(29,129,2,.28)'] : /private/i.test(sname) ? ['PRIVATE', '#38bdf8', 'rgba(0,161,201,.25)']
      : n.inVpc ? ['VPC', '#c4b5fd', 'rgba(140,79,255,.22)'] : [EDGE_LANE.has(n.meta.cat) ? 'GLOBAL EDGE' : 'REGIONAL', '#a3b3c9', '#2c3b52'];
    n.azShort = az ? az.slice(-2) : Array.isArray(n.r.az) || n.r.multiAz ? 'Multi-AZ' : '';
  }
  const shown = new Set(nodes), edges = [];
  const find = ref => { const s = str(ref); return byKey.get(s) || byKey.get(s.slice(s.indexOf('/') + 1)); };
  for (const e of env.edges || []) { const a = find(e.from), b = find(e.to); if (a && b && a !== b && shown.has(a) && shown.has(b)) edges.push({ a, b, label: str(e.label) }); }
  const routes = (env.routes || []).map((rt, i) => {
    const steps = (Array.isArray(rt.hops) ? rt.hops : []).map(h => [h].flat().map(x => typeof x === 'string' ? { ref: x } : x && typeof x === 'object' ? x : {}))
      .map(hs => { const ns = hs.map(h => find(h.ref)); return { nodes: ns.filter(n => n && shown.has(n)), labels: hs.map((h, k) => ns[k]?.name || str(h.ref)), note: hs.map(h => str(h.note)).filter(Boolean).join(' · ') }; });
    return { name: str(rt.name) || `Request ${i + 1}`, desc: str(rt.desc), color: ROUTE_COLORS[i % ROUTE_COLORS.length], steps, path: steps.filter(st => st.nodes.length) };
  }).filter(rt => rt.steps.length);
  return { all, nodes, edges, routes, vpcs };
}

function place(nodes, vpcs) {
  const boxes = []; let y = 0;
  const lane = (title, list) => { if (!list.length) return;
    list.forEach((n, i) => { n.x = (i % WRAP) * (W + GX); n.y = y + Math.floor(i / WRAP) * (H + GY); });
    const rows = Math.ceil(list.length / WRAP), cols = Math.min(list.length, WRAP);
    boxes.push({ kind: 'lane', label: title, x: -24, y: y - 30, w: cols * (W + GX) - GX + 48, h: rows * (H + GY) - GY + 54 }); y += rows * (H + GY) + 70; };
  const out = nodes.filter(n => !n.inVpc);
  lane('Edge, DNS & bảo mật', out.filter(n => EDGE_LANE.has(n.meta.cat)));
  for (const v of [...new Set(nodes.filter(n => n.inVpc).map(n => n.vpc))].sort()) {
    const ns = nodes.filter(n => n.inVpc && n.vpc === v), azs = [...new Set(ns.map(n => n.az).filter(Boolean))].sort();
    const tiers = [...new Set(ns.map(n => TIER[n.meta.cat] ?? 4))].sort(), cell = (a, t) => ns.filter(n => n.az === a && (TIER[n.meta.cat] ?? 4) === t);
    const span = Math.max(azs.length * (W + GX * 2) - GX * 2, W), y0 = y + 30; let ty = y0;
    for (const t of tiers) {
      const wide = cell('', t), ww = Math.min(wide.length, WRAP) * (W + GX) - GX;
      wide.forEach((n, i) => { n.x = (span - ww) / 2 + (i % WRAP) * (W + GX); n.y = ty + Math.floor(i / WRAP) * (H + GY); });
      if (wide.length) ty += Math.ceil(wide.length / WRAP) * (H + GY) + 20;
      const hgt = Math.max(0, ...azs.map(a => cell(a, t).length));
      azs.forEach((a, ci) => cell(a, t).forEach((n, i) => { n.x = ci * (W + GX * 2); n.y = ty + i * (H + GY); })); ty += hgt * (H + GY); }
    azs.forEach((a, ci) => { const cs = ns.filter(n => n.az === a), y1 = Math.min(...cs.map(n => n.y)), y2 = Math.max(...cs.map(n => n.y));
      boxes.push({ kind: 'az', label: `AZ: ${a}`, x: ci * (W + GX * 2) - 20, y: y1 - 26, w: W + 40, h: y2 - y1 + H + 44 }); });
    const vr = vpcs.get(v), cidr = str(vr?.cidr || vr?.cidrBlock), vw = Math.max(span, ...ns.map(n => n.x + W)) - Math.min(0, ...ns.map(n => n.x));
    boxes.push({ kind: 'vpc', label: `VPC ${str(vr?.name) || v || ''}${cidr ? ` (${cidr})` : ''}`.trim(), x: Math.min(0, ...ns.map(n => n.x)) - 44, y: y0 - 56, w: vw + 88, h: ty - y0 - GY + 96 });
    y = ty - GY + 120;
  }
  lane('Dịch vụ ngoài VPC', out.filter(n => !EDGE_LANE.has(n.meta.cat)));
  return boxes;
}

function curve(a, b) {
  const vert = Math.abs(b.y - a.y) > Math.abs(b.x - a.x) * 0.5;
  const [x1, y1, x2, y2] = vert ? [a.x + W / 2, b.y > a.y ? a.y + H : a.y, b.x + W / 2, b.y > a.y ? b.y : b.y + H] : [b.x > a.x ? a.x + W : a.x, a.y + H / 2, b.x > a.x ? b.x : b.x + W, b.y + H / 2];
  const d = vert ? (y2 - y1) / 2 : (x2 - x1) / 2;
  return vert ? [x1, y1, x1, y1 + d, x2, y2 - d, x2, y2] : [x1, y1, x1 + d, y1, x2 - d, y2, x2, y2];
}
const bz = (p, t) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [a * p[0] + b * p[2] + c * p[4] + d * p[6], a * p[1] + b * p[3] + c * p[5] + d * p[7]]; };

function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
const fit = (c, s, max) => { if (c.measureText(s).width <= max) return s; while (s && c.measureText(s + '…').width > max) s = s.slice(0, -1); return s + '…'; };

export function mapView(host, env, esc) {
  host.innerHTML = `<canvas></canvas><div class="am-tools"><button type="button" data-z="1.25" title="Phóng to">+</button><button type="button" data-z="0.8" title="Thu nhỏ">−</button><button type="button" data-z="0" title="Vừa khung">⤢</button><button type="button" data-play title="Dừng / chạy minh hoạ traffic">⏸</button></div>
    <div class="am-legend"><span><i class="pk"></i>Request đang đi</span><span>① ② ③ thứ tự chặng</span><span>ĐÍCH: nơi request dừng</span><span>Chỉ hiện tài nguyên request đi qua</span></div><aside class="am-drawer" hidden></aside>`;
  const cv = host.querySelector('canvas'), c = cv.getContext('2d'), drawer = host.querySelector('.am-drawer');
  const { all, nodes: base, edges: links, routes, vpcs } = parse(env);
  const user = { user: true, meta: { label: 'Request từ Internet', abbr: 'WWW', cat: 'user' }, name: 'Request vào', sub: '', azShort: '', pill: ['INTERNET', '#c7d2fe', 'rgba(59,72,204,.35)'], r: {} };
  let nodes = base, boxes = [], edges = [];
  const arrange = keep => {
    nodes = keep ? base.filter(n => keep.has(n)).sort((a, b) => keep.get(a) - keep.get(b)) : base.slice(); boxes = place(nodes, vpcs);
    const on = new Set(nodes); edges = links.filter(e => on.has(e.a) && on.has(e.b)); for (const e of edges) e.p = curve(e.a, e.b);
    if (!keep || !nodes.length) return;
    const x1 = Math.min(...nodes.map(n => n.x)), x2 = Math.max(...nodes.map(n => n.x + W)), y1 = Math.min(...nodes.map(n => n.y), ...boxes.map(b => b.y));
    Object.assign(user, { x: (x1 + x2 - W) / 2, y: y1 - H - 70 }); nodes.unshift(user);
  };
  let cam = { x: 0, y: 0, k: 1 }, sel = null, hover = null, drag = null, play = routes.length > 0, raf = 0, last = 0, spawn = 0, packets = [], route = null, segs = [], step = new Map();
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const tick = ts => {
    raf = 0; if (!host.isConnected) return;
    const dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts;
    if ((spawn += dt) > 0.45 && route?.path.length && packets.length < 24) { spawn = 0; const b = pick(route.path[0].nodes); packets.push({ i: 0, a: user, b, p: curve(user, b), t: 0 }); }
    for (const k of packets) if ((k.t += dt * 1.1) >= 1) { const nx = route.path[++k.i]; if (!nx) k.done = true; else { const b = pick(nx.nodes); Object.assign(k, { a: k.b, b, p: curve(k.b, b), t: 0 }); } }
    packets = packets.filter(k => !k.done); draw(); if (play) raf = requestAnimationFrame(tick);
  };
  const run = on => { play = on && !!route; host.querySelector('[data-play]').textContent = play ? '⏸' : '▶';
    if (play && !raf) { last = 0; raf = requestAnimationFrame(tick); } if (!play) { cancelAnimationFrame(raf); raf = 0; packets = []; draw(); } };
  const setRoute = i => {
    route = routes[i] || null; packets = []; segs = []; step = new Map();
    arrange(route && new Map(route.path.flatMap((st, k) => st.nodes.map(n => [n, k])).reverse())); if (sel && !nodes.includes(sel)) select(null);
    host.querySelector('.am-legend').hidden = host.querySelector('[data-play]').hidden = !route;
    if (route) { user.sub = route.name; let prev = [user];
      route.path.forEach((st, k) => { st.nodes.forEach(n => step.set(n, k)); prev.forEach(a => st.nodes.forEach(b => segs.push({ a, b, p: curve(a, b) }))); prev = st.nodes; }); }
    fitView(); run(true);
  };
  const fitView = () => {
    if (!nodes.length) return draw();
    const xs = [...boxes.map(b => b.x), ...nodes.map(n => n.x)], ys = [...boxes.map(b => b.y - 14), ...nodes.map(n => n.y)];
    const x2 = Math.max(...boxes.map(b => b.x + b.w), ...nodes.map(n => n.x + W)), y2 = Math.max(...boxes.map(b => b.y + b.h), ...nodes.map(n => n.y + H));
    const x1 = Math.min(...xs), y1 = Math.min(...ys), w = host.clientWidth, h = host.clientHeight;
    cam.k = Math.min(w / (x2 - x1 + PAD * 2), h / (y2 - y1 + PAD * 2), 1.15);
    cam.x = (w - (x2 - x1) * cam.k) / 2 - x1 * cam.k; cam.y = (h - (y2 - y1) * cam.k) / 2 - y1 * cam.k; draw();
  };
  const zoom = (f, sx = host.clientWidth / 2, sy = host.clientHeight / 2) => {
    const k = Math.min(3, Math.max(0.2, cam.k * f)); cam.x = sx - (sx - cam.x) * k / cam.k; cam.y = sy - (sy - cam.y) * k / cam.k; cam.k = k; draw(); };
  const at = (sx, sy) => { const x = (sx - cam.x) / cam.k, y = (sy - cam.y) / cam.k; return nodes.find(n => x >= n.x && x <= n.x + W && y >= n.y && y <= n.y + H); };

  function badge(x, y, text, bg, fg, font) { c.font = font; const w = c.measureText(text).width + 18; c.fillStyle = bg; rr(c, x, y, w, 20, 5); c.fill(); c.fillStyle = fg; c.fillText(text, x + 9, y + 14); }
  function draw() {
    const dpr = devicePixelRatio || 1, w = host.clientWidth, h = host.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#0f1622'; c.fillRect(0, 0, w, h);
    const g = 24 * cam.k; if (g > 8) { c.fillStyle = 'rgba(104,130,166,.16)'; for (let x = cam.x % g; x < w; x += g) for (let y = cam.y % g; y < h; y += g) c.fillRect(x, y, 1.5, 1.5); }
    c.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * cam.x, dpr * cam.y);
    for (const b of boxes) {
      const [st, fl, bg] = b.kind === 'vpc' ? ['rgba(140,79,255,.45)', 'rgba(140,79,255,.03)', '#8c4fff'] : b.kind === 'az' ? ['rgba(0,161,201,.42)', 'rgba(0,161,201,.035)', '#007eb9'] : ['#324158', 'rgba(50,65,88,.12)', '#2c3b52'];
      c.lineWidth = b.kind === 'az' ? 1.5 : 2; c.setLineDash(b.kind === 'az' ? [5, 4] : [8, 6]); c.strokeStyle = st; c.fillStyle = fl; rr(c, b.x, b.y, b.w, b.h, b.kind === 'az' ? 10 : 14); c.fill(); c.stroke(); c.setLineDash([]);
      badge(b.x + 14, b.y - 10, b.label, bg, '#fff', b.kind === 'az' ? '700 10px ui-monospace, monospace' : '700 11px Inter, sans-serif');
    }
    for (const e of edges) {
      const on = sel && (e.a === sel || e.b === sel), [x1, y1, c1x, c1y, c2x, c2y, x2, y2] = e.p;
      c.globalAlpha = route && !on ? 0.15 : 1; c.strokeStyle = on ? '#ff9900' : 'rgba(104,130,166,.6)'; c.lineWidth = on ? 2.4 : 1.6;
      c.beginPath(); c.moveTo(x1, y1); c.bezierCurveTo(c1x, c1y, c2x, c2y, x2, y2); c.stroke(); c.globalAlpha = 1;
      const ang = Math.atan2(y2 - c2y, x2 - c2x); c.fillStyle = c.strokeStyle; c.beginPath(); c.moveTo(x2, y2);
      c.lineTo(x2 - 9 * Math.cos(ang - 0.45), y2 - 9 * Math.sin(ang - 0.45)); c.lineTo(x2 - 9 * Math.cos(ang + 0.45), y2 - 9 * Math.sin(ang + 0.45)); c.closePath(); c.fill();
    }
    if (route) { c.strokeStyle = route.color; c.lineWidth = 2.6;
      for (const g of segs) { const [x1, y1, c1x, c1y, c2x, c2y, x2, y2] = g.p; c.beginPath(); c.moveTo(x1, y1); c.bezierCurveTo(c1x, c1y, c2x, c2y, x2, y2); c.stroke();
        const ang = Math.atan2(y2 - c2y, x2 - c2x); c.fillStyle = route.color; c.beginPath(); c.moveTo(x2, y2); c.lineTo(x2 - 10 * Math.cos(ang - 0.45), y2 - 10 * Math.sin(ang - 0.45)); c.lineTo(x2 - 10 * Math.cos(ang + 0.45), y2 - 10 * Math.sin(ang + 0.45)); c.closePath(); c.fill(); }
      c.save(); c.fillStyle = '#fff'; c.shadowColor = route.color; c.shadowBlur = 12;
      for (const k of packets) { const [x, y] = bz(k.p, k.t); c.beginPath(); c.arc(x, y, 4.5, 0, 7); c.fill(); }
      c.restore(); }
    for (const n of nodes) {
      const s = n === sel, hv = n === hover, col = COLOR[n.meta.cat] || COLOR.other;
      c.save(); c.fillStyle = '#1b2534'; c.strokeStyle = route && step.has(n) && !s ? route.color : s ? '#ff9900' : hv ? '#6882a6' : '#324158'; c.lineWidth = s ? 2.5 : hv ? 1.8 : 1.4;
      if (s) { c.shadowColor = 'rgba(255,153,0,.35)'; c.shadowBlur = 14; }
      rr(c, n.x, n.y, W, H, 10); c.fill(); c.stroke(); c.restore();
      badge(n.x + 10, n.y - 10, n.pill[0] + (n.azShort ? ` • ${n.azShort}` : ''), n.pill[2], n.pill[1], '700 8.5px Inter, sans-serif');
      c.fillStyle = col; rr(c, n.x + 10, n.y + 14, 34, 34, 7); c.fill();
      c.fillStyle = '#fff'; c.font = '800 11px Inter, sans-serif'; const aw = c.measureText(n.meta.abbr).width; if (aw > 28) c.font = `800 ${(11 * 28 / aw).toFixed(1)}px Inter, sans-serif`; c.textAlign = 'center'; c.fillText(n.meta.abbr, n.x + 27, n.y + 35); c.textAlign = 'left';
      c.fillStyle = '#e8eef7'; c.font = '600 12.5px Inter, sans-serif'; c.fillText(fit(c, n.name, W - 64), n.x + 54, n.y + 29);
      c.fillStyle = '#8b9bb4'; c.font = '10.5px ui-monospace, monospace'; c.fillText(fit(c, n.sub || n.meta.label, W - 64), n.x + 54, n.y + 46);
      if (route && step.has(n)) { const k = step.get(n), t = `${k + 1}${k === route.path.length - 1 ? ' · ĐÍCH' : ''}`, f = '800 10px Inter, sans-serif'; c.font = f;
        badge(n.x + W - c.measureText(t).width - 28, n.y - 10, t, route.color, '#0f1622', f); }
    }
  }

  const fields = r => `<dl>${Object.entries(r).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(str(v))}</dd>`).join('')}</dl>`;
  function select(n) {
    sel = n; draw();
    if (!n) return drawer.hidden = true;
    const link = (m, dir) => `<button type="button" data-n="${nodes.indexOf(m)}">${dir} ${esc(m.meta.abbr)} · ${esc(m.name)}</button>`;
    const io = [...edges.filter(e => e.a === n).map(e => link(e.b, '→')), ...edges.filter(e => e.b === n).map(e => link(e.a, '←'))];
    drawer.innerHTML = `<header><i style="background:${COLOR[n.meta.cat] || COLOR.other}">${esc(n.meta.abbr)}</i><div><b>${esc(n.name)}</b><small>${esc(n.meta.label)}</small></div><button type="button" data-close title="Đóng">✕</button></header>
      <section><h4>Thuộc tính</h4>${fields(n.r)}</section>${io.length ? `<section><h4>Kết nối (${io.length})</h4><div class="am-links">${io.join('')}</div></section>` : ''}`;
    drawer.hidden = false;
  }
  function showList(raw) {
    const list = all.filter(n => n.raw === raw); sel = null; draw();
    drawer.innerHTML = `<header><i style="background:${COLOR[metaOf(norm(raw), raw).cat] || COLOR.other}">${esc(metaOf(norm(raw), raw).abbr)}</i><div><b>${esc(raw)}</b><small>${list.length} tài nguyên</small></div><button type="button" data-close title="Đóng">✕</button></header>
      ${list.map(n => `<section><h4>${nodes.includes(n) ? `<button type="button" data-n="${nodes.indexOf(n)}">${esc(n.name)}</button>` : esc(n.name)}</h4>${fields(n.r)}</section>`).join('')}`;
    drawer.hidden = false;
  }

  drawer.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.close != null) select(null); else if (b.dataset.n) select(nodes[b.dataset.n]); };
  host.querySelector('.am-tools').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.play != null) return run(!play); const z = Number(b.dataset.z); if (z) zoom(z); else fitView(); };
  cv.onpointerdown = e => { drag = { sx: e.clientX, sy: e.clientY, x: cam.x, y: cam.y, moved: false }; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => {
    if (drag) { const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy; if (Math.hypot(dx, dy) > 3) drag.moved = true; if (drag.moved) { cam.x = drag.x + dx; cam.y = drag.y + dy; draw(); } return; }
    const r = cv.getBoundingClientRect(), n = at(e.clientX - r.left, e.clientY - r.top); if (n !== hover) { hover = n; cv.style.cursor = n ? 'pointer' : 'grab'; draw(); } };
  cv.onpointerup = e => { const r = cv.getBoundingClientRect(); if (drag && !drag.moved) select(at(e.clientX - r.left, e.clientY - r.top) || null); drag = null; };
  cv.onwheel = e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); };
  cv.ondblclick = fitView;
  const ro = new ResizeObserver(() => draw()); ro.observe(host);
  setRoute(routes.length ? 0 : -1);
  return { destroy: () => { ro.disconnect(); play = false; cancelAnimationFrame(raf); }, showList, setRoute, routes };
}
