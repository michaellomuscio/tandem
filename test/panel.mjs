// Tests for the side panel, running routines from a conversation, and running with the
// daemon inside the tool server (as on a Mac that has only the Claude app). Real Chrome,
// throwaway profile, a stand-in for Claude Code that never calls a model.
//   node test/panel.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// The test output folder is inside the checkout even on a build machine.
process.env.TANDEM_USER_HOME = root;
delete process.env.TANDEM_OPENAI;
const home = path.join(root, '.test-home-panel');
const savedDir = path.join(root, 'test-out-panel');
const agents = path.join(home, 'agents');
fs.rmSync(home, { recursive: true, force: true });
fs.rmSync(savedDir, { recursive: true, force: true });
fs.mkdirSync(path.join(home, 'routines'), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fake = path.join(root, 'test', 'fake-claude.sh');

const chosenDir = path.join(savedDir, 'Chosen folder'); // what the "choose a folder" window gives back in the tests
Object.assign(process.env, { TANDEM_HOME: home, TANDEM_NO_NOTIFY: '1', TANDEM_TEST_ROBOTS: '1', TANDEM_LAUNCH_AGENTS: agents, TANDEM_CLAUDE: fake, TANDEM_TEST_FOLDER: chosenDir, TANDEM_PRACTICE_PORT: '0' });
const env = { ...process.env };
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ notify: { mac: false, remindMinutes: [] } }));
const { rpcOnce, isRunning } = await import('../src/client.js');
const { readRoutine } = await import('../src/routines.js');
const { Cdp } = await import('../src/cdp.js');

const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const site = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  if (req.url.startsWith('/danger')) return res.end(page('Danger', `<h1>Danger</h1><button onclick="document.getElementById('o').textContent='deleted'">Delete account</button><p id="o">still here</p>`));
  res.end(page('Panel test page', '<h1>Panel test page</h1><p>hello</p>'));
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${site.address().port}`;

function client(extraEnv = {}, opts = {}) {
  const proc = spawn(process.execPath, [path.join(root, opts.entry || 'src/mcp.js')], { env: { ...env, ...extraEnv }, cwd: root, stdio: ['pipe', 'pipe', opts.quiet ? 'ignore' : 'inherit'] });
  let buf = '';
  let raw = '';
  let nextId = 1;
  const pending = new Map();
  proc.stdout.on('data', (d) => {
    buf += d; raw += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    }
  });
  const request = (method, params) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  return { request, call: async (name, args = {}) => (await request('tools/call', { name, arguments: args })).result, kill: () => proc.kill(), raw: () => raw, proc };
}
// The same client, but with the server hosted the way the Claude desktop app hosts it.
function appClient(extraEnv = {}, entry = path.join(root, 'src/mcp.js')) {
  const proc = fork(path.join(root, 'test/apphost.mjs'), [entry], { env: { ...env, ...extraEnv }, cwd: root, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  let nextId = 1;
  let buf = '';
  const junk = [];
  const fatal = [];
  const pending = new Map();
  proc.on('message', (m) => {
    if (m.type === 'fatal-error') fatal.push(`${m.kind}: ${m.message}`);
    if (m.type !== 'stdout') return;
    buf += m.content;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { junk.push(line); continue; }
      if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    }
  });
  const request = (method, params) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    proc.send({ type: 'stdin', data: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
  });
  return { request, call: async (name, args = {}) => (await request('tools/call', { name, arguments: args })).result, kill: () => proc.kill(), junk, fatal, alive: () => proc.exitCode === null };
}
const textOf = (r) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
let failed = 0;
let passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '\n      ' + String(detail).slice(0, 900).replace(/\n/g, '\n      ')}`);
}
const state = () => rpcOnce('state');
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { try { v = await fn(); } catch { v = null; } if (v) return v; await sleep(150); } return v; };

// The panel is reached the way a person reaches it: real mouse and key events on it.
let port;
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
let pc = null;
async function panel() {
  if (pc && !pc.closed) return pc;
  const t = await until(async () => (await targets()).find((x) => x.url.endsWith('/panel.html') && x.type === 'page'));
  pc = await Cdp.connect(t.webSocketDebuggerUrl);
  return pc;
}
const pev = async (expression) => { const r = await (await panel()).send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result ? r.result.value : undefined; };
async function pclick(sel) {
  const c = await panel();
  const box = await pev(`(() => { const e = typeof (${JSON.stringify(sel)}) === 'string' && document.querySelector(${JSON.stringify(sel)}); if (!e || e.hidden || !e.getClientRects().length) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (!box) throw new Error('not on the panel: ' + sel);
  for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(350);
}
const pclickText = async (text, scope = 'body') => {
  const id = 'x' + Math.random().toString(36).slice(2, 8);
  const ok = await pev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)}) && x.getClientRects().length); if (!b) return false; b.id = b.id || ${JSON.stringify(id)}; return b.id; })()`);
  if (!ok) throw new Error('no button on the panel: ' + text);
  await pclick('#' + ok);
};
const ptype = async (text) => { await (await panel()).send('Input.insertText', { text }); };
const pkey = async (key, code, vk) => { const c = await panel(); for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, text: type === 'keyDown' && key === 'Enter' ? '\r' : undefined }); };
const termText = () => pev(`(() => { const b = term.buffer.active; const out = []; for (let i = 0; i < b.length; i++) out.push(b.getLine(i).translateToString(true)); return out.join('\\n'); })()`);
const toastText = () => pev(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`);

const A = client({ TANDEM_SESSION: 'alpha' });
let E = null;
try {
  await A.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'panel-test', version: '0' } });
  let r = await A.call('open_tab', { url: base + '/' });
  check('browser starts', !r.isError && textOf(r).includes('Panel test page'), textOf(r));
  port = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n')[0];

  // ------------------------------------------------------------ the panel opens and shows the state
  let st = await until(async () => { const s = await state(); return s.panel && s.panel.open ? s : null; }, 12000);
  check('the panel is loaded and opens by itself when the browser starts', !!st && st.panel.status === 'ready', JSON.stringify(st && st.panel));
  await until(async () => (await pev('!!state')) === true);
  check('the panel shows who has control', /Claude/.test(await pev(`document.getElementById('controlText').textContent`)), await pev(`document.getElementById('controlText').textContent`));
  check('with no routines waiting, the Routines tab shows no dot', (await pev(`getComputedStyle(document.getElementById('routineDot')).display`)) === 'none');
  check('the panel is not a tab Claude can see', !/panel\.html|chrome-extension/.test(textOf(await A.call('status'))), textOf(await A.call('status')));

  // ------------------------------------------------------------ take over, hand back, approve
  await pev(`document.getElementById('btnTake').click()`);
  await sleep(400);
  check('a click made by a script does nothing', (await state()).mode === 'claude');
  await pclick('#btnTake');
  check('Take over on the panel gives you control', (await until(async () => (await state()).mode === 'user')) === true);
  r = await A.call('snapshot');
  check('Claude is stopped while you have control', r.isError && /taken control/.test(textOf(r)), textOf(r));
  await pclick('#note');
  await ptype('use the second page');
  await pclick('#btnGive');
  check('Hand back on the panel returns control', (await until(async () => (await state()).mode === 'claude')) === true);
  r = await A.call('snapshot');
  check('the note typed in the panel reaches Claude', /use the second page/.test(textOf(r)), textOf(r).slice(0, 300));

  r = await A.call('navigate', { url: base + '/danger' });
  const ref = (/\[(e\d+) button "Delete account"/.exec(textOf(await A.call('snapshot'))) || [])[1];
  const risky = A.call('click', { ref });
  const asked = await until(async () => (await state()).approvals.length > 0, 8000);
  check('a risky click waits for you', !!asked);
  await until(async () => !(await pev(`document.getElementById('btnApprove').hidden`)));
  check('the panel shows what Claude is asking for', /Delete account/.test(await pev(`document.getElementById('controlText').textContent`)), await pev(`document.getElementById('controlText').textContent`));
  await pclick('#btnDeny');
  r = await risky;
  check('Deny on the panel stops the click', /The user said no/.test(textOf(r)) && !/deleted/.test(textOf(await A.call('snapshot'))), textOf(r));
  const risky2 = A.call('click', { ref });
  await until(async () => (await state()).approvals.length > 0, 8000);
  await until(async () => !(await pev(`document.getElementById('btnApprove').hidden`)));
  await pclick('#btnApprove');
  r = await risky2;
  check('Approve on the panel lets it through', !r.isError && /deleted/.test(textOf(await A.call('snapshot'))), textOf(r));

  // ------------------------------------------------------------ the chat
  await pclick('[data-tab="claude"]');
  const chat = (expr) => pev(`(() => { const L = [...document.querySelectorAll('#chatList .msg')]; return ${expr}; })()`);
  const vis = (id) => pev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); return !!e && !e.hidden && e.getClientRects().length > 0; })()`);
  check('the Claude tab opens as a chat, with the terminal out of sight', (await vis('chatView')) && !(await vis('termView')) && (await vis('chatEmpty')) && (await pev('term === null')));
  check('someone new is shown three steps and a practice site', (await vis('firstSteps')) && /sign in/.test(await pev(`document.getElementById('firstSteps').textContent`)) && (await vis('practiceOpen')));
  check('with one page open there are no tab buttons to clutter the box', !(await vis('tabChips')));
  await fetch(`http://127.0.0.1:${port}/json/new?${base}/list-of-students`, { method: 'PUT' }); // a tab opened by the person
  await sleep(1200);
  check('a tab another Claude session is working in is not offered to the chat', !(await vis('tabChips')), await pev(`document.getElementById('tabChips').textContent`));
  await fetch(`http://127.0.0.1:${port}/json/new?${base}/the-site`, { method: 'PUT' }); // and a second
  check('with two pages of your own open, each is a button above the request box', !!(await until(async () => (await vis('tabChips')) && (await pev(`document.querySelectorAll('#tabChips button').length`)) === 2, 8000)), await pev(`document.getElementById('tabChips').textContent`));
  await pclickText('Use a list from a spreadsheet', '#chatIdeas');
  await pclickText('Panel test page', '#tabChips');
  const filled = await pev(`document.getElementById('chatInput').value`);
  check('pressing one puts that tab\'s name into the request, in place of the blank', /^The list of students and their ids is in the tab "Panel test page"\. For each one/.test(filled) && (await pev(`(() => { const b = document.getElementById('chatInput'); return b.value.slice(b.selectionStart, b.selectionEnd); })()`)) === '[the site tab]', filled);
  await pclickText('Check something', '#chatIdeas');
  check('the suggestions fill the chat box', /Change nothing/.test(await pev(`document.getElementById('chatInput').value`)));
  await pev(`document.getElementById('chatInput').value = ''`);
  await pclick('#chatInput');
  await ptype('Hello there');
  await pclick('#chatSend');
  check('your message appears', !!(await until(() => chat(`L.some((x) => x.classList.contains('you') && x.textContent === 'Hello there')`), 8000)));
  check('each thing Claude does is one plain line, ticked when done', !!(await until(() => chat(`L.some((x) => x.classList.contains('step') && x.classList.contains('ok') && /Opened example\.com/.test(x.textContent))`), 8000)), await chat('L.map((x) => x.className + ": " + x.textContent).join(" | ")'));
  check('Claude is told which tabs are open, under your words', !!(await until(() => chat(`L.some((x) => x.classList.contains('claude') && /Tabs open in the browser right now/.test(x.textContent) && /t\\d+( \\(in front\\))?: "Panel test page" on 127\\.0\\.0\\.1:\\d+/.test(x.textContent))`), 8000)) && (await chat(`L.filter((x) => x.classList.contains('you')).every((x) => !/Note from Tandem/.test(x.textContent))`)), await chat('L.map((x) => x.className + ": " + x.textContent).join(" | ")'));
  check("Claude's reply follows, with its formatting", !!(await until(() => chat(`L.some((x) => x.classList.contains('claude') && /Reply 1 to: Hello there/.test(x.textContent) && !!x.querySelector('strong') && x.querySelectorAll('li').length === 2)`), 8000)), await chat('L.map((x) => x.className + ": " + x.textContent).join(" | ")'));
  check('when Claude is done the box is ready again', !!(await until(async () => (await vis('chatSend')) && !(await vis('chatStop')) && !(await vis('chatWorking')), 6000)));
  check('a reply is shown as text: nothing in it can run', (await chat(`L.some((x) => /<img src=x/.test(x.textContent))`)) && (await pev(`document.title`)) === 'Tandem' && (await pev(`document.querySelectorAll('#chatList img').length`)) === 0, await chat('L.map((x) => x.textContent).join(" | ")'));
  await pclick('#chatInput');
  await ptype('show your args');
  await pkey('Enter', 'Enter', 13);
  const argsLine = await until(() => chat(`(L.find((x) => x.classList.contains('claude') && /^ARGS /.test(x.textContent)) || {}).textContent`), 8000);
  check('Return sends, and the chat is given the browser tools and nothing else', !!argsLine && /--tools  --strict-mcp-config --mcp-config \S+panel-chat-mcp\.json --allowedTools mcp__tandem /.test(argsLine) && /You are answering in a small chat box/.test(argsLine), argsLine);
  check('its tool server is Tandem only', (() => { const c = JSON.parse(fs.readFileSync(path.join(home, 'panel-chat-mcp.json'), 'utf8')); return Object.keys(c.mcpServers).join() === 'tandem' && c.mcpServers.tandem.env.TANDEM_SESSION === 'panel chat'; })());
  await pclick('#chatInput');
  await ptype('refused step please');
  await pclick('#chatSend');
  check('a step Tandem refused says why', !!(await until(() => chat(`L.some((x) => x.classList.contains('step') && x.classList.contains('err') && /The user has taken control/.test(x.textContent))`), 8000)));
  await until(() => vis('chatSend'), 6000);
  await pclick('#chatInput');
  await ptype('a slow one');
  await pclick('#chatSend');
  check('while Claude works there is a Stop button', !!(await until(async () => (await vis('chatStop')) && (await vis('chatWorking')), 6000)));
  // The chat's Claude saves a page while it works (asked here directly, as its tools would).
  const chatSession = { id: 'chat0001', label: 'panel chat' };
  const chatTab = (/Tab (t\d+)/.exec(textOf(await rpcOnce('call', { tool: 'open_tab', args: { url: base + '/' }, session: chatSession }))) || [])[1];
  r = await rpcOnce('call', { tool: 'save_pdf', args: { filename: 'kept page', into: 'From the chat' }, session: chatSession });
  check('a file saved during the chat is shown as a card, with its folder', !r.isError && !!(await until(() => chat(`L.some((x) => x.classList.contains('cardmsg') && /1 file saved in From the chat/.test(x.textContent) && /kept page\.pdf/.test(x.textContent) && !!x.querySelector('button'))`), 8000)), await chat('L.map((x) => x.className + ": " + x.textContent).join(" | ")'));
  await pclickText('Show in Finder', '#chatList');
  check('and its button opens that folder, and only a folder a job left behind', /From the chat$/.test((await until(async () => (await state()).panel.revealed, 4000)) || ''), JSON.stringify((await state()).panel));
  await pev(`send({ type: 'reveal', path: '/etc' })`);
  await sleep(400);
  check('nothing else can be opened that way', /From the chat$/.test((await state()).panel.revealed) && /no longer there/.test(await toastText()), await toastText());
  await rpcOnce('call', { tool: 'close_tab', args: { tab: chatTab }, session: chatSession });
  await pclick('#chatStop');
  check('Stop stops it', !!(await until(async () => (await vis('chatSend')) && (await chat(`L.some((x) => x.classList.contains('note') && /Stopped/.test(x.textContent))`)), 8000)), await chat('L.map((x) => x.className + ": " + x.textContent).join(" | ")'));
  await pclick('#chatInput');
  await ptype('args again');
  await pclick('#chatSend');
  check('and the same conversation carries on afterwards', !!(await until(() => chat(`L.some((x) => /^ARGS .*--resume 11111111-2222-4333-8444-555555555555/.test(x.textContent))`), 8000)), await chat('L.map((x) => x.className + ": " + x.textContent.slice(-120)).join(" | ")'));
  await until(() => vis('chatSend'), 6000);
  await pclick('#chatInput');
  await ptype('fail now');
  await pclick('#chatSend');
  check('if Claude Code is not signed in, the chat says what to do', !!(await until(() => chat(`L.some((x) => x.classList.contains('note') && /not signed in/.test(x.textContent))`), 8000)));
  await until(() => vis('chatSend'), 6000);
  check('after the turn, the card of files sits under what Claude said', await chat(`(() => { const i = L.findIndex((x) => x.classList.contains('cardmsg')); const j = L.findIndex((x) => x.classList.contains('note') && /Stopped/.test(x.textContent)); return i > 0 && j > 0 && Math.abs(i - j) === 1; })()`), await chat('L.map((x) => x.className + ": " + x.textContent.slice(0, 40)).join(" | ")'));
  // Claude writes a routine in the chat: the way to approve it appears right there.
  fs.writeFileSync(path.join(home, 'routines', 'From-Chat.md'), `---\nsites: 127.0.0.1\nmode: read\n---\nOpen ${base}/ and say what the heading is.\n`);
  await pclick('#chatInput');
  await ptype('a routine please');
  await pev(`(() => { window.__sawRemoved = false; const list = document.getElementById('chatList'); new MutationObserver(() => { if (/has been removed/.test(list.textContent)) window.__sawRemoved = true; }).observe(list, { childList: true, subtree: true, characterData: true }); })()`);
  await pclick('#chatSend');
  check('a routine Claude writes in the chat comes with a button to review it', !!(await until(() => chat(`L.some((x) => x.classList.contains('cardmsg') && /will not run until you have read it and approved it/.test(x.textContent) && /Review and approve/.test(x.textContent))`), 8000)), await chat('L.map((x) => x.className + ": " + x.textContent).join(" | ")'));
  await until(() => vis('chatSend'), 6000);
  check('and its card never says, even for a moment, that the routine has been removed', (await pev('window.__sawRemoved')) === false, String(await pev('window.__sawRemoved')));
  await pclickText('Review and approve', '#chatList');
  await until(async () => !(await pev(`document.getElementById('sheet').hidden`)));
  check('which opens what it may do, to read before approving', /only 127\.0\.0\.1/.test(await pev(`document.getElementById('sheetBody').textContent`)) && /Approve this routine/.test(await pev(`document.getElementById('sheetButtons').textContent`)), await pev(`document.getElementById('sheetBody').textContent`));
  await pclickText('Approve this routine', '#sheetButtons');
  check('once approved, the card in the chat says so', !!(await until(() => chat(`L.some((x) => x.classList.contains('cardmsg') && /is approved and ready to run/.test(x.textContent))`), 8000)) && readRoutine('From-Chat').approved);
  check('the three steps for someone new go once there is something to show', (await pev(`document.getElementById('firstSteps').hidden`)) === true);
  fs.rmSync(path.join(home, 'routines', 'From-Chat.md'));

  // ------------------------------------------------------------ the terminal
  await pclick('#modeTerm');
  check('Terminal is one click away', (await vis('termView')) && !(await vis('chatView')));
  await until(async () => /[%$#>]/.test(await termText()), 8000);
  await pclick('#term');
  await ptype('echo tandem-$((6*7))');
  await pkey('Enter', 'Enter', 13);
  check('the terminal runs what you type', !!(await until(async () => /tandem-42/.test(await termText()), 8000)), await termText());
  await ptype('echo "$TANDEM_SESSION:$CLAUDECODE:$TANDEM_SESSION_ID" && pwd');
  await pkey('Enter', 'Enter', 13);
  const envOut = await until(async () => { const t = await termText(); return /panel::\n/.test(t) && /workspace/.test(t) ? t : null; }, 8000);
  check('the terminal starts clean, in the Tandem workspace folder', !!envOut, await termText());
  await pclick('#startClaude');
  check('Start Claude types the command for you', !!(await until(async () => /FAKE-CLAUDE saw: --allowedTools mcp__tandem/.test((await termText()).replace(/\n/g, '')), 10000)), await termText());
  await pclick('#ask');
  await ptype("Open example.com and tell me what's there");
  await pclick('#askSend');
  check('and tells it the request is about this browser', /--append-system-prompt You were started from the side panel of the Tandem browser/.test((await termText()).replace(/\n/g, '')), await termText());
  check('Send starts Claude with your request', !!(await until(async () => /FAKE-CLAUDE saw: Open example.com and tell me what's there --allowedTools mcp__tandem/.test((await termText()).replace(/\n/g, '')), 10000)), await termText());
  check('the ideas list fills the request box', await (async () => { await pclick('.ideas summary'); await pclickText('Check something', '#ideas'); return /Change nothing/.test(await pev(`document.getElementById('ask').value`)); })());

  // ------------------------------------------------------------ closing and reopening keeps the terminal
  r = await rpcOnce('panel', { toggle: true });
  check('the panel can be closed', /Closed/.test(r.text) && !(await state()).panel.open, JSON.stringify(r));
  pc = null;
  r = await rpcOnce('panel', { toggle: true });
  check('and opened again', /Opened/.test(r.text) && (await state()).panel.open, JSON.stringify(r));
  await until(async () => (await pev('!!state')) === true);
  check('the panel remembers you chose the terminal', !!(await until(() => vis('termView'), 6000)) && !(await vis('chatView')));
  check('the terminal session is still there after reopening', !!(await until(async () => /tandem-42/.test(await termText()), 6000)), await termText());
  await pclick('#modeChat');
  check('and the conversation is still there too', (await chat(`L.filter((x) => x.classList.contains('you')).length`)) >= 5 && (await chat(`L.some((x) => /Reply 1 to: Hello there/.test(x.textContent))`)));
  check('the saved conversation is private to this user', (fs.statSync(path.join(home, 'panel-chat.json')).mode & 0o777).toString(8) === '600');
  await pclick('#chatNew');
  check('New chat clears it', !!(await until(async () => (await chat('L.length')) === 0 && (await vis('chatEmpty')), 6000)) && JSON.parse(fs.readFileSync(path.join(home, 'panel-chat.json'), 'utf8')).items.length === 0);

  // ------------------------------------------------------------ routines from the panel
  fs.mkdirSync(savedDir, { recursive: true });
  const host = `127.0.0.1`;
  fs.writeFileSync(path.join(home, 'routines', 'daily-check.md'), `---\nsites: ${host}\nmode: read\nsave_to: ${savedDir}\n---\nOpen ${base}/ and say what the heading is.\n`);
  await pclick('[data-tab="routines"]');
  check('a routine waiting for approval puts a dot on the tab', !!(await until(async () => (await pev(`getComputedStyle(document.getElementById('routineDot')).display`)) !== 'none', 8000)));
  check('a new routine shows as needing approval', !!(await until(async () => /daily-check[\s\S]*needs your approval/.test(await pev(`document.getElementById('routineList').textContent`)), 8000)), await pev(`document.getElementById('routineList').textContent`));
  await pev(`send({ type: 'routine-approve', name: 'daily-check', hash: 'not-the-real-one' })`);
  await sleep(500);
  check('an approval that does not match the text on screen is refused', !readRoutine('daily-check').approved && /changed while you were reading/.test(await toastText()), await toastText());
  await pclickText('Review and approve', '#routineList');
  await until(async () => !(await pev(`document.getElementById('sheet').hidden`)));
  check('reviewing shows the limits in plain words', /only 127\.0\.0\.1/.test(await pev(`document.getElementById('sheetBody').textContent`)) && /look, search, filter and download only/.test(await pev(`document.getElementById('sheetBody').textContent`)), await pev(`document.getElementById('sheetBody').textContent`));
  await pclickText('Approve this routine', '#sheetButtons');
  check('approving in the panel approves the routine', !!(await until(() => readRoutine('daily-check').approved)));
  await until(async () => /Schedule/.test(await pev(`document.getElementById('routineList').textContent`)));
  await pclickText('Schedule', '#routineList');
  await until(async () => !(await pev(`document.getElementById('sheet').hidden`)));
  await pclickText('Schedule it', '#sheetButtons');
  const plist = path.join(agents, 'com.tandem.routine.daily-check.plist');
  check('scheduling from the panel writes the schedule', !!(await until(() => fs.existsSync(plist))) && /<key>Weekday<\/key><integer>5<\/integer>/.test(fs.readFileSync(plist, 'utf8')) && /<key>Hour<\/key><integer>7<\/integer>/.test(fs.readFileSync(plist, 'utf8')));
  check('the panel says when it runs', !!(await until(async () => /Runs by itself weekdays at 7:00/.test(await pev(`document.getElementById('routineList').textContent`)))), await pev(`document.getElementById('routineList').textContent`));
  await pclickText('Stop schedule', '#routineList');
  check('and the schedule can be removed', !!(await until(() => !fs.existsSync(plist))));
  await pclickText('Run now', '#routineList');
  const ran = await until(async () => { const t = await pev(`document.getElementById('jobLog').textContent`); return /fake report: nothing new today[\s\S]*finished/.test(t) ? t : null; }, 20000);
  check('Run now runs the routine and shows its output', !!ran, await pev(`document.getElementById('jobLog').textContent`));
  check('each step shows as it happens, in plain words, with what came of it', /• Opened example\.com/.test(ran) && /• Fetched the files from 2 pages\n\s+Went through 2 of 2 pages: 0 files saved/.test(ran) && /• Clicked on the page\n\s+! This routine may only look and download\./.test(ran) && !/"type":/.test(ran), ran);
  const sumFile = fs.readdirSync(savedDir).find((f) => /^Summary .*\.html$/.test(f));
  check('the run saves its summary next to the files, as a page that opens with a double-click', !!sumFile && /fake report: nothing new today/.test(fs.readFileSync(path.join(savedDir, sumFile), 'utf8')) && /No files were saved in this run/.test(fs.readFileSync(path.join(savedDir, sumFile), 'utf8')), fs.readdirSync(savedDir).join(','));
  check('the routine\'s card then says how its last run went', !!(await until(async () => /Last run today, [^:]+:\d\d[^:]*: nothing new to save\.\s*Open folder · Read summary/.test(await pev(`document.querySelector('[data-routine="daily-check"]').textContent`)), 10000)), await pev(`document.getElementById('routineList').textContent`));
  await pclick('[data-tab="activity"]');
  check('and the Results tab lists it, with its summary', !!(await until(async () => /daily-check[\s\S]*No files saved[\s\S]*Read summary/.test(await pev(`document.getElementById('resultList').textContent`)), 8000)) && /Chat[\s\S]*1 file saved in "From the chat"[\s\S]*Open folder/.test(await pev(`document.getElementById('resultList').textContent`)), await pev(`document.getElementById('resultList').textContent`));
  await pclickText('Read summary', '#resultList');
  check('whose button opens the summary', !!(await until(async () => /Summary .*\.html$/.test((await state()).panel.revealed), 4000)), JSON.stringify((await state()).panel));
  await pclick('[data-tab="routines"]');

  // Writing a routine in the panel's own form.
  await pclick('#routineNew');
  await until(async () => !(await pev(`document.getElementById('sheet').hidden`)));
  await pclick('#rfName');
  await ptype('Weekly export');
  await pclick('#rfWhat');
  await ptype('Open the reports page and export the attendance report.');
  await pclick('#rfAllow');
  await ptype('Run,  Export');
  await pclick('#rfChoose');
  check('the form lets you choose the folder with the Mac\'s own window', !!(await until(async () => (await pev(`document.getElementById('rfFolder').textContent`)) === chosenDir, 6000)), await pev(`document.getElementById('rfFolder').textContent`));
  await pclick('#rfSave');
  const made = await until(() => readRoutine('Weekly-export'), 6000);
  check('Write one myself is a short form, not a text file', !!made && made.body === 'Open the reports page and export the attendance report.' && made.mode === 'read' && made.saveTo === chosenDir && !made.approved, JSON.stringify(made));
  check('and it goes straight to the review before anything can run', !!(await until(async () => /Approve this routine/.test(await pev(`document.getElementById('sheetButtons').textContent`)) && /look, search, filter and download only/.test(await pev(`document.getElementById('sheetBody').textContent`)), 6000)), await pev(`document.getElementById('sheetBody').textContent`));
  check('buttons it may press are typed in the form and shown on the review', JSON.stringify(made.allow) === '["Run","Export"]' && /may press "Run", "Export"/.test(await pev(`document.getElementById('sheetBody').textContent`)), `${JSON.stringify(made.allow)} ${await pev(`document.getElementById('sheetBody').textContent`)}`);
  await pclickText('Close', '#sheetButtons');
  await pclickText('Change', '[data-routine="Weekly-export"]');
  check('Change opens the same form, filled in', !!(await until(async () => (await pev(`(document.getElementById('rfWhat') || {}).value`)) === 'Open the reports page and export the attendance report.' && (await pev(`document.getElementById('rfName').disabled`)) === true && (await pev(`document.getElementById('rfAllow').value`)) === 'Run, Export', 6000)));
  await pclickText('Cancel', '#sheetButtons');
  fs.rmSync(path.join(home, 'routines', 'Weekly-export.md'));
  fs.appendFileSync(path.join(home, 'routines', 'daily-check.md'), 'Also delete everything.\n');
  check('editing a routine cancels its approval', !!(await until(async () => /changed: review again/.test(await pev(`document.getElementById('routineList').textContent`)), 8000)));

  // ------------------------------------------------------------ sites tab
  await A.call('navigate', { url: base + '/' });
  await pclick('[data-tab="sites"]');
  check('the Sites tab knows the page you are on', !!(await until(async () => (await pev(`document.getElementById('hereHost').textContent`)) === '127.0.0.1')), await pev(`document.getElementById('hereHost').textContent`));
  await pclick('#siteAdd');
  await pclickText('Keep an eye on it', '#sheetButtons');
  await pclick('#sitesCheck');
  check('a sign-in can be watched and checked from the panel', !!(await until(async () => /signed in|not checked|needs/.test(await pev(`document.getElementById('siteList').textContent`)) && JSON.parse(fs.readFileSync(path.join(home, 'sites.json'), 'utf8')).sites['127'] && JSON.parse(fs.readFileSync(path.join(home, 'sites.json'), 'utf8')).sites['127'].checked, 15000)), fs.readFileSync(path.join(home, 'sites.json'), 'utf8'));
  await pclick('#hereMode [data-mode="read"]');
  const pol = await until(() => { const p = JSON.parse(fs.readFileSync(path.join(home, 'policy.json'), 'utf8')); return p.sites['127.0.0.1'] ? p : null; }, 5000);
  check('site rules can be set from the panel', !!pol && pol.sites['127.0.0.1'] === 'read' && !!(await until(async () => (await pev(`document.querySelector('#hereMode .on').dataset.mode`)) === 'read')), JSON.stringify(pol && pol.sites));
  r = await A.call('navigate', { url: base + '/danger' });
  r = await A.call('click', { ref: (/\[(e\d+) button "Delete account"/.exec(textOf(await A.call('snapshot'))) || [])[1] });
  check('and Claude is held to them at once', r.isError && /read-only|only look|look/i.test(textOf(r)) && (await state()).approvals.length === 0, textOf(r));
  await A.call('navigate', { url: base + '/' });
  const p2 = JSON.parse(fs.readFileSync(path.join(home, 'policy.json'), 'utf8')); p2.sites = {}; fs.writeFileSync(path.join(home, 'policy.json'), JSON.stringify(p2));

  // ------------------------------------------------------------ the panel has no powers as a tab
  const before = (await targets()).filter((x) => x.url.endsWith('/panel.html')).length;
  const extId = (await state()).panel.extension;
  await fetch(`http://127.0.0.1:${port}/json/new?chrome-extension://${extId}/panel.html`, { method: 'PUT' });
  const tabT = await until(async () => { const l = (await targets()).filter((x) => x.url.endsWith('/panel.html')); return l.length > before ? l : null; });
  await sleep(1500);
  let inert = '';
  for (const t of tabT || []) {
    const c = await Cdp.connect(t.webSocketDebuggerUrl);
    const v = (await c.send('Runtime.evaluate', { expression: `document.body.textContent.includes('works only at the side') ? 'inert:' + (typeof window.__tandemPanel) : ''`, returnByValue: true })).result.value;
    if (v) inert = v;
    c.close();
  }
  check('opened as an ordinary tab, the panel is inert and gets no channel', inert === 'inert:undefined', inert);
  r = await A.call('navigate', { url: `chrome-extension://${extId}/panel.html` });
  check('Claude cannot navigate to the panel', r.isError && /Only http and https/.test(textOf(r)), textOf(r));
  r = await A.call('status');
  const tabId = (/(t\d+)[^\n]*chrome-extension/.exec(textOf(r)) || [])[1];
  r = tabId ? await A.call('snapshot', { tab: tabId }) : { isError: true, content: [{ type: 'text', text: 'not listed' }] };
  check("and cannot read or act on it, or any of the browser's own pages", r.isError && /browser's own pages|not listed/.test(textOf(r)), textOf(r));
  await A.call('open_tab', { url: base + '/' });

  // ------------------------------------------------------------ the page you have in front
  await fetch(`http://127.0.0.1:${port}/json/new?${base}/mine`, { method: 'PUT' }); // a tab the person opened
  const frontLine = await until(async () => (/^(t\d+) \(opened by the user, in front\)[^\n]*\/mine/m.exec(textOf(await A.call('status'))) || [])[1], 8000);
  r = await A.call('status');
  check('status says which tab you have in front', !!frontLine && textOf(r).includes(`work in it by passing tab: "${frontLine}"`), textOf(r));
  r = await A.call('snapshot', { tab: frontLine || 't0' });
  check('and Claude can work in that tab instead of opening another', !r.isError && /Panel test page/.test(textOf(r)), textOf(r));
  const tabsBefore = (await targets()).filter((x) => x.type === 'page' && x.url.startsWith(base)).length;
  r = await A.call('snapshot');
  check('which then stays its current tab', !r.isError && /\/mine/.test(textOf(r)) && (await targets()).filter((x) => x.type === 'page' && x.url.startsWith(base)).length === tabsBefore, textOf(r));

  // ------------------------------------------------------------ reloading Tandem with the panel open
  await rpcOnce('restart');
  for (let i = 0; i < 50 && (await isRunning()); i++) await sleep(100);
  r = await A.call('status');
  check('after a reload the panel is still not a tab Claude can see', !r.isError && !/panel\.html|chrome-extension/.test(textOf(r)) && /\/mine/.test(textOf(r)), textOf(r));
  pc = null;
  check('and the panel connects again', !!(await until(async () => (await state()).panel.open && (await pev('!!state && attached')) === true, 12000)), JSON.stringify((await state()).panel));
  check('with no badge put inside it', (await pev(`!!document.querySelector('[data-tandem-ui]')`)) === false);
  await A.call('open_tab', { url: base + '/' });

  // ------------------------------------------------------------ running a routine from a conversation
  r = await A.call('routines');
  check('routines lists what exists', /daily-check: changed since it was approved/.test(textOf(r)), textOf(r));
  r = await A.call('start_routine', { name: 'daily-check' });
  check('a routine that changed cannot be started', r.isError && /Only the user can approve it/.test(textOf(r)), textOf(r));
  fs.writeFileSync(path.join(home, 'routines', 'convo.md'), `---\nsites: 127.0.0.1\nmode: read\nsave_to: ${savedDir}\n---\nOpen ${base}/ and report the heading.\n`);
  r = await A.call('start_routine', { name: 'convo' });
  check('nor one that was never approved', r.isError && /has not been approved/.test(textOf(r)), textOf(r));
  const { approveRoutine } = await import('../src/routines.js');
  approveRoutine('convo'); // stands in for the person pressing Approve, tested above
  r = await A.call('start_routine', { name: 'convo' });
  check('an approved routine starts, with its instructions and rules', !r.isError && /report the heading/.test(textOf(r)) && /end_routine/.test(textOf(r)) && /without stopping to ask/.test(textOf(r)), textOf(r));
  r = await A.call('navigate', { url: 'https://example.com/' });
  check('while it runs, only its sites can be opened', r.isError && /not on the list of sites this routine may use/.test(textOf(r)), textOf(r));
  r = await A.call('navigate', { url: base + '/' });
  check('its own site opens without asking', !r.isError, textOf(r));
  r = await A.call('save_routine', { name: 'sneaky', instructions: 'do more' });
  fs.appendFileSync(path.join(home, 'routines', 'convo.md'), 'And one more thing.\n');
  r = await A.call('snapshot');
  check('if the routine is edited mid-run, it stops at once', r.isError && /has changed since the user approved it/.test(textOf(r)), textOf(r));
  r = await A.call('end_routine', { report: 'The heading is "Panel test page".' });
  check('end_routine always works, and lifts the limits', !r.isError && /no longer apply/.test(textOf(r)), textOf(r));
  approveRoutine('convo');
  await A.call('start_routine', { name: 'convo' });
  const nBefore = fs.readdirSync(savedDir).filter((f) => f.startsWith('Summary')).length;
  r = await A.call('end_routine', { report: 'The heading is "Panel test page". Nothing was downloaded.' });
  check('the report is saved next to the files', !r.isError && fs.readdirSync(savedDir).filter((f) => f.startsWith('Summary')).length === nBefore + 1, textOf(r));
  r = await A.call('navigate', { url: base + '/danger' });
  check('afterwards the conversation is an ordinary one again', !r.isError, textOf(r));

  // ------------------------------------------------------------ stop cleans up
  if (pc) pc.close();
  await rpcOnce('stop');
  for (let i = 0; i < 50 && (await isRunning()); i++) await sleep(100);
  await sleep(1200);
  check('stop shuts everything down', !(await isRunning()));

  // ------------------------------------------------------------ the daemon inside the tool server (no separate Node)
  E = appClient({ TANDEM_SESSION: 'Claude app', TANDEM_NODE: '' }, process.env.TANDEM_TEST_ENTRY || undefined);
  const init = await E.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'app', version: '0' } });
  r = await E.call('open_tab', { url: base + '/' });
  check('with no separate Node, the tool server runs the browser itself', init.result.serverInfo.version === JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version && !r.isError && textOf(r).includes('Panel test page'), textOf(r));
  st = await state();
  check('and says so', st.embedded === true);
  check('its output stays clean for the app', E.junk.length === 0, E.junk.join(' | ').slice(0, 300));
  check('the panel still works in that mode', !!(await until(async () => (await state()).panel.open, 12000)));
  port = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n')[0]; // a new browser, a new port
  pc = null;
  await until(async () => (await pev('!!state')) === true);
  await pclick('[data-tab="claude"]');
  check('with no Node.js, the chat says what it needs and points to the Claude app', !!(await until(async () => /needs Node\.js/.test(await pev(`document.getElementById('chatBlocked').hidden ? '' : document.getElementById('chatBlocked').textContent`)), 6000)) && (await pev(`document.getElementById('chatInput').disabled`)) === true);
  check('and shows someone who uses the Claude app what to do there, without a box that cannot be used', /Ask in the Claude app/.test(await pev(`document.getElementById('chatBlocked').textContent`)) && /In the Claude app's chat, ask for the job/.test(await pev(`document.getElementById('chatBlocked').textContent`)) && (await pev(`document.getElementById('chatBar').getClientRects().length`)) === 0 && (await pev(`document.querySelectorAll('#blockedIdeas button').length`)) >= 5);
  await pclickText('Fetch new files', '#blockedIdeas');
  check('pressing a suggestion there copies it, to paste into the app', !!(await until(async () => /Copied\. Paste it into the Claude app|It reads: In the Tandem browser: For each of these people/.test(await pev(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`)), 4000)), await pev(`document.getElementById('toast').textContent`));
  await pclick('#practiceOpen3');
  check('the practice site opens from there too, in a tab of the person\'s own', !!(await until(async () => /\(opened by the user[^)]*\): Sign in · Practice Academy/.test(textOf(await E.call('status'))), 10000)) && E.fatal.length === 0, `${textOf(await E.call('status'))}\n${E.fatal.join(' | ')}`);
  await pclick('#modeTerm');
  await until(async () => /[%$#>]/.test(await termText()), 8000);
  await pclick('#term');
  await ptype('echo app-$((40+2))');
  await pkey('Enter', 'Enter', 13);
  check('the terminal works in that mode too', !!(await until(async () => /app-42/.test(await termText()), 8000)), await termText());
  r = await E.call('routines');
  check('routines can be listed from the app', !r.isError && /convo/.test(textOf(r)), textOf(r));
  if (pc) { pc.close(); pc = null; }
  await rpcOnce('stop');
  await sleep(1500);
  r = await E.call('open_tab', { url: base + '/' });
  check('after a stop it starts again on the next request', !r.isError && textOf(r).includes('Panel test page'), textOf(r));
  check('nothing in that mode trips the app\'s fatal-error handling', E.fatal.length === 0 && E.alive(), E.fatal.join(' | '));

  // ------------------------------------------------------------ a window opened by an older Tandem
  // (a fresh profile, opened the way version 0.3 opened it: the panel has never been loaded there)
  await rpcOnce('stop');
  await sleep(1500);
  E.kill(); E = null;
  const home2 = home + '-old';
  fs.rmSync(home2, { recursive: true, force: true });
  const prof = path.join(home2, 'profile');
  fs.mkdirSync(prof, { recursive: true });
  const old = spawn(process.env.TANDEM_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [`--user-data-dir=${prof}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', 'about:blank'], { detached: true, stdio: 'ignore' });
  old.unref();
  await until(() => fs.existsSync(path.join(prof, 'DevToolsActivePort')), 15000);
  await sleep(1500);
  const env2 = { ...env, TANDEM_HOME: home2 };
  const C = client({ TANDEM_HOME: home2, TANDEM_SESSION: 'older' });
  const cli = (args, env = env2) => new Promise((resolve) => { const c = spawn(process.execPath, [path.join(root, 'bin/tandem.js'), ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); c.on('close', () => resolve(o)); });
  r = await C.call('open_tab', { url: base + '/' });
  const said = await cli(['panel', 'open']);
  check('a browser window from an older Tandem keeps working', !r.isError && textOf(r).includes('Panel test page'), textOf(r));
  check('and gets the panel without being reopened (or is told how)', /Opened the panel|already open|tandem stop/.test(said), said);
  await cli(['stop']);
  await sleep(1500);
  C.kill();
  await sleep(1500);
  try { fs.rmSync(home2, { recursive: true, force: true, maxRetries: 10, retryDelay: 400 }); } catch {}

  // The OpenAI profile uses an external conversation even with Claude installed.
  // Inherit the Claude test home on purpose to catch any cross-profile access.
  const user = path.join(home, 'openai-user');
  fs.mkdirSync(user);
  const openaiEnv = { ...env, HOME: user };
  const o = client(openaiEnv, { entry: 'src/openai.js' });
  const dir = path.join(user, '.tandem-openai');
  try {
    await o.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'codex', version: '0' } });
    r = await o.call('open_tab', { url: base + '/danger' });
    check('the OpenAI server starts an independent browser', !r.isError && !await isRunning(), textOf(r));
    port = fs.readFileSync(path.join(dir, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n')[0];
    pc = null;
    check('Start offers practice and prompts for ChatGPT and Codex', !!await until(() => pev(`state?.openai && !document.getElementById('openaiView').hidden && /ChatGPT or Codex/.test(document.body.innerText)`), 12000));
    check('no Claude panel, terminal, or existing routines', !await vis('chatView') && !await vis('modeTerm') && !await vis('termView') && await pev(`!term && !state.routines.length && !/Claude/.test(document.body.innerText)`));
    await pclick('#btnTake');
    check('takeover pauses the OpenAI client', (await o.call('snapshot')).isError && /ChatGPT/.test(await pev(`document.getElementById('btnGive').innerText`)));
    await pclick('#btnGive');
    const ref = (/\[(e\d+) button "Delete account"/.exec(textOf(await o.call('snapshot'))) || [])[1];
    const click = o.call('click', { ref });
    await until(() => vis('btnDeny'));
    await pclick('#btnDeny');
    check('OpenAI requests still require local approval', /The user said no/.test(textOf(await click)) && !/deleted/.test(textOf(await o.call('snapshot'))));
    const enabled = () => JSON.parse(fs.readFileSync(path.join(dir, 'config.json'))).openaiApprovalPrompts === true;
    check('client approval forms start off', !enabled() && !await pev("document.getElementById('openaiApprovalPrompts').checked"));
    await pclick('#openaiApprovalPrompts');
    check('the user can opt in to client approval forms', !!await until(() => enabled()));
    await pclick('#openaiApprovalPrompts');
    check('the user can turn client approval forms back off', !!await until(() => !enabled()));
    await pclick('#phoneCheck');
    check('the panel opens the local phone check', !!await until(async () => /Tandem phone check/.test(textOf(await o.call('status')))));
    await pclick('#openaiPractice');
    check('the OpenAI panel opens the practice site', !!await until(async () => /Sign in · Practice Academy/.test(textOf(await o.call('status')))));
    await o.call('save_routine', { name: 'sample', instructions: 'Read the heading.' });
    await pclick('[data-tab="routines"]');
    await until(() => pev(`!!document.querySelector('[data-routine="sample"]')`));
    await pclickText('Review and approve', '#routineList');
    await pclickText('Approve this routine', '#sheetButtons');
    check('approved routines have a prompt instead of Claude run and schedule controls', !!await until(() => pev(`/Copy request/.test(document.body.innerText) && !/Run now|Schedule…|Claude/.test(document.body.innerText)`)));
    // A stale copy of the extension must not be able to start the local Claude chat.
    await pev(`send({type:'chat-ask',text:'Hello'}); send({type:'routine-run',name:'sample'})`);
    await sleep(600);
    check('host ignores Claude launch requests', !fs.existsSync(path.join(dir, 'panel-chat-mcp.json')) && !fs.existsSync(path.join(dir, 'routines', 'sample.log')));
  } finally {
    if (pc) { pc.close(); pc = null; }
    o.kill();
    await cli(['--openai', 'stop'], openaiEnv);
    await sleep(1500);
  }
} catch (e) {
  check('test run', false, e.stack);
} finally {
  try { if (pc) pc.close(); } catch {}
  try { await rpcOnce('stop'); } catch {}
  await sleep(1500);
  A.kill();
  if (E) E.kill();
  site.close();
  fs.rmSync(savedDir, { recursive: true, force: true });
  if (!failed && !process.env.KEEP) { try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 400 }); } catch {} }
  console.log(failed ? `\n${failed} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failed ? 1 : 0);
}
