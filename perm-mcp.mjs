import { createInterface } from 'node:readline';
import http from 'node:http';

const send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const ask = (body, path = '/perm') => new Promise((ok, fail) => {
  const req = http.request(`${process.env.HUB_URL}${path}`, { method: 'POST' }, res => {
    let s = ''; res.on('data', c => s += c).on('end', () => { try { ok(JSON.parse(s)); } catch (e) { fail(e); } });
  });
  req.on('error', fail); req.end(JSON.stringify(body));
});

const { HUB_AWS, HUB_WORK } = process.env;
const INSTRUCTIONS = [
  HUB_AWS && 'This project has a local AWS infrastructure snapshot saved by Agent Hub. For any question about its AWS setup (account, profile, region, resources, routes), call mcp__hub__aws_snapshot first, before reading config files or calling AWS; it needs no AWS login.',
  HUB_WORK && 'This session belongs to a work item shared with other sessions, which cannot see this conversation. Agent Hub adds the latest shared memory and progress to prompts as a work-context block: an index where long entries show one line. Open the entries that matter for the request with mcp__hub__work_read before relying on them, and before writing an answer check whether a [template] fits it. Keep the notes current with mcp__hub__work_update: before ending a turn, save decisions, findings and constraints the other sessions need, plus anything the user gave, corrected or approved for reuse: response templates, output formats, writing style, procedures, commands. Save a template word for word with its line breaks, never a summary of it or only its field names. Add or update the progress items you planned, started or finished. Skip it when nothing worth sharing changed. Do not save secrets or what the code and git history already show.',
].filter(Boolean).join('\n\n');
const WORK_TOOL = { name: 'work_update',
  description: 'Read and update the memory and progress shared by all sessions of this work item in Agent Hub. Returns the saved ids and what others changed. Pass an id to edit an existing entry instead of adding a near-duplicate.',
  inputSchema: { type: 'object', properties: {
    memory: { type: 'array', description: 'What the other sessions must remember, one item per entry, in the user\'s language. Every entry over 200 characters needs a title, because other sessions see only the title until they open it.',
      items: { type: 'object', properties: { id: { type: 'string', description: 'Existing entry, e.g. m3; omit to add' },
        kind: { type: 'string', enum: ['fact', 'template', 'rule'], description: 'fact (default): decision and why, finding, constraint; keep it under 600 characters. template: response template, output format, procedure or command to reuse. rule: short instruction from the user that applies to every answer; always sent in full, so use it sparingly.' },
        title: { type: 'string', description: 'One line, up to 200 characters. fact: the conclusion itself. template: its name and when to use it, e.g. "SES bounce report. Use when: answering about a bounced mail".' },
        text: { type: 'string', description: 'Up to 8000 characters. template: the full text word for word, with line breaks and placeholders kept.' }, remove: { type: 'boolean' } } } },
    progress: { type: 'array', description: 'Work to do, in progress or finished. Short phrases, up to 200 characters, in the user\'s language.',
      items: { type: 'object', properties: { id: { type: 'string', description: 'Existing entry, e.g. p2; omit to add' }, text: { type: 'string' }, status: { type: 'string', enum: ['todo', 'doing', 'done'] }, remove: { type: 'boolean' } } } } } } };
const READ_TOOL = { name: 'work_read',
  description: 'Open the full text of entries of this work item that the work-context block shows as one line ([template] or [summary]).',
  inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Entry ids, e.g. ["m3", "m7"]; "done" lists the finished progress items' } }, required: ['ids'] } };

createInterface({ input: process.stdin }).on('line', async line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (m.method === 'initialize') return send({ id: m.id, result: {
    protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'agent-hub', version: '1.0.0' },
    ...(INSTRUCTIONS && { instructions: INSTRUCTIONS }) } });
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: [{
    name: 'approve', description: 'Ask the Agent Hub user to allow or deny a tool call',
    inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] } },
    ...(HUB_WORK ? [WORK_TOOL, READ_TOOL] : []),
    ...(HUB_AWS ? [{ name: 'aws_snapshot',
      description: 'Local snapshot of this project\'s AWS infrastructure, saved by Agent Hub: environments (staging, production…) with their git branch, account, read-only profile, regions, resources, request routes, notes and changes since the previous sync. Use it first for any question about this project\'s AWS setup, before calling AWS live, and it works without an AWS login. Check lastSync and stale: call AWS read-only only when fresher data is really needed.',
      inputSchema: { type: 'object', properties: { env: { type: 'string', description: 'Environment name; defaults to the one matching the current git branch' } } } }] : [])] } });
  if (m.method === 'tools/call' && m.params?.name === 'aws_snapshot') {
    let text; try { text = JSON.stringify(await ask({ job: process.env.HUB_JOB, env: m.params.arguments?.env }, '/aws/snapshot')); } catch (e) { text = `Agent Hub unreachable: ${e.message}`; }
    return send({ id: m.id, result: { content: [{ type: 'text', text }] } });
  }
  if (m.method === 'tools/call' && ['work_update', 'work_read'].includes(m.params?.name)) {
    let r; try { const { memory, progress, ids } = m.params.arguments || {}; r = await (m.params.name === 'work_read' ? ask({ job: process.env.HUB_JOB, ids }, '/works/read') : ask({ job: process.env.HUB_JOB, memory, progress }, '/works/update')); } catch (e) { r = { error: `Agent Hub unreachable: ${e.message}` }; }
    return send({ id: m.id, result: { content: [{ type: 'text', text: r.text || r.error }], ...(r.error && { isError: true }) } });
  }
  if (m.method === 'tools/call') {
    const { tool_name, input, tool_use_id } = m.params.arguments;
    let d; try { d = await ask({ job: process.env.HUB_JOB, tool_name, input, tool_use_id }); } catch (e) { d = { allow: false, message: `Agent Hub unreachable: ${e.message}` }; }
    const out = d.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: d.message || 'Denied by the user in Agent Hub' };
    return send({ id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } });
  }
  send({ id: m.id, error: { code: -32601, message: `unknown method ${m.method}` } });
});
