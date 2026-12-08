// A stand-in for Claude Code running a routine in the tests: it prints the same lines the
// real one prints while it works (each step, then the report), and never calls a model.
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const session_id = '22222222-3333-4444-8555-666666666666';
console.log(`FAKE-CLAUDE saw: ${process.argv.slice(2).join(' ')}`.slice(0, 400));
out({ type: 'system', subtype: 'init', session_id, tools: [] });
out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'a1', name: 'mcp__tandem__open_tab', input: { url: 'https://www.example.com/portal' } }] } });
await sleep(250);
out({ type: 'user', session_id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a1', content: [{ type: 'text', text: 'Opened example.com.' }] }] } });
out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'a2', name: 'mcp__tandem__save_files', input: { pages: [{ url: 'https://www.example.com/a' }, { url: 'https://www.example.com/b' }] } }] } });
await sleep(900);
out({ type: 'user', session_id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a2', content: [{ type: 'text', text: 'Went through 2 of 2 pages: 0 files saved, 0 not saved, 3 fetched before and skipped.\nEverything is under /Users/someone/Desktop/Portal files.' }] }] } });
out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'a3', name: 'mcp__tandem__click', input: { ref: 'e9' } }] } });
out({ type: 'user', session_id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a3', is_error: true, content: [{ type: 'text', text: 'This routine may only look and download.' }] }] } });
const report = 'fake report: nothing new today';
out({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'text', text: report }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: report, session_id, num_turns: 4, total_cost_usd: 0 });
