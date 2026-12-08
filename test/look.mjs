// A look at the badge in each state, plus a smoke check on a real public site.
// Uses a throwaway profile. Pictures go to the folder given as the first argument.
//   node test/look.mjs /some/folder
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.resolve(process.argv[2] || path.join(root, '.test-home-look-shots'));
const home = path.join(root, '.test-home');
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(out, { recursive: true });
process.env.TANDEM_HOME = home;
const env = { ...process.env, TANDEM_HOME: home, TANDEM_NO_NOTIFY: '1', TANDEM_SESSION: 'invoices' };
const { rpcOnce } = await import('../src/client.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const site = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><title>Draft</title><body style="font:16px system-ui;margin:40px"><h1>My post</h1><p>Some text.</p><button>Publish</button><div style="position:fixed;right:16px;bottom:16px;background:#246;color:#fff;padding:12px 16px;border-radius:8px">Chat with us</div></body>');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${site.address().port}`;

const proc = spawn(process.execPath, [path.join(root, 'src/mcp.js')], { env, stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; let nextId = 1; const pending = new Map();
proc.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) { const m = JSON.parse(line); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } } });
const request = (method, params) => new Promise((resolve) => { const id = nextId++; pending.set(id, resolve); proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const call = async (name, args = {}) => { const r = (await request('tools/call', { name, arguments: args })).result; return r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'); };

try {
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'look', version: '0' } });
  let snap = await call('open_tab', { url: base + '/' });
  const [port, wsPath] = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n');
  const side = await chromium.connectOverCDP(`ws://127.0.0.1:${port}${wsPath}`);
  const pg = side.contexts()[0].pages().find((p) => p.url().startsWith(base));
  const shot = async (name) => { await sleep(500); await pg.screenshot({ path: path.join(out, name + '.png') }); };
  await sleep(9500);
  await shot('1-idle');
  const slow = call('wait_for', { text: 'never', timeout_seconds: 6 });
  await sleep(600);
  await shot('2-busy');
  await slow;
  snap = await call('snapshot');
  const ref = (/\[(e\d+) button "Publish"/.exec(snap) || [])[1];
  const click = call('click', { ref });
  await sleep(900);
  await shot('3-approval');
  await rpcOnce('deny', {});
  await click;
  await call('request_user_takeover', { reason: 'Sign in to Vercel' });
  await shot('4-needs-you');
  await rpcOnce('resume', {});
  await rpcOnce('pause', {});
  await shot('5-you-took-over');
  await rpcOnce('resume', {});
  const start = side.contexts()[0].pages().find((p) => p.url().startsWith('file:'));
  if (start) { await start.bringToFront(); await sleep(400); await start.screenshot({ path: path.join(out, '6-start-page.png') }); }

  // real public site, read only
  console.log((await call('navigate', { url: 'https://en.wikipedia.org/wiki/Tandem_bicycle' })).split('\n').slice(0, 4).join('\n'));
  await sleep(600);
  await pg.bringToFront();
  await shot('7-real-site');
  console.log('--- article');
  console.log((await call('extract', { kind: 'article', max_chars: 500 })).slice(0, 700));
  console.log('--- table');
  console.log((await call('navigate', { url: 'https://en.wikipedia.org/wiki/List_of_tallest_buildings' })).split('\n').slice(0, 3).join('\n'));
  console.log((await call('extract', { kind: 'table', limit: 5, max_chars: 900 })).slice(0, 1100));
  console.log('--- query');
  console.log((await call('snapshot', { query: 'Burj Khalifa', max_chars: 600 })).slice(0, 700));
  console.log('--- sign-in page');
  console.log((await call('navigate', { url: 'https://github.com/login' })).slice(0, 900));
  await side.close();
} finally {
  try { await rpcOnce('stop'); } catch {}
  await sleep(1500);
  proc.kill();
  site.close();
  fs.rmSync(home, { recursive: true, force: true });
  process.exit(0);
}
