// A stand-in for Claude Code's conversation mode in the tests: it speaks the same line
// format on stdin and stdout, and never calls a model.
import readline from 'node:readline';
const args = process.argv.slice(2);
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const session_id = '11111111-2222-4333-8444-555555555555';
let n = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rl = readline.createInterface({ input: process.stdin });
for await (const line of rl) {
  let m;
  try { m = JSON.parse(line); } catch { continue; }
  if (m.type !== 'user') continue;
  const text = m.message.content.map((c) => c.text || '').join(' ');
  n++;
  out({ type: 'system', subtype: 'init', session_id, tools: [] });
  if (/fail/.test(text)) { out({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login', session_id }); continue; }
  out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tool' + n, name: 'mcp__tandem__open_tab', input: { url: 'https://www.example.com/a' } }] } });
  if (/slow/.test(text)) { await sleep(600000); }
  await sleep(150);
  out({ type: 'user', session_id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool' + n, content: [{ type: 'text', text: 'ok' }] }] } });
  if (/refused/.test(text)) {
    out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'bad' + n, name: 'mcp__tandem__click', input: { ref: 'e1' } }] } });
    out({ type: 'user', session_id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'bad' + n, is_error: true, content: [{ type: 'text', text: 'The user has taken control.' }] }] } });
  }
  if (/routine please/.test(text)) {
    out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'rt' + n, name: 'mcp__tandem__save_routine', input: { name: 'From Chat' } }] } });
    out({ type: 'user', session_id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'rt' + n, content: [{ type: 'text', text: 'Saved the routine.' }] }] } });
  }
  const reply = /args/.test(text) ? `ARGS ${args.join(' ')}` : `**Reply ${n}** to: ${text}\n\n- first point\n- second point\n\n<img src=x onerror="document.title='pwned'">`;
  out({ type: 'stream_event', session_id, event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
  const half = Math.ceil(reply.length / 2);
  out({ type: 'stream_event', session_id, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: reply.slice(0, half) } } });
  await sleep(120);
  out({ type: 'stream_event', session_id, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: reply.slice(half) } } });
  out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'text', text: reply }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id });
}
