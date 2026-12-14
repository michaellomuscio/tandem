// Real OpenAI stdio clients and Chrome, with a local page and no model.
// Run with node test/cancel.mjs. The delayed approval cases take 40 seconds.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Cdp } from '../src/cdp.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-cancel-'));
Object.assign(process.env, { HOME: home, TANDEM_OPENAI: '1', TANDEM_NO_NOTIFY: '1' });
const { rpcOnce, isRunning } = await import('../src/client.js');
const site = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  const button = '<button onclick="this.textContent=\'Deleted\'">Delete account</button>';
  res.end(req.url === '/third' ? button + button : button);
});
site.listen(0, '127.0.0.1');
await once(site, 'listening');
const url = `http://127.0.0.1:${site.address().port}/`;
const clients = [];

async function client(capabilities = {}) {
  const proc = spawn(process.execPath, [fileURLToPath(new URL('../src/openai.js', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'] });
  clients.push(proc);
  const replies = new Map();
  const forms = [];
  const send = (msg) => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  readline.createInterface({ input: proc.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.method === 'elicitation/create') { forms.push(msg.id); return; }
    replies.set(msg.id, msg.result);
  });
  let next = 0;
  async function result(id) {
    const until = Date.now() + 55000;
    while (!replies.has(id) && Date.now() < until) await sleep(50);
    assert(replies.has(id), 'No reply to request ' + id);
    return replies.get(id);
  }
  function call(name, args = {}) {
    const id = ++next;
    send({ id, method: 'tools/call', params: { name, arguments: args } });
    return id;
  }
  const text = async (name) => (await result(call(name))).content[0].text;
  send({ id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities, clientInfo: { name: 'codex', version: 'test' } } });
  await result(0);
  send({ method: 'notifications/initialized' });
  async function open(suffix = '') {
    assert(!(await result(call('open_tab', { url: url + suffix }))).isError);
    const tab = /(t\d+) \(yours, current/.exec(await text('status'))[1];
    const refs = [...(await text('snapshot')).matchAll(/\[(e\d+) button "Delete account"/g)];
    return (index = 0) => call('click', { ref: refs[index][1], tab });
  }
  return { proc, replies, result, text, forms, send, call, open, click: await open(),
    cancel: (requestId) => send({ method: 'notifications/cancelled', params: { requestId } }) };
}

async function pending(count, inflight) {
  const until = Date.now() + 7000;
  do {
    const state = await rpcOnce('state');
    if (state.approvals.length === count && state.inflight === inflight) return state.approvals.map((a) => a.id);
    await sleep(100);
  } while (Date.now() < until);
  assert.fail(`Expected ${count} pending requests and ${inflight} active steps`);
}

try {
  const a = await client({ elicitation: { form: {} } });
  const b = await client();
  const config = path.join(home, '.tandem-openai', 'config.json');
  const prefs = JSON.parse(fs.readFileSync(config, 'utf8'));
  fs.writeFileSync(config, JSON.stringify({ ...prefs, openaiApprovalPrompts: true }));
  const first = a.click();
  const [aId] = await pending(1, 1);
  const other = b.click();
  const [, bId] = await pending(2, 2);
  assert.equal((await rpcOnce('approve')).ok, false, 'An ambiguous approval must be refused');
  assert.equal(a.forms.length, 1);
  a.cancel(first);
  assert.deepEqual(await pending(1, 1), [bId]);
  a.send({ id: a.forms[0], result: { action: 'accept', content: { approved: true } } });
  assert.equal((await rpcOnce('approve', { id: aId })).ok, false);
  assert.equal((await rpcOnce('approve', { id: bId })).ok, true);
  assert(!(await b.result(other)).isError);
  assert.match(await b.text('snapshot'), /Deleted/);
  assert.doesNotMatch(await b.text('status'), /Approved by the user/);
  assert.match(await a.text('snapshot'), /Delete account/);
  assert(!a.replies.has(first), 'A cancelled MCP request must not receive a reply');
  console.log('PASS  Cancellation stopped only the requested step. A late form response was ignored. Used grants disappear.');

  for (const takeover of ['manual', 'requested']) {
    const action = a.click();
    const [id] = await pending(1, 1);
    if (takeover === 'manual') await rpcOnce('pause');
    else await b.result(b.call('request_user_takeover', { reason: 'Sign in' }));
    await pending(0, 0);
    assert((await a.result(action)).isError);
    assert.equal((await rpcOnce('approve', { id })).ok, false);
    await rpcOnce('resume');
    assert.equal((await rpcOnce('approve', { id })).ok, false);
    assert.match(await a.text('snapshot'), /Delete account/);
  }
  console.log('PASS  Both takeover routes cleared live approvals and required fresh permission after hand-back.');

  a.click();
  const [closed] = await pending(1, 1);
  a.proc.stdin.end();
  await pending(0, 0);
  assert.equal((await rpcOnce('approve', { id: closed })).ok, false);
  console.log('PASS  Closing stdio revoked the pending request.');

  const c = await client();
  const d = await client();
  // Simulate a person navigating and closing tabs while approval is pending.
  const port = fs.readFileSync(path.join(home, '.tandem-openai', 'profile', 'DevToolsActivePort'), 'utf8').split('\n')[0];
  const changed = await c.open('changed');
  const closedTab = await c.open('closed');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = (name) => targets.find((t) => t.url === url + name);
  const navAction = changed();
  const [navId] = await pending(1, 1);
  const closeAction = closedTab();
  const [, closeId] = await pending(2, 2);
  const page = await Cdp.connect(target('changed').webSocketDebuggerUrl);
  try { await page.send('Page.navigate', { url: url + 'new' }); } finally { page.close(); }
  assert.deepEqual(await pending(1, 1), [closeId]);
  assert.equal((await rpcOnce('approve', { id: navId })).ok, false);
  await fetch(`http://127.0.0.1:${port}/json/close/${target('closed').id}`);
  await pending(0, 0);
  assert.equal((await rpcOnce('approve', { id: closeId })).ok, false);
  assert((await c.result(navAction)).isError && (await c.result(closeAction)).isError);
  console.log('PASS  Navigation and close invalidated only the affected tab.');

  // All steps reach the normal OpenAI approval deadline. One process then
  // disappears between calls. The other gets mixed decisions for three tabs.
  const second = await c.open('second');
  const third = await c.open('third');
  const late = c.click();
  const [lateId] = await pending(1, 1);
  const later = second();
  const [, laterId] = await pending(2, 2);
  const unused = third();
  const [, , unusedId] = await pending(3, 3);
  const orphan = d.click();
  const [, , , orphanId] = await pending(4, 4);
  for (const response of await Promise.all([c.result(late), c.result(later), c.result(unused), d.result(orphan)])) {
    assert.match(response.content[0].text, /wait_for_user/);
  }
  d.proc.kill('SIGKILL');
  await once(d.proc, 'exit');
  assert.equal((await rpcOnce('approve', { id: orphanId })).ok, false);
  assert.deepEqual(await pending(3, 0), [lateId, laterId, unusedId]);
  assert.equal((await rpcOnce('deny', { id: lateId })).ok, true);
  assert.equal((await rpcOnce('deny', { id: laterId })).ok, true);
  assert.doesNotMatch(await c.text('status'), /Approved by the user/);
  assert.equal((await rpcOnce('approve', { id: unusedId })).ok, true);
  for (const text of [await c.text('status'), await c.text('wait_for_user')]) {
    assert.equal(text.match(/user said no/g)?.length, 2, text);
    assert.match(text, /Approved by the user|The user approved/);
  }
  assert.doesNotMatch(await c.text('status'), /user said no/);
  assert.match(await c.text('snapshot'), /Delete account/);
  console.log('PASS  Orphaned requests expired. Both late denials and the approval reached status and wait_for_user.');
  const otherButton = third(1);
  const [otherId] = await pending(1, 1);
  assert((await rpcOnce('deny', { id: otherId })).ok);
  assert((await c.result(otherButton)).isError);
  assert.match(await c.text('status'), /Approved by the user/);
  console.log('PASS  Another button with the same label could not use the grant.');
  await rpcOnce('pause');
  await rpcOnce('resume');
  const retry = third();
  const [newId] = await pending(1, 1);
  assert.notEqual(newId, unusedId);
  await rpcOnce('deny', { id: newId });
  assert((await c.result(retry)).isError);
  console.log('PASS  An unused grant did not survive takeover.');
} finally {
  for (const p of clients) if (p.exitCode === null && !p.signalCode) p.kill();
  if (await isRunning()) {
    await rpcOnce('stop');
    for (let i = 0; i < 50 && await isRunning(); i++) await sleep(100);
  }
  site.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
