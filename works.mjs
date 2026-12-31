import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const FILE = new URL('./works.json', import.meta.url).pathname;
const MAX = 100, TITLE = 200, SHORT = 200, CROWDED = 30, LEN = { memory: 8000, progress: 200 };
const STATUS = ['todo', 'doing', 'done'], KINDS = ['fact', 'template', 'rule'];
const CTX = /\s*<work-context>[\s\S]*?(<\/work-context>|$)/g;
const noTag = s => String(s ?? '').replace(/<\/?work-context/gi, '');
const oneLine = s => noTag(s).replace(/\s+/g, ' ').trim();
const clean = (s, n) => oneLine(s).slice(0, n);
const verbatim = s => noTag(s).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/^\n+/, '').trimEnd();
const isEmpty = w => !w.sessions.length && !w.memory.length && !w.progress.length;

export const loadWorks = () => existsSync(FILE) ? JSON.parse(readFileSync(FILE)) : {};
const saveWorks = ws => writeFileSync(FILE, JSON.stringify(ws, null, 1));
export const stripCtx = t => t.replace(CTX, '');
export const viewWork = ({ seen, seq, gone, since, ...w }) => w;
export const worksOf = path => Object.values(loadWorks()).filter(w => w.path === path).map(viewWork);
export const workOfSid = sid => sid ? Object.values(loadWorks()).find(w => w.sessions.includes(sid)) : undefined;

const blank = (path, title) => ({ id: randomUUID(), path, title: clean(title, 80) || 'Đầu việc mới', auto: true, created: Date.now(), updated: Date.now(), rev: 1, seq: 0, sessions: [], memory: [], progress: [], seen: {} });
export const createWork = (path, title) => { const w = blank(path, title); saveWorks({ ...loadWorks(), [w.id]: w }); return w; };

export const joinWork = (id, sid, rev) => { const ws = loadWorks(), w = ws[id]; if (!w) return;
  if (!w.sessions.includes(sid)) { w.sessions.push(sid); w.updated = Date.now(); delete w.done; }
  if (rev) w.seen[sid] = rev;
  saveWorks(ws); };

export const forgetSeen = (id, sid) => { const ws = loadWorks(), w = ws[id]; if (w?.seen[sid] === undefined) return; delete w.seen[sid]; saveWorks(ws); };

export const nameWork = (id, title) => { const ws = loadWorks(), w = ws[id]; if (!w?.auto) return; w.title = clean(title, 80); delete w.auto; saveWorks(ws); };

export const pruneWork = id => { const ws = loadWorks(); if (!ws[id] || !isEmpty(ws[id])) return; delete ws[id]; saveWorks(ws); };

export const deleteWork = id => { const ws = loadWorks(); if (!Object.hasOwn(ws, id)) return false; delete ws[id]; saveWorks(ws); return true; };

export const moveSession = (path, sid, to, title) => { const ws = loadWorks();
  if (to === 'new') { const w = blank(path, title); delete w.auto; ws[w.id] = w; to = w.id; }
  if (to && ws[to]?.path !== path) return { error: 'Không tìm thấy đầu việc' };
  for (const w of Object.values(ws)) { if (w.id === to || !w.sessions.includes(sid)) continue;
    w.sessions = w.sessions.filter(s => s !== sid); delete w.seen[sid]; if (isEmpty(w)) delete ws[w.id]; }
  if (to && !ws[to].sessions.includes(sid)) { ws[to].sessions.push(sid); ws[to].updated = Date.now(); }
  saveWorks(ws); return { id: to || null }; };

export const patchWork = (id, patch, by) => {
  const ws = loadWorks(), w = Object.hasOwn(ws, id ?? '') && ws[id]; if (!w) return { error: 'Không tìm thấy đầu việc' };
  const errors = [], saved = [], count = { memory: 0, progress: 0 }, now = Date.now(), seen = w.seen[by], rev = w.rev + 1;
  w.since ??= w.rev; w.gone ||= [];
  for (const key of ['memory', 'progress']) for (const raw of (Array.isArray(patch[key]) ? patch[key] : []).slice(0, 50)) {
    const x = typeof raw === 'string' ? { text: raw } : raw || {}, mem = key === 'memory', old = x.id && w[key].find(i => i.id === x.id), name = old ? `${key} ${old.id}` : key;
    const text = mem ? verbatim(x.text) : oneLine(x.text), title = mem ? oneLine(x.title) : '';
    const next = { ...(text && { text }), ...(title && { title }), ...(mem && KINDS.includes(x.kind) && { kind: x.kind }), ...(!mem && STATUS.includes(x.status) && { status: x.status }) };
    if (x.id && !old) { errors.push(`${key} ${clean(x.id, 20)}: not found`); continue; }
    if (old && x.remove === true) { w[key] = w[key].filter(i => i !== old); w.gone.push({ id: old.id, rev }); saved.push(old.id); count[key]++; continue; }
    if (text.length > LEN[key]) { errors.push(`${name}: too long (${text.length}/${LEN[key]} characters), shorten or split it`); continue; }
    if (title.length > TITLE) { errors.push(`${name}: title too long (${title.length}/${TITLE} characters)`); continue; }
    if (old) { if (Object.entries(next).every(([k, v]) => old[k] === v)) continue;
      Object.assign(old, next, { by, ts: now, rev }); saved.push(old.id); }
    else if (!text) { errors.push(`${key}: text is required`); continue; }
    else if (w[key].some(i => i.text === text)) continue;
    else if (w[key].length >= MAX) { errors.push(`${key}: full (${MAX}), remove or merge old entries first`); continue; }
    else { const e = { id: `${key[0]}${++w.seq}`, ...(!mem && { status: 'todo' }), ...next, by, ts: now, rev }; w[key].push(e); saved.push(e.id); }
    count[key]++;
  }
  const title = clean(patch.title, 80); if (title) { w.title = title; delete w.auto; }
  if (typeof patch.done === 'boolean') { if (patch.done) w.done = now; else delete w.done; }
  if (saved.length) { w.rev = rev; w.updated = now; }
  if (by !== 'user') w.seen[by] = w.rev;
  saveWorks(ws); return { work: w, errors, count, saved, seen };
};

const MARK = { todo: '[ ]', doing: '[~]', done: '[x]' };
const headOf = m => { if (m.title) return m.title; const t = oneLine(m.text.trimStart().split('\n')[0]); return t.length > SHORT ? `${t.slice(0, SHORT)}…` : t; };
const inFull = m => m.kind === 'rule' || m.kind !== 'template' && m.text.length <= SHORT;
const memLine = m => inFull(m) ? `- (${m.id})${m.kind === 'rule' ? ' [rule]' : ''} ${m.title ? `${m.title}: ` : ''}${m.text.replace(/\n(?=[^\n])/g, '\n  ')}`
  : `- (${m.id}) [${m.kind === 'template' ? 'template' : 'summary'}, ${m.text.length} characters] ${headOf(m)}`;
const progLine = p => `- (${p.id}) ${MARK[p.status]} ${p.text}`;
const canDiff = (w, seen) => seen !== undefined && seen >= (w.since ?? w.rev);
const LEGEND = '[template] and [summary] lines are only an index: open the full text with mcp__hub__work_read before relying on it. If a template fits the request, read it and answer in exactly that form, even when the prompt already contains the data. [rule] entries always apply.';

export const workText = (w, sid, titles = {}) => { const others = w.sessions.filter(s => s !== sid), done = w.progress.filter(p => p.status === 'done').length;
  return [`Shared work item: ${w.title}`,
    `Memory:\n${w.memory.map(memLine).join('\n') || '- none yet'}`,
    ...(w.memory.length > CROWDED ? [`Memory has ${w.memory.length} entries. Next time you update it, merge or remove outdated ones.`] : []),
    `Progress:\n${[...w.progress.filter(p => p.status !== 'done').map(progLine), ...(done ? [`- ${done} finished; mcp__hub__work_read with ids ["done"] lists them`] : [])].join('\n') || '- none yet'}`,
    ...(others.length ? [`Other sessions in this work item:\n${others.slice(-20).map(s => `- ${clean(titles[s], 80) || s.slice(0, 8)}`).join('\n')}`] : [])].join('\n\n'); };

const diffText = (w, seen, skip = []) => { const fresh = x => x.rev > seen && !skip.includes(x.id);
  return [...w.memory.filter(fresh).map(memLine), ...w.progress.filter(fresh).map(progLine), ...(w.gone || []).filter(fresh).map(g => `- (${g.id}) removed`)].join('\n'); };

export const savedText = ({ work: w, errors, saved, seen }, sid, titles) => { const diff = canDiff(w, seen), rest = diff && diffText(w, seen, saved);
  return [...(errors.length ? [`Not saved:\n${errors.map(e => `- ${e}`).join('\n')}`] : []), saved.length ? `Saved: ${saved.join(', ')}` : 'Nothing changed.',
    ...(!diff ? [`${LEGEND}\n\n${workText(w, sid, titles)}`] : rest ? [`Changed by others since your last read:\n${rest}`] : [])].join('\n\n'); };

export const readWork = (id, ids) => { const w = loadWorks()[id]; if (!w) return { error: 'Work item not found' };
  const list = (Array.isArray(ids) ? ids : []).map(String).slice(0, 50); if (!list.length) return { error: 'ids is required' };
  return { text: list.map(i => { if (i === 'done') return w.progress.filter(p => p.status === 'done').map(progLine).join('\n') || 'No finished items.';
    const m = w.memory.find(x => x.id === i), p = w.progress.find(x => x.id === i);
    return m ? `(${m.id}) ${[m.kind && m.kind !== 'fact' && `[${m.kind}]`, m.title].filter(Boolean).join(' ')}\n${m.text}` : p ? progLine(p) : `(${clean(i, 20)}) not found`; }).join('\n\n---\n\n') }; };

export const contextFor = (id, sid, titles) => { const w = loadWorks()[id], seen = sid ? w?.seen[sid] : undefined;
  if (!w || seen === w.rev) return null;
  const diff = canDiff(w, seen);
  if (!diff && !w.memory.length && !w.progress.length && !w.sessions.some(s => s !== sid)) return null;
  return { rev: w.rev, text: `<work-context>\nAdded by Agent Hub, not typed by the user. ${diff ? 'Changes made by others since the last work-context you received; entries not listed are unchanged.' : 'Latest notes shared by all sessions of this work item; they replace any earlier work-context.'} Rely on them as the shared project notes; re-check only details about the code that may have changed since. ${LEGEND}\n\n${diff ? diffText(w, seen) : workText(w, sid, titles)}\n</work-context>` }; };
