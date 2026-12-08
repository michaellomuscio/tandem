// A live rehearsal of the panel with the real Claude Code (it costs a little): ask in the
// panel's chat (or, with --terminal, its terminal) and watch Claude drive the test browser.
// Throwaway profile; nothing of yours is touched.
//   node test/panel-live.mjs [folder for pictures] [--terminal]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const home = path.join(root, '.test-home-live');
const useTerm = process.argv.includes('--terminal');
const outArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const out = outArg ? path.resolve(outArg) : '';
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });
if (out) fs.mkdirSync(out, { recursive: true });
Object.assign(process.env, { TANDEM_HOME: home, TANDEM_NO_NOTIFY: '1', TANDEM_LAUNCH_AGENTS: path.join(home, 'agents') });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ notify: { mac: false, remindMinutes: [] } }));
const { rpc, rpcOnce } = await import('../src/client.js');
const { Cdp } = await import('../src/cdp.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const secret = 'Heron ' + Math.floor(1000 + Math.random() * 9000);
const secret2 = 'Otter ' + Math.floor(1000 + Math.random() * 9000);
const site = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>Rehearsal</title><h1>${req.url.startsWith('/second') ? secret2 : secret}</h1><p>A page for the rehearsal.</p>`); });
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${site.address().port}`;

await rpc('show');
let c;
let port;
async function connect() {
  for (let i = 0; i < 80; i++) { const st = await rpcOnce('state').catch(() => null); if (st && st.panel && st.panel.open) break; await sleep(250); }
  [port] = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n');
  const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.url.endsWith('/panel.html'));
  c = await Cdp.connect(t.webSocketDebuggerUrl);
  await sleep(2000);
}
const ev = async (expression) => (await c.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
const click = async (sel) => {
  const box = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(300);
};
const term = () => ev(`(() => { const b = term.buffer.active; const o = []; for (let i = 0; i < b.length; i++) o.push(b.getLine(i).translateToString(true)); return o.join('\\n').replace(/\\n{3,}/g, '\\n\\n'); })()`);
const chatText = () => ev(`[...document.querySelectorAll('#chatList .msg')].map((x) => (x.classList.contains('you') ? 'YOU: ' : x.classList.contains('step') ? '  ' : x.classList.contains('note') ? 'NOTE: ' : 'CLAUDE: ') + x.textContent.trim()).join('\\n')`);
const idle = () => ev(`!document.getElementById('chatSend').hidden`);
const shot = async (name) => { if (!out) return; const { data } = await c.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64')); };
let failed = 0;
async function ask(text, want, label) {
  await click('#chatInput');
  await c.send('Input.insertText', { text });
  await click('#chatSend');
  const started = Date.now();
  let ok = false;
  while (Date.now() - started < 180000) {
    await sleep(1500);
    const said = (await chatText()).split('\n').filter((l) => l.startsWith('CLAUDE: ')).pop() || '';
    if (said.includes(want) && (await idle())) { ok = true; break; }
    if ((await idle()) && Date.now() - started > 4000) break;
  }
  if (!ok) failed++;
  console.log(`${ok ? 'OK' : 'NOT CONFIRMED'}: ${label} (${Math.round((Date.now() - started) / 1000)}s)`);
}

await connect();
// The person has a page open; the requests name neither Tandem nor (at first) an address.
await fetch(`http://127.0.0.1:${port}/json/new?${base}/`, { method: 'PUT' });
await sleep(1500);
if (useTerm) {
  await click('#modeTerm');
  await sleep(2500);
  await click('#ask');
  await c.send('Input.insertText', { text: 'What is the main heading on the page I have open? One short sentence.' });
  await click('#askSend');
  const started = Date.now();
  let ok = false;
  while (Date.now() - started < 180000) { await sleep(3000); if ((await term()).replace(/\s+/g, ' ').includes(secret)) { ok = true; break; } }
  await sleep(2500);
  await shot('live-claude-in-terminal');
  if (!ok) failed++;
  console.log(`${ok ? 'OK' : 'NOT CONFIRMED'}: Claude, started in the panel's terminal, read the page you had open (${Math.round((Date.now() - started) / 1000)}s)`);
  console.log(await term());
} else {
  await ask('What is the main heading on the page I have open?', secret, 'asked in the chat, Claude read the page you had open');
  await shot('live-chat-1');
  await ask(`Now open ${base}/second and tell me the heading there.`, secret2, 'a follow-up in the same conversation opened another page');
  await shot('live-chat-2');
  c.close();
  await rpcOnce('restart');
  await sleep(1500);
  await rpc('state'); // starts Tandem's background process again
  await connect();
  await ask('From memory, without looking again: what was the first heading you told me?', secret, 'after Tandem was reloaded, the conversation carried on where it left off');
  await shot('live-chat-3');
  console.log('--- the chat as the panel shows it ---');
  console.log(await chatText());
}
console.log('--- what Tandem logged ---');
console.log(fs.readFileSync(path.join(home, 'activity.log'), 'utf8').split('\n').filter((l) => /PANEL|panel/.test(l)).slice(-14).map((l) => l.slice(0, 150)).join('\n'));
c.close();
site.close();
await rpcOnce('stop').catch(() => {});
await sleep(1200);
for (let i = 0; i < 5; i++) { try { fs.rmSync(home, { recursive: true, force: true }); break; } catch { await sleep(500); } }
process.exit(failed ? 1 : 0);
