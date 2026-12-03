// Agent Hub: one prompt screen → runs `claude -p` inside the chosen projects.
// Run: node server.mjs   (ROOT=~/Desktop PORT=4777 PERM=acceptEdits)
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync, existsSync, readFileSync, writeFileSync, statSync, openSync, readSync, closeSync, realpathSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

const ROOT = process.env.ROOT || join(homedir(), 'Desktop');
const PORT = process.env.PORT || 4777;
const PERM = process.env.PERM || 'acceptEdits'; // edits auto-allowed; anything else asks in the UI (PERM=bypassPermissions skips asking)
const DB = new URL('./projects.json', import.meta.url);

// prompt templates ("/review" etc. in the composer); defaults until the user saves their own
const TPL = new URL('./templates.json', import.meta.url);
const DEFAULT_TPL = [
  { name: 'review', text: 'Review các thay đổi chưa commit (git diff) trong repo này: tìm bug, lỗ hổng bảo mật, edge case bị bỏ sót. Liệt kê theo mức độ nghiêm trọng, kèm file:line và cách sửa.' },
  { name: 'security', text: 'Quét bảo mật repo này: injection (SQL/command), XSS, secret hardcode, lỗi auth/authorization, dependency có CVE đã biết. Báo cáo theo mức độ nghiêm trọng, kèm file:line và cách sửa.' },
  { name: 'explain', text: 'Giải thích kiến trúc repo này cho người mới: module chính, luồng dữ liệu, entry point, cách chạy local. Ngắn gọn, có sơ đồ dạng text.' },
  { name: 'tests', text: 'Chạy test suite của repo và tóm tắt kết quả. Nếu có test fail: tìm nguyên nhân gốc và đề xuất cách sửa.' },
  { name: 'deps', text: 'Kiểm tra dependency lỗi thời hoặc có CVE đã biết. Đề xuất phiên bản nâng cấp an toàn và rủi ro breaking change.' },
  { name: 'standup', text: 'Tóm tắt các commit và thay đổi trong 24 giờ qua (git log) thành 3 gạch đầu dòng cho daily standup.' },
];
const loadTpl = () => existsSync(TPL) ? JSON.parse(readFileSync(TPL)) : DEFAULT_TPL;
const saveTpl = t => (writeFileSync(TPL, JSON.stringify(t, null, 2)), t);

// built-in project for tasks not tied to any codebase (questions, research, writing, one-off scripts)
const GENERAL = { name: 'Tác vụ chung', path: new URL('./workspace', import.meta.url).pathname, general: true };
mkdirSync(GENERAL.path, { recursive: true });
const load = () => [GENERAL, ...(existsSync(DB) ? JSON.parse(readFileSync(DB)) : [])];
// current git branch (short sha when detached); null for non-git folders
const branchOf = p => { try { const g = a => execFileSync('git', ['-C', p, ...a], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).toString().trim();
  return g(['branch', '--show-current']) || '@' + g(['rev-parse', '--short', 'HEAD']); } catch { return null; } };
const save = ps => (writeFileSync(DB, JSON.stringify(ps.filter(p => !p.general), null, 2)), load());
// a reply often names a file by its tail only (`sessions_controller.rb`); resolve that against the repo's tracked files
const byGit = (p, rel) => { try { return execFileSync('git', ['-C', p, 'ls-files', '-z'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, maxBuffer: 64e6 })
  .toString().split('\0').filter(l => l === rel || l.endsWith('/' + rel)).sort((a, b) => a.length - b.length)[0] || null; } catch { return null; } };
// …and for untracked files, or a project folder that is no git repo at all, a bounded breadth-first walk (shallowest wins)
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', 'target', 'coverage', 'tmp', '.next', '.venv', '__pycache__']);
const dirents = d => { try { return readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const byWalk = (p, rel) => { const tail = '/' + rel, q = [p];
  for (let seen = 0; q.length && seen < 20000;) { const d = q.shift();
    for (const e of dirents(d)) { seen++; const f = join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) q.push(f); } else if (f.endsWith(tail)) return f; } }
  return null; };
// searched across the same roots /file allows; the UI hands over root-absolute paths, so strip that prefix back off
const byTail = (roots, rel) => { for (const p of roots) if (rel?.startsWith(p + '/')) { rel = rel.slice(p.length + 1); break; }
  if (!rel || /^[~/]/.test(rel)) return null;
  for (const p of roots) { const hit = byGit(p, rel) || byWalk(p, rel); if (hit) return resolve(p, hit); }
  return null; };
const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } };
// ponytail: suggestions = every folder directly under ROOT, for the "Add project" autocomplete
const suggest = () => readdirSync(ROOT, { withFileTypes: true })
  .filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => join(ROOT, d.name));
// first 300 chars of README/CLAUDE.md so the router knows what each project is about
const about = p => { for (const f of ['README.md', 'readme.md', 'CLAUDE.md']) try { return readFileSync(join(p, f), 'utf8').replace(/\s+/g, ' ').slice(0, 300); } catch {} return ''; };
// one-shot claude call; stdin closed (else CLI waits 3s), error = real stderr, not the command line
const claudeText = (args, cwd = tmpdir()) => new Promise((ok, fail) => {
  const c = spawn('claude', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000 });
  let out = '', err = '';
  c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d);
  c.on('error', fail);
  c.on('close', (code, sig) => code === 0 ? ok(out) : fail(new Error(sig ? `timeout (${sig})` : err.trim().split('\n').pop() || `exit ${code}`)));
});
// ponytail: router = one cheap `claude -p --model haiku` call, run in tmpdir so no project CLAUDE.md loads
const pickProjects = async prompt => {
  const ps = load();
  const q = `Pick the project(s) this task should run in.\nProjects:\n${ps.map(p => `- ${p.name}: ${p.general ? 'General workspace — use ONLY when the task is not about any codebase above (questions, research, writing, one-off scripts, ops)' : about(p.path)}`).join('\n')}\n\nTask: ${prompt}\n\nReply with ONLY a JSON array of project names from the list, [] if none fits.`;
  const stdout = await claudeText(['-p', q, '--model', 'haiku', '--no-session-persistence']); // router runs are noise in history
  const names = JSON.parse(stdout.match(/\[[\s\S]*?\]/)?.[0] || '[]');
  const hit = ps.filter(p => names.includes(p.name)).map(p => p.path);
  return hit.length ? hit : [GENERAL.path]; // nothing fits → general workspace, never a dead end
};

// Claude Code session history: ~/.claude/projects/<path with non-alnum → '-'>/<session-id>.jsonl
const sessDir = p => join(homedir(), '.claude', 'projects', p.replace(/[^a-zA-Z0-9]/g, '-'));
const jl = s => s.split('\n').map(l => { try { return JSON.parse(l); } catch {} }).filter(Boolean);
const slice = (f, n, fromEnd) => { // read n bytes from head/tail without loading multi-MB files
  const fd = openSync(f, 'r'), size = statSync(f).size, len = Math.min(n, size), b = Buffer.alloc(len);
  readSync(fd, b, 0, len, fromEnd ? size - len : 0); closeSync(fd); return b.toString('utf8');
};
const promptOf = m => { const c = m.message?.content;
  const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(x => x.type === 'text').map(x => x.text).join('\n') : '';
  return m.type === 'user' && !m.isMeta && (!t.startsWith('<') || /^<(bash-input|attached-files)>/.test(t)) ? t.trim() : ''; };
// `!cmd` output the hub sends along with a prompt: hidden from titles/previews
const noSh = t => t.replace(/<bash-input>[\s\S]*?<\/bash-stdout>[^\n]*\n*|<attached-files>[\s\S]*?<\/attached-files>/g, '').trim();
// what a session is busy with, from its latest tool call since the newest prompt (picks the worker's job on the construction site).
// Only the category leaves the server, never the tool's input.
const TOOL_ACT = { Edit: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Write: 'write', Read: 'read', Grep: 'read', Glob: 'read', LSP: 'read', Bash: 'shell' };
const SHIP = /\bgit\s+(-C\s+\S+\s+)?(commit|push)\b|\bgh\s+pr\s+(create|merge)\b/;
const actOf = newestFirst => { for (const m of newestFirst) {
  if (m.isSidechain) continue;
  if (promptOf(m)) return;
  const use = m.type === 'assistant' && Array.isArray(m.message?.content) && m.message.content.findLast(c => c.type === 'tool_use');
  if (use) return use.name === 'Bash' && SHIP.test(use.input?.command || '') ? 'ship' : TOOL_ACT[use.name]; } };
const sessionInfo = (file, names = loadTitles()) => {
  const tail = jl(slice(file, 256e3, true)).reverse(), head = jl(slice(file, 256e3));
  const title = tail.find(m => m.customTitle)?.customTitle || names[basename(file, '.jsonl')] || tail.find(m => m.agentName)?.agentName
    || noSh(tail.find(m => m.lastPrompt)?.lastPrompt || head.map(promptOf).find(Boolean) || '') || '(trống)';
  // tile extras from the tail only: last answer text, model, running cost
  const ans = tail.find(m => m.type === 'assistant' && !m.isSidechain && m.message?.content?.some?.(c => c.type === 'text' && c.text.trim()));
  const model = tail.find(m => m.type === 'assistant' && m.message?.model && !m.message.model.startsWith('<'))?.message.model;
  return { id: basename(file, '.jsonl'), title: title.slice(0, 140), updated: statSync(file).mtimeMs, cwd: head.find(m => m.cwd)?.cwd,
    last: ans?.message.content.filter(c => c.type === 'text').map(c => c.text).join(' ').replace(/\s+/g, ' ').trim().slice(0, 220),
    act: actOf(tail), model: model?.replace(/^claude-/, ''), cost: tail.find(m => m.type === 'cost-state')?.totalCostUSD };
};
// session names: one haiku call on a new session's first prompt (like Claude desktop) → sid: title; beats the raw prompt in lists
const TITLES = new URL('./titles.json', import.meta.url).pathname;
const loadTitles = () => existsSync(TITLES) ? JSON.parse(readFileSync(TITLES)) : {};
const nameSession = async (sid, prompt) => {
  const p = noSh(prompt).slice(0, 1500); if (!p) return;
  const out = await claudeText(['-p', `Write a short title (3-6 words) for a chat session that starts with the request below. Same language as the request. Reply with only the title, no quotes.\n\nRequest: ${p}`, '--model', 'haiku', '--no-session-persistence', '--tools', '']);
  const t = out.split('\n').map(s => s.replace(/^[#*"'`\s]+|[*"'`.\s]+$/g, '')).filter(s => s && !s.startsWith('⚡')).pop()?.slice(0, 80); // last line: skips a CLAUDE.md banner
  if (t) writeFileSync(TITLES, JSON.stringify({ ...loadTitles(), [sid]: t }, null, 1));
  return t;
};
// context breakdown = the CLI's own /context (local command: no API call, ~5s); --no-session-persistence keeps it out of the transcript
const contextInfo = async (path, id) => {
  const md = JSON.parse(await claudeText(['-p', '/context', '--resume', id, '--no-session-persistence', '--output-format', 'json'], path)).result || '';
  const [, used, total, pct] = md.match(/\*\*Tokens:\*\*\s*(\S+)\s*\/\s*(\S+)\s*\((\d+)%\)/) || [];
  const secs = md.split(/^### /m).slice(1).map(s => { const [h, ...ls] = s.split('\n');
    return { h: h.trim(), rows: ls.filter(l => l.startsWith('|') && !/^\|[\s-|]+$/.test(l)).slice(1).map(l => l.split('|').slice(1, -1).map(c => c.trim())) }; });
  return { model: md.match(/\*\*Model:\*\*\s*(.+?)\s*$/m)?.[1], used, total, pct: +pct || 0, secs };
};
// fork lineage: the CLI keeps no parent pointer in a forked session, so the hub records it (child sid → { parent, base, ts, title })
// title = the fork's own first prompt; the copied history would otherwise title it like its parent
const FORKS = new URL('./forks.json', import.meta.url).pathname;
const loadForks = () => existsSync(FORKS) ? JSON.parse(readFileSync(FORKS)) : {};
// Task mode: a planning session (root) + one fork per step, all cut at the plan message (base)
// tasks.json: root sid → { path, title, goal, done[], steps[{ title, detail, status: todo|doing|done, sid?, summary? }], base, created, close? }
// close = the close-out fork run once every step is done: re-check "done" criteria with evidence, clean up, report ({ sid, status, summary })
const TASKS = new URL('./tasks.json', import.meta.url).pathname;
const loadTasks = () => existsSync(TASKS) ? JSON.parse(readFileSync(TASKS)) : {};
const saveTasks = t => writeFileSync(TASKS, JSON.stringify(t, null, 1));
// newest assistant message holding a ```tag block → { uuid, body }
const lastBlock = (file, tag) => { try { for (const m of jl(slice(file, 512e3, true)).reverse()) {
  if (m.type !== 'assistant' || m.isSidechain || !Array.isArray(m.message?.content)) continue;
  const b = m.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n').match(new RegExp('```' + tag + '[ \\t]*\\n([\\s\\S]*?)```'));
  if (b) return { uuid: m.uuid, body: b[1].trim() }; } } catch {} };
// task-plan block: "Mục tiêu:/Goal:" line, "Xong khi:/Done:" bullets, "Bước:/Steps:" numbered "title — detail"
const parsePlan = s => { const p = { goal: '', done: [], steps: [] }; let sec = '';
  for (const l of s.replace(/\*\*/g, '').split('\n').map(l => l.trim()).filter(Boolean)) {
    const h = l.match(/^(mục tiêu|goal|xong khi|done|bước|steps)\s*:\s*(.*)$/i);
    if (h) { sec = /^[mg]/i.test(h[1]) ? 'goal' : /^[xd]/i.test(h[1]) ? 'done' : 'steps'; if (sec === 'goal') p.goal = h[2]; continue; }
    // "[dễ]" / "[khó]" right after the number = how hard the step is; easy ones run on a smaller model (opusplan)
    const st = sec === 'steps' && l.match(/^\d+[.)]\s*(?:\[\s*(d[eễ]|easy|kh[oó]|hard)\s*\][ \t]*)?(.+)$/i), [title, ...rest] = st ? st[2].split(/\s+[—–-]\s+/) : [];
    if (st) p.steps.push({ title: title.slice(0, 120), detail: rest.join(' — ').slice(0, 800), ...(/^[de]/i.test(st[1] || '') && { easy: true }) });
    else if (sec === 'done') p.done.push(l.replace(/^[-*•]\s*/, '').slice(0, 300));
    else if (sec === 'goal') p.goal += ' ' + l;
  }
  return { ...p, goal: p.goal.trim().slice(0, 500), done: p.done.slice(0, 10), steps: p.steps.slice(0, 12) }; };
// after each run: re-read the plan of a task root / the result of a step (claude has flushed the jsonl by process close)
const syncTask = job => { if (!job.sid) return; const ts = loadTasks(), file = join(sessDir(job.path), `${job.sid}.jsonl`), root = ts[job.sid], fk = loadForks()[job.sid];
  if (root) { const b = lastBlock(file, 'task-plan'), p = b && parsePlan(b.body); if (!p?.steps.length) return;
    const keep = s => s?.sid ? { status: s.status, sid: s.sid, summary: s.summary } : {}; // re-plan: steps already started keep their branch
    ts[job.sid] = { ...root, ...p, base: b.uuid, steps: [...p.steps.map((s, i) => ({ ...s, status: 'todo', ...keep(root.steps[i]) })), ...root.steps.slice(p.steps.length).filter(s => s.sid)] };
  } else if (fk?.task) { const close = fk.kind === 'close', s = close ? ts[fk.task]?.close : ts[fk.task]?.steps[fk.step - 1];
    const b = s?.sid === job.sid && lastBlock(file, close ? 'task-close' : 'step-result'); if (!b) return;
    Object.assign(s, { status: 'done', summary: b.body.slice(0, 3000) });
  } else return;
  saveTasks(ts); };
const lastAsst = file => { try { return jl(slice(file, 256e3, true)).reverse().find(m => m.type === 'assistant' && !m.isSidechain)?.uuid; } catch {} };
const listSessions = p => {
  const d = sessDir(p), forks = loadForks(), names = loadTitles(); if (!existsSync(d)) return [];
  return readdirSync(d).filter(f => f.endsWith('.jsonl')).map(f => { const id = basename(f, '.jsonl');
    return { ...sessionInfo(join(d, f), names), ...forks[id], ...(names[id] && { title: names[id] }) }; })
    .sort((a, b) => b.updated - a.updated).slice(0, 200); // ponytail: newest 200 only
};
// every Claude session (any folder, hub or not) whose file changed in the last `mins` minutes
const activeSessions = mins => {
  const base = join(homedir(), '.claude', 'projects'), since = Date.now() - mins * 60e3, hub = load(), out = [];
  for (const d of ls(base)) {
    let files; try { files = readdirSync(join(base, d)).filter(f => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const file = join(base, d, f); if (statSync(file).mtimeMs < since) continue;
      const s = sessionInfo(file), proj = hub.find(p => sessDir(p.path) === join(base, d));
      if (s.cwd?.includes('/var/folders/')) continue; // temp-dir one-shots (old router runs)
      out.push({ ...s, project: proj?.path || null, name: proj?.name || basename(s.cwd || d) });
    }
  }
  return out.sort((a, b) => b.updated - a.updated);
};
const readSession = (p, id) => jl(readFileSync(join(sessDir(p), `${id}.jsonl`), 'utf8'))
  .filter(m => (m.type === 'user' || m.type === 'assistant') && !m.isMeta && !m.isSidechain)
  .map(m => ({ type: m.type, uuid: m.uuid, message: slim(m.message), prompt: promptOf(m),
    images: m.type === 'user' && !m.isMeta && Array.isArray(m.message?.content) ? m.message.content.filter(c => c.type === 'image').length : 0 }));
// drop what the UI never shows (thinking, base64 images, huge tool output) — big sessions shrink a lot
const slim = msg => !Array.isArray(msg?.content) ? msg : { ...msg, content: msg.content.filter(c => c.type !== 'thinking' && c.type !== 'image').map(c =>
  c.type !== 'tool_result' ? c : { ...c, content: (typeof c.content === 'string' ? c.content : (c.content || []).map(x => x.text || `[${x.type}]`).join('\n')).slice(0, 8000) }) };

// ── Jobs: claude runs live on the server, independent of any browser tab ──
// A tab streams a job's events (replay from index N, then live); reload/close only detaches.
const jobs = new Map();  // id → { id, path, prompt, sid, status, events[], subs:Set<res>, child }
const perms = new Map(); // permission request id → { job, res, m } (res = the waiting perm-mcp request)
const PERM_MCP = new URL('./perm-mcp.mjs', import.meta.url).pathname;
const emit = (job, m) => {
  if (m.session_id && (m.subtype === 'init' || m.type === 'result')) job.sid = m.session_id;
  if (job.fork && job.sid && !job.fork.saved) { job.fork.saved = 1; const { parent, base } = job.fork, tk = job.task?.root && job.task;
    writeFileSync(FORKS, JSON.stringify({ ...loadForks(), [job.sid]: { parent, base, ts: Date.now(), title: job.prompt.slice(0, 140), ...(job.fork.link && { kind: 'link' }), ...(tk && { kind: tk.close ? 'close' : 'step', task: tk.root, ...(tk.step && { step: tk.step }) }) } }, null, 1));
    const ts = loadTasks(), t = tk && ts[tk.root]; if (t && tk.close) t.close = {}; const s = t && (tk.close ? t.close : t.steps[tk.step - 1]);
    if (s) { Object.assign(s, { sid: job.sid, status: 'doing' }); delete s.summary; saveTasks(ts); } }
  if (job.task?.plan && job.sid && !job.task.saved) { job.task.saved = 1; saveTasks({ ...loadTasks(), [job.sid]: { path: job.path, title: job.task.plan, goal: '', done: [], steps: [], created: Date.now() } }); }
  // task steps get a fixed "Bước N · title"; a task root is named from its description, not the long planning prompt
  const tr = job.sid && job.fresh && job.task?.root && loadTasks()[job.task.root];
  const stepT = tr && (job.task.close ? `Đóng task · ${tr.title}` : tr.steps[job.task.step - 1] && `Bước ${job.task.step} · ${tr.steps[job.task.step - 1].title}`);
  if (stepT) { job.fresh = false; const t = stepT.slice(0, 80); writeFileSync(TITLES, JSON.stringify({ ...loadTitles(), [job.sid]: t }, null, 1)); setImmediate(() => emit(job, { type: 'title', title: t })); }
  if (job.sid && job.fresh) { job.fresh = false; nameSession(job.sid, job.task?.plan || job.prompt).then(title => title && job.status === 'running' && emit(job, { type: 'title', title }), () => {}); }
  if (m.type === 'result') job.resulted = true; // process may linger a moment after the answer; don't block the next turn
  job.events.push(m);
  const line = JSON.stringify(m) + '\n'; job.subs.forEach(r => r.write(line));
};
const answer = (id, allow, message) => {
  const p = perms.get(id); if (!p) return false;
  perms.delete(id); json(p.res, { allow, message });
  emit(p.job, { type: 'perm_answer', id, allow, message }); return true;
};
const MODES = ['manual', 'acceptEdits', 'auto', 'plan', 'dontAsk', 'bypassPermissions'];
const IMG = /^image\/(png|jpeg|gif|webp)$/;
const UP = new URL('./uploads', import.meta.url).pathname;
// uploads older than 7 days are dropped (at start + daily); resuming an old session just can't re-open those files
const pruneUploads = () => { let ds = []; try { ds = readdirSync(UP); } catch {}
  for (const d of ds) try { if (Date.now() - statSync(join(UP, d)).mtimeMs > 7 * 864e5) rmSync(join(UP, d), { recursive: true, force: true }); } catch {} };
pruneUploads(); setInterval(pruneUploads, 864e5).unref();
const startJob = ({ path, prompt, resume, model, effort, mode, fork, at, images, files, task, link }) => {
  // pasted images can't ride on argv: send one stream-json user message on stdin instead (CLI exits when stdin closes)
  const imgs = (Array.isArray(images) ? images : []).filter(i => IMG.test(i?.media_type) && typeof i.data === 'string').slice(0, 10);
  const id = randomUUID();
  // other files: saved to uploads/<job>/, paths appended to the prompt, claude opens them itself (Read handles pdf, text, csv, code…)
  const fl = (Array.isArray(files) ? files : []).filter(f => typeof f?.name === 'string' && typeof f.data === 'string').slice(0, 10);
  if (fl.length) { const d = join(UP, id); mkdirSync(d, { recursive: true });
    const ps = fl.map(f => { const p = join(d, basename(f.name).replace(/^\.+/, '') || 'file'); writeFileSync(p, Buffer.from(f.data, 'base64')); return p; });
    prompt = [prompt.trim(), `<attached-files>\n${ps.join('\n')}\n</attached-files>`].filter(Boolean).join('\n\n'); }
  const mcp = { mcpServers: { hub: { command: process.execPath, args: [PERM_MCP], env: { HUB_URL: `http://127.0.0.1:${PORT}`, HUB_JOB: id } } } };
  const args = ['-p', ...(imgs.length ? ['--input-format', 'stream-json'] : []), '--output-format', 'stream-json', '--verbose', '--permission-mode', MODES.includes(mode) ? mode : PERM,
    '--mcp-config', JSON.stringify(mcp), '--permission-prompt-tool', 'mcp__hub__approve', '--chrome']; // --chrome: Claude in Chrome is off by default in the CLI
  if (fl.length) args.push('--add-dir', join(UP, id)); // read without a permission prompt
  if (resume) args.push('--resume', resume);
  // fork = new session id seeded with the parent's history, optionally cut after assistant message `at`
  // link = empty new session (no history) only tied to session `link` in the map
  link = !resume && /^[\w-]+$/.test(link || '') ? link : null;
  fork = !!(fork && resume); at = /^[\w-]+$/.test(at || '') ? at : null;
  if (fork) args.push('--fork-session', ...(at ? ['--resume-session-at', at] : []));
  // task = { plan: title } on a fresh session (becomes a task root), { root, step } / { root, close: true } on a fork (a step's branch / the close-out)
  task = fork && /^[\w-]+$/.test(task?.root || '') && (Number.isInteger(task.step) && task.step > 0 || task.close === true) ? { root: task.root, ...(task.close === true ? { close: true } : { step: task.step }) }
    : !resume && typeof task?.plan === 'string' && task.plan.trim() ? { plan: task.plan.trim().slice(0, 200) } : null;
  if (/^[\w.-]+$/.test(model || '')) args.push('--model', model);
  if (['low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) args.push('--effort', effort);
  if (!imgs.length) args.push('--', prompt); // after `--`: a prompt like "- fix X" is not a CLI option
  // AGENT_HUB=1: hooks that nag about context (context-guard) stay quiet here — the hub splits a long run into task steps instead
  const child = spawn('claude', args, { cwd: path, stdio: [imgs.length ? 'pipe' : 'ignore', 'pipe', 'pipe'], env: { ...process.env, AGENT_HUB: '1' } });
  if (imgs.length) child.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content: [
    ...(prompt.trim() ? [{ type: 'text', text: prompt }] : []), ...imgs.map(({ media_type, data }) => ({ type: 'image', source: { type: 'base64', media_type, data } }))] } }) + '\n');
  const job = { id, path, prompt, fresh: !resume || fork, sid: fork ? null : resume || null, fork: fork ? { parent: resume, base: at || lastAsst(join(sessDir(path), `${resume}.jsonl`)) } : link && { parent: link, link: true }, task, status: 'running', started: Date.now(), events: [], subs: new Set(), child };
  jobs.set(id, job);
  let buf = '';
  child.stdout.on('data', d => { buf += d; const ls = buf.split('\n'); buf = ls.pop();
    for (const l of ls) if (l.trim()) { try { emit(job, JSON.parse(l)); } catch { emit(job, { type: 'stderr', text: l }); } } });
  child.stderr.on('data', d => emit(job, { type: 'stderr', text: String(d) }));
  child.on('error', e => emit(job, { type: 'stderr', text: e.message }));
  child.on('close', code => finish(job, code));
  return job;
};
const finish = (job, code) => {
  for (const [pid, p] of perms) if (p.job === job) answer(pid, false, 'Run ended');
  try { syncTask(job); } catch (e) { emit(job, { type: 'stderr', text: `task sync: ${e.message}` }); }
  job.status = job.stopped ? 'stopped' : code ? 'error' : 'done'; job.ended = Date.now();
  emit(job, { type: 'exit', code, stopped: !!job.stopped });
  job.subs.forEach(r => r.end()); job.subs.clear();
  // ponytail: finished jobs kept 30 min for late re-attach, then dropped
  for (const [jid, j] of jobs) if (j.ended && Date.now() - j.ended > 30 * 60e3) jobs.delete(jid);
};
// `!cmd` from the chat: a login shell in the project dir, streamed like a claude job (same /jobs/:id/stream|stop)
const startSh = (path, cmd) => {
  // detached = own process group, so Stop kills the whole tree (npm run dev → node …)
  const child = spawn(process.env.SHELL || '/bin/zsh', ['-lc', cmd], { cwd: path, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
  const job = { id: randomUUID(), kind: 'sh', path, prompt: cmd, sid: null, status: 'running', started: Date.now(), events: [], subs: new Set(), child, size: 0 };
  jobs.set(job.id, job);
  // ponytail: output capped at 2MB per command (memory), tail beyond that is dropped
  const out = d => { if ((job.size += d.length) <= 2e6) emit(job, { type: 'out', text: d }); else if (!job.cut) { job.cut = 1; emit(job, { type: 'out', text: '\n…[output quá 2MB, phần sau bị bỏ]\n' }); } };
  for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', out); }
  child.on('error', e => out(e.message + '\n'));
  child.on('close', code => finish(job, code));
  return job;
};
// ── slash menu: skills / commands the claude CLI can run (user, claude.ai-synced, enabled plugins)
// ponytail: project-level .claude/skills not scanned (none in use); add when a project ships its own
const CH = join(homedir(), '.claude');
const ls = d => { try { return readdirSync(d); } catch { return []; } };
const rjson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
const front = f => { let s; try { s = readFileSync(f, 'utf8').slice(0, 6000); } catch { return null; }
  const h = s.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
  const get = k => { const m = h.match(new RegExp(`^${k}:[ \\t]*(.*)((?:\\n[ \\t]+.*)*)`, 'm'));
    return m ? ((/^[>|][-+]?$/.test(m[1].trim()) ? '' : m[1]) + m[2]).replace(/\s+/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2') : ''; };
  return { name: get('name'), desc: get('description') || s.replace(/^---[\s\S]*?---/, '').trim().split('\n')[0] }; };
const listSkills = () => {
  const out = new Map();
  const skill = (dir, pre, src) => { for (const n of ls(dir)) { const m = front(join(dir, n, 'SKILL.md')); if (m) { const k = pre + (m.name || n); out.has(k) || out.set(k, { name: k, desc: m.desc.slice(0, 300), src }); } } };
  const cmd = (dir, pre, src) => { for (const f of ls(dir)) if (f.endsWith('.md')) { const k = pre + f.slice(0, -3); out.has(k) || out.set(k, { name: k, desc: front(join(dir, f)).desc.slice(0, 300), src }); } };
  const plugin = (root, p) => { skill(join(root, 'skills'), `${p}:`, p); cmd(join(root, 'commands'), `${p}:`, p); };
  skill(join(CH, 'skills'), '', 'skill'); cmd(join(CH, 'commands'), '', 'command');
  for (const o of ls(join(CH, 'skills/synced'))) skill(join(CH, 'skills/synced', o), 'anthropic-skills:', 'claude.ai');
  const inst = rjson(join(CH, 'plugins/installed_plugins.json')).plugins || {};
  for (const [k, on] of Object.entries(rjson(join(CH, 'settings.json')).enabledPlugins || {})) { const ip = on && inst[k]?.[0]?.installPath; if (ip) plugin(ip, k.split('@')[0]); }
  for (const o of ls(join(CH, 'plugins/synced'))) for (const p of ls(join(CH, 'plugins/synced', o))) if (isDir(join(CH, 'plugins/synced', o, p))) plugin(join(CH, 'plugins/synced', o, p), p);
  out.delete('synced');
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
};
const jobView = j => ({ id: j.id, kind: j.kind, path: j.path, sid: j.sid, parent: j.fork?.parent, link: j.fork?.link, prompt: j.prompt, status: j.status, started: j.started, n: j.events.length,
  waiting: [...perms.values()].filter(p => p.job === j).length });

const body = req => new Promise(r => { let s = ''; req.on('data', c => s += c).on('end', () => { try { r(JSON.parse(s || '{}')); } catch { r({}); } }); });
const json = (res, data, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

// allowlist file tĩnh — không ghép path từ URL nên không có traversal
const STATIC = { '/site.js': ['site.js', 'text/javascript'], '/site-actions.js': ['site-actions.js', 'text/javascript'],
  '/site-road.js': ['site-road.js', 'text/javascript'], '/site-street.js': ['site-street.js', 'text/javascript'],
  '/vendor/three.module.js': ['vendor/three.module.js', 'text/javascript'] };

const handle = async (req, res) => {
  const url = new URL(req.url, 'http://x'), q = Object.fromEntries(url.searchParams);
  // DNS-rebinding guard: a web page can't reach this local API under another hostname
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return json(res, { error: 'bad host' }, 403);
  // CSRF guard: other sites (incl. other localhost ports) can still POST to 127.0.0.1 — the browser stamps their Origin, so refuse it
  if (req.headers.origin && !new RegExp(`^http://(localhost|127\\.0\\.0\\.1):${PORT}$`).test(req.headers.origin)) return json(res, { error: 'bad origin' }, 403);
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /') return res.end(readFileSync(new URL('./index.html', import.meta.url)));
  // công trường 3D (view con của dashboard): module + three.js, tải lười khi mở view
  if (req.method === 'GET' && STATIC[url.pathname]) {
    const [f, t] = STATIC[url.pathname];
    res.writeHead(200, { 'Content-Type': `${t}; charset=utf-8`, 'Cache-Control': f.startsWith('vendor/') ? 'max-age=604800' : 'no-cache' });
    return res.end(readFileSync(new URL(`./${f}`, import.meta.url)));
  }
  if (route === 'GET /projects') return json(res, load().map(p => ({ ...p, branch: branchOf(p.path) })));
  if (route === 'GET /suggest') return json(res, suggest().filter(p => !load().some(x => x.path === p)));

  if (route === 'POST /projects') {
    const path = resolve(String((await body(req)).path || '').trim().replace(/^~(?=\/|$)/, homedir()));
    if (!isDir(path)) return json(res, { error: 'Folder không tồn tại' }, 400);
    const ps = load();
    return json(res, ps.some(p => p.path === path) ? ps : save([...ps, { name: basename(path), path }]));
  }
  if (route === 'DELETE /projects') {
    const { path } = await body(req);
    return json(res, save(load().filter(p => p.path !== path)));
  }

  if (route === 'GET /templates') return json(res, loadTpl());
  if (route === 'GET /skills') return json(res, listSkills());
  // manual rename from the UI; same titles.json the auto-namer writes
  if (route === 'POST /title') { const b = await body(req), t = String(b.title || '').trim().slice(0, 80);
    if (!/^[\w-]+$/.test(b.sid || '') || !t) return json(res, { error: 'sid/title không hợp lệ' }, 400);
    writeFileSync(TITLES, JSON.stringify({ ...loadTitles(), [b.sid]: t }, null, 1)); return json(res, { ok: true, title: t }); }
  if (route === 'POST /templates') {
    const { name, text } = await body(req), n = String(name || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(n) || !text?.trim()) return json(res, { error: 'Tên chỉ gồm a-z, 0-9, dấu gạch (tối đa 31 ký tự) và nội dung không được trống' }, 400);
    return json(res, saveTpl([...loadTpl().filter(t => t.name !== n), { name: n, text: text.trim().slice(0, 20000) }].sort((a, b) => a.name.localeCompare(b.name))));
  }
  if (route === 'DELETE /templates') { const { name } = await body(req); return json(res, saveTpl(loadTpl().filter(t => t.name !== name))); }
  if (route === 'GET /active') return json(res, activeSessions(Math.min(Number(q.minutes) || 60, 1440)));
  if (route === 'POST /tasks/step') { // manual tick: mark a step done / not done
    const b = await body(req), ts = loadTasks(), s = ts[b.root]?.steps[b.step - 1];
    if (!s || !['todo', 'doing', 'done'].includes(b.status)) return json(res, { error: 'Không tìm thấy bước' }, 404);
    s.status = b.status; saveTasks(ts); return json(res, { root: b.root, ...ts[b.root] });
  }
  if (route === 'GET /sessions' || route === 'GET /session' || route === 'GET /context' || route === 'GET /tasks') {
    if (!load().some(p => p.path === q.path)) return json(res, { error: 'unknown project' }, 400);
    if (route === 'GET /sessions') return json(res, listSessions(q.path));
    if (route === 'GET /tasks') return json(res, Object.entries(loadTasks()).filter(([, t]) => t.path === q.path).map(([root, t]) => ({ root, ...t })));
    if (!/^[\w-]+$/.test(q.id || '')) return json(res, { error: 'bad id' }, 400);
    if (route === 'GET /context') try { return json(res, await contextInfo(q.path, q.id)); } catch (e) { return json(res, { error: e.message }, 500); }
    try { return json(res, readSession(q.path, q.id)); } catch { return json(res, { error: 'Không tìm thấy session' }, 404); }
  }

  // files a session wrote: view / reveal in Finder; only inside the session's project (realpath blocks ../ and symlink escapes)
  if (route === 'GET /file' || route === 'POST /file/reveal') {
    const a = route === 'GET /file' ? q : await body(req);
    if (!load().some(p => p.path === a.path)) return json(res, { error: 'unknown project' }, 400);
    const want = String(a.f || '').replace(/^~(?=\/)/, homedir());
    let f; try { f = realpathSync(resolve(a.path, want)); }
    catch { try { f = realpathSync(byTail([a.path, sessDir(a.path)], want)); } catch { return json(res, { error: 'File không còn tồn tại' }, 404); } }
    // allowed roots: the project + its Claude data dir (~/.claude/projects/<proj>: memory/, session files)
    const roots = [a.path, sessDir(a.path)].flatMap(r => { try { return [realpathSync(r) + '/']; } catch { return []; } });
    if (!roots.some(r => f.startsWith(r))) return json(res, { error: 'File nằm ngoài project (và thư mục dữ liệu Claude của project), không xem được ở đây' }, 403);
    // ponytail: reveal only (open -R), never `open f` — that would run .command/.app files
    if (route === 'POST /file/reveal') { spawn('open', ['-R', f], { stdio: 'ignore', detached: true }).unref(); return json(res, { ok: true }); }
    const st = statSync(f); if (!st.isFile()) return json(res, { error: 'Không phải file' }, 400);
    const MAX = 512e3, buf = Buffer.alloc(Math.min(st.size, MAX)), fd = openSync(f, 'r'); readSync(fd, buf, 0, buf.length, 0); closeSync(fd);
    if (buf.subarray(0, 8000).includes(0)) return json(res, { binary: true, real: f, size: st.size, mtime: st.mtimeMs });
    return json(res, { text: buf.toString('utf8'), real: f, size: st.size, mtime: st.mtimeMs, truncated: st.size > MAX });
  }

  if (route === 'POST /route') {
    try { return json(res, await pickProjects((await body(req)).prompt)); }
    catch (e) { return json(res, { error: `Không tự chọn được project: ${e.message.slice(0, 200)}` }, 500); }
  }

  if (route === 'POST /run') {
    const b = await body(req);
    if (!load().some(p => p.path === b.path) || (!b.prompt?.trim() && !b.images?.length && !b.files?.length)) return json(res, { error: 'bad project/prompt' }, 400);
    b.prompt = String(b.prompt || '');
    if (b.resume && !b.fork && [...jobs.values()].some(j => j.sid === b.resume && j.status === 'running' && !j.resulted)) return json(res, { error: 'Session này đang chạy' }, 409);
    return json(res, jobView(startJob(b)));
  }
  if (route === 'POST /sh') {
    const b = await body(req), cmd = String(b.cmd || '').trim();
    if (!load().some(p => p.path === b.path) || !cmd) return json(res, { error: 'bad project/cmd' }, 400);
    return json(res, jobView(startSh(b.path, cmd)));
  }
  if (route === 'GET /jobs') return json(res, [...jobs.values()].map(jobView));
  const jm = url.pathname.match(/^\/jobs\/([\w-]+)\/(stream|stop)$/), job = jm && jobs.get(jm[1]);
  if (jm && !job) return json(res, { error: 'Job không còn trên server' }, 404);
  if (jm?.[2] === 'stop' && req.method === 'POST') { job.stopped = true; try { process.kill(-job.child.pid); } catch { job.child.kill(); } return json(res, { ok: true }); }
  if (jm?.[2] === 'stream') { // replay events[from..] then follow live; from=-1 → only new + still-pending approvals
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const from = Number(q.from) < 0 ? job.events.length : Number(q.from) || 0;
    for (const m of job.events.slice(from)) res.write(JSON.stringify(m) + '\n');
    if (Number(q.from) < 0) for (const p of perms.values()) if (p.job === job) res.write(JSON.stringify(p.m) + '\n');
    if (job.status !== 'running') return res.end();
    // heartbeat: blank line every 15s so idle streams (long thinking, quiet commands) aren't dropped as dead; clients skip blank lines
    const hb = setInterval(() => res.write('\n'), 15e3);
    job.subs.add(res); res.on('close', () => { clearInterval(hb); job.subs.delete(res); }); // detach only — the run keeps going
    return;
  }

  // permission bridge: perm-mcp.mjs POSTs here and waits; the UI answers via /perm/answer
  if (route === 'POST /perm') {
    const b = await body(req), j = jobs.get(b.job);
    if (!j || j.status !== 'running') return json(res, { allow: false, message: 'Unknown job' });
    const id = randomUUID(), m = { type: 'perm_request', id, tool_name: b.tool_name, input: b.input };
    perms.set(id, { job: j, res, m }); emit(j, m);
    return; // response sent by answer()
  }
  if (route === 'POST /perm/answer') {
    const b = await body(req);
    // AskUserQuestion has no UI under `claude -p` (allowing it just yields "the user did not answer"), so the UI
    // sends the picked answer here and it rides back as the deny message — the model reads that as the reply
    const msg = typeof b.message === 'string' && b.message.trim() ? b.message.trim().slice(0, 4000) : b.allow ? '' : 'Denied by the user in Agent Hub';
    return answer(b.id, !!b.allow, msg) ? json(res, { ok: true }) : json(res, { error: 'Yêu cầu đã hết hạn' }, 404);
  }
  res.statusCode = 404; res.end();
};
// one bad request must not take down the server (and every running job with it)
http.createServer((req, res) => handle(req, res).catch(e => res.headersSent ? res.end() : json(res, { error: e.message }, 500))).listen(PORT, '127.0.0.1', () => console.log(`Agent Hub → http://localhost:${PORT}`));
