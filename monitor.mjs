import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const DB = new URL('./monitor.json', import.meta.url).pathname;
const HOUR = 3600e3, SPAN = 3 * HOUR, ALERT_SPAN = 72 * HOUR, TTL = 50e3, SHOWN_MAX = 100, SAMPLE_SEC = 60;

const loadAll = () => existsSync(DB) ? JSON.parse(readFileSync(DB)) : {};
const conf = path => ({ profile: '', pick: {}, seen: 0, ...loadAll()[path] });
const patch = (path, v) => writeFileSync(DB, JSON.stringify({ ...loadAll(), [path]: { ...conf(path), ...v } }, null, 1));

export const readProfiles = () => {
  const file = process.env.AWS_CONFIG_FILE || join(homedir(), '.aws/config');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split(/^\s*\[/m).slice(1).flatMap(sec => {
    const name = sec.match(/^(?:profile\s+)?([\w.@+-]+)\s*\]/)?.[1], role = sec.match(/^\s*sso_role_name\s*=\s*(\S+)/m)?.[1];
    if (!name || /^sso-session\s/.test(sec) || /power|admin/i.test(name)) return [];
    return (role ? /^(ReadOnly|ViewOnly)/i.test(role) : /(^|[-_])read(-?only)?$/i.test(name)) ? [name] : [];
  });
};

const fail = (code, message) => Object.assign(new Error(message), { code });
const cli = (profile, args, timeout = 30e3) => new Promise((ok, no) => {
  if (!readProfiles().includes(profile)) return no(fail('profile', 'Chỉ dùng được profile AWS chỉ đọc'));
  execFile('aws', [...args, '--profile', profile, '--output', 'json', '--no-cli-pager'], { timeout, maxBuffer: 64e6 }, (e, out, err) => {
    if (!e) return ok(out);
    if (e.code === 'ENOENT') return no(fail('cli', 'Chưa cài AWS CLI trên máy này'));
    if (/sso login|SSO.*(expired|invalid)|Error loading SSO Token|UnauthorizedSSOToken|token.*expired/is.test(err)) return no(fail('login', 'Phiên đăng nhập AWS SSO đã hết hạn'));
    if (/ForbiddenException|No access/i.test(err)) return no(fail('denied', `Profile ${profile} không có quyền vào account này`));
    no(fail('aws', e.killed ? 'AWS không phản hồi kịp' : err.trim().split('\n').pop().slice(0, 300) || e.message));
  });
});
const aws = async (...a) => JSON.parse(await cli(...a));

const memo = new Map();
const cached = (key, load) => {
  const hit = memo.get(key); if (hit && Date.now() - hit.at < TTL) return hit.p;
  for (const [k, v] of memo) if (Date.now() - v.at >= TTL) memo.delete(k);
  const p = load(); memo.set(key, { at: Date.now(), p }); p.catch(() => memo.delete(key)); return p;
};
const forget = profile => { for (const k of memo.keys()) if (k.split('|')[1] === profile) memo.delete(k); };
const since = ms => new Date(Date.now() - ms).toISOString();

const instances = profile => cached(`ec2|${profile}`, async () => (await aws(profile, ['ec2', 'describe-instances', '--query',
  'Reservations[].Instances[].{id:InstanceId,type:InstanceType,state:State.Name,detail:Monitoring.State,name:Tags[?Key==`Name`]|[0].Value}']))
  .filter(i => i.state !== 'terminated').map(i => ({ ...i, name: i.name || i.id }))
  .sort((a, b) => (b.state === 'running') - (a.state === 'running') || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)));

const memDims = profile => cached(`mem|${profile}`, async () => {
  const out = {};
  for (const { Dimensions: d } of (await aws(profile, ['cloudwatch', 'list-metrics', '--namespace', 'CWAgent', '--metric-name', 'mem_used_percent', '--recently-active', 'PT3H'])).Metrics) {
    const id = d.find(x => x.Name === 'InstanceId')?.Value;
    if (id && !(out[id]?.length <= d.length)) out[id] = d;
  }
  return out;
});

const metrics = async (profile, list) => {
  if (!list.length) return {};
  const mem = await memDims(profile);
  return cached(`metrics|${profile}|${list.map(i => i.id).join()}`, async () => {
    const q = (Id, Namespace, MetricName, Dimensions, Period, Stat) => ({ Id, MetricStat: { Metric: { Namespace, MetricName, Dimensions }, Period, Stat } });
    const queries = list.flatMap((i, n) => { const dim = [{ Name: 'InstanceId', Value: i.id }], p = i.detail === 'enabled' ? 60 : 300;
      return [q(`cpu${n}`, 'AWS/EC2', 'CPUUtilization', dim, p, 'Average'), q(`in${n}`, 'AWS/EC2', 'NetworkIn', dim, p, 'Average'), q(`out${n}`, 'AWS/EC2', 'NetworkOut', dim, p, 'Average'),
        ...(mem[i.id] ? [q(`mem${n}`, 'CWAgent', 'mem_used_percent', mem[i.id], 60, 'Average')] : [])]; });
    const { MetricDataResults: rs } = await aws(profile, ['cloudwatch', 'get-metric-data', '--start-time', since(SPAN), '--end-time', since(0), '--scan-by', 'TimestampAscending', '--metric-data-queries', JSON.stringify(queries)]);
    const got = {}; for (const r of rs) (got[r.Id] ||= []).push(...r.Timestamps.map((t, k) => [Date.parse(t), r.Values[k]]));
    return Object.fromEntries(list.map((i, n) => { const rate = k => (got[k + n] || []).map(([t, v]) => [t, v / SAMPLE_SEC]);
      return [i.id, { cpu: got[`cpu${n}`] || [], mem: mem[i.id] ? got[`mem${n}`] || [] : null, in: rate('in'), out: rate('out') }]; }));
  });
};

const message = h => { try { const d = JSON.parse(h.HistoryData), p = JSON.parse(d.publishedMessage);
  return { topic: d.notificationResource, m: JSON.parse(p.default) }; } catch { return null; } };
const alerts = profile => cached(`alerts|${profile}`, async () => {
  const items = (await aws(profile, ['cloudwatch', 'describe-alarm-history', '--history-item-type', 'Action', '--alarm-types', 'MetricAlarm', 'CompositeAlarm', '--start-date', since(ALERT_SPAN), '--max-items', '400'])).AlarmHistoryItems;
  const by = new Map();
  for (const h of items) {
    const x = message(h); if (!/^arn:aws[\w-]*:sns:/.test(x?.topic || '')) continue;
    const at = Date.parse(x.m.StateChangeTime) || Date.parse(h.Timestamp), a = by.get(h.AlarmName) || { alarm: h.AlarmName, topics: [], fires: [], state: x.m.NewStateValue, changed: at, last: null };
    by.set(h.AlarmName, a);
    const topic = x.topic.split(':').pop(); if (!a.topics.includes(topic)) a.topics.push(topic);
    if (at > a.changed) Object.assign(a, { changed: at, state: x.m.NewStateValue });
    if (x.m.NewStateValue !== 'ALARM') continue;
    if (!a.fires.includes(at)) a.fires.push(at);
    if (!a.last || at > a.last.at) { const t = x.m.Trigger || {};
      a.last = { at, desc: x.m.AlarmDescription || '', reason: x.m.NewStateReason || '', metric: t.MetricName ? `${t.Namespace}/${t.MetricName}` : '', dims: (t.Dimensions || []).map(d => `${d.name}=${d.value}`) }; }
  }
  const list = [...by.values()].filter(a => a.last).sort((a, b) => b.last.at - a.last.at);
  if (list.length) {
    const now = await aws(profile, ['cloudwatch', 'describe-alarms', '--alarm-types', 'MetricAlarm', 'CompositeAlarm', '--alarm-names', ...list.slice(0, 100).map(a => a.alarm)]);
    for (const x of [...now.MetricAlarms, ...now.CompositeAlarms]) Object.assign(by.get(x.AlarmName), { state: x.StateValue, changed: Date.parse(x.StateTransitionedTimestamp || x.StateUpdatedTimestamp) });
  }
  return list.map(a => ({ ...a, fires: a.fires.sort((x, y) => y - x) }));
});

const chosen = (c, i) => c.pick[i.id] ?? i.state === 'running';
const profileOf = (path, hints) => { const all = readProfiles(), c = conf(path); return [c.profile, ...hints].find(p => all.includes(p)) || ''; };

export const monitorView = async (path, hints, fresh) => {
  const c = conf(path), profile = profileOf(path, hints), base = { profile, profiles: readProfiles(), seen: c.seen };
  if (!profile) return base;
  if (fresh) forget(profile);
  const [ec2, sns] = await Promise.allSettled([
    instances(profile).then(async list => { const shown = list.filter(i => chosen(c, i)), m = await metrics(profile, shown.filter(i => i.state === 'running').slice(0, SHOWN_MAX));
      return list.map(i => ({ ...i, shown: shown.includes(i), ...m[i.id] })); }),
    alerts(profile)]);
  const err = r => r.status === 'rejected' ? { code: r.reason.code || 'aws', text: r.reason.message } : null, both = err(ec2) || err(sns);
  if (both && ['login', 'denied', 'cli'].includes(both.code)) return { ...base, error: both };
  return { ...base, at: Date.now(), instances: ec2.value || [], ec2Error: err(ec2), alerts: sns.value || [], snsError: err(sns) };
};
export const monitorCount = async (path, hints) => {
  const profile = profileOf(path, hints); if (!profile) return 0;
  const { seen } = conf(path); return (await alerts(profile)).filter(a => a.last.at > seen).length;
};
export const monitorSet = (path, b) => {
  if (b.profile !== undefined) { if (!readProfiles().includes(b.profile)) return { error: 'Chỉ dùng được profile AWS chỉ đọc' }; patch(path, { profile: b.profile, pick: {}, seen: 0 }); }
  if (b.pick !== undefined) { const ks = Object.entries(b.pick || {}); if (!ks.length || ks.length > 500 || ks.some(([k, v]) => !/^i-[\da-f]{8,17}$/.test(k) || typeof v !== 'boolean')) return { error: 'EC2 không hợp lệ' };
    patch(path, { pick: { ...conf(path).pick, ...b.pick } }); }
  if (b.seen !== undefined) { if (!Number.isFinite(b.seen)) return { error: 'Thời điểm không hợp lệ' }; patch(path, { seen: b.seen }); }
  return { ok: true };
};

const logins = new Map();
export const monitorLogin = profile => {
  if (!logins.has(profile)) logins.set(profile, cli(profile, ['sso', 'login'], 180e3).finally(() => { logins.delete(profile); forget(profile); }));
  return logins.get(profile);
};
