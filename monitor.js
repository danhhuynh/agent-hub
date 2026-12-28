const RANGES = [[5, '5m'], [30, '30m'], [60, '1h'], [180, '3h']], MIN = 60e3, HOT = 80, REFRESH = 60e3;
const demo = () => new URLSearchParams(location.search).get('demo') === 'monitor';
let st = {}, timer = null;

const hm = t => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const day = t => new Date(t).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
const when = t => new Date(t).toDateString() === new Date().toDateString() ? hm(t) : `${day(t)} ${hm(t)}`;
const pct = v => `${v < 10 ? v.toFixed(1) : Math.round(v)}%`;
const rate = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)} MB/s` : v >= 1e3 ? `${(v / 1e3).toFixed(1)} KB/s` : `${Math.round(v)} B/s`;
const FMT = { cpu: pct, mem: pct, in: rate, out: rate };

function demoData() {
  const now = Date.now(), wave = (base, amp, step, seed) => Array.from({ length: 180 / step }, (_, k) => { const t = now - (180 - k * step) * MIN; return [t, Math.max(0, base + amp * Math.sin(k * step / 14 + seed) + amp * .5 * Math.sin(k * step / 5 + seed * 3))]; });
  const box = (n, name, type, cpu, mem, inn, out) => ({ id: `i-0demo${n}`, name, type, state: 'running', shown: true, cpu: wave(cpu, cpu * .14, 5, n), mem: mem && wave(mem, mem * .03, 1, n), in: wave(inn, inn * .3, 5, n + 1), out: wave(out, out * .3, 5, n + 2) });
  const alert = (alarm, min, state, topics, desc, reason, metric, dims, fires = 1) => ({ alarm, topics, state, changed: now - min * MIN + (state === 'OK' ? 15 * MIN : 0), fires: Array.from({ length: fires }, (_, k) => now - (min + k * 40) * MIN), last: { at: now - min * MIN, desc, reason, metric, dims } });
  return { profile: 'demo-prd-read', profiles: ['demo-prd-read', 'demo-stg-read'], seen: now - 90 * MIN, at: now,
    instances: [box(1, 'demo-prd-web1', 't3.medium', 84, 61, 84e4, 12e5), box(2, 'demo-prd-web2', 't3.medium', 42, 58, 79e4, 11e5), box(3, 'demo-stg-web1', 't3.small', 6, 26, 1200, 1100), box(4, 'demo-redash', 't4g.medium', 2, null, 45, 80),
      { id: 'i-0demo5', name: 'demo-prd-bastion', type: 't3.small', state: 'stopped', shown: false }],
    alerts: [alert('demo-prd-web-cpu-high', 12, 'ALARM', ['demo-slack-critical', 'demo-mail'], 'CPU máy web vượt ngưỡng', 'Threshold Crossed: 1 datapoint [84.2] was greater than the threshold (80.0).', 'AWS/EC2/CPUUtilization', ['InstanceId=i-0demo1'], 2),
      alert('demo-prd-alb-5xx', 140, 'OK', ['demo-slack-warning'], '', 'Threshold Crossed: 1 datapoint [23.0] was greater than the threshold (10.0).', 'AWS/ApplicationELB/HTTPCode_Target_5XX_Count', ['LoadBalancer=app/demo-alb'])] };
}

export function mount(el, ctx) {
  unmount();
  st = { el, ctx, data: null, range: Number(localStorage.monRange) || 60, open: new Set(), draft: {}, seen: null, busy: false };
  el.onclick = onClick; el.onchange = onChange; el.oninput = onInput; el.onpointermove = onHover; el.onpointerleave = () => tip();
  el.innerHTML = '<p class="hint">Đang đọc AWS…</p>';
  load();
  timer = setInterval(() => { if (!document.hidden && st.data?.at && !st.busy) load(); }, REFRESH);
}
export function unmount() { clearInterval(timer); timer = null; st = {}; }

async function load(fresh) {
  const s = st, { ctx } = s; s.busy = true;
  s.el.querySelector('.mn-re')?.classList.add('on');
  try {
    const d = demo() ? demoData() : await ctx.api(`/monitor?${new URLSearchParams({ path: ctx.path, ...(fresh ? { fresh: 1 } : {}) })}`);
    if (st !== s) return;
    const first = !s.data?.at; s.data = d; s.err = '';
    if (d.at) s.seen ??= d.seen;
    if (first || !d.at || !s.el.querySelector('.mn-boxes')) render(); else update();
    const newest = d.alerts?.[0]?.last.at; if (!demo() && newest > d.seen) save({ seen: newest });
  } catch (e) { if (st === s) { s.err = e.message; s.data?.at ? head() : s.el.innerHTML = `<div class="err">${ctx.esc(e.message)}</div>`; } }
  finally { s.busy = false; s.el.querySelector('.mn-re')?.classList.remove('on'); }
}
const save = v => demo() ? Promise.resolve() : st.ctx.api('/monitor', 'POST', { path: st.ctx.path, ...v });

const profileSel = () => { const { data: d, ctx: { esc } } = st;
  return `<select class="btn mn-prof" aria-label="Profile AWS chỉ đọc" title="Profile AWS chỉ đọc">${d.profile ? '' : '<option value="">Chọn profile…</option>'}${d.profiles.map(p => `<option ${p === d.profile ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`; };

function render() {
  const { el, data: d, ctx: { esc, I } } = st;
  const empty = (icon, title, text, act) => el.innerHTML = `<div class="aws-empty"><div class="hero-mark">${I(icon)}</div><b>${title}</b><p>${text}</p>${act}${st.err ? `<div class="err">${esc(st.err)}</div>` : ''}</div>`;
  if (!d.profiles.length) return empty('cloud', 'Chưa có profile AWS chỉ đọc', 'Thêm một profile dùng role ReadOnlyAccess vào <code>~/.aws/config</code> rồi mở lại trang này.', '');
  if (!d.profile) return empty('cloud', 'Chọn profile AWS cho project này', 'Chỉ hiện các profile chỉ đọc. Lựa chọn được nhớ riêng cho từng project.', profileSel());
  if (d.error) return empty(d.error.code === 'login' ? 'shield' : 'warn', esc(d.error.text), d.error.code === 'login' ? `Trình duyệt sẽ mở trang đăng nhập SSO cho <code>${esc(d.profile)}</code>.` : 'Chọn profile khác hoặc kiểm tra lại quyền.',
    `<div class="mn-row">${d.error.code === 'login' ? `<button class="btn primary" data-act="login" ${st.login ? 'disabled' : ''}>${st.login ? '<i class="spin"></i>Đang chờ đăng nhập…' : `${I('shield')}Đăng nhập AWS`}</button>` : ''}${profileSel()}</div>`);
  el.innerHTML = `<div class="mn-top">${profileSel()}<span class="mn-at"></span><span class="sp"></span>
      <div class="seg mn-range" role="group" aria-label="Khoảng thời gian">${RANGES.map(([m, l]) => `<button type="button" data-range="${m}">${l}</button>`).join('')}</div></div>
    <details class="mn-pick" ${localStorage.monPick === '0' ? '' : 'open'}><summary>${I('chev')}EC2 hiển thị <b class="mn-n"></b></summary><div class="mn-list"></div></details>
    <div class="mn-boxes"></div>
    <div class="mn-h"><b>SNS mới</b><span class="hint">3 ngày qua, từ CloudWatch Alarm</span></div>
    <div class="mn-sns"></div><div class="mn-tip" hidden></div>`;
  el.querySelector('.mn-pick').ontoggle = e => { localStorage.monPick = e.target.open ? '1' : '0'; };
  update();
}

function update() { head(); picker(); boxes(); alerts(); }

function head() {
  const { el, data: d, err, ctx: { esc, I } } = st;
  el.querySelector('.mn-at').innerHTML = `${err ? `<span class="mn-err">${esc(err)}</span>` : `Cập nhật ${hm(d.at)}`}<button class="icon-btn mn-re" data-act="refresh" title="Đọc lại từ AWS" aria-label="Đọc lại từ AWS">${I('reload')}</button>`;
  for (const b of el.querySelectorAll('[data-range]')) { const on = Number(b.dataset.range) === st.range; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
}

const shortId = i => st.data.instances.some(x => x !== i && x.name === i.name) ? ` · ${i.id.slice(-4)}` : '';
function picker() {
  const { el, data: { instances: l }, ctx: { esc } } = st;
  el.querySelector('.mn-n').textContent = `${l.filter(i => i.shown).length}/${l.length}`;
  const box = el.querySelector('.mn-list'), sig = JSON.stringify(l.map(i => [i.id, i.name, i.state, i.shown]));
  if (box.dataset.sig === sig) return; box.dataset.sig = sig;
  box.innerHTML = l.map(i => `<label class="${i.state === 'running' ? '' : 'off'}"><input type="checkbox" data-pick="${esc(i.id)}" ${i.shown ? 'checked' : ''}><span>${esc(i.name)}${shortId(i)}</span>${i.state === 'running' ? '' : '<small>tắt</small>'}</label>`).join('');
}

const windowOf = pts => { const end = pts.at(-1)?.[0]; return end ? pts.filter(p => p[0] > end - st.range * MIN) : []; };
function spark(i, k) {
  const pts = windowOf(i[k]); if (pts.length < 2 || st.range === 5) return '';
  const pc = k === 'cpu' || k === 'mem', top = Math.max(pc ? 10 : 1, Math.max(...pts.map(p => p[1])) * 1.15), t0 = pts[0][0], dt = pts.at(-1)[0] - t0;
  const xy = pts.map(([t, v]) => `${((t - t0) / dt * 100).toFixed(2)},${(23 - v / top * 21).toFixed(2)}`).join(' ');
  return `<svg class="mn-sp" viewBox="0 0 100 24" preserveAspectRatio="none" data-id="${i.id}" data-k="${k}" aria-hidden="true"><polygon points="0,24 ${xy} 100,24"/><polyline points="${xy}"/></svg>`;
}
const peak = (i, k) => { const p = windowOf(i[k]); return p.length > 1 && st.range > 5 ? `cao nhất ${FMT[k](Math.max(...p.map(x => x[1])))}` : ''; };
function gauge(i, k, label) {
  const v = i[k]?.at(-1)?.[1], c = 2 * Math.PI * 34, none = i[k] === null ? 'chưa có agent' : 'chưa có số';
  return `<div class="mn-g ${v >= HOT ? 'hot' : ''}"><svg viewBox="0 0 80 80" role="img" aria-label="${label} ${v === undefined ? none : pct(v)}"><circle cx="40" cy="40" r="34"/>${v === undefined ? '' : `<circle class="v" cx="40" cy="40" r="34" stroke-dasharray="${(c * Math.min(v, 100) / 100).toFixed(1)} ${c.toFixed(1)}"/>`}<text x="40" y="45.5">${v === undefined ? '–' : pct(v)}</text></svg>
    <b>${label}</b><small>${v === undefined ? none : peak(i, k)}</small>${v === undefined ? '' : spark(i, k)}</div>`;
}
const flow = (i, k, label) => { const v = i[k]?.at(-1)?.[1]; return `<div class="mn-f"><span>${label}</span>${v === undefined ? '<i></i>' : spark(i, k) || '<i></i>'}<b>${v === undefined ? '–' : rate(v)}</b></div>`; };

function boxes() {
  const { el, data: { instances: l, ec2Error }, ctx: { esc, I } } = st, on = l.filter(i => i.shown);
  tip();
  el.querySelector('.mn-boxes').innerHTML = ec2Error ? `<div class="err">Không đọc được EC2: ${esc(ec2Error.text)}</div>`
    : !l.length ? '<p class="hint">Account này không có EC2 nào.</p>' : !on.length ? '<p class="hint">Chưa chọn EC2 nào. Tick ở danh sách phía trên.</p>'
    : on.map(i => { const run = i.state === 'running', hot = ['cpu', 'mem'].filter(k => i[k]?.at(-1)?.[1] >= HOT).map(k => k === 'cpu' ? 'CPU' : 'RAM');
      return `<article class="mn-box ${hot.length ? 'hot' : ''} ${run ? '' : 'off'}"><header>${I('server')}<div><b title="${esc(i.id)}">${esc(i.name)}${shortId(i)}</b><small>${esc(i.type)}<span class="mn-st">${hot.length ? `${hot.join(', ')} cao` : run ? 'đang chạy' : i.state === 'stopped' ? 'đang tắt' : esc(i.state)}</span></small></div></header>
        ${!run ? '<p class="hint">Máy không chạy nên không có số.</p>' : !i.cpu ? '<p class="hint">Đang đọc số…</p>' : `<div class="mn-gs">${gauge(i, 'cpu', 'CPU')}${gauge(i, 'mem', 'RAM')}</div>${flow(i, 'in', 'Vào')}${flow(i, 'out', 'Ra')}`}</article>`; }).join('');
}

const promptOf = a => { const { data: { profile } } = st, l = a.last;
  return [`Kiểm tra cảnh báo CloudWatch "${a.alarm}" lúc ${hm(l.at)} ngày ${new Date(l.at).toLocaleDateString('vi-VN')} (SNS topic: ${a.topics.join(', ')}).`,
    l.desc && `Mô tả: ${l.desc}`, l.reason && `Nội dung: ${l.reason}`, l.metric && `Metric: ${l.metric}${l.dims.length ? ` (${l.dims.join(', ')})` : ''}`,
    a.state === 'OK' && `Đã hồi phục lúc ${when(a.changed)}.`,
    `\nChỉ đọc, dùng profile ${profile}, không thay đổi tài nguyên AWS. Tìm nguyên nhân, mức ảnh hưởng và đề xuất cách xử lý.`].filter(Boolean).join('\n'); };

function alerts() {
  const { el, open, data: { alerts: l, snsError }, ctx: { esc, I } } = st, box = el.querySelector('.mn-sns');
  const sig = JSON.stringify([l, snsError]); if (box.dataset.sig === sig || box.contains(document.activeElement)) return; box.dataset.sig = sig;
  box.innerHTML = snsError ? `<div class="err">Không đọc được cảnh báo: ${esc(snsError.text)}</div>` : !l.length ? '<p class="hint">Không có cảnh báo nào được đẩy vào SNS trong 3 ngày qua.</p>'
    : l.map((a, n) => { const bad = a.state === 'ALARM', x = a.last;
      return `<details class="mn-al ${bad ? 'bad' : ''}" data-al="${n}" ${open.has(a.alarm) ? 'open' : ''}><summary>${I(bad ? 'warn' : 'check')}<b>${esc(a.alarm)}</b>${x.at > st.seen ? '<span class="mn-new">mới</span>' : ''}
        <span class="mn-s">${bad ? 'đang báo động' : a.state === 'OK' ? `hồi phục ${when(a.changed)}` : 'thiếu dữ liệu'}</span>${a.fires.length > 1 ? `<span class="mn-x">${a.fires.length} lần</span>` : ''}<time>${when(x.at)}</time></summary>
        <div class="mn-b">${x.desc ? `<p>${esc(x.desc)}</p>` : ''}<p class="mn-why">${esc(x.reason)}</p>
        <div class="mn-tags">${a.topics.map(t => `<span class="chip">${esc(t)}</span>`).join('')}${x.metric ? `<span class="chip" title="${esc(x.dims.join('\n'))}">${esc(x.metric)}</span>` : ''}</div>
        <textarea class="text" rows="9" aria-label="Nội dung task">${esc(st.draft[a.alarm] ?? promptOf(a))}</textarea>
        <div class="mn-row"><button class="btn primary" data-act="task">${I('send')}Tạo task</button></div></div></details>`; }).join('');
  for (const d of box.querySelectorAll('details')) d.ontoggle = () => { const { alarm } = l[d.dataset.al]; d.open ? open.add(alarm) : open.delete(alarm); };
}

const alertOf = n => st.data.alerts[n.closest('[data-al]').dataset.al];
function onInput(e) { if (e.target.matches('.mn-al textarea')) st.draft[alertOf(e.target).alarm] = e.target.value; }

async function onChange(e) {
  const t = e.target, s = st;
  try {
    if (t.matches('.mn-prof') && t.value) { s.el.innerHTML = '<p class="hint">Đang đọc AWS…</p>'; s.data = null; s.seen = null; s.open.clear(); s.draft = {}; await save({ profile: t.value }); if (st === s) await load(); }
    if (t.dataset.pick) { const i = s.data.instances.find(x => x.id === t.dataset.pick); i.shown = t.checked; picker(); boxes(); await save({ pick: { [i.id]: t.checked } }); if (st === s && t.checked && i.state === 'running' && !i.cpu) await load(); }
  } catch (x) { if (st === s) { s.err = x.message; s.data?.at ? head() : s.el.innerHTML = `<div class="err">${s.ctx.esc(x.message)}</div>`; } }
}

async function onClick(e) {
  const b = e.target.closest('button'), s = st; if (!b) return;
  if (b.dataset.range) { s.range = Number(b.dataset.range); localStorage.monRange = s.range; head(); return boxes(); }
  if (b.dataset.act === 'refresh') return s.busy || load(true);
  if (b.dataset.act === 'task') { const a = alertOf(b), text = b.closest('.mn-b').querySelector('textarea').value.trim(); return text && s.ctx.task(`Kiểm tra cảnh báo ${a.alarm}`, text); }
  if (b.dataset.act === 'login') {
    s.login = true; s.err = ''; render();
    try { await s.ctx.api('/monitor/login', 'POST', { path: s.ctx.path, profile: s.data.profile }); } catch (x) { s.err = x.message; }
    s.login = false; if (st !== s) return; s.err ? render() : load();
  }
}

function tip(html, x, y) {
  const n = st.el?.querySelector('.mn-tip'); if (!n) return;
  n.hidden = !html; if (html) { n.textContent = html; n.style.left = `${x}px`; n.style.top = `${y}px`; }
}
function onHover(e) {
  const g = e.target.closest?.('.mn-sp'); if (!g) return tip();
  const i = st.data.instances.find(x => x.id === g.dataset.id), pts = windowOf(i[g.dataset.k]), r = g.getBoundingClientRect(), o = st.el.getBoundingClientRect();
  const at = pts[0][0] + (e.clientX - r.left) / r.width * (pts.at(-1)[0] - pts[0][0]), p = pts.reduce((a, b) => Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a);
  tip(`${hm(p[0])} · ${FMT[g.dataset.k](p[1])}`, r.left - o.left + (p[0] - pts[0][0]) / (pts.at(-1)[0] - pts[0][0]) * r.width, r.top - o.top);
}
