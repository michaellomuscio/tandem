// The Tandem daemon: owns the dedicated Chrome, the take-over state and the records.
// Claude sessions reach it through src/mcp.js; you reach it through the badge in the
// browser window or the `tandem` command. It listens only on a private unix socket.
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { HOME, SOCK, CLI, OPENAI } from './paths.js';
import { ensureFiles, loadConfig } from './config.js';
import {
  S, Halt, Refuse, sleep, fail, guard, getSession, ensureBrowser, getRec, withTab, requireAccess, settlePause, requestPause, resume,
  decide, takeNote, friendly, bringToFront, closeBrowser, newTab, closeTabsOf, cleanUrl, where, writeStartPage, attach, refreshRoutine, restoreControl, reattachIfRunning, hooks,
  cancelStep, pendingApproval,
} from './core.js';
import { startPanel, openPanel, panelInfo, stopPanel, VERSION, frontUrl, openPractice } from './panelhost.js';
import { TOOLS, finishRoutine } from './tools.js';
import { SCRAPE_TOOLS } from './scrape.js';
import { FILE_TOOLS } from './files.js';
import { checkSite } from './sites.js';
import { logLine, pruneRuns, runDirFor, recordEvent } from './record.js';
import { notify } from './notify.js';

hooks.connected = startPanel;
hooks.panel = () => openPanel({ toggle: true });
hooks.front = frontUrl;
hooks.dismissPrompts = () => livePrompts.clear();

const ALL = { ...TOOLS, ...SCRAPE_TOOLS, ...FILE_TOOLS };
const TIMEOUT = Symbol('timeout');
const TAKEN = 'The user has taken control of the browser, so nothing was done. Do not retry or look for another route. Call wait_for_user, or ask them in the conversation to hand back when they are ready.';

async function callTool(name, args, sessionInfo, res, onApproval) {
  const tool = ALL[name];
  if (!tool) return fail(`Unknown tool: ${name}`);
  const session = getSession(sessionInfo);
  if (session.routineName && name !== 'end_routine' && name !== 'routines') {
    // Standing permission is checked on every step, against the routine file as it is now.
    const r = refreshRoutine(session);
    if (!r) return fail(`The routine "${session.routineName}" no longer exists, so nothing was done. Stop and say so in your report.`);
    if (!r.approved) return fail(`The routine "${r.name}" ${r.changed ? 'has changed since the user approved it' : 'has not been approved by the user'}, so nothing was done. Stop and say so in your report. They approve it in the Tandem panel, or with: ${CLI} routines approve ${r.name}`);
  }
  if (S.mode !== 'claude' && !tool.free) return fail(TAKEN);
  const ctx = { session, cancelled: false };
  // A cancelled MCP call closes its individual HTTP request. The daemon and
  // other sessions keep running. A normal completed response also emits close.
  if (OPENAI && res) {
    ctx.clientPid = sessionInfo?.clientPid;
    ctx.onApproval = onApproval;
    // A delayed grant can only be used to retry the exact tool and arguments,
    // even when several buttons on the same page have identical labels.
    ctx.actionKey = createHash('sha256').update(JSON.stringify([name, args])).digest('hex');
    res.once('close', () => { if (!res.writableEnded) cancelStep(ctx); });
    if (res.destroyed) return fail('The client disconnected.');
  }
  const a = args || {};
  if (!tool.passive) S.inflight++;
  const real = (async () => {
    await ensureBrowser();
    if (ctx.cancelled) throw new Halt();
    if (OPENAI && !tool.free) guard(ctx);
    if (tool.tab === 'none') return tool.fn(a, ctx, null);
    const rec = await getRec(session, a.tab);
    return withTab(rec, async () => {
      guard(ctx);
      requireAccess(session, rec.page.url());
      return tool.fn(a, ctx, rec);
    });
  })();
  // The step counts as under way until it has really stopped, even if we stop waiting.
  const done = () => { if (!tool.passive) { S.inflight--; settlePause(); } };
  real.then(done, done);
  try {
    const result = await Promise.race([real, sleep(tool.limit || 120000).then(() => TIMEOUT)]);
    if (result === TIMEOUT) {
      cancelStep(ctx);
      return fail(`${name} took too long and was stopped. Take a snapshot to see what state the page is in.`);
    }
    const note = tool.free ? '' : takeNote(session);
    if (note && result && result.content && result.content[0] && result.content[0].type === 'text') {
      result.content[0].text = `Note the user left for you when handing back (their own words): "${note}"\n\n${result.content[0].text}`;
    }
    return result;
  } catch (e) {
    if (e instanceof Halt) return fail(ctx.cancelled ? `${name} was stopped.` : 'The user took control before this finished, so it was stopped. Do not retry. Call wait_for_user.');
    if (e instanceof Refuse) return fail(e.message);
    return fail(friendly(e));
  }
}

// ---------------------------------------------------------------- control socket

// Embedded: the daemon is living inside another program (the Claude app's own runtime, on a
// Mac with no separate Node), so it must never end that program or write to its output.
let embedded = false;
let listening = false;

async function shutdown(closeChrome = true) {
  logLine('-', '-', 'DAEMON', closeChrome ? 'stopping' : 'restarting');
  stopPanel();
  if (closeChrome) { await closeBrowser(); try { fs.rmSync(`${HOME}/control.json`, { force: true }); } catch {} }
  try { fs.rmSync(SOCK, { force: true }); } catch {}
  if (!embedded) process.exit(0);
  listening = false;
  await new Promise((r) => server.close(() => r()));
}

const you = () => getSession({ id: 'you', label: 'you' });

// Keep the token off the page, the panel, the logs and MCP. It only travels
// over the private socket to the MCP process that initiated this one call.
const livePrompts = new Map();
function offerPrompt(res, approval) {
  if (res.destroyed || res.writableEnded || loadConfig().openaiApprovalPrompts !== true) return;
  const token = randomUUID();
  livePrompts.set(token, { approval, res });
  res.once('close', () => livePrompts.delete(token));
  if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson' });
  res.write(JSON.stringify({ prompt: { token, host: approval.host, tab: approval.tab, what: approval.what } }) + '\n');
}

async function handle(method, params, res) {
  switch (method) {
    case 'ping':
      return { ok: true };
    case 'call': {
      const onApproval = OPENAI && params.form === true ? (a) => offerPrompt(res, a) : undefined;
      return callTool(params.tool, params.args, params.session, res, onApproval);
    }
    case 'promptDecision': {
      const live = OPENAI && livePrompts.get(params.token);
      if (!live || live.approval.sessionId !== params.sessionId) return { ok: false };
      livePrompts.delete(params.token);
      const a = live.approval;
      if (live.res.destroyed || live.res.writableEnded || S.mode !== 'claude' ||
          a.status !== 'pending' || loadConfig().openaiApprovalPrompts !== true) return { ok: false };
      return { ok: !!decide(a.id, params.approved === true, 'you (ChatGPT or Codex prompt)') };
    }
    case 'state': {
      if (OPENAI) pendingApproval();
      const pending = S.approvals.filter((a) => a.status === 'pending').map((a) => ({ id: a.id, who: a.who, what: a.what, host: a.host }));
      return { mode: S.mode, reasons: S.reasons.map((r) => ({ who: r.label, reason: r.reason })), approvals: pending, browser: !!(S.browser && S.browser.isConnected()), tabs: S.pages.size, inflight: S.inflight, panel: panelInfo(), version: VERSION, embedded };
    }
    case 'pause':
      requestPause('you (command line)');
      return { ok: true, mode: S.mode };
    case 'resume':
      resume('you (command line)', params.note);
      return { ok: true };
    case 'approve':
    case 'deny': {
      if (OPENAI && !params.id) {
        pendingApproval();
        if (S.approvals.filter((a) => a.status === 'pending').length > 1) {
          return { ok: false, error: `Several requests are waiting. Use ${CLI} status and specify the request ID.` };
        }
      }
      const a = decide(params.id || '', method === 'approve', 'you (command line)');
      return a ? { ok: true, what: a.what, host: a.host } : { ok: false };
    }
    case 'show': {
      await ensureBrowser();
      let rec = [...S.pages.values()].pop();
      if (!rec) rec = await newTab(you());
      await bringToFront(rec);
      return { ok: true };
    }
    case 'open': {
      // You opening a page yourself: you get the wheel, whatever the mode was.
      const target = cleanUrl(params.url);
      await ensureBrowser();
      const page = await S.context.newPage();
      const rec = attach(page);
      requestPause('you (command line)');
      logLine('you', rec.id, 'user_open', target);
      try { await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch {}
      await bringToFront(rec);
      return { text: await where(rec, { wall: false }) };
    }
    case 'check': {
      await ensureBrowser();
      return { results: await checkSite({ session: you(), cancelled: false }, params.name || '') };
    }
    case 'panel':
      return { text: await openPanel({ toggle: params.toggle !== false }), panel: panelInfo() };
    case 'startPage':
      writeStartPage();
      return { ok: true };
    case 'runDir': {
      const s = S.sessions.get(String(params.id || ''));
      return { dir: s ? runDirFor(s) : '' };
    }
    case 'practice': {
      const phone = OPENAI && params.phone === true;
      return { base: await openPractice({ phone }), phone };
    }
    case 'runEnd': {
      // A run started from the command line or the scheduler has finished.
      const name = String(params.routine || '');
      const ok = !!params.ok;
      const id = String(params.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
      // If Claude never reached the browser there is no session yet: the run is recorded all
      // the same, so that a run that failed at the start still shows as one that failed.
      const s = S.sessions.get(id) || (id && name ? getSession({ id, label: name }) : null);
      if (!s) return { files: [], summary: '', folder: '' };
      recordEvent(s, { action: 'routine', say: ok ? 'finished the routine' : 'the routine ended with a problem' });
      const done = finishRoutine(s, { name, report: params.text, ok, started: Number(params.started) || Date.now() });
      if (ok) await closeTabsOf(s).catch(() => 0);
      return { files: done.files.map((f) => f.path), summary: done.summary, folder: done.folder };
    }
    case 'runNote': {
      const s = S.sessions.get(String(params.id || ''));
      if (s) recordEvent(s, { action: 'routine', say: params.say });
      return { ok: true };
    }
    case 'notify':
      return { sent: await notify({ text: String(params.text || ''), kind: params.kind || 'done' }) };
    case 'restart':
      setTimeout(() => shutdown(false), 50);
      return { ok: true };
    case 'stop':
      setTimeout(() => shutdown(true), 50);
      return { ok: true };
    default:
      return { error: `Unknown method: ${method}` };
  }
}

const server = http.createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    let reply;
    try {
      const { method, params } = JSON.parse(body || '{}');
      reply = await handle(method, params || {}, res);
    } catch (e) {
      reply = { error: e instanceof Refuse ? e.message : friendly(e) };
    }
    if (res.destroyed) return;
    if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply));
  });
});
server.requestTimeout = 0;
server.headersTimeout = 0;
server.timeout = 0;

function alreadyRunning() {
  return new Promise((resolve) => {
    const req = http.request({ socketPath: SOCK, path: '/rpc', method: 'POST' }, (res) => { res.resume(); resolve(true); });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => { req.destroy(); resolve(false); });
    req.end('{"method":"ping"}');
  });
}

export async function startDaemon(opts = {}) {
  embedded = !!opts.embedded;
  if (listening) return;
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  ensureFiles();
  pruneRuns();
  restoreControl();
  if (await alreadyRunning()) { if (!embedded) process.exit(0); return; }
  if (!embedded) {
    process.on('unhandledRejection', (e) => console.error(new Date().toISOString(), 'unhandled', e && e.message ? e.message.split('\n')[0] : e));
    process.on('SIGTERM', () => shutdown(true));
    process.on('SIGINT', () => shutdown(true));
  }
  fs.rmSync(SOCK, { force: true });
  const oldMask = process.umask(0o077);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(SOCK, () => {
      process.umask(oldMask);
      listening = true;
      try { fs.chmodSync(SOCK, 0o600); } catch {}
      logLine('-', '-', 'DAEMON', embedded ? 'started (inside the Claude app)' : 'started');
      console.error(new Date().toISOString(), 'Tandem daemon listening on', SOCK);
      reattachIfRunning().catch(() => {});
      resolve();
    });
  });
}

// Run directly (the usual case): be the daemon.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await startDaemon();
