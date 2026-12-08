import { mapView } from '/aws-map.js';

const QUICK = [['staging', 'staging'], ['production', 'master'], ['dev', 'develop']];
let st = {};

const age = d => d === null ? 'chưa đồng bộ lần nào' : d < 1 / 24 ? 'vừa xong' : d < 1 ? `${Math.round(d * 24)} giờ trước` : `${Math.floor(d)} ngày trước`;

export function mount(el, ctx) {
  st = { el, ctx, env: null, data: null, form: null, err: '' };
  el.onclick = onClick; el.onsubmit = onSubmit;
  el.innerHTML = '<p class="hint">Đang tải…</p>';
  load();
}

const DEMO = {
  staging: { branch: 'staging', meta: { account: '123456789012', profile: 'demo-stg-read', regions: ['ap-northeast-1'], filter: { tag: 'Env=stg' }, lastSync: new Date(Date.now() - 9 * 864e5).toISOString(), staleAfterDays: 7 } },
  production: { branch: 'master', diff: { since: new Date(Date.now() - 3 * 864e5).toISOString(), resources: { added: ['ecs/admin', 'sqs/demo-jobs'], removed: ['ec2/old-bastion'], changed: ['rds/demo-db-writer'] }, routes: { added: ['admin.example.com'], removed: [], changed: [] } }, meta: { account: '210987654321', profile: 'demo-prd-read', regions: ['ap-northeast-1'], filter: {}, lastSync: new Date(Date.now() - 2 * 36e5).toISOString(), staleAfterDays: 7 },
    resources: {
      cloudfront: [{ id: 'E2DEMO123', name: 'cdn.example.com', info: 'PriceClass_200' }], waf: [{ id: 'demo-webacl', name: 'demo-web-acl', info: '6 managed rules' }],
      route53: [{ id: 'Z0DEMO', name: 'example.com', info: '14 records' }], acm: [{ id: 'cert-1', name: '*.example.com', info: 'ISSUED' }],
      vpc: [{ id: 'vpc-0a1', name: 'demo-prd', cidr: '10.0.0.0/16' }],
      subnet: [{ id: 'subnet-pub-a', name: 'public-a', vpc: 'vpc-0a1', az: 'ap-northeast-1a' }, { id: 'subnet-pub-c', name: 'public-c', vpc: 'vpc-0a1', az: 'ap-northeast-1c' },
        { id: 'subnet-pri-a', name: 'private-a', vpc: 'vpc-0a1', az: 'ap-northeast-1a' }, { id: 'subnet-pri-c', name: 'private-c', vpc: 'vpc-0a1', az: 'ap-northeast-1c' }],
      nat: [{ id: 'nat-a', name: 'nat-a', subnet: 'subnet-pub-a' }, { id: 'nat-c', name: 'nat-c', subnet: 'subnet-pub-c' }],
      alb: [{ id: 'app/demo-alb', name: 'demo-alb', vpc: 'vpc-0a1', az: ['ap-northeast-1a', 'ap-northeast-1c'], info: 'HTTPS :443' }],
      ecs: [{ id: 'web-a', name: 'api (task 1)', subnet: 'subnet-pri-a', info: '1 vCPU · 2 GB' }, { id: 'web-c', name: 'api (task 2)', subnet: 'subnet-pri-c', info: '1 vCPU · 2 GB' }, { id: 'admin', name: 'admin', subnet: 'subnet-pri-c', info: '0.5 vCPU · 1 GB' }],
      rds: [{ id: 'demo-db-writer', name: 'demo-db (writer)', subnet: 'subnet-pri-a', class: 'db.t4g.medium' }, { id: 'demo-db-reader', name: 'demo-db (reader)', subnet: 'subnet-pri-c', class: 'db.t4g.medium' }],
      elasticache: [{ id: 'demo-redis', name: 'demo-redis', subnet: 'subnet-pri-a', class: 'cache.t4g.small' }],
      s3: [{ id: 'demo-assets', name: 'demo-assets', info: 'OAC · private' }, { id: 'demo-logs', name: 'demo-logs' }],
      sqs: [{ id: 'demo-jobs', name: 'demo-jobs', info: 'Standard' }], secretsmanager: [{ id: 'demo/app', name: 'demo/app' }],
      securitygroup: [{ id: 'sg-alb', name: 'alb-sg', vpc: 'vpc-0a1' }, { id: 'sg-app', name: 'app-sg', vpc: 'vpc-0a1' }, { id: 'sg-db', name: 'db-sg', vpc: 'vpc-0a1' }],
      reservedinstance: [{ id: 'ri-1', name: 'db.t4g.medium × 2', info: 'còn 8 tháng' }] },
    edges: [['route53/Z0DEMO', 'cloudfront/E2DEMO123'], ['waf/demo-webacl', 'cloudfront/E2DEMO123'], ['cloudfront/E2DEMO123', 'alb/app/demo-alb'], ['cloudfront/E2DEMO123', 's3/demo-assets'],
      ['alb/app/demo-alb', 'ecs/web-a'], ['alb/app/demo-alb', 'ecs/web-c'], ['ecs/web-a', 'rds/demo-db-writer'], ['ecs/web-c', 'rds/demo-db-writer'], ['ecs/web-a', 'elasticache/demo-redis'],
      ['ecs/web-c', 'sqs/demo-jobs'], ['alb/app/demo-alb', 'ecs/admin'], ['ecs/admin', 'rds/demo-db-reader'], ['rds/demo-db-writer', 'rds/demo-db-reader']].map(([from, to]) => ({ from, to })),
    routes: [
      { name: 'api.example.com', desc: 'API cho app', hops: [{ ref: 'route53/Z0DEMO', note: 'A alias → CloudFront' }, { ref: 'cloudfront/E2DEMO123', note: 'behavior /* → ALB' }, { ref: 'waf/demo-webacl' },
        { ref: 'alb/app/demo-alb', note: 'rule host=api.*' }, [{ ref: 'ecs/web-a' }, { ref: 'ecs/web-c' }], [{ ref: 'rds/demo-db-writer' }, { ref: 'elasticache/demo-redis' }, { ref: 'sqs/demo-jobs' }]] },
      { name: 'admin.example.com', desc: 'Trang quản trị', hops: [{ ref: 'route53/Z0DEMO', note: 'A alias → ALB' }, { ref: 'alb/app/demo-alb', note: 'rule host=admin.* · chỉ IP văn phòng' }, { ref: 'ecs/admin' }, { ref: 'rds/demo-db-reader', note: 'chỉ đọc' }] },
      { name: 'cdn.example.com/assets/*', desc: 'File tĩnh', hops: [{ ref: 'route53/Z0DEMO' }, { ref: 'cloudfront/E2DEMO123', note: 'behavior /assets/* → S3 (OAC)' }, { ref: 's3/demo-assets' }] }],
    notes: [{ date: '2026-12-01', text: 'Ví dụ: RDS reader ít truy vấn, cân nhắc gỡ' }] },
};
const demoView = env => { const name = DEMO[env] ? env : 'production', e = DEMO[name], ageDays = (Date.now() - Date.parse(e.meta.lastSync)) / 864e5;
  const full = n => { const d = DEMO[n], a = (Date.now() - Date.parse(d.meta.lastSync)) / 864e5; return { resources: {}, edges: [], routes: [], notes: [], layout: {}, ...d, ageDays: a, stale: a > d.meta.staleAfterDays }; };
  return { branch: 'master', env: name, envs: Object.keys(DEMO).map(n => ({ name: n, branch: DEMO[n].branch, stale: full(n).stale })), data: { ...full(name), ageDays } }; };

function load(env) {
  const { el, ctx } = st;
  if (new URLSearchParams(location.search).get('demo') === 'aws') { st.data = demoView(env); st.env = st.data.env; return render(); }
  ctx.api(`/aws?${new URLSearchParams({ path: ctx.path, ...(env ? { env } : {}) })}`)
    .then(d => { if (st.el !== el) return; st.data = d; st.env = d.env; render(); })
    .catch(e => { el.innerHTML = `<div class="err">${ctx.esc(e.message)}</div>`; });
}

function render() {
  const { data, form, ctx: { esc, I } } = st;
  st.map?.destroy(); st.map = null;
  if (!data) return;
  if (form) return st.el.innerHTML = formHtml();
  if (!data.envs.length) return st.el.innerHTML = `<div class="aws-empty">
    <div class="hero-mark">${I('cloud')}</div><b>Project chưa có snapshot AWS</b>
    <p>Khởi tạo từng môi trường (staging, production…) và gắn với nhánh git tương ứng. Profile, account, region do Claude tự xác định khi đồng bộ. Dữ liệu chỉ lưu trên máy này.</p>
    <button class="btn primary" data-act="new">${I('plus')}Khởi tạo</button></div>`;
  const e = data.data, m = e.meta;
  const tabs = data.envs.map(x => `<button type="button" data-env="${esc(x.name)}" class="${x.name === st.env ? 'on' : ''}"><i class="aws-dot ${x.stale ? 'stale' : 'fresh'}"></i>${esc(x.name)}${x.branch ? `<small>${I('branch')}${esc(x.branch)}</small>` : ''}</button>`).join('');
  const row = (k, v) => `<dt>${k}</dt><dd>${v || '<span class="hint">—</span>'}</dd>`;
  const res = Object.entries(e.resources).filter(([, l]) => l?.length);
  st.el.innerHTML = `<div class="aws-top"><div class="seg aws-tabs">${tabs}</div><button class="btn" data-act="new">${I('plus')}Môi trường</button></div>
    <div class="aws-banner ${e.stale ? 'stale' : ''}">${I('cloud')}<span>Dữ liệu local · ${m.lastSync ? `cập nhật ${esc(new Date(m.lastSync).toLocaleString('vi-VN'))} (${age(e.ageDays)})` : age(null)}${e.stale ? ' · có thể đã cũ, đồng bộ bằng profile chỉ đọc để lấy mới nhất' : ''}</span></div>
    ${diffHtml(e.diff, esc)}
    <div class="aws-card">
      <dl class="aws-meta">${row('Nhánh git', e.branch && `<code>${esc(e.branch)}</code>`)}${row('Account', m.account && `<code>${esc(m.account)}</code>`)}${row('Profile', m.profile && `<code>${esc(m.profile)}</code>`)}
        ${row('Region', m.regions.map(r => `<code>${esc(r)}</code>`).join(' '))}${row('Tag lọc', m.filter?.tag && `<code>${esc(m.filter.tag)}</code>`)}${row('Coi là cũ sau', `${m.staleAfterDays} ngày`)}</dl>
      <div class="aws-acts"><button class="btn primary" data-act="sync" title="Mở session Claude để lấy hạ tầng mới nhất bằng profile chỉ đọc">${I('cloud')}Đồng bộ</button><button class="btn" data-act="edit">${I('edit')}Sửa</button><button class="btn stop" data-act="del">Xoá</button></div>
    </div>
    <div class="aws-card aws-wide"><div class="aws-res"><b>Tài nguyên</b>${res.map(([k, l]) => `<button type="button" class="chip" data-type="${esc(k)}" title="Xem danh sách">${esc(k)} <b>${l.length}</b></button>`).join('')}</div>${res.length ? '<div class="aws-flows"></div><div class="aws-map"></div><p class="hint">Kéo để di chuyển · lăn để zoom · nhấp đúp để vừa khung · bấm vào tài nguyên để xem chi tiết</p>' : '<p class="hint">Chưa có tài nguyên. Đồng bộ để lấy dữ liệu từ AWS.</p>'}</div>
    ${e.notes.length ? `<div class="aws-card"><b>Ghi chú</b><ul>${e.notes.map(n => `<li><code>${esc(n.date || '')}</code> ${esc(n.text || '')}</li>`).join('')}</ul></div>` : ''}`;
  const host = st.el.querySelector('.aws-map'); if (host) { st.map = mapView(host, e, esc); flows(); }
}

function diffHtml(d, esc) {
  if (!d) return '';
  const part = (label, c) => { const ls = [['+', 'add', c.added], ['−', 'del', c.removed], ['~', 'chg', c.changed]].filter(x => x[2].length);
    return `<div class="ad-row"><b>${label}</b>${ls.length ? ls.map(([s, k, l]) => `<span class="ad-${k}">${s}${l.length}</span><span class="ad-list">${l.slice(0, 12).map(esc).join(', ')}${l.length > 12 ? ` … +${l.length - 12}` : ''}</span>`).join('') : '<span class="hint">không đổi</span>'}</div>`; };
  return `<div class="aws-card aws-diff"><b>Thay đổi so với lần đồng bộ trước (${esc(new Date(d.since).toLocaleString('vi-VN'))})</b>${part('Tài nguyên', d.resources)}${part('Luồng request', d.routes)}</div>`;
}

function formHtml() {
  const { form, err, ctx: { esc } } = st, v = form.v;
  const f = (label, html, hint = '') => `<label class="aws-f"><span>${label}</span>${html}${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  const inp = (n, ph = '', extra = '') => `<input class="text" name="${n}" value="${esc(v[n] ?? '')}" placeholder="${ph}" autocomplete="off" spellcheck="false" ${extra}>`;
  return `<form class="aws-card aws-form">
    <b>${form.rename ? `Sửa môi trường ${esc(form.rename)}` : 'Khởi tạo môi trường'}</b>
    ${f('Tên môi trường', `${inp('name', 'staging', 'required')}<div class="aws-quick">${QUICK.map(([n, b]) => `<button type="button" class="chip" data-pick="${n}" data-branch="${b}">${n}</button>`).join('')}</div>`)}
    ${f('Nhánh git', inp('branch', 'master'), 'Agent đang ở nhánh này sẽ dùng snapshot của môi trường này')}
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
    <div class="aws-acts"><button type="button" class="btn" data-act="cancel">Huỷ</button><button class="btn primary">Lưu</button></div>
  </form>`;
}

function flows() {
  const { map, ctx: { esc } } = st, box = st.el.querySelector('.aws-flows'), rs = map.routes;
  if (!rs.length) return box.innerHTML = '<p class="hint">Snapshot chưa có luồng request. Bấm Đồng bộ để Claude tách luồng theo từng domain/path đầu vào.</p>';
  const i = Math.min(st.route ?? 0, rs.length - 1), r = rs[i];
  map.setRoute(i);
  box.innerHTML = `<div class="af-list">${rs.map((x, k) => `<button type="button" data-route="${k}" class="${k === i ? 'on' : ''}" style="--c:${x.color}"><i></i><b>${esc(x.name)}</b>${x.desc ? `<small>${esc(x.desc)}</small>` : ''}</button>`).join('')}<button type="button" data-route="-1" class="${r ? '' : 'on'}" style="--c:#8b9bb4"><i></i><b>Toàn bộ hạ tầng</b></button></div>
    ${r ? `<ol class="af-steps" style="--c:${r.color}"><li><span>VÀO</span><b>${esc(r.name)}</b></li>${r.steps.map((s, k) => `<li class="${s.nodes.length ? '' : 'miss'}"><span>${k + 1}${k === r.steps.length - 1 ? ' · ĐÍCH' : ''}</span><b>${s.labels.map(esc).join(' / ')}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}</li>`).join('')}</ol>` : ''}`;
}

const syncPrompt = (env, e) => `Đồng bộ snapshot hạ tầng AWS cho môi trường "${env}"${e.branch ? ` (nhánh git "${e.branch}")` : ''} của project này.

- Tự xác định profile AWS chỉ đọc, account và region của môi trường này theo cấu hình và skill AWS sẵn có. Chỉ dùng thao tác đọc (describe/list/get), không thay đổi tài nguyên nào.
- Thông tin đã biết từ lần trước (có thể trống): ${JSON.stringify({ account: e.meta.account, profile: e.meta.profile, regions: e.meta.regions, filter: e.meta.filter })}
- Lấy các tài nguyên thuộc môi trường này: VPC, subnet, internet/NAT gateway, security group, ALB/NLB và target group, ECS cluster/service, EC2, Auto Scaling, Lambda, RDS/Aurora, ElastiCache, S3, CloudFront, WAF, Route 53, ACM, SQS, SNS, Secrets Manager (chỉ tên), Reserved Instances. Loại nào không có thì bỏ qua.
- Không ghi secret, giá trị biến môi trường hay nội dung parameter.
- \`edges\` nối tài nguyên theo luồng traffic và phụ thuộc (CloudFront → ALB → ECS → RDS…), id dạng \`<loại>/<id>\`.
- \`routes\`: mỗi request đầu vào là một luồng riêng, tách theo domain/path (ví dụ api.stg…, admin.stg…, cdn…), lấy từ Route 53 record, CloudFront behavior, ALB listener rule. \`hops\` liệt kê lần lượt các chặng từ DNS tới đích cuối (Route 53 → CloudFront → WAF → ALB → service → DB/cache/queue…), mỗi chặng \`{"ref":"<loại>/<id>","note":"rule/điều kiện ở chặng này"}\`; chặng có nhiều tài nguyên song song (nhiều task, nhiều đích) thì dùng mảng các chặng.
- \`notes\` ghi điểm đáng chú ý (rủi ro, cấu hình lệch, chi phí).

Kết thúc câu trả lời bằng đúng một block theo mẫu sau, JSON hợp lệ:

\`\`\`aws-snapshot
{"meta":{"account":"","profile":"","regions":[],"filter":{}},"resources":{"<loại>":[{"id":"","name":"","az":"","vpc":"","subnet":"","info":""}]},"edges":[{"from":"<loại>/<id>","to":"<loại>/<id>"}],"routes":[{"name":"api.stg.example.com","desc":"API","hops":[{"ref":"route53/<id>"},{"ref":"alb/<id>","note":"rule host=api.*"},[{"ref":"ecs/<id>"}],[{"ref":"rds/<id>"},{"ref":"elasticache/<id>"}]]}],"notes":[{"date":"YYYY-MM-DD","text":""}]}
\`\`\``;

const formValues = () => Object.fromEntries(new FormData(st.el.querySelector('form')));

function onClick(ev) {
  const b = ev.target.closest('button'); if (!b) return;
  const { data, ctx } = st;
  if (b.dataset.env) return load(b.dataset.env);
  if (b.dataset.type) return st.map?.showList(b.dataset.type);
  if (b.dataset.route) { st.route = Number(b.dataset.route); return flows(); }
  if (b.dataset.pick) { const q = n => st.el.querySelector(`form [name=${n}]`); q('name').value = b.dataset.pick; if (!q('branch').value) q('branch').value = b.dataset.branch; return; }
  const act = b.dataset.act;
  if (act === 'new') { st.form = { v: {} }; st.err = ''; return render(); }
  if (act === 'edit') { st.form = { rename: st.env, v: { name: st.env, branch: data.data.branch } }; st.err = ''; return render(); }
  if (act === 'sync') return ctx.sync(st.env, syncPrompt(st.env, data.data));
  if (act === 'cancel') { st.form = null; return render(); }
  if (act === 'del' && confirm(`Xoá môi trường "${st.env}" cùng snapshot của nó?`))
    ctx.api('/aws/env', 'DELETE', { path: ctx.path, name: st.env }).then(d => { st.data = d; st.env = d.env; render(); }).catch(e => alert(e.message));
}

function onSubmit(ev) {
  ev.preventDefault();
  const { ctx, form } = st, v = formValues();
  form.v = v;
  ctx.api('/aws/env', 'POST', { path: ctx.path, rename: form.rename, name: v.name, branch: v.branch })
    .then(d => { st.form = null; st.data = d; st.env = d.env; render(); })
    .catch(e => { st.err = e.message; render(); });
}
