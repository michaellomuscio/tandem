// Optional integration test: node test/phone-approvals.mjs. Exercises the real
// Codex host and browser, with a stand-in app answering the structured form.
// No phone, model, live account or real site is involved.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { withCodex } from './codex.mjs';

await withCodex(async ({ home, options, rpcOnce }) => {
  const client = spawn('codex', ['app-server'], { ...options, stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = readline.createInterface({ input: client.stdout })[Symbol.asyncIterator]();
  const send = (message) => client.stdin.write(JSON.stringify(message) + '\n');
  let seq = 0;
  async function request(method, params, answer) {
    const id = ++seq;
    const timer = setTimeout(() => client.kill('SIGKILL'), 60000);
    let prompted = false;
    try {
      send({ id, method, params });
      while (true) {
        const line = await lines.next();
        assert(!line.done, 'Codex stopped or timed out during ' + method);
        const msg = JSON.parse(line.value);
        // Server requests and client replies have independent IDs, including 0.
        if (msg.method) {
          if (msg.id === undefined) continue;
          assert.equal(msg.method, 'mcpServer/elicitation/request');
          assert(answer && !prompted, 'Unexpected or repeated approval form');
          prompted = true;
          const form = msg.params;
          assert.equal(form.threadId, params.threadId);
          assert.equal(form.serverName, 'tandem');
          assert.equal(form.mode, 'form');
          assert.match(form.message, /Confirm test/);
          assert.match(form.message, /127\.0\.0\.1/);
          assert.equal(form.requestedSchema.properties.approved.type, 'boolean');
          assert.notEqual(form.requestedSchema.properties.approved.default, true);
          assert(form.requestedSchema.required.includes('approved'));
          send({ id: msg.id, result: typeof answer === 'function' ? await answer() : answer });
          continue;
        }
        if (msg.id !== id) continue;
        assert(!msg.error, method + ' failed: ' + msg.error?.message);
        assert.equal(prompted, !!answer, 'Expected one approval form');
        return msg.result;
      }
    } finally { clearTimeout(timer); }
  }

  try {
    await request('initialize', { clientInfo: { name: 'approval-test', version: '1.0' }, capabilities: { experimentalApi: true } });
    send({ method: 'initialized' });
    const { thread } = await request('thread/start', { cwd: home, ephemeral: true });
    async function call(tool, args = {}, answer, expectError = false) {
      const result = await request('mcpServer/tool/call', { threadId: thread.id, server: 'tandem', tool, arguments: args }, answer);
      const text = result.content[0]?.text || '';
      assert.equal(!!result.isError, expectError, tool + ' returned ' + text);
      return text;
    }

    await call('status'); // start this thread's OpenAI daemon
    assert((await rpcOnce('practice', { phone: true })).phone);
    const tab = (await call('status')).match(/(t\d+) .*Tandem phone check/)[1];
    const show = (await call('snapshot', { tab })).match(/\[(e\d+) button "Show test phrase"/)[1];
    await call('click', { tab, ref: show });
    const config = path.join(home, '.tandem-openai', 'config.json');
    const prefs = JSON.parse(fs.readFileSync(config, 'utf8'));
    assert(!prefs.openaiApprovalPrompts, 'Structured approvals must be opt-in');
    const prompts = (enabled) => fs.writeFileSync(config, JSON.stringify({ ...prefs, openaiApprovalPrompts: enabled }));
    const ref = (await call('snapshot', { tab })).match(/\[(e\d+) button "Confirm test"/)[1];
    async function checkCount(expected) {
      const view = await call('snapshot', { tab });
      assert.equal(view.match(/Test clicks\s*(\d+)/)?.[1], String(expected), view);
    }
    const click = (answer, expectError) => call('click', { tab, ref }, answer, expectError);
    async function approveOnMac() {
      for (let i = 0; i < 100; i++) {
        const { approvals } = await rpcOnce('state');
        if (approvals.length) {
          assert.match(approvals[0].what, /Confirm test/);
          assert((await rpcOnce('approve', { id: approvals[0].id })).ok);
          return;
        }
        await sleep(100);
      }
      assert.fail('No approval appeared on the Mac');
    }

    await checkCount(0);
    await Promise.all([click(), approveOnMac()]);
    await checkCount(1);
    console.log('PASS  Default Mac approval works without a Codex form');

    prompts(true);
    await click({ action: 'accept', content: { approved: true } });
    await checkCount(2);
    console.log('PASS  Explicit approval through the Codex form clicked once');
    for (const answer of [
      { action: 'accept', content: { approved: false } },
      { action: 'decline' },
      { action: 'cancel' },
      { action: 'decline', content: { approved: true } },
      { action: 'accept', content: { approved: 'true' } },
      { action: 'accept', content: {} },
    ]) {
      await click(answer, true);
      await checkCount(2);
    }
    console.log('PASS  False, decline, cancel, invalid and missing approval left the draft untouched');

    // Two screens can show the same decision. An answer arriving after a Mac
    // denial must neither execute the click nor preapprove the next request.
    await click(async () => {
      const { approvals } = await rpcOnce('state');
      assert.equal(approvals.length, 1);
      assert((await rpcOnce('deny', { id: approvals[0].id })).ok);
      return { action: 'accept', content: { approved: true } };
    }, true);
    await checkCount(2);
    await click({ action: 'decline' }, true);
    await checkCount(2);
    console.log('PASS  A late yes after Mac denial cannot authorize this click or the next');

    let pendingId;
    const disabled = click(async () => {
      pendingId = (await rpcOnce('state')).approvals[0].id;
      prompts(false);
      return { action: 'accept', content: { approved: true } };
    }, true);
    // Allow the form's reply to reach the daemon. The original approval
    // must still be pending on the Mac, where we can decline it.
    async function denyAfterDisable() {
      for (let i = 0; i < 100 && !pendingId; i++) await sleep(100);
      assert(pendingId);
      await sleep(500);
      assert((await rpcOnce('deny', { id: pendingId })).ok, 'Disabling forms did not invalidate the outstanding form');
    }
    await Promise.all([disabled, denyAfterDisable()]);
    await checkCount(2);
    console.log('PASS  Disabling forms mid-request invalidated the pending form while preserving Mac controls');

    await Promise.all([click(), approveOnMac()]);
    await checkCount(3);
    assert(!fs.existsSync(path.join(home, '.tandem')));
    console.log('PASS  Disabling forms restored local-only approval without a restart');
  } finally {
    if (client.exitCode === null && client.signalCode === null) {
      const closed = once(client, 'close');
      client.stdin.end();
      const timer = setTimeout(() => client.kill('SIGKILL'), 3000);
      await closed;
      clearTimeout(timer);
    }
  }
});
