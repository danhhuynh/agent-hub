import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const FILE = new URL('./works.json', import.meta.url).pathname;
const MAX = 100, LEN = { memory: 4000, progress: 200 };
const STATUS = ['todo', 'doing', 'done'];
const CTX = /\s*<work-context>[\s\S]*?(<\/work-context>|$)/g;
const noTag = s => String(s ?? '').replace(/<\/?work-context/gi, '');
const oneLine = s => noTag(s).replace(/\s+/g, ' ').trim();
const clean = (s, n) => oneLine(s).slice(0, n);
const verbatim = s => noTag(s).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/^\n+/, '').trimEnd();
const isEmpty = w => !w.sessions.length && !w.memory.length && !w.progress.length;

export const loadWorks = () => existsSync(FILE) ? JSON.parse(readFileSync(FILE)) : {};
const saveWorks = ws => writeFileSync(FILE, JSON.stringify(ws, null, 1));
export const stripCtx = t => t.replace(CTX, '');
export const viewWork = ({ seen, seq, ...w }) => w;
export const worksOf = path => Object.values(loadWorks()).filter(w => w.path === path).map(viewWork);
export const workOfSid = sid => sid ? Object.values(loadWorks()).find(w => w.sessions.includes(sid)) : undefined;

const blank = (path, title) => ({ id: randomUUID(), path, title: clean(title, 80) || 'Đầu việc mới', auto: true, created: Date.now(), updated: Date.now(), rev: 1, seq: 0, sessions: [], memory: [], progress: [], seen: {} });
export const createWork = (path, title) => { const w = blank(path, title); saveWorks({ ...loadWorks(), [w.id]: w }); return w; };

export const joinWork = (id, sid, rev) => { const ws = loadWorks(), w = ws[id]; if (!w) return;
  if (!w.sessions.includes(sid)) { w.sessions.push(sid); w.updated = Date.now(); delete w.done; }
  if (rev) w.seen[sid] = rev;
  saveWorks(ws); };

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
  const errors = [], count = { memory: 0, progress: 0 }, now = Date.now();
  for (const key of ['memory', 'progress']) for (const raw of (Array.isArray(patch[key]) ? patch[key] : []).slice(0, 50)) {
    const x = typeof raw === 'string' ? { text: raw } : raw || {}, old = x.id && w[key].find(i => i.id === x.id), text = key === 'memory' ? verbatim(x.text) : oneLine(x.text);
    const status = key === 'progress' && STATUS.includes(x.status) ? x.status : null;
    if (x.id && !old) { errors.push(`${key} ${clean(x.id, 20)}: not found`); continue; }
    if (text.length > LEN[key] && x.remove !== true) { errors.push(`${key}${old ? ` ${old.id}` : ''}: too long (${text.length}/${LEN[key]} characters), shorten or split it`); continue; }
    if (old && x.remove === true) w[key] = w[key].filter(i => i !== old);
    else if (old) { if ((!text || text === old.text) && (!status || status === old.status)) continue;
      Object.assign(old, text && { text }, status && { status }, { by, ts: now }); }
    else if (!text) { errors.push(`${key}: text is required`); continue; }
    else if (w[key].some(i => i.text === text)) continue;
    else if (w[key].length >= MAX) { errors.push(`${key}: full (${MAX}), remove or merge old entries first`); continue; }
    else w[key].push({ id: `${key[0]}${++w.seq}`, text, ...(key === 'progress' && { status: status || 'todo' }), by, ts: now });
    count[key]++;
  }
  const title = clean(patch.title, 80); if (title) { w.title = title; delete w.auto; }
  if (typeof patch.done === 'boolean') { if (patch.done) w.done = now; else delete w.done; }
  if (count.memory || count.progress) { w.rev++; w.updated = now; }
  if (by !== 'user') w.seen[by] = w.rev;
  saveWorks(ws); return { work: w, errors, count };
};

const MARK = { todo: '[ ]', doing: '[~]', done: '[x]' };
export const workText = (w, sid, titles = {}) => { const others = w.sessions.filter(s => s !== sid);
  return [`Shared work item: ${w.title}`,
    `Memory:\n${w.memory.map(m => `- (${m.id}) ${m.text.replace(/\n(?=[^\n])/g, '\n  ')}`).join('\n') || '- none yet'}`,
    `Progress:\n${w.progress.map(p => `- (${p.id}) ${MARK[p.status]} ${p.text}`).join('\n') || '- none yet'}`,
    ...(others.length ? [`Other sessions in this work item:\n${others.slice(-20).map(s => `- ${clean(titles[s], 80) || s.slice(0, 8)}`).join('\n')}`] : [])].join('\n\n'); };

export const contextFor = (id, sid, titles) => { const w = loadWorks()[id];
  if (!w || (sid && w.seen[sid] === w.rev)) return null;
  if (!w.memory.length && !w.progress.length && !w.sessions.some(s => s !== sid)) return null;
  return { rev: w.rev, text: `<work-context>\nAdded by Agent Hub, not typed by the user. Latest state shared by all sessions of this work item; it replaces any earlier work-context. Rely on it as the shared project notes; re-check only details about the code that may have changed since. When a memory entry is a template, format or procedure that fits the request, follow it exactly; its continuation lines are indented by two spaces that are not part of it.\n\n${workText(w, sid, titles)}\n</work-context>` }; };
