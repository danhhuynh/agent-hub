import { createInterface } from 'node:readline';
import http from 'node:http';

const send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const ask = body => new Promise((ok, fail) => {
  const req = http.request(`${process.env.HUB_URL}/perm`, { method: 'POST' }, res => {
    let s = ''; res.on('data', c => s += c).on('end', () => { try { ok(JSON.parse(s)); } catch (e) { fail(e); } });
  });
  req.on('error', fail); req.end(JSON.stringify(body));
});

createInterface({ input: process.stdin }).on('line', async line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (m.method === 'initialize') return send({ id: m.id, result: {
    protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'agent-hub', version: '1.0.0' } } });
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: [{
    name: 'approve', description: 'Ask the Agent Hub user to allow or deny a tool call',
    inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] } }] } });
  if (m.method === 'tools/call') {
    const { tool_name, input, tool_use_id } = m.params.arguments;
    let d; try { d = await ask({ job: process.env.HUB_JOB, tool_name, input, tool_use_id }); } catch (e) { d = { allow: false, message: `Agent Hub unreachable: ${e.message}` }; }
    const out = d.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: d.message || 'Denied by the user in Agent Hub' };
    return send({ id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } });
  }
  send({ id: m.id, error: { code: -32601, message: `unknown method ${m.method}` } });
});
