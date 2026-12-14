// A host-side test of Codex app-server with two clients over a private Unix socket.
// A dropped local client stands in for a phone losing its connection. No live
// account, model, iPhone, ChatGPT desktop app or OpenAI pairing service is used.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { on, once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
// Playwright bundles ws, which supports private Unix sockets in addition to TCP.
import bundle from 'playwright-core/lib/utilsBundle';
import { withCodex } from './codex.mjs';

await withCodex(async ({ home, options, site, signIn, rpcOnce }) => {
  const socket = path.join(home, 'host.sock');
  const host = spawn('codex', ['app-server', '--listen', 'unix://' + socket], { ...options, stdio: 'inherit' });
  const clients = new Set();

  async function connect(name) {
    const ws = new bundle.ws('ws+unix://' + socket + ':/');
    clients.add(ws);
    await once(ws, 'open', { signal: AbortSignal.timeout(10000) });
    const send = (message) => ws.send(JSON.stringify(message));
    let seq = 0;
    // One outstanding request per client. Ignore unsolicited notifications.
    async function request(method, params, answer) {
      const id = ++seq;
      const replies = on(ws, 'message', { signal: AbortSignal.timeout(60000), close: ['close'] });
      send({ id, method, params });
      for await (const [bytes] of replies) {
        const msg = JSON.parse(bytes);
        if (msg.method) {
          if (msg.id === undefined) continue;
          assert.equal(msg.method, 'mcpServer/elicitation/request');
          assert.equal(msg.params.threadId, params.threadId);
          assert.equal(msg.params.serverName, 'tandem');
          assert.match(msg.params.message, /Confirm test/);
          assert(answer, 'Unexpected approval request');
          send({ id: msg.id, result: answer });
          answer = undefined;
          continue;
        }
        if (msg.id !== id) continue;
        assert(!answer, 'Expected a form on the second client');
        assert(!msg.error, method + ': ' + msg.error?.message);
        return msg.result;
      }
      assert.fail('Connection closed during ' + method);
    }
    await request('initialize', { clientInfo: { name, version: '1.0' }, capabilities: { experimentalApi: true } });
    send({ method: 'initialized' });
    async function drop() {
      const closed = once(ws, 'close');
      ws.terminate();
      await closed;
      clients.delete(ws);
    }
    return { request, drop };
  }

  try {
    for (let i = 0; i < 100 && !fs.existsSync(socket); i++) await sleep(100);
    assert(fs.existsSync(socket), 'Codex app-server did not open its Unix socket');
    const desktop = await connect('desktop-test');
    const { thread } = await desktop.request('thread/start', { cwd: home });
    const threadId = thread.id;
    // Create local history without sending a model request. An empty thread
    // has no saved session for a second client to resume.
    await desktop.request('thread/inject_items', {
      threadId, items: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Practice report' }] }],
    });
    async function attach() {
      const client = await connect('mobile-test');
      // Subscribe to this running thread, including interactive prompts.
      const result = await client.request('thread/resume', { threadId, excludeTurns: true });
      assert.equal(result.thread.id, threadId);
      return client;
    }
    async function call(client, tool, args = {}, error = false, answer) {
      const r = await client.request('mcpServer/tool/call', { threadId, server: 'tandem', tool, arguments: args }, answer);
      const text = r.content[0].text;
      assert.equal(!!r.isError, error, tool + ' returned ' + text);
      return text;
    }
    await call(desktop, 'open_tab', { url: site.base + '/list' });
    let mobile = await attach();
    assert.match(await call(mobile, 'snapshot'), /Students to fetch/);
    console.log('PASS  A second client attached to the same Codex thread and read its tab');

    await call(mobile, 'request_user_takeover', { reason: 'Sign in on the host' });
    await mobile.drop();
    mobile = await attach();
    assert.match(await call(mobile, 'snapshot', {}, true), /taken control/);
    assert.match(await call(desktop, 'navigate', { url: site.base + '/' }, true), /taken control/);
    await signIn();
    await rpcOnce('resume', { note: 'Use the practice portal' });
    assert.match(await call(mobile, 'wait_for_user'), /Use the practice portal/);
    console.log('PASS  Host takeover survived a dropped client and reconnect');

    await call(mobile, 'navigate', { url: site.base + '/reports/101' });
    async function click(pattern) {
      const match = (await call(mobile, 'snapshot')).match(pattern);
      assert(match, 'Missing button ' + pattern);
      await call(mobile, 'click', { ref: match[1] });
    }
    await click(/\[(e\d+) button "Run"/);
    await mobile.drop();
    mobile = await attach();
    await call(mobile, 'wait_for', { text: 'Finished' });
    await click(/\[(e\d+) button "Export/);
    assert.match(await call(mobile, 'save_files', { match: 'CSV file' }), /Saved 1 file/);
    await mobile.drop();
    const report = site.report(101);
    const file = report.name + '.csv';
    const downloaded = path.join(home, '.tandem-openai', 'downloads');
    assert.deepEqual(fs.readdirSync(downloaded).filter((name) => name.endsWith('.csv')), [file]);
    const saved = await call(desktop, 'read_table', { file });
    for (const row of report.rows) assert(saved.includes(row.ID), 'Missing row ' + row.ID);
    assert(!fs.existsSync(path.join(home, '.tandem')));
    console.log('PASS  Reconnected client exported one CSV. Desktop verified all', report.rows.length, 'practice rows');

    // Exercise the actual phone check while the original client remains open.
    assert((await rpcOnce('practice', { phone: true })).phone);
    mobile = await attach();
    const tab = (await call(mobile, 'status')).match(/(t\d+) .*Tandem phone check/)[1];
    const show = (await call(mobile, 'snapshot', { tab })).match(/\[(e\d+) button "Show test phrase"/)[1];
    await call(mobile, 'click', { tab, ref: show });
    const view = await call(mobile, 'snapshot', { tab });
    const phrase = view.match(/\b[A-Z]\w+ [A-Z]\w+ \d{3}\b/)[0];
    assert((await call(desktop, 'snapshot', { tab })).includes(phrase));
    console.log('PASS  Both clients saw the same test phrase after a click from the second client');
    const config = path.join(home, '.tandem-openai', 'config.json');
    fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config)), openaiApprovalPrompts: true }));
    const ref = view.match(/\[(e\d+) button "Confirm test"/)[1];
    await call(mobile, 'click', { tab, ref }, true, { action: 'decline' });
    assert.match(await call(desktop, 'snapshot', { tab }), /Test clicks\s*0/);
    await call(mobile, 'click', { tab, ref }, false, { action: 'accept', content: { approved: true } });
    assert.match(await call(desktop, 'snapshot', { tab }), /Test clicks\s*1/);
    console.log('PASS  Second client declined and then approved one test click through Codex');
  } finally {
    for (const ws of clients) ws.terminate();
    if (host.exitCode === null && host.signalCode === null) {
      const closed = once(host, 'close');
      host.kill();
      const timer = setTimeout(() => host.kill('SIGKILL'), 3000);
      await closed;
      clearTimeout(timer);
    }
  }
});
