#!/usr/bin/env node
// The `tandem` command: your side of the Tandem browser.
import { args } from './profile.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rpc, rpcOnce, isRunning, ensureDaemon } from '../src/client.js';
import { OPENAI, ASSISTANT, CLI, HOME, PROFILE, ACTIVITY_LOG, ROUTINES, CONFIG, POLICY, TELEGRAM_ENV, expand } from '../src/paths.js';
import { ensureFiles, loadConfig, saveConfig, loadPolicy, savePolicy, loadSites, saveSites, downloadDir } from '../src/config.js';
import { listRuns, findRun, recap, buildHtml, filesOf, folderOf } from '../src/record.js';
import { readRoutine as loadRoutine, listRoutines, approveRoutine, revokeRoutine, describe, cleanName, forgetSeen, newRoutine, rulesFor } from '../src/routines.js';
import { stepText, resultText, outcomeOf, doneText, namesItself } from '../src/steps.js';
import { plistFor, schedule, unschedule, scheduleOf } from '../src/schedule.js';
import { findClaude, findNode } from '../src/where.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);

const HELP = `${CLI}: a browser you share with ${ASSISTANT}
${OPENAI ? 'Use the --openai flag for this separate profile. Ask for jobs in ChatGPT desktop or Codex.' : 'For ChatGPT desktop and Codex, see tandem --openai help.'}

Seeing and steering
  ${CLI} show                  Open the browser window and bring it to the front
  ${CLI} open <url>            Open a page yourself (to sign in to a site once)
  ${CLI} take                  Take control: ${ASSISTANT} is paused until you hand back
  ${CLI} give ["note"]         Hand control back, with an optional note for ${ASSISTANT}
  ${CLI} approve | deny        Answer what ${ASSISTANT} is asking permission for
  ${CLI} status                Who has control, what is waiting on you, which tabs are open

What ${ASSISTANT} did
  ${CLI} log [-f]              The action log (-f to follow)
  ${CLI} log --recap           The last day in plain sentences
  ${CLI} runs                  Recent sessions, with the files each one saved
  ${CLI} runs open [n]         Open a session's step-by-step record with pictures (1 = latest)
  ${CLI} downloads             Open the folder where downloads and exports are saved

Trying it out${OPENAI ? '\n  ' + CLI + ' phone                 Set up and test iPhone access through ChatGPT on this Mac' : ''}
  ${CLI} practice              Open the practice site: a stand-in school portal with made-up
                               applicants, files and reports, to try a job on before a real one

Sites and sign-ins
  ${CLI} sites                 The sites you have saved, and whether they are signed in
  ${CLI} sites add <name> <url> ["text that only shows when signed in"]
  ${CLI} sites remove <name>
  ${CLI} check [name]          Check the sign-ins now

Rules
  ${CLI} policy                Show what ${ASSISTANT} may do where
  ${CLI} policy <site> <ask|read|blocked|default>
  ${CLI} policy unlisted <ask|read|blocked>     For sites you have not listed
  ${CLI} allow-upload <folder> Let ${ASSISTANT} upload files from this folder, or read a list from a spreadsheet in it

Notifications
  ${CLI} notify                Show how you are notified
  ${CLI} notify setup          Set up Telegram (you paste the bot token; it is not shown)
  ${CLI} notify test           Send a test notification

The side panel (your routines, saved files and browser controls)
  ${CLI} panel                 Open or close it (also: the Tandem button in the browser's toolbar)

Routines (jobs you review and approve before use)
  ${CLI} routines              List them, and whether each is approved and scheduled
  ${CLI} routines new <name>   Start one from a template (or ask ${ASSISTANT} to "save this as a routine")
  ${CLI} routines show <name>  What it does and what it may do
  ${CLI} routines approve <name>   Allow the reviewed steps until the routine changes
  ${CLI} routines revoke <name>    Take that back
  ${CLI} routines forget <name>    Clear its memory of what it has already fetched
${OPENAI ? '  Ask in a conversation to run an approved routine by name.' :
`  ${CLI} run <name>            Run one now
  ${CLI} schedule <name> --hour 7 [--minute 0] [--weekdays | --weekday 1 | --day 1] [--dry-run]
  ${CLI} unschedule <name>`}

Housekeeping
  ${CLI} restart               Reload Tandem's background process (the window stays open)
  ${CLI} stop                  Close the browser and the background process
  ${CLI} where                 Where everything is kept
`;

const [cmd, ...rest] = args;
const textOf = (result) => (result.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
const die = (m) => { console.error(m); process.exit(1); };

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    if (!hidden || !stdin.isTTY) {
      let buf = '';
      stdin.setEncoding('utf8');
      const onData = (d) => {
        buf += d;
        if (buf.includes('\n')) { stdin.off('data', onData); stdin.pause(); resolve(buf.split('\n')[0].trim()); }
      };
      stdin.on('data', onData);
      stdin.resume();
      return;
    }
    let buf = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    const onData = (d) => {
      for (const ch of d) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.off('data', onData);
          stdin.pause();
          process.stdout.write('\n');
          return resolve(buf.trim());
        }
        if (ch === '\u0003') { stdin.setRawMode(false); process.stdout.write('\n'); process.exit(1); }
        if (ch === '\u007f') buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on('data', onData);
  });
}

function need(name) {
  const r = loadRoutine(name);
  if (!r) die(`There is no routine "${name}". Routines are files in ${ROUTINES} (see \`${CLI} routines\`).`);
  return r;
}

async function confirmRoutine(r, { interactive }) {
  if (r.approved) return r;
  if (r.saveError) die(`The routine's save_to folder cannot be used: ${r.saveError}`);
  if (!interactive || !process.stdin.isTTY) return null;
  console.log(describe(r));
  console.log(r.changed ? 'This routine has changed since you approved it.' : 'This routine has not been approved yet.');
  const yes = /^y/i.test(await ask('Let it do this on its own from now on, without asking each time? [y/N]: '));
  if (!yes) return null;
  return approveRoutine(r.name);
}

async function runRoutine(name) {
  let r = need(name);
  if (!r.body) die(`${r.file} has no instructions in it.`);
  const ok = await confirmRoutine(r, { interactive: true });
  if (!ok) {
    const why = `Tandem routine "${r.name}" did not run: it ${r.changed ? 'has changed since you approved it' : 'has not been approved'}. In Terminal: tandem routines approve ${r.name}`;
    if (!process.stdin.isTTY) { try { await rpc('notify', { kind: 'blocked', text: why }); } catch {} }
    die(why);
  }
  r = ok;
  const id = crypto.randomBytes(4).toString('hex');
  const env = { TANDEM_SESSION: r.name, TANDEM_SESSION_ID: id, TANDEM_ROUTINE: r.name, TANDEM_UNATTENDED: '1' };
  if (process.env.TANDEM_HOME) env.TANDEM_HOME = process.env.TANDEM_HOME;
  if (r.recipe && !fs.existsSync(path.join(root, 'recipes', r.recipe + '.md'))) console.error(`(recipe "${r.recipe}" was not found in ${path.join(root, 'recipes')}; continuing without it)`);
  const sys = rulesFor(r, { unattended: true, recipes: path.join(root, 'recipes') });
  const claude = findClaude();
  if (!claude.path) die('Claude Code was not found on this Mac, and a routine needs it to run by itself. Install it (claude.com/claude-code), or in the Claude app ask: Run my Tandem routine "' + r.name + '".');
  const mcpConfig = JSON.stringify({ mcpServers: { tandem: { command: findNode() || process.execPath, args: [path.join(root, 'src', 'mcp.js')], env } } });
  // Claude reports each step as it goes, so the run can be followed while it happens (in
  // the panel, in Terminal, or afterwards in the routine's log).
  const args = ['-p', r.body, '--mcp-config', mcpConfig, '--strict-mcp-config', '--allowedTools', 'mcp__tandem', '--append-system-prompt', sys, '--output-format', 'stream-json', '--verbose'];
  if (r.model) args.push('--model', r.model);
  await ensureDaemon();
  console.log(`Running routine "${r.name}"${r.sites.length ? ` (sites: ${r.sites.join(', ')})` : ''}${r.mode ? ', look-and-download only' : ''}…\n`);
  const started = Date.now();
  const cap = Math.max(5, Number(loadConfig().routineMaxMinutes) || 120);
  const out = await new Promise((resolve) => {
    let buf = '';
    let report = '';
    let said = '';
    let failed = '';
    let timedOut = false;
    const names = new Map();
    const waiting = new Map(); // steps printed once they have answered
    const child = spawn(claude.path, args, { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } });
    // Keep the Mac from going to sleep part-way through; this ends by itself with the run.
    let awake = null;
    try { if (process.platform === 'darwin' && child.pid && fs.existsSync('/usr/bin/caffeinate')) { awake = spawn('/usr/bin/caffeinate', ['-i', '-w', String(child.pid)], { stdio: 'ignore' }); awake.on('error', () => {}); } } catch {}
    const timer = setTimeout(() => { timedOut = true; try { child.kill('SIGTERM'); } catch {} }, cap * 60000);
    const onLine = (line) => {
      let m;
      try { m = JSON.parse(line); } catch { if (line.trim()) console.log(line); return; }
      if (m.parent_tool_use_id) return;
      if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
        for (const b of m.message.content) {
          if (b.type === 'text' && b.text && b.text.trim()) said = b.text.trim();
          else if (b.type === 'tool_use') {
            names.set(b.id, b.name);
            // Only what happens in the browser is a step worth reading: Claude Code looking up
            // its own tools ("ToolSearch") is not something the person asked about.
            if (!/^mcp__tandem__/.test(b.name)) continue;
            if (namesItself(b.name)) waiting.set(b.id, stepText(b.name, b.input));
            else console.log(`  • ${stepText(b.name, b.input)}`);
          }
        }
      } else if (m.type === 'user' && m.message && Array.isArray(m.message.content)) {
        for (const b of m.message.content) {
          if (b.type !== 'tool_result') continue;
          const name = names.get(b.tool_use_id) || '';
          names.delete(b.tool_use_id);
          // A click or a typed field is printed now, with the name of what it touched ("Clicked “Run”").
          if (waiting.has(b.tool_use_id)) { console.log(`  • ${(!b.is_error && doneText(name, b.content)) || waiting.get(b.tool_use_id)}`); waiting.delete(b.tool_use_id); }
          const words = b.is_error ? resultText(b.content).replace(/\s+/g, ' ').trim().slice(0, 200) : outcomeOf(name, b.content);
          if (words) console.log(`      ${b.is_error ? '! ' : ''}${words}`);
        }
      } else if (m.type === 'result') {
        report = String(m.result || '').trim();
        if (m.is_error) failed = report || String(m.subtype || 'error');
      }
    };
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) onLine(line); }
    });
    const end = (code, text) => { clearTimeout(timer); try { awake && awake.kill(); } catch {} resolve({ code, text, failed, timedOut }); };
    child.on('error', (e) => end(1, `Could not start Claude: ${e.message}. Is Claude Code installed and signed in?`));
    child.on('close', (code) => { if (buf.trim()) onLine(buf); end(code, report || said); });
  });
  const mins = Math.max(1, Math.round((Date.now() - started) / 60000));
  let words = out.text.trim();
  if (out.timedOut) words = `${words ? words + '\n\n' : ''}This run was stopped after ${cap} minutes, before it had finished.`;
  const good = out.code === 0 && !out.failed && !out.timedOut && !!words;
  // Read in the panel's progress box, in Terminal or in the log, the report is plain text:
  // the marks Claude uses for bold and for names would only be clutter there. (The summary
  // page in the folder shows the same report set out properly.)
  const plain = (t) => String(t).replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/^#{1,6}\s+/gm, '');
  console.log(`\n${plain(words) || 'The routine produced no report.'}`);
  let done = { files: [], summary: '', folder: '' };
  try {
    done = await rpcOnce('runEnd', { id, routine: r.name, ok: good, text: words, started });
    const count = done.files.length ? `${done.files.length} file${done.files.length === 1 ? '' : 's'} saved` : 'no files saved';
    await rpcOnce('notify', { kind: 'done', text: `Tandem routine "${r.name}" ${good ? 'finished' : 'ended with a problem'} after ${mins} min: ${count}.${done.summary ? ' Summary: ' + done.summary : ' See it with: tandem runs open'}` });
  } catch {}
  if (done.files.length) console.log(`\n${done.files.length} file${done.files.length === 1 ? '' : 's'} saved in ${done.folder}`);
  if (done.summary) console.log(`Summary: ${done.summary}`);
  process.exit(good ? 0 : out.code || 1);
}

function flags(args) {
  const o = {};
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) continue;
    const k = args[i].slice(2);
    if (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) o[k] = args[++i];
    else o[k] = true;
  }
  return o;
}

async function main() {
  if (cmd === 'phone' && !OPENAI) die('For the ChatGPT iPhone check, run tandem --openai phone.');
  if (OPENAI && ['run', 'schedule', 'unschedule'].includes(cmd)) {
    die('Automatic runs use Claude Code. Ask ChatGPT or Codex to run an approved routine in your conversation.');
  }
  ensureFiles();
  switch (cmd) {
    case 'show':
      await rpc('show');
      console.log('The Tandem browser is open.');
      break;
    case 'open': {
      if (!rest[0]) die(`Usage: ${CLI} open <url>`);
      const r = await rpc('open', { url: rest[0] });
      if (r.error) die(r.error);
      console.log(r.text);
      console.log(`\nYou have control. Run \`${CLI} give\` (or click "Hand back to ${ASSISTANT}" in the window) when you are done.`);
      break;
    }
    case 'take': {
      if (!(await isRunning())) { console.log('Tandem is not running, so there is nothing to take over.'); break; }
      const r = await rpcOnce('pause');
      console.log(r.mode === 'pausing' ? `${ASSISTANT} is finishing the step it was on; then you have control.` : `You have control. ${ASSISTANT} is paused until you run \`${CLI} give\`.`);
      break;
    }
    case 'give':
      if (!(await isRunning())) { console.log('Tandem is not running.'); break; }
      await rpcOnce('resume', { note: rest.join(' ') });
      console.log(`${ASSISTANT} may use the browser again.`);
      break;
    case 'approve':
    case 'deny': {
      const r = (await isRunning()) ? await rpcOnce(cmd, { id: rest[0] || '' }) : { ok: false };
      if (r.error) die(r.error);
      console.log(r.ok ? `${cmd === 'approve' ? 'Approved' : 'Denied'}: ${r.what} on ${r.host}.` : 'Nothing is waiting for your approval.');
      break;
    }
    case 'status': {
      if (!(await isRunning())) { console.log(`Tandem is not running. It starts when ${ASSISTANT} first uses it, or with \`${CLI} show\`.`); break; }
      const st = await rpcOnce('state');
      console.log(`Control: ${st.mode === 'claude' ? ASSISTANT : st.mode === 'pausing' ? `you (${ASSISTANT} is finishing a step)` : 'you'}`);
      for (const r of st.reasons) console.log(`${ASSISTANT} (${r.who}) needs you: ${r.reason}`);
      for (const a of st.approvals) {
        const id = OPENAI ? ' ' + a.id : '';
        console.log(`Waiting for your approval: ${ASSISTANT} (${a.who}) wants to ${a.what} on ${a.host}.  ->  ${CLI} approve${id} | ${CLI} deny${id}`);
      }
      if (!st.browser) { console.log('The browser window is closed. It reopens on next use.'); break; }
      if (st.panel) console.log(`Panel: ${st.panel.status === 'ready' ? (st.panel.open ? 'open' : `closed (${CLI} panel opens it)`) : st.panel.status === 'restart' ? `needs the browser reopened once (${CLI} stop, then ${CLI} show)` : `off${st.panel.reason ? ` (${st.panel.reason})` : ''}`}`);
      console.log(textOf(await rpcOnce('call', { tool: 'status', args: {}, session: { id: 'you', label: 'you' } })).split('\n').slice(1).join('\n'));
      break;
    }
    case 'log': {
      if (rest.includes('--recap')) {
        const since = Date.now() - 86400000;
        const runs = listRuns().filter((r) => r.events.length && new Date(r.events[r.events.length - 1].t).getTime() > since);
        console.log(runs.length ? runs.map(recap).join('\n') : `${ASSISTANT} has not used the browser in the last day.`);
        break;
      }
      if (!fs.existsSync(ACTIVITY_LOG)) { console.log('Nothing has been logged yet.'); break; }
      spawn('tail', rest.includes('-f') ? ['-n', '40', '-f', ACTIVITY_LOG] : ['-n', '40', ACTIVITY_LOG], { stdio: 'inherit' });
      return;
    }
    case 'runs': {
      if (rest[0] === 'open') {
        const run = findRun(rest[1]);
        if (!run) die(`No such run. See \`${CLI} runs\`.`);
        const file = buildHtml(run);
        console.log(file);
        if (!process.env.TANDEM_NO_NOTIFY) spawn('open', [file], { stdio: 'ignore', detached: true }).unref();
        break;
      }
      const runs = listRuns().slice(-15).reverse();
      if (!runs.length) { console.log('No sessions recorded yet.'); break; }
      runs.forEach((r, i) => {
        console.log(`${String(i + 1).padStart(2)}. ${recap(r)}`);
        const files = filesOf(r);
        if (files.length) console.log(`      ${files.length} file${files.length === 1 ? '' : 's'} saved in ${folderOf(files)}`);
        if (r.outcome && r.outcome.summary) console.log(`      Summary: ${r.outcome.summary}`);
      });
      console.log(`\nOpen one with: ${CLI} runs open <number>`);
      break;
    }
    case 'phone': {
      const r = await rpc('practice', { phone: true });
      if (r.error) die(r.error);
      if (!r.phone) die('An older Tandem is running. When it is idle, run tandem --openai stop, then try again.');
      console.log(`Tandem phone check is open on this Mac.
In ChatGPT on the Mac, go to Settings → Connections → Control this Mac to pair your iPhone.
On iPhone, open ChatGPT → Codex (or Remote), choose this Mac and open a conversation with Tandem enabled.
Ask “Use only Tandem. In the Tandem phone check tab, click Show test phrase once and tell me the phrase.”
Compare the reply with the phrase on the Mac. No sign-in to a website is needed.`);
      break;
    }
    case 'practice': {
      const r = await rpc('practice');
      console.log(`The practice site is open in the Tandem browser: ${r.base}/\nSign in with any email and the password: practice\nIt has made-up applicants, files and reports. It is served only to this Mac and closes when Tandem stops.\n\nThings to ask ${ASSISTANT} there:\n  Save every document for the first six applicants, in a folder per applicant.\n  Run the report "Applicants pending review" and export it.`);
      break;
    }
    case 'sites': {
      const sites = loadSites();
      if (rest[0] === 'add') {
        const [, name, url, ...marker] = rest;
        if (!name || !url) die(`Usage: ${CLI} sites add <name> <url> ["text that only shows when signed in"]`);
        let u;
        try { u = new URL(/^[a-z]+:/i.test(url) ? url : 'https://' + url); } catch { die(`"${url}" is not a valid address.`); }
        sites[name] = { url: u.href, marker: marker.join(' ') || '', status: '', checked: '' };
        saveSites(sites);
        if (await isRunning()) await rpcOnce('startPage');
        console.log(`Saved "${name}". Use a page that only works when signed in (an account or billing page) so the check means something.\nCheck it now with: ${CLI} check ${name}`);
        break;
      }
      if (rest[0] === 'remove') {
        if (!sites[rest[1]]) die(`There is no saved site "${rest[1]}".`);
        delete sites[rest[1]];
        saveSites(sites);
        if (await isRunning()) await rpcOnce('startPage');
        console.log(`Removed "${rest[1]}".`);
        break;
      }
      const names = Object.keys(sites);
      if (!names.length) { console.log(`No sites saved yet. After signing in to one in the Tandem window:\n  ${CLI} sites add <name> <url of a page that needs the sign-in>`); break; }
      for (const n of names) console.log(`${n.padEnd(18)} ${(sites[n].status || 'not checked').padEnd(14)} ${sites[n].checked ? 'checked ' + sites[n].checked.slice(0, 16).replace('T', ' ') : ''}  ${sites[n].url}`);
      break;
    }
    case 'check': {
      const r = await rpc('check', { name: rest[0] || '' });
      if (r.error) die(r.error);
      for (const x of r.results) console.log(`${x.name.padEnd(18)} ${x.verdict}${x.detail ? `  (${x.detail})` : ''}`);
      if (r.results.some((x) => x.verdict === 'needs sign-in' || x.verdict === 'needs you')) console.log(`\nSign in again with: ${CLI} open <url>`);
      break;
    }
    case 'policy': {
      const p = loadPolicy();
      if (rest[0] && rest[1]) {
        const mode = rest[1].toLowerCase();
        if (rest[0] === 'unlisted') {
          if (!['ask', 'read', 'blocked'].includes(mode)) die('Use ask, read or blocked.');
          p.unlisted = mode;
        } else if (mode === 'default') delete p.sites[rest[0].toLowerCase()];
        else if (['ask', 'read', 'blocked'].includes(mode)) p.sites[rest[0].toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')] = mode;
        else die('Use ask, read, blocked or default.');
        savePolicy(p);
      }
      const say = { ask: 'may act; asks you before anything that looks irreversible', read: 'may look and click around; never types, uploads or presses a risky button', blocked: 'may not open it' };
      console.log(`Sites you have not listed: ${p.unlisted} (${say[p.unlisted]})`);
      for (const [k, v] of Object.entries(p.sites)) console.log(`${k.padEnd(28)} ${v.padEnd(8)} ${say[v] || ''}`);
      for (const [k, v] of Object.entries(p.alwaysAsk)) console.log(`${k.padEnd(28)} always asks before: ${[].concat(v).join(', ')}`);
      for (const [k, v] of Object.entries(p.neverAsk)) console.log(`${k.padEnd(28)} never asks before:  ${[].concat(v).join(', ')}`);
      console.log(`\nEdit by hand for button rules: ${POLICY}`);
      break;
    }
    case 'allow-upload': {
      if (!rest[0]) die(`Usage: ${CLI} allow-upload <folder>`);
      const dir = path.resolve(expand(rest[0]));
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) die(`${dir} is not a folder.`);
      const c = loadConfig();
      const short = dir.startsWith(os.homedir() + path.sep) ? '~' + dir.slice(os.homedir().length) : dir;
      if (!c.uploadRoots.includes(short)) c.uploadRoots.push(short);
      saveConfig(c);
      console.log(`${ASSISTANT} may now upload files from:\n  ${c.uploadRoots.join('\n  ')}`);
      break;
    }
    case 'notify': {
      const c = loadConfig();
      if (rest[0] === 'setup') {
        console.log('Telegram alerts. You need a bot token from @BotFather. Nothing you paste here is shown or logged.');
        const tok = await ask('Bot token: ', { hidden: true });
        if (!/^\d+:[\w-]{20,}$/.test(tok)) die('That does not look like a bot token (it should be like 123456:ABC…). Nothing was saved.');
        const chat = (await ask(`Your chat id${c.notify.telegram.chatId ? ` [${c.notify.telegram.chatId}]` : ''}: `)) || c.notify.telegram.chatId;
        if (!/^-?\d+$/.test(String(chat))) die('The chat id should be a number. Nothing was saved.');
        fs.writeFileSync(TELEGRAM_ENV, `TELEGRAM_BOT_TOKEN=${tok}\n`, { mode: 0o600 });
        fs.chmodSync(TELEGRAM_ENV, 0o600);
        const buttons = /^y/i.test(await ask('Add Approve / Deny buttons to the messages? Only say yes if nothing else reads this bot\'s messages. [y/N]: '));
        c.notify.telegram = { ...c.notify.telegram, enabled: true, chatId: String(chat), tokenFile: OPENAI ? TELEGRAM_ENV : '~/.tandem/telegram.env', buttons };
        saveConfig(c);
        console.log(`Saved. Send a test with: ${CLI} notify test`);
        break;
      }
      if (rest[0] === 'test') {
        const r = await rpc('notify', { kind: 'test', text: `Tandem test: this is how I will reach you when ${ASSISTANT} needs you.` });
        console.log(r.sent && r.sent.length ? `Sent by: ${r.sent.join(', ')}.` : `Nothing was sent. Check \`${CLI} notify\`.`);
        if (c.notify.telegram.enabled && !(r.sent || []).includes('telegram')) console.log(`Telegram did not go through. See ${path.join(HOME, 'daemon.log')}.`);
        break;
      }
      const t = c.notify.telegram;
      console.log(`Mac banner:  ${c.notify.mac ? 'on' : 'off'}`);
      console.log(`Telegram:    ${t.enabled ? `on (chat ${t.chatId}${t.buttons ? ', with Approve / Deny buttons' : ''})${fs.existsSync(expand(t.tokenFile)) ? '' : '  but the token file is missing'}` : `off  (set up with: ${CLI} notify setup)`}`);
      console.log(`Your command: ${c.notify.command || '(none)'}`);
      console.log(`Reminders:   after ${c.notify.remindMinutes.join(' and ')} minutes`);
      console.log(`\nSettings file: ${CONFIG}`);
      break;
    }
    case 'downloads': {
      const dir = downloadDir();
      fs.mkdirSync(dir, { recursive: true });
      console.log(dir);
      if (!process.env.TANDEM_NO_NOTIFY) spawn('open', [dir], { stdio: 'ignore', detached: true }).unref();
      break;
    }
    case 'routines': {
      const sub = rest[0];
      const scheduled = (n) => scheduleOf(n);
      if (sub === 'show') { console.log(describe(need(rest[1]))); break; }
      if (sub === 'approve') {
        const r = need(rest[1]);
        if (r.approved) { console.log(`"${r.name}" is already approved (${r.approvedAt.slice(0, 10)}).`); break; }
        // Only a person at a keyboard can give standing permission; Claude cannot do it for you.
        if (!process.stdin.isTTY) die('Approving a routine has to be done by you, typing in Terminal.');
        const ok = await confirmRoutine(r, { interactive: true });
        if (ok && OPENAI) { console.log(`Approved. Ask ChatGPT or Codex to run "${r.name}".`); break; }
        console.log(ok ? `Approved. "${r.name}" will now run without asking, until its text changes.\nTry it:        tandem run ${r.name}\nRun it daily:  tandem schedule ${r.name} --hour 7 --weekdays` : 'Not approved. Nothing changed.');
        break;
      }
      if (sub === 'revoke') { console.log(revokeRoutine(rest[1]) ? `"${cleanName(rest[1])}" will ask again before it next runs.` : 'That routine was not approved.'); break; }
      if (sub === 'forget') { console.log(forgetSeen(rest[1]) ? `Cleared what "${cleanName(rest[1])}" had seen. Its next run treats everything as new.` : 'Nothing was recorded for that routine.'); break; }
      if (sub === 'new') {
        if (!cleanName(rest[1])) die(`Usage: ${CLI} routines new <name>`);
        let made;
        try { made = newRoutine(rest[1]); } catch (e) { die(e.message); }
        const { name, file } = made;
        console.log(`Wrote a starting point to:\n  ${file}\nEdit it (open -t "${file}"), then: ${CLI} routines approve ${name}`);
        break;
      }
      const all = listRoutines();
      if (!all.length) {
        console.log(`No routines yet. Two ways to make one:\n  - Ask ${ASSISTANT}: do the job once with it in the Tandem browser, then say "save this as a routine".\n  - Or write it yourself: ${CLI} routines new <name>\nExamples to copy: ${path.join(root, 'examples', 'routines')}`);
        break;
      }
      for (const r of all) {
        const state = r.approved ? 'approved' : r.changed ? 'changed: approve again' : 'needs your approval';
        console.log(`${r.name.padEnd(24)} ${state.padEnd(24)} ${(scheduled(r.name) || 'not scheduled').padEnd(22)}   sites: ${r.sites.join(', ') || '(any)'}${r.mode ? '   look-and-download only' : ''}`);
      }
      console.log(`\n${CLI} routines show <name>      what it does and may do\n${CLI} routines approve <name>   let it run without asking`);
      if (!OPENAI) console.log('tandem run <name>                run it now');
      break;
    }
    case 'run':
      if (!rest[0]) die('Usage: tandem run <name>');
      await runRoutine(rest[0]);
      return;
    case 'schedule': {
      const name = cleanName(rest[0] && !rest[0].startsWith('--') ? rest[0] : '');
      if (!name) die('Usage: tandem schedule <name> --hour 7 [--minute 0] [--weekdays | --weekday 1 | --day 1] [--dry-run]\nWith no day it runs every day.');
      need(name);
      const o = flags(rest.slice(1));
      try {
        if (o['dry-run']) { console.log(plistFor(name, o)); break; }
        const when = schedule(name, o);
        console.log(`Scheduled "${name}": ${when}. It runs while this Mac is awake and you are logged in. Undo with: tandem unschedule ${name}`);
      } catch (e) { die(/Approve the routine first/.test(e.message) ? `Approve the routine first, so it can run without asking:  ${CLI} routines approve ${name}` : e.message); }
      break;
    }
    case 'unschedule': {
      if (!unschedule(rest[0])) die(`"${rest[0]}" is not scheduled.`);
      console.log(`"${rest[0]}" will no longer run on a schedule.`);
      break;
    }
    case 'panel': {
      const r = await rpc('panel', { toggle: rest[0] !== 'open' });
      console.log(r.text || r.error || 'Done.');
      break;
    }
    case 'restart':
      if (await isRunning()) { await rpcOnce('restart'); await new Promise((r) => setTimeout(r, 600)); }
      await ensureDaemon();
      console.log('Tandem\'s background process was reloaded. The browser window was left as it was.');
      break;
    case 'stop':
      if (await isRunning()) { await rpcOnce('stop'); console.log('Tandem stopped. Your sign-ins are kept for next time.'); }
      else console.log('Tandem is not running.');
      break;
    case 'where':
      console.log(`Home:       ${HOME}\nProfile:    ${PROFILE}  (the browser's sign-ins live here)\nDownloads:  ${downloadDir()}  (files ${ASSISTANT} downloads or exports)\nOutbox:     ${path.join(HOME, 'outbox')}  (put files here for ${ASSISTANT} to upload, or a spreadsheet for it to read a list from)\nRecords:    ${path.join(HOME, 'runs')}\nRoutines:   ${ROUTINES}\nSettings:   ${CONFIG}\nSite rules: ${POLICY}\nAction log: ${ACTIVITY_LOG}`);
      break;
    default:
      process.stdout.write(HELP);
  }
}

main().catch((e) => die(e.message));
