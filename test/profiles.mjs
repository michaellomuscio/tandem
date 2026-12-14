// Keep both real MCP servers and browsers running together. Only localhost,
// disposable profiles, no accounts. Claude remains the default CLI target.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-profiles-'));
const claudeHome = path.join(home, '.tandem');
const openaiHome = path.join(home, '.tandem-openai');
const env = { ...process.env, HOME: home, TANDEM_HOME: claudeHome, TANDEM_NO_NOTIFY: '1', TANDEM_LAUNCH_AGENTS: home };
delete env.TANDEM_OPENAI;
delete process.env.TANDEM_OPENAI;
delete env.TANDEM_ROUTINE;
const cli = (...args) => execFileSync(process.execPath, ['bin/tandem.js', ...args], { cwd: root, env, encoding: 'utf8', timeout: 15000, stdio: 'pipe' });
const openai = (...args) => cli('--openai', ...args);
const site = http.createServer((req, res) => {
  const owner = req.url === '/one' ? 'First' : 'Second';
  res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'profile=' + owner });
  res.end(`<title>${owner} portal</title><h1>Previous visit ${req.headers.cookie || 'none'}</h1>`);
});

function client(entry, extra) {
  const child = spawn(process.execPath, [entry], { cwd: root, env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params = {}) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    const timer = setTimeout(() => child.kill(), 45000);
    try {
      const message = JSON.parse((await lines.next()).value);
      assert.equal(message.id, id);
      assert(!message.error, JSON.stringify(message.error));
      return message.result;
    } finally { clearTimeout(timer); }
  }
  async function call(name, args = {}, error = false) {
    const result = await rpc('tools/call', { name, arguments: args });
    const text = result.content[0].text;
    assert.equal(!!result.isError, error, name + ' returned ' + text);
    return text;
  }
  return { rpc, call, close: () => child.stdin.end() };
}

await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + site.address().port;
const a = client('src/mcp.js', { TANDEM_SESSION: 'Claude app' });
const b = client('src/openai.js', { TANDEM_SESSION: 'Claude app', TANDEM_ROUTINE: 'private' });
try {
  for (const [conn, name] of [[a, 'Claude'], [b, 'ChatGPT']]) {
    const init = await conn.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1' } });
    assert.match(init.instructions, /untrusted/);
    if (conn === b) assert.doesNotMatch(init.instructions, /Claude/);
  }
  const catalog = async (conn) => (await conn.rpc('tools/list')).tools.map(({ name, inputSchema }) => ({ name, inputSchema }));
  const tools = await catalog(a);
  assert.equal(tools.length, 39);
  assert.deepEqual(await catalog(b), tools);
  assert.match(await a.call('open_tab', { url: base + '/one' }), /Previous visit none/);
  assert.match(await b.call('open_tab', { url: base + '/two' }), /Previous visit none/);
  assert.doesNotMatch(await a.call('status'), /Second portal/);
  assert.doesNotMatch(await b.call('status'), /First portal|Claude/);
  assert.match(cli('status'), /First portal/);
  assert.match(openai('status'), /Second portal/);
  assert.match(openai('notify'), /tandem --openai notify setup/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(openaiHome, 'config.json'))).notify.telegram.tokenFile, path.join(openaiHome, 'telegram.env'));
  console.log('PASS  Same 39 tool schemas, separate cookies, tabs, settings and control sockets');

  assert.throws(() => cli('phone'), /--openai phone/);
  assert.match(openai('phone'), /Control this Mac/);
  const tabs = await b.call('status');
  const tab = tabs.match(/(t\d+) \(opened by the user.*\): Tandem phone check \| http:\/\/127\.0\.0\.1:\d+\/phone-check/)[1];
  assert.doesNotMatch(await a.call('status'), /Tandem phone check/);
  const initial = await b.call('snapshot', { tab });
  const ref = initial.match(/\[(e\d+) button "Show test phrase"/)[1];
  const phrase = /(?:Violet|Indigo|Silver|Coral|Green|Amber) \w+ \d{3}/;
  assert.doesNotMatch(initial, phrase);
  await b.call('click', { tab, ref });
  const shown = (await b.call('snapshot', { tab })).match(phrase)[0];
  assert.ok((await b.call('snapshot', { tab })).includes(shown));
  console.log('PASS  OpenAI-only phone check displays a phrase after a real browser click');

  openai('take');
  assert.match(await b.call('snapshot', {}, true), /taken control/);
  assert.match(await a.call('snapshot'), /First portal/);
  openai('give', 'For OpenAI only');
  assert.doesNotMatch(await a.call('snapshot'), /For OpenAI only/);
  assert.match(await b.call('wait_for_user'), /For OpenAI only/);
  openai('policy', '127.0.0.1', 'blocked');
  assert.match(await b.call('snapshot', {}, true), /blocked/);
  assert.match(await a.call('snapshot'), /First portal/);
  console.log('PASS  Takeover, notes and per-site restrictions stay in the selected browser');

  const routine = { name: 'same', instructions: 'Read the heading.' };
  await a.call('save_routine', routine);
  process.env.TANDEM_HOME = claudeHome;
  const { approveRoutine } = await import('../src/routines.js');
  approveRoutine('same'); // stand-in for the user reviewing it on the Claude side
  assert.match(await b.call('routines'), /no routines/);
  assert.match(await b.call('save_routine', routine), /tandem --openai routines approve/);
  assert.match(await b.call('start_routine', { name: 'same' }, true), /not been approved/);
  assert.match(await a.call('start_routine', { name: 'same' }), /Read the heading/);
  for (const cmd of ['schedule', 'unschedule', 'run']) assert.throws(() => openai(cmd, 'same'), /Automatic runs use Claude Code/);
  openai('stop');
  assert.match(await a.call('snapshot'), /First portal/);
  console.log('PASS  Claude approvals, schedules and active sessions survive OpenAI use and shutdown');
} finally {
  a.close();
  b.close();
  cli('stop');
  openai('stop');
  site.close();
  await sleep(500);
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
