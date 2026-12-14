// Optional live MCP test: node test/codex.mjs (requires codex on PATH and Chrome).
// Exercises the Codex client without a login or a model turn. Only fake school data.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Cdp } from '../src/cdp.js';
import { startPractice } from '../src/practice.js';

// Both tests run in fresh processes. Only import profile-dependent modules
// after assigning a temporary home, including for the user's control socket.
export async function withCodex(run) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-codex-'));
  const env = { HOME: home, CODEX_HOME: path.join(home, '.codex'), PATH: process.env.PATH };
  const options = { env, cwd: home };
  const install = fileURLToPath(new URL('../tools/connect-openai.mjs', import.meta.url));
  const config = path.join(env.CODEX_HOME, 'config.toml');
  process.env.HOME = home;
  process.env.TANDEM_HOME = path.join(home, '.tandem-openai');
  const { rpcOnce, isRunning } = await import('../src/client.js');

  let site;
  try {
    fs.mkdirSync(env.CODEX_HOME);
    execFileSync('codex', ['--version'], { ...options, timeout: 5000 });
    // Keep credentials out of the OS keychain and direct any model preconnect to loopback.
    fs.writeFileSync(config, `
  cli_auth_credentials_store = "file"
  model_provider = "offline"
  [model_providers.offline]
  name = "Local test"
  base_url = "http://127.0.0.1:1"
  wire_api = "responses"
  `);
    execFileSync(process.execPath, [install], options);
    const hints = { HOME: home, TANDEM_NO_NOTIFY: '1' };
    if (process.env.TANDEM_CHROME) hints.TANDEM_CHROME = process.env.TANDEM_CHROME;
    fs.appendFileSync(config, '\n[mcp_servers.tandem.env]\n' +
      Object.entries(hints).map(([k, v]) => k + ' = ' + JSON.stringify(v)).join('\n') + '\n');
    const configured = fs.readFileSync(config, 'utf8');
    execFileSync(process.execPath, [install], options);
    assert.equal(fs.readFileSync(config, 'utf8'), configured, 'Reinstall changed Codex settings');
    site = await startPractice({ delay: 0.25 });

    async function signIn() {
      // Simulate the user signing in to the fake portal during takeover.
      const portFile = path.join(process.env.TANDEM_HOME, 'profile', 'DevToolsActivePort');
      const [port, endpoint] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
      const chrome = await Cdp.connect('ws://127.0.0.1:' + port + endpoint);
      try {
        await chrome.send('Storage.setCookies', { cookies: [
          { name: 'sid', value: site.signIn(), domain: '127.0.0.1', path: '/', httpOnly: true },
        ] });
      } finally { chrome.close(); }
    }
    await run({ home, options, config, site, signIn, rpcOnce, isRunning });
  } finally {
    if (await isRunning()) {
      await rpcOnce('stop');
      for (let i = 0; i < 100 && await isRunning(); i++) await sleep(100);
      assert(!await isRunning(), 'Tandem did not stop');
    }
    await site?.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 4 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await withCodex(runTools);
}

async function runTools(context) {
  // Small controls absent from the practice portal. No external sites or files.
  const controls = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><title>Controls</title>
      <button style="width:150px;height:56px" onmouseenter="msg.textContent='Hovered'" onclick="msg.textContent=confirm('Ready?')?'Yes':'Dismissed'">Action</button>
      <input aria-label="Title"><select aria-label="Color" onchange="msg.textContent=this.value"><option>Red</option><option>Blue</option></select>
      <input type="file" onchange="msg.textContent=this.files[0].name">
      <div draggable="true" ondragstart="event.dataTransfer.setData('text/plain','Item')">Item</div>
      <div draggable="true" ondragover="event.preventDefault()" ondrop="event.preventDefault();msg.textContent='Dropped'">Target</div>
      <p id="msg"></p><a href="/file" download="controls.html">Example</a>
      <div style="height:2400px"></div><button>Bottom</button>`);
  });
  const client = spawn('codex', ['app-server'], { ...context.options, stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    await exerciseTools(client, controls, context);
  } finally {
    controls.close();
    if (client?.exitCode === null && client.signalCode === null) {
      const closed = once(client, 'close');
      client.stdin.end();
      const timer = setTimeout(() => client.kill(), 3000);
      await closed;
      clearTimeout(timer);
    }
  }
}

async function exerciseTools(client, controls, { home, config, site, signIn, rpcOnce, isRunning }) {
  const { approveRoutine } = await import('../src/routines.js');
  const replies = readline.createInterface({ input: client.stdout })[Symbol.asyncIterator]();
  let seq = 0;
  async function request(method, params) {
    const id = ++seq;
    const timeout = setTimeout(() => client.kill(), 60000);
    try {
      client.stdin.write(JSON.stringify({ method, id, params }) + '\n');
      while (true) {
        const line = await replies.next();
        assert(!line.done, 'Codex stopped or timed out during ' + method);
        const message = JSON.parse(line.value);
        if (message.id !== id) continue; // Notifications.
        assert(!message.error, method + ' failed: ' + message.error?.message);
        return message.result;
      }
    } finally { clearTimeout(timeout); }
  }

  await request('initialize', { clientInfo: { name: 'tandem-test', version: '1.0' }, capabilities: { experimentalApi: true } });
  client.stdin.write('{"method":"initialized"}\n');
  const { thread } = await request('thread/start', { cwd: home, ephemeral: true });
  const threadId = thread.id;
  const { data } = await request('mcpServerStatus/list', { threadId, serverName: 'tandem' });
  const tandem = data.find((s) => s.name === 'tandem');
  assert(tandem, 'Tandem is missing from Codex');
  assert.equal(Object.keys(tandem.tools).length, 39);
  console.log('PASS  Codex discovered all 39 tools');

  const exercised = new Set();
  async function call(tool, args = {}, expectError = false) {
    const r = await request('mcpServer/tool/call', { threadId, server: 'tandem', tool, arguments: args });
    const text = r.content[0]?.text || '';
    assert.equal(!!r.isError, expectError, tool + ' returned ' + text);
    if (!r.isError) exercised.add(tool);
    if (tool === 'screenshot') assert(r.content.some((c) => c.type === 'image' && c.data.length > 2000));
    return text;
  }

  async function ref(pattern) {
    const match = (await call('snapshot')).match(pattern);
    assert(match, 'Missing element ' + pattern);
    return match[1];
  }
  const click = async (pattern, expectError) => call('click', { ref: await ref(pattern) }, expectError);
  await call('status');
  assert(await isRunning(), 'Expected the OpenAI daemon under the temporary home');
  await call('open_tab', { url: site.base + '/list' });
  assert.match(await call('snapshot'), /Students to fetch/);
  const table = await call('read_table');
  for (const row of site.listed) assert(table.includes(row.id), 'Missing student ' + row.id);
  console.log('PASS  Codex launched the browser and read the practice sheet');

  assert.match(await call('extract', { kind: 'table' }), /Student ID/);
  assert.match(await call('collect_pages', { extract: { kind: 'table' }, filename: 'roster', max_pages: 1 }), /Collected 5 rows/);
  assert.match(await call('check_sign_in', { url: site.base + '/reports' }), /needs sign-in/);
  await call('navigate', { url: site.base + '/login' });
  const password = (await call('snapshot')).match(/\[(e\d+) textbox "Password"/);
  assert(password, 'Missing password field');
  assert.match(await call('type', { ref: password[1], text: 'dummy' }, true), /never types/);
  await call('request_user_takeover', { reason: 'Sign in' });
  assert.match(await call('snapshot', {}, true), /taken control/);
  await signIn();
  await rpcOnce('resume', { note: 'Practice only' });
  assert.match(await call('wait_for_user'), /Practice only/);
  console.log('PASS  Password refusal, takeover and hand-back');

  const report = site.report(101);
  await call('navigate', { url: site.base + '/reports/101' });
  await call('capture_responses', { action: 'start', match: '/api/reports' });
  await click(/\[(e\d+) button "Run"/);
  await call('wait_for', { text: 'Finished' });
  assert.match(await call('capture_responses', { action: 'list' }), /api\/reports\/101\/run/);
  await call('capture_responses', { action: 'stop' });
  await click(/\[(e\d+) button "Export/);
  assert.match(await call('save_files', { match: 'CSV file' }), /Saved 1 file/);
  const file = report.name + '.csv';
  assert(fs.existsSync(path.join(process.env.TANDEM_HOME, 'downloads', file)));
  const saved = await call('read_table', { file });
  for (const row of report.rows) assert(saved.includes(row.ID), 'Missing exported row ' + row.ID);
  console.log('PASS  Codex exported and read all', report.rows.length, 'rows in the isolated OpenAI profile');

  // Simulate a denial through the user's controls, which are outside MCP.
  async function denySignOut() {
    for (let i = 0; i < 100; i++) {
      const { approvals } = await rpcOnce('state');
      if (approvals.length) {
        assert.match(approvals[0].what, /Sign out/);
        return rpcOnce('deny', { id: approvals[0].id });
      }
      await sleep(100);
    }
    assert.fail('No approval requested for Sign out');
  }
  const [denial] = await Promise.all([click(/\[(e\d+) link "Sign out"/, true), denySignOut()]);
  assert.match(denial, /user said no/);
  await call('navigate', { url: site.base + '/reports' });
  assert.match(await call('snapshot'), /Saved reports/);
  console.log('PASS  Denied sign-out left the practice session intact');

  // Let a second request outlive the approval wait. Codex must receive a
  // pending result before its own deadline, and still hear a subsequent denial.
  const pending = await click(/\[(e\d+) link "Sign out"/, true);
  assert.match(pending, /Nothing was done. Call wait_for_user/);
  await denySignOut();
  assert.match(await call('wait_for_user'), /user said no.*Sign out/);
  assert.match(await call('snapshot'), /Saved reports/);
  console.log('PASS  A delayed denial reaches Codex after the first call returns');

  controls.listen(0, '127.0.0.1');
  await once(controls, 'listening');
  await call('navigate', { url: 'http://127.0.0.1:' + controls.address().port });
  await call('history', { action: 'reload' });
  const field = await ref(/\[(e\d+) textbox "Title"/);
  assert.match(await call('inspect', { ref: field }), /input/i);
  await call('type', { ref: field, text: 'Local' });
  await call('press', { key: 'End' });
  await call('paste', { ref: field, text: ' test', clear: false });
  assert.match(await call('read', { ref: field }), /Local test/);
  await call('select', { ref: await ref(/\[(e\d+) select "Color"/), option: 'Blue' });
  assert.match(await call('snapshot'), /Blue/);
  await call('hover', { ref: await ref(/\[(e\d+) button "Action"/) });
  assert.match(await call('snapshot'), /Hovered/);
  await call('expect_dialog', { accept: false });
  await call('click_at', { x: 80, y: 35 });
  assert.match(await call('snapshot'), /Dismissed/);
  await call('drag', { from_ref: await ref(/\[(e\d+) draggable "Item"/), to_ref: await ref(/\[(e\d+) draggable "Target"/) });
  assert.match(await call('snapshot'), /Dropped/);
  await call('screenshot');
  await call('scroll', { direction: 'bottom' });
  assert.match(await call('snapshot', { viewport_only: true }), /Bottom/);
  await call('scroll', { direction: 'top' });
  assert.match(await call('diagnostics'), /no errors/);
  console.log('PASS  Form fields, hover, dialogs, drag, screenshot and scrolling');

  const upload = await ref(/\[(e\d+) file input/);
  const attachment = path.join(process.env.TANDEM_HOME, 'outbox', 'trial.txt');
  fs.writeFileSync(attachment, 'Test');
  await call('upload_file', { ref: upload, paths: [config] }, true);
  await call('upload_file', { ref: upload, paths: [attachment] });
  assert.match(await call('snapshot'), /trial\.txt/);
  await click(/\[(e\d+) link "Example"/);
  assert.match(await call('downloads', { wait_seconds: 10 }), /controls\.html/);
  await call('save_pdf', { filename: 'controls' });
  assert.equal(fs.readFileSync(path.join(process.env.TANDEM_HOME, 'downloads', 'controls.pdf')).toString('ascii', 0, 4), '%PDF');
  const tab = (await call('status')).match(/^(t\d+) \(yours, current/m)[1];
  assert.match(await call('close_tab', { tab }), /Closed/);
  console.log('PASS  Upload restrictions, local download, PDF and tab closure');

  const routine = { name: 'practice-report' };
  assert.match(await call('recipe'), /saved-reports/);
  await call('save_routine', { ...routine, instructions: 'Check the practice report.', sites: ['127.0.0.1'], mode: 'read' });
  assert.match(await call('routines'), /practice-report/);
  assert.match(await call('start_routine', routine, true), /not been approved/);
  approveRoutine(routine.name); // Stand in for a user's approval outside MCP.
  assert.match(await call('start_routine', routine), /Check the practice report/);
  const list = { list: 'reports', items: [file] };
  assert.match(await call('check_new', list), /1 new/);
  await call('mark_seen', list);
  assert.match(await call('check_new', list), /Nothing new/);
  assert.match(await call('end_routine', { report: 'One report checked.' }), /routine has ended/);
  assert(!fs.existsSync(path.join(home, '.tandem')), 'Codex touched the Claude profile');
  assert.deepEqual(exercised, new Set(Object.keys(tandem.tools)));
  console.log('PASS  Routine approval and change tracking. All 39 tools returned successful results through Codex');
}
