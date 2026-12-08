// The chat box in the panel: the same Claude Code as the panel's terminal, run out of sight
// and shown as a conversation. It is given the Tandem browser tools and nothing else: no
// files, no commands, none of the person's other connectors.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOME } from './paths.js';
import { loadConfig } from './config.js';
import { findClaude, findNode } from './where.js';
import { logLine, folderOf } from './record.js';
import { stepText, resultText, outcomeOf, doneText } from './steps.js';
import { onFile } from './core.js';
import { cleanName, readRoutine } from './routines.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHAT_MCP = path.join(HOME, 'panel-chat-mcp.json');
const CHAT_FILE = path.join(HOME, 'panel-chat.json');
const KEEP = 300; // lines of conversation kept

const CONTEXT = 'You are answering in a small chat box in the side panel of the Tandem browser, a Chrome window the user has open in front of them. '
  + 'Treat what they ask as being about that browser: do it with the tandem tools. Each message ends with a note from Tandem listing the tabs that are open, with their ids. '
  + 'If the request is about a page they already have open, work in that tab by passing its id as tab; otherwise open a tab of your own. '
  + 'A job can use several tabs at once: for example a list of names and ids in a spreadsheet tab (read it with read_table) and the site to search in another. '
  + 'Match the tabs to what the user says by their titles, and ask if it is not clear which they mean. '
  + 'The Tandem browser tools are all you have here: you cannot read files or run commands on this computer, so say so if a request needs that. '
  + 'The user may not be technical and the box is narrow: answer briefly in plain words, with short lists where they help and no tables or headings, '
  + 'and do not mention tool names, tab ids or element refs. Say what you did and what you found. '
  + 'When files were saved, say how many and the name of the folder; the panel shows a button that opens the folder, so do not write out long paths. '
  + 'Save only what was asked for: no notes or check files of your own. '
  + 'When you have finished a job the user is likely to repeat (fetching files, exporting reports), offer once, in one sentence, to save it as a routine.';

const C = {
  send: () => {},
  workFolder: () => HOME,
  proc: null,
  items: [],
  busy: false,
  sessionId: '',
  cur: -1, // the reply being written, as an index into items
  steps: new Map(), // tool_use id -> index into items
  stopping: false,
  errTail: '',
  flush: null,
  dirty: new Set(),
  loaded: false,
  names: new Map(), // tool_use id -> { name, input }
  filesAt: -1, // this turn's "files saved" card, as an index into items
  turnFiles: [],
};

const first = (e) => String((e && e.message) || e).split('\n')[0];

function load() {
  if (C.loaded) return;
  C.loaded = true;
  try {
    const d = JSON.parse(fs.readFileSync(CHAT_FILE, 'utf8'));
    if (Array.isArray(d.items)) C.items = d.items.filter((x) => x && typeof x.text === 'string').slice(-KEEP).map((x) => {
      const it = { role: String(x.role), text: x.text, state: x.state === 'run' ? 'stop' : x.state };
      for (const k of ['why', 'note', 'folder', 'name']) if (typeof x[k] === 'string' && x[k]) it[k] = x[k].slice(0, 2000);
      if (Number.isFinite(x.count)) it.count = x.count;
      if (Array.isArray(x.names)) it.names = x.names.filter((n) => typeof n === 'string').slice(0, 8);
      return it;
    });
    if (typeof d.sessionId === 'string' && /^[0-9a-f-]{36}$/i.test(d.sessionId)) C.sessionId = d.sessionId;
  } catch {}
}
function save() {
  try { fs.writeFileSync(CHAT_FILE, JSON.stringify({ sessionId: C.sessionId, items: C.items.slice(-KEEP) }) + '\n', { mode: 0o600 }); } catch {}
}

// What is needed for the chat to work, in words for the panel ('' when it can).
export function chatBlocked() {
  if (!findClaude().path) return 'To chat right here in the panel instead, install Claude Code (claude.com/claude-code) and sign in once. It was not found on this Mac.';
  if (!findNode()) return 'To chat right here in the panel instead, this Mac also needs Node.js (nodejs.org).';
  return '';
}

const all = () => ({ type: 'chat-all', items: C.items, busy: C.busy, blocked: chatBlocked() });
export function chatInit({ send, workFolder, refresh }) { C.send = send; C.workFolder = workFolder; C.refresh = refresh || null; load(); }
export function chatReplay(reply) { load(); reply(all()); }
export const chatBusy = () => C.busy;
export const chatCards = () => { load(); return C.items.filter((x) => x.role === 'files'); };

function flushNow() {
  if (C.flush) { clearTimeout(C.flush); C.flush = null; }
  const ids = [...C.dirty].sort((a, b) => a - b);
  C.dirty.clear();
  for (const n of ids) if (C.items[n]) C.send({ type: 'chat-item', i: n, item: C.items[n] });
}
function put(i) {
  C.dirty.add(i);
  if (!C.flush) C.flush = setTimeout(flushNow, 50);
}
function add(item) {
  C.items.push(item);
  if (C.items.length > KEEP + 50) {
    C.items = C.items.slice(-KEEP);
    C.cur = -1;
    C.filesAt = -1;
    C.steps.clear();
    C.dirty.clear();
    C.send(all());
    return C.items.length - 1;
  }
  put(C.items.length - 1);
  return C.items.length - 1;
}
function setBusy(b) {
  if (C.busy === b) return;
  flushNow(); // what was said arrives before "done"
  C.busy = b;
  C.send({ type: 'chat-busy', busy: b });
}

function onLine(line) {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.session_id && m.type === 'system' && m.subtype === 'init') C.sessionId = m.session_id;
  if (m.parent_tool_use_id) return; // the inner work of a helper: not shown
  if (m.type === 'stream_event') {
    const e = m.event || {};
    if (e.type === 'content_block_start') C.cur = -1;
    if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta' && e.delta.text) {
      if (C.cur < 0) C.cur = add({ role: 'claude', text: '' });
      C.items[C.cur].text += e.delta.text;
      put(C.cur);
    }
    return;
  }
  if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
    for (const b of m.message.content) {
      if (b.type === 'text' && b.text && b.text.trim()) {
        if (C.cur >= 0 && C.items[C.cur]) { C.items[C.cur].text = b.text; put(C.cur); } else add({ role: 'claude', text: b.text });
        C.cur = -1;
      } else if (b.type === 'tool_use') {
        C.names.set(b.id, { name: b.name, input: b.input || {} });
        C.steps.set(b.id, add({ role: 'step', text: stepText(b.name, b.input), state: 'run' }));
      }
    }
    return;
  }
  if (m.type === 'user' && m.message && Array.isArray(m.message.content)) {
    for (const b of m.message.content) {
      if (b.type !== 'tool_result' || !C.steps.has(b.tool_use_id)) continue;
      const i = C.steps.get(b.tool_use_id);
      const used = C.names.get(b.tool_use_id) || { name: '', input: {} };
      C.steps.delete(b.tool_use_id);
      C.names.delete(b.tool_use_id);
      if (!C.items[i]) continue;
      C.items[i].state = b.is_error ? 'err' : 'ok';
      if (b.is_error) { const why = resultText(b.content).replace(/\s+/g, ' ').trim(); if (why) C.items[i].why = why.slice(0, 220); }
      else { const note = outcomeOf(used.name, b.content); if (note) C.items[i].note = note; const better = doneText(used.name, b.content); if (better) C.items[i].text = better; }
      put(i);
      // A routine Claude has just written waits for the person: put the way to it right here.
      if (!b.is_error && /save_routine$/.test(used.name)) {
        const r = readRoutine(cleanName(used.input.name));
        if (r && !r.approved) {
          // The panel learns of its routines every couple of seconds. Send that list now, ahead of the card, or the card
          // would say for a moment that the routine it points at "has been removed".
          if (C.refresh) { try { C.refresh(); } catch {} }
          add({ role: 'routine', name: r.name, text: `Claude wrote the routine "${r.name}". It will not run until you have read it and approved it.` });
        }
      }
    }
    return;
  }
  if (m.type === 'result') {
    if (m.is_error) {
      const t = String(m.result || m.subtype || '').replace(/\s+/g, ' ').trim();
      add({ role: 'note', text: /login|api key|authentic|credential|oauth/i.test(t)
        ? 'Claude Code is not signed in on this Mac. Switch to Terminal above, type "claude" and sign in once; then come back here.'
        : `That did not finish${t ? `: ${t.slice(0, 300)}` : '.'}` });
    }
    endTurn();
  }
}

function endTurn() {
  for (const i of C.steps.values()) if (C.items[i] && C.items[i].state === 'run') { C.items[i].state = 'stop'; put(i); }
  C.steps.clear();
  C.names.clear();
  C.cur = -1;
  // What came back belongs at the end, under Claude's own words.
  if (C.filesAt >= 0 && C.items[C.filesAt] && C.filesAt !== C.items.length - 1) {
    const [card] = C.items.splice(C.filesAt, 1);
    C.items.push(card);
    C.dirty.clear();
    if (C.flush) { clearTimeout(C.flush); C.flush = null; }
    C.send(all());
  }
  C.filesAt = -1;
  C.turnFiles = [];
  setBusy(false);
  save();
}

// Every file the chat's Claude saves is shown as it arrives: how many, and where.
const words = (n) => `${n} file${n === 1 ? '' : 's'} saved`;
onFile.add((session, entry, from) => {
  if (!session || session.label !== 'panel chat' || !C.busy) return;
  if (from) { const f = C.turnFiles.find((x) => x.path === from); if (f) f.path = entry.path; else return; }
  else C.turnFiles.push({ path: entry.path });
  const folder = folderOf(C.turnFiles);
  const card = { role: 'files', text: `${words(C.turnFiles.length)} in ${path.basename(folder) || folder}`, count: C.turnFiles.length, folder, names: C.turnFiles.slice(-4).map((f) => path.basename(f.path)) };
  if (C.filesAt >= 0 && C.items[C.filesAt] && C.items[C.filesAt].role === 'files') { C.items[C.filesAt] = card; put(C.filesAt); } else C.filesAt = add(card);
});

function start() {
  const claude = findClaude();
  const node = findNode();
  const env = { HOME: os.homedir(), USER: os.userInfo().username, LOGNAME: os.userInfo().username, SHELL: process.env.SHELL || '/bin/zsh', PATH: process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin', LANG: process.env.LANG || 'en_US.UTF-8' };
  for (const k of ['TMPDIR', 'TANDEM_HOME', 'TANDEM_NO_NOTIFY', 'TANDEM_TEST_ROBOTS', 'TANDEM_CHROME']) if (process.env[k]) env[k] = process.env[k];
  const serverEnv = { TANDEM_SESSION: 'panel chat' };
  if (process.env.TANDEM_HOME) serverEnv.TANDEM_HOME = process.env.TANDEM_HOME;
  fs.writeFileSync(CHAT_MCP, JSON.stringify({ mcpServers: { tandem: { command: node, args: [path.join(root, 'src', 'mcp.js')], env: serverEnv } } }, null, 2) + '\n', { mode: 0o600 });
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--tools', '', '--strict-mcp-config', '--mcp-config', CHAT_MCP, '--allowedTools', 'mcp__tandem', '--disable-slash-commands',
    '--append-system-prompt', CONTEXT];
  if (C.sessionId) args.push('--resume', C.sessionId);
  const extra = String(loadConfig().panelChatArgs || '').trim();
  if (extra) args.push(...extra.split(/\s+/));
  const proc = spawn(claude.path, args, { cwd: C.workFolder(), env, stdio: ['pipe', 'pipe', 'pipe'] });
  C.proc = proc;
  C.errTail = '';
  C.stopping = false;
  let buf = '';
  proc.stdout.on('data', (d) => {
    if (C.proc !== proc) return;
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) { try { onLine(line); } catch (e) { console.error(new Date().toISOString(), 'panel chat:', first(e)); } } }
  });
  proc.stderr.on('data', (d) => { C.errTail = (C.errTail + d).slice(-2000); });
  proc.stdin.on('error', () => {});
  proc.on('error', (e) => { if (C.proc === proc) { C.proc = null; add({ role: 'note', text: `Claude could not start (${first(e)}).` }); endTurn(); } });
  proc.on('exit', () => {
    if (C.proc !== proc) return;
    C.proc = null;
    if (C.stopping) add({ role: 'note', text: 'Stopped.' });
    else if (C.busy) {
      const why = C.errTail.trim().split('\n').pop() || '';
      if (/No conversation found|session/i.test(why) && C.sessionId) C.sessionId = ''; // the saved conversation is gone: start afresh next time
      add({ role: 'note', text: `Claude stopped before it finished${why ? ` (${why.slice(0, 200)})` : ''}. Send your message again to carry on.` });
    }
    C.stopping = false;
    endTurn();
  });
}

// note: what Tandem adds for Claude under the person's words (the open tabs); it is not
// shown in the conversation.
export function chatAsk(text, note = '') {
  load();
  const t = String(text || '').replace(/\r/g, '').trim().slice(0, 8000);
  if (!t) return '';
  const blocked = chatBlocked();
  if (blocked) return blocked;
  if (C.busy) return 'Claude is still working on the last message. Press Stop first, or wait.';
  add({ role: 'you', text: t });
  setBusy(true);
  try {
    if (!C.proc) start();
    C.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: note ? `${t}\n\n${note}` : t }] } }) + '\n');
  } catch (e) {
    add({ role: 'note', text: `Claude could not start (${first(e)}).` });
    endTurn();
    return '';
  }
  logLine('you', '-', 'PANEL', 'asked Claude in the panel chat');
  return '';
}

function kill() {
  const p = C.proc;
  if (!p) return;
  try { p.kill('SIGINT'); } catch {}
  setTimeout(() => { if (p.exitCode === null && p.signalCode === null) { try { p.kill('SIGKILL'); } catch {} } }, 1500);
}

export function chatStop() {
  if (!C.busy || !C.proc) return;
  C.stopping = true;
  kill();
}

export function chatNew() {
  const p = C.proc;
  C.proc = null; // its exit is no longer ours to report
  if (p) { try { p.kill('SIGINT'); } catch {} setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 1500); }
  C.items = [];
  C.sessionId = '';
  C.cur = -1;
  C.filesAt = -1;
  C.turnFiles = [];
  C.names.clear();
  C.steps.clear();
  C.dirty.clear();
  C.busy = false;
  C.stopping = false;
  save();
  C.send(all());
}

// Tandem is stopping or reloading: the conversation is kept and picked up again later.
export function chatShutdown() {
  const p = C.proc;
  C.proc = null;
  if (p) { try { p.kill('SIGKILL'); } catch {} }
  if (C.busy) { for (const i of C.steps.values()) if (C.items[i]) C.items[i].state = 'stop'; C.busy = false; }
  if (C.loaded) save();
}
