const QUICK = [['staging', 'staging'], ['production', 'master'], ['dev', 'develop']];
let st = {};

const age = d => d === null ? 'chưa đồng bộ lần nào' : d < 1 / 24 ? 'vừa xong' : d < 1 ? `${Math.round(d * 24)} giờ trước` : `${Math.floor(d)} ngày trước`;

export function mount(el, ctx) {
  st = { el, ctx, env: null, data: null, form: null, err: '' };
  el.onclick = onClick; el.onsubmit = onSubmit;
  el.innerHTML = '<p class="hint">Đang tải…</p>';
  load();
}

function load(env) {
  const { el, ctx } = st;
  ctx.api(`/aws?${new URLSearchParams({ path: ctx.path, ...(env ? { env } : {}) })}`)
    .then(d => { if (st.el !== el) return; st.data = d; st.env = d.env; render(); })
    .catch(e => { el.innerHTML = `<div class="err">${ctx.esc(e.message)}</div>`; });
}

function render() {
  const { data, form, ctx: { esc, I } } = st;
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
    <div class="aws-card">
      <dl class="aws-meta">${row('Nhánh git', e.branch && `<code>${esc(e.branch)}</code>`)}${row('Account', m.account && `<code>${esc(m.account)}</code>`)}${row('Profile', m.profile && `<code>${esc(m.profile)}</code>`)}
        ${row('Region', m.regions.map(r => `<code>${esc(r)}</code>`).join(' '))}${row('Tag lọc', m.filter?.tag && `<code>${esc(m.filter.tag)}</code>`)}${row('Coi là cũ sau', `${m.staleAfterDays} ngày`)}</dl>
      <div class="aws-acts"><button class="btn primary" data-act="sync" title="Mở session Claude để lấy hạ tầng mới nhất bằng profile chỉ đọc">${I('cloud')}Đồng bộ</button><button class="btn" data-act="edit">${I('edit')}Sửa</button><button class="btn stop" data-act="del">Xoá</button></div>
    </div>
    <div class="aws-card"><b>Tài nguyên</b>${res.length ? `<div class="aws-res">${res.map(([k, l]) => `<span class="chip">${esc(k)} <b>${l.length}</b></span>`).join('')}</div>` : '<p class="hint">Chưa có tài nguyên. Đồng bộ để lấy dữ liệu từ AWS.</p>'}</div>
    ${e.notes.length ? `<div class="aws-card"><b>Ghi chú</b><ul>${e.notes.map(n => `<li><code>${esc(n.date || '')}</code> ${esc(n.text || '')}</li>`).join('')}</ul></div>` : ''}`;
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

const syncPrompt = (env, e) => `Đồng bộ snapshot hạ tầng AWS cho môi trường "${env}"${e.branch ? ` (nhánh git "${e.branch}")` : ''} của project này.

- Tự xác định profile AWS chỉ đọc, account và region của môi trường này theo cấu hình và skill AWS sẵn có. Chỉ dùng thao tác đọc (describe/list/get), không thay đổi tài nguyên nào.
- Thông tin đã biết từ lần trước (có thể trống): ${JSON.stringify({ account: e.meta.account, profile: e.meta.profile, regions: e.meta.regions, filter: e.meta.filter })}
- Lấy các tài nguyên thuộc môi trường này: VPC, subnet, internet/NAT gateway, security group, ALB/NLB và target group, ECS cluster/service, EC2, Auto Scaling, Lambda, RDS/Aurora, ElastiCache, S3, CloudFront, WAF, Route 53, ACM, SQS, SNS, Secrets Manager (chỉ tên), Reserved Instances. Loại nào không có thì bỏ qua.
- Không ghi secret, giá trị biến môi trường hay nội dung parameter.
- \`edges\` nối tài nguyên theo luồng traffic và phụ thuộc (CloudFront → ALB → ECS → RDS…), id dạng \`<loại>/<id>\`.
- \`notes\` ghi điểm đáng chú ý (rủi ro, cấu hình lệch, chi phí).

Kết thúc câu trả lời bằng đúng một block theo mẫu sau, JSON hợp lệ:

\`\`\`aws-snapshot
{"meta":{"account":"","profile":"","regions":[],"filter":{}},"resources":{"<loại>":[{"id":"","name":"","az":"","vpc":"","subnet":"","info":""}]},"edges":[{"from":"<loại>/<id>","to":"<loại>/<id>"}],"notes":[{"date":"YYYY-MM-DD","text":""}]}
\`\`\``;

const formValues = () => Object.fromEntries(new FormData(st.el.querySelector('form')));

function onClick(ev) {
  const b = ev.target.closest('button'); if (!b) return;
  const { data, ctx } = st;
  if (b.dataset.env) return load(b.dataset.env);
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
