// The Tandem panel. Everything here talks to Tandem's background process on this Mac through
// a private channel that only Tandem itself can open; web pages cannot reach this panel, and
// neither can Claude's browser tools.
'use strict';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(kids)) if (c) n.append(c);
  return n;
};

// Only a person's own clicks and key presses count here; a click made by a script does nothing.
for (const type of ['click', 'keydown', 'change']) {
  document.addEventListener(type, (e) => { if (!e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}

// ---------------------------------------------------------------- the channel

let attached = false;
const queue = [];
function send(msg) {
  if (attached && typeof window.__tandemPanel === 'function') {
    try { window.__tandemPanel(JSON.stringify(msg)); return; } catch {}
  }
  queue.push(msg);
}

let state = null;
let mode = 'chat'; // 'chat' or 'term': how the Claude tab talks to Claude
try { if (localStorage.getItem('tandem.mode') === 'term') mode = 'term'; } catch {}
let term = null;
let fit = null;
let termStarted = false;
let lastSeen = Date.now();

window.tandemPanel = {
  attach() {
    attached = true;
    lastSeen = Date.now();
    showConn();
    send({ type: 'hello' });
    for (const m of queue.splice(0)) send(m);
    here();
    if (state && !state.openai && mode === 'term') startTerminal();
  },
  recv(msg) {
    lastSeen = Date.now();
    try { handle(msg); } catch (e) { console.error(e); }
  },
};

function showConn() {
  const ok = attached && Date.now() - lastSeen < 9000;
  $('conn').textContent = ok ? '' : 'connecting…';
  return ok;
}
setInterval(() => {
  if (attached && !showConn()) attached = false;
  if (attached) send({ type: 'ping' });
}, 3000);

function handle(msg) {
  switch (msg.type) {
    case 'state': {
      const first = !state;
      state = msg;
      if (first) initProfile();
      render();
      break;
    }
    case 'term-replay': if (term) { term.reset(); term.write(msg.data || ''); } break;
    case 'term-out': if (term) term.write(msg.data); break;
    case 'term-exit': termStarted = false; if (term) term.write('\r\n\x1b[2m[The terminal session ended. Press Enter for a new one.]\x1b[0m\r\n'); break;
    case 'toast': toast(msg.text, msg.kind); break;
    case 'routine-info': showRoutine(msg); break;
    case 'routine-fields': routineForm({ edit: true, name: msg.name, instructions: msg.instructions, sites: msg.sites, lookOnly: msg.lookOnly, allow: msg.allow, folder: msg.folder }); break;
    case 'folder-chosen': if (formFolderSet) formFolderSet(msg.path); break;
    case 'job': onJob(msg); break;
    case 'job-done': toast(msg.ok ? `"${msg.name}" has finished. See what came back under Results.` : `"${msg.name}" ended with a problem. Its progress is under Routines.`, msg.ok ? '' : 'bad'); break;
    case 'chat-all': chatAll(msg); break;
    case 'chat-item': chatItem(msg.i, msg.item); break;
    case 'chat-busy': chatBusy(msg.busy); break;
    case 'pong': break;
  }
}

// Wait for the daemon to identify the profile before restoring a saved terminal.
function initProfile() {
  document.body.classList.remove('connecting');
  if (!state.openai) return setMode(mode, false);
  for (const n of document.querySelectorAll('.claude-only')) n.hidden = true;
  for (const n of document.querySelectorAll('[data-openai-text]')) n.textContent = n.dataset.openaiText;
  for (const n of document.querySelectorAll('[data-openai-title]')) n.title = n.dataset.openaiTitle;
  $('hereMode').setAttribute('aria-label', 'What Tandem may do on this site');
  for (const b of $('hereMode').children) b.title = b.title.replace('Claude', 'Tandem');
  $('openaiView').hidden = false;
}

// ---------------------------------------------------------------- who has the wheel

function render() {
  const s = state;
  if (!s) return;
  const assistant = s.assistant || 'Claude';
  const c = $('control');
  const show = (id, on) => { $(id).hidden = !on; };
  let cls = 'claude';
  let text = '';
  if (s.approval) {
    cls = 'approval';
    text = `${assistant} (${s.approval.who}) wants to ${s.approval.what} on ${s.approval.host}`;
  } else if (s.mode === 'pausing') {
    cls = 'user';
    text = 'Finishing the step it was on… then you have control.';
  } else if (s.mode === 'user') {
    cls = s.reasons.length ? 'needs' : 'user';
    text = s.reasons.length ? `${assistant} needs you: ${s.reasons[0].reason}${s.reasons.length > 1 ? ` (+${s.reasons.length - 1} more)` : ''}` : `You're in control. ${assistant} is paused.`;
  } else {
    text = s.activity ? `${assistant}${s.activity.who ? ' · ' + s.activity.who : ''}: ${s.activity.text}` : `${assistant} may use this browser.`;
  }
  c.className = 'control ' + cls;
  $('controlText').textContent = text;
  show('btnApprove', !!s.approval);
  show('btnDeny', !!s.approval);
  show('btnTake', !s.approval && s.mode === 'claude');
  show('btnGive', !s.approval && s.mode !== 'claude');
  show('note', !s.approval && s.mode === 'user');
  $('note').placeholder = `Anything ${assistant} should know? (optional)`;
  $('btnGive').textContent = s.reasons.length ? 'Done, hand back' : 'Hand back to ' + assistant;

  if (!Array.isArray(s.results)) s.results = []; // an older Tandem, not yet reloaded
  renderRoutines();
  renderSites();
  renderActivity();
  $('about').textContent = `Tandem ${s.version}. Alerts: ${[s.notify.mac && 'Mac banner', s.notify.telegram && 'Telegram'].filter(Boolean).join(' and ') || 'off'}.`;
  if (s.openai) {
    $('openaiApprovalPrompts').checked = s.openaiApprovalPrompts === true;
    return;
  }
  renderTermBar();
  $('firstSteps').hidden = s.routines.length > 0 || s.results.length > 0;
  $('chatIntro').hidden = !$('firstSteps').hidden;
  renderTabChips();
  const list = $('chatList');
  chatItems.forEach((item, i) => { if (item.role === 'routine' && list.children[i]) list.replaceChild(chatNode(item), list.children[i]); });
}

$('btnTake').addEventListener('click', () => send({ type: 'take' }));
const give = () => { send({ type: 'give', note: $('note').value }); $('note').value = ''; };
$('btnGive').addEventListener('click', give);
$('btnApprove').addEventListener('click', () => state && state.approval && send({ type: 'approve', id: state.approval.id }));
$('btnDeny').addEventListener('click', () => state && state.approval && send({ type: 'deny', id: state.approval.id }));
$('note').addEventListener('keydown', (e) => { if (e.key === 'Enter') give(); });

// ---------------------------------------------------------------- tabs

function go(tab) {
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.id === 'tab-' + tab);
  if (tab === 'claude') requestAnimationFrame(refit);
  if (tab === 'sites') here();
}
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => go(b.dataset.tab));
for (const a of document.querySelectorAll('[data-go]')) a.addEventListener('click', (e) => { e.preventDefault(); go(a.dataset.go); });
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => send({ type: 'open', what: b.dataset.open }));
$('notifyTest').addEventListener('click', () => send({ type: 'notify-test' }));
const practice = (e) => { e.preventDefault(); send({ type: 'practice-open' }); go('claude'); };
$('practiceOpen').addEventListener('click', practice);
$('practiceOpen2').addEventListener('click', practice);
$('practiceOpen3').addEventListener('click', practice);
$('openaiPractice').addEventListener('click', practice);
$('phoneCheck').addEventListener('click', () => send({ type: 'phone-check' }));
$('openaiApprovalPrompts').addEventListener('change', (e) => send({ type: 'openai-prompts', enabled: e.target.checked }));

// ---------------------------------------------------------------- the terminal

function startTerminal() {
  if (!term) {
    term = new Terminal({
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 12,
      cursorBlink: true,
      scrollback: 5000,
      macOptionIsMeta: true,
      theme: { background: '#111116', foreground: '#e6e6ee', cursor: '#a78bfa', selectionBackground: '#3d3566' },
    });
    fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open($('term'));
    term.onData((data) => {
      if (!termStarted) { begin(); if (data === '\r') return; }
      send({ type: 'term-in', data });
    });
    new ResizeObserver(() => refit()).observe($('term'));
  }
  begin();
}
function begin() {
  refit();
  termStarted = true;
  send({ type: 'term-start', cols: term.cols, rows: term.rows });
}
let lastSize = '';
function refit() {
  if (!term || !fit || mode !== 'term' || !$('tab-claude').classList.contains('on')) return;
  try { fit.fit(); } catch { return; }
  const size = term.cols + 'x' + term.rows;
  if (size !== lastSize && termStarted) { lastSize = size; send({ type: 'term-size', cols: term.cols, rows: term.rows }); }
}
function renderTermBar() {
  const t = state.term;
  $('term').hidden = !t.available;
  $('termOff').hidden = t.available;
  if (!t.available) $('termOff').textContent = `The terminal could not start on this Mac (${t.reason}). Everything else in this panel still works, and you can use the Claude app instead: ask it to "use the Tandem browser".`;
  $('startClaude').textContent = t.claudeRunning ? 'Claude is running' : 'Start Claude';
  $('startClaude').disabled = !t.available || !state.claude.found || t.claudeRunning;
  $('termState').textContent = !state.claude.found ? (state.claude.node ? 'Claude Code was not found on this Mac.' : 'Needs Node.js on this Mac; the Claude app works without it.') : state.claude.via === 'app' ? "Using the Claude app's copy of Claude Code." : '';
  $('askSend').disabled = !t.available || !state.claude.found;
}
$('startClaude').addEventListener('click', () => { send({ type: 'claude-start' }); term && term.focus(); });
$('termNew').addEventListener('click', () => { send({ type: 'term-restart' }); termStarted = false; setTimeout(begin, 400); });
const ask = () => {
  const text = $('ask').value.trim();
  if (!text) return;
  send({ type: 'ask', text });
  $('ask').value = '';
  term && term.focus();
};
$('askSend').addEventListener('click', ask);
$('ask').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });

const IDEAS = [
  ['Fetch new files', 'For each of these people, open their page on [site] and save any file that was not there last time, in a folder named for the person: [names or ids]. Finish with a summary.'],
  ['Use a list from a spreadsheet', 'The list of students and their ids is in [the spreadsheet tab]. For each one, find the student in [the site tab] and save their [transcript], in a folder named for the student.'],
  ['Run saved reports', 'Open each of these reports, run it and export it as a file: [report names or addresses]. Tell me how many rows each one had.'],
  ['Collect a table', 'Collect the whole table on this page into a spreadsheet, following "Next" to the last page.'],
  ['Check something', 'Look at this page and tell me [what you want to know]. Change nothing.'],
  ['Save as a routine', 'Save what you just did as a routine called [name], putting the files in a folder called [folder name] on my Desktop.'],
  ['What can you do here?', 'What can you do for me on the page I have open? Give me five examples.'],
];
// Puts words in whichever request box is showing, with the first [blank] selected.
function fillAsk(text) {
  const box = $(mode === 'chat' ? 'chatInput' : 'ask');
  box.value = text;
  box.focus();
  const i = text.indexOf('[');
  if (i >= 0) box.setSelectionRange(i, text.indexOf(']') + 1);
}
// Puts words where the cursor is (over a selected [blank] if there is one), then selects
// the next [blank], so a request with gaps can be filled in click by click.
function insertAsk(text) {
  const box = $(mode === 'chat' ? 'chatInput' : 'ask');
  const a = box.selectionStart == null ? box.value.length : box.selectionStart;
  const b = box.selectionEnd == null ? a : box.selectionEnd;
  const before = box.value.slice(0, a);
  const after = box.value.slice(b);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^[\s.,;:!?]/.test(after) ? ' ' : '';
  box.value = before + lead + text + trail + after;
  const at = (before + lead + text).length;
  box.focus();
  const next = box.value.indexOf('[', at);
  const close = next >= 0 ? box.value.indexOf(']', next) : -1;
  if (next >= 0 && close > next) box.setSelectionRange(next, close + 1); else box.setSelectionRange(at, at);
}

// The tabs that are open, as buttons above the request box: pressing one names that tab in
// the request, so a job can draw on several pages at once ("the list is in this tab, the
// site is in that one").
let openTabs = [];
async function refreshTabs() {
  if (state && state.openai) return;
  try {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    openTabs = tabs.filter((t) => /^https?:/.test(t.url || '')).map((t) => ({ title: String(t.title || hostOf(t.url)).replace(/\s+/g, ' ').trim(), host: hostOf(t.url), url: t.url, active: !!t.active }));
  } catch { openTabs = []; }
  renderTabChips();
}
function renderTabChips() {
  const box = $('tabChips');
  box.replaceChildren();
  // A tab another Claude session is working in (a routine that is running, say) is not
  // one the chat can use, so it is not offered.
  const taken = new Set((state && state.otherTabs) || []);
  const mine = openTabs.filter((t) => !taken.has(t.url));
  box.hidden = mine.length < 2 || !$('chatBlocked').hidden; // nothing to put a tab's name into
  if (box.hidden) return;
  box.append(el('span', { class: 'muted', text: 'Name a tab:' }));
  for (const t of mine.slice(0, 8)) {
    const short = t.title.length > 24 ? t.title.slice(0, 23) + '…' : t.title;
    box.append(el('button', { text: short, class: t.active ? 'on' : '', title: `Put this tab's name into your request: ${t.title} (${t.host})`, on: { click: () => insertAsk(`the tab "${t.title.slice(0, 60)}"`) } }));
  }
}
async function copyAsk(text) {
  const openai = state && state.openai;
  const full = openai ? `Use Tandem on my Mac. ${text}` : `In the Tandem browser: ${text}`;
  let ok = false;
  try { await navigator.clipboard.writeText(full); ok = true; } catch {
    // The older way, for when the panel does not have the keyboard's attention.
    const box = el('textarea', { style: 'position:fixed;left:-999px;top:0' });
    box.value = full;
    document.body.append(box);
    box.select();
    try { ok = document.execCommand('copy'); } catch {}
    box.remove();
  }
  const copied = openai ? 'Copied. Paste it into ChatGPT or Codex.' : 'Copied. Paste it into the Claude app and fill in the parts in [brackets].';
  toast(ok ? copied : 'Could not copy it. It reads: ' + full, ok ? '' : 'bad');
}
for (const [label, text] of [
  ['Summarize this page', 'Summarize the page I have open. Change nothing.'],
  ['Export practice report', 'In the practice portal, open Reports, run “Applicants pending review” and save it as a CSV.'],
  ['Collect a table', 'Collect the table on the current page into a spreadsheet.'],
  ['Save as a routine', 'Save the job you just completed as a routine for me to review.'],
]) {
  $('openaiIdeas').append(el('button', { text: label, title: text, on: { click: () => copyAsk(text) } }));
}
for (const [label, text] of IDEAS) {
  $('ideas').append(el('button', { text: label, title: text, on: { click: () => fillAsk(text) } }));
  $('chatIdeas').append(el('button', { text: label, title: text, on: { click: () => fillAsk(text) } }));
  $('blockedIdeas').append(el('button', { text: label, title: text, on: { click: () => copyAsk(text) } }));
}

// ---------------------------------------------------------------- chat or terminal

function setMode(m, remember) {
  mode = m === 'term' ? 'term' : 'chat';
  $('modeChat').classList.toggle('on', mode === 'chat');
  $('modeTerm').classList.toggle('on', mode === 'term');
  $('chatView').hidden = mode !== 'chat';
  $('termView').hidden = mode !== 'term';
  if (remember) { try { localStorage.setItem('tandem.mode', mode); } catch {} }
  if (mode === 'term') { if (attached) startTerminal(); requestAnimationFrame(() => { refit(); term && term.focus(); }); } else $('chatInput').focus();
}
$('modeChat').addEventListener('click', () => setMode('chat', true));
$('modeTerm').addEventListener('click', () => setMode('term', true));

// ---------------------------------------------------------------- the chat

let chatItems = [];
let chatIsBusy = false;
let chatIsBlocked = '';

// Claude's replies use a little formatting (bold, lists, code); it is built as plain page
// elements, never as HTML, so nothing in a reply can run.
function inline(text, into) {
  const re = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) into.append(text.slice(last, m.index));
    if (m[1]) into.append(el('strong', { text: m[1] }));
    else if (m[2]) into.append(el('code', { text: m[2] }));
    else if (m[3]) into.append(el('a', { href: m[4], target: '_blank', rel: 'noopener noreferrer', title: m[4], text: m[3] }));
    else into.append(el('a', { href: m[5], target: '_blank', rel: 'noopener noreferrer', text: m[5] }));
    last = re.lastIndex;
  }
  if (last < text.length) into.append(text.slice(last));
}
function rich(text, box) {
  let para = [];
  let list = null;
  let pre = null;
  const flush = () => { if (para.length) { const p = el('p'); inline(para.join('\n'), p); box.append(p); para = []; } };
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    if (pre) { if (/^\s*```/.test(line)) { box.append(pre); pre = null; } else pre.textContent += line + '\n'; continue; }
    if (/^\s*```/.test(line)) { flush(); list = null; pre = el('pre'); continue; }
    const li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      flush();
      if (!list) { list = el(/^\s*\d/.test(line) ? 'ol' : 'ul'); box.append(list); }
      const n = el('li');
      inline(li[1], n);
      list.append(n);
      continue;
    }
    if (!line.trim()) { flush(); list = null; continue; }
    list = null;
    const h = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (h) { flush(); const p = el('p', { class: 'h' }); inline(h[1], p); box.append(p); continue; }
    para.push(line.trim());
  }
  if (pre) box.append(pre);
  flush();
}
const MARK = { run: '•', ok: '✓', err: '!', stop: '–' };
function chatNode(item) {
  if (item.role === 'you') return el('div', { class: 'msg you', text: item.text });
  if (item.role === 'note') return el('div', { class: 'msg note', text: item.text });
  if (item.role === 'step') {
    const st = MARK[item.state] ? item.state : 'ok';
    return el('div', { class: 'msg step ' + st }, [el('span', { class: 'mark', text: MARK[st] }), el('span', {}, [item.text, item.why ? el('span', { class: 'why', text: item.why }) : null, item.note ? el('span', { class: 'said', text: item.note }) : null])]);
  }
  if (item.role === 'files') {
    const more = item.count > (item.names || []).length;
    return el('div', { class: 'msg cardmsg' }, [
      el('div', { class: 'cardhead', text: item.text }),
      item.names && item.names.length ? el('div', { class: 'muted', text: `${more ? 'Most recent: ' : ''}${item.names.join(', ')}` }) : null,
      item.folder ? el('div', { class: 'row' }, [el('button', { text: 'Show in Finder', title: item.folder, on: { click: () => send({ type: 'reveal', path: item.folder }) } })]) : null,
    ]);
  }
  if (item.role === 'routine') {
    const r = state && state.routines.find((x) => x.name === item.name);
    const approved = r && r.state === 'approved';
    return el('div', { class: 'msg cardmsg' }, [
      el('div', { class: 'cardhead', text: !r ? `The routine "${item.name}" has been removed.` : approved ? `The routine "${item.name}" is approved and ready to run.` : item.text }),
      r ? el('div', { class: 'row' }, [approved
        ? el('button', { text: 'Go to Routines', on: { click: () => go('routines') } })
        : el('button', { class: 'primary', text: 'Review and approve', on: { click: () => send({ type: 'routine-describe', name: item.name }) } })]) : null,
    ]);
  }
  const box = el('div', { class: 'msg claude' });
  rich(item.text, box);
  return box;
}
function nearEnd() { const s = $('chatScroll'); return s.scrollHeight - s.scrollTop - s.clientHeight < 60; }
function toEnd() { const s = $('chatScroll'); s.scrollTop = s.scrollHeight; }
function chatChrome() {
  $('chatEmpty').hidden = chatItems.length > 0 || !!chatIsBlocked;
  $('chatWorking').hidden = !chatIsBusy;
  $('chatSend').hidden = chatIsBusy;
  $('chatStop').hidden = !chatIsBusy;
  // With no Claude Code on this Mac the person talks to Claude in the Claude app: the
  // panel says so, and gives requests to copy, in place of a box that cannot be used.
  $('chatBlocked').hidden = !chatIsBlocked;
  $('chatBlockedWhy').textContent = chatIsBlocked;
  $('chatList').hidden = !!chatIsBlocked;
  $('chatBar').hidden = !!chatIsBlocked;
  $('chatFoot').hidden = !!chatIsBlocked;
  $('chatSend').disabled = !!chatIsBlocked;
  $('chatInput').disabled = !!chatIsBlocked;
}
function chatAll(msg) {
  chatItems = Array.isArray(msg.items) ? msg.items.slice() : [];
  chatIsBusy = !!msg.busy;
  chatIsBlocked = String(msg.blocked || '');
  $('chatList').replaceChildren(...chatItems.map(chatNode));
  chatChrome();
  if (chatItems.length) toEnd(); else $('chatScroll').scrollTop = 0;
}
function chatItem(i, item) {
  if (!item || typeof i !== 'number' || i < 0 || i > chatItems.length) return;
  const stick = nearEnd();
  const node = chatNode(item);
  const list = $('chatList');
  if (i < chatItems.length) list.replaceChild(node, list.children[i]); else list.append(node);
  chatItems[i] = item;
  chatChrome();
  if (stick || item.role === 'you') toEnd();
}
function chatBusy(b) {
  const stick = nearEnd();
  chatIsBusy = !!b;
  chatChrome();
  if (stick) toEnd();
  if (!chatIsBusy && mode === 'chat') $('chatInput').focus();
}
const chatSend = () => {
  const text = $('chatInput').value.trim();
  if (!text || chatIsBusy || chatIsBlocked) return;
  send({ type: 'chat-ask', text });
  $('chatInput').value = '';
};
$('chatSend').addEventListener('click', chatSend);
$('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); chatSend(); } });
$('chatStop').addEventListener('click', () => send({ type: 'chat-stop' }));
$('chatNew').addEventListener('click', () => send({ type: 'chat-new' }));

// ---------------------------------------------------------------- routines

let openJob = '';
const jobText = {}; // routine name -> what its run has printed so far
const baseName = (p) => String(p || '').replace(/\/+$/, '').split('/').pop();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// The last thing a running routine said it did.
function lastStep(name) {
  const lines = String(jobText[name] || '').split('\n').map((l) => l.replace(/^[\s•!-]+/, '').trim()).filter((l) => l && !/^-+ .* -+$/.test(l) && !/^Running routine/.test(l));
  return lines.length ? lines[lines.length - 1].slice(0, 140) : '';
}
function needsClaude(name) {
  sheet('This needs Claude Code on this Mac', el('div', {}, [
    el('p', { text: 'Running a routine from this panel, or at a set time, is done by Claude Code, which was not found on this Mac.' }),
    el('p', { text: `You can still run it from the Claude app. Open the app and say: Run my Tandem routine "${name}".` }),
    el('p', { class: 'muted', text: 'To run it from here as well, install Claude Code (claude.com/claude-code), sign in once, then reopen this panel.' }),
  ]), [el('button', { class: 'primary', text: 'OK', on: { click: closeSheet } })]);
}
function renderRoutines() {
  const list = $('routineList');
  list.replaceChildren();
  const rs = state.routines;
  $('routineDot').hidden = !rs.some((r) => r.state !== 'approved');
  if (!rs.length) {
    list.append(el('div', { class: 'empty' }, [
      el('p', { text: 'No routines yet.' }),
      el('p', { text: state.openai ? 'After a job, ask ChatGPT or Codex to save it as a Tandem routine. It appears here for review.' : 'The easy way: do a job once with Claude in the chat, then say "save this as a routine". It appears here for you to read and approve.' }),
    ]));
    return;
  }
  for (const r of rs) {
    const tag = r.state === 'approved' ? el('span', { class: 'tag ok', text: 'approved' }) : el('span', { class: 'tag wait', text: r.state === 'changed' ? 'changed: review again' : 'needs your approval' });
    const meta = [r.sites.length ? `Uses ${r.sites.join(', ')}` : 'May use any site', r.mode === 'read' ? 'only looks and downloads' : 'may fill in forms', r.saveTo ? `saves to "${baseName(r.saveTo)}"` : ''].filter(Boolean).join(' · ');
    const need = state.reasons.find((x) => x.who === r.name);
    const lines = [el('div', { class: 'meta', text: meta })];
    if (!state.openai && r.state === 'approved') lines.push(el('div', { class: 'fact', text: r.schedule ? `Runs by itself ${r.schedule}.` : 'Runs when you press Run now.' }));
    if (r.running) {
      lines.push(el('div', { class: 'fact live' }, [el('span', { class: 'spin' }), need ? `Waiting for you: ${need.reason}` : lastStep(r.name) || 'Starting…']));
    } else if (r.last) {
      const what = r.last.count ? `${plural(r.last.count, 'file')} saved` : 'nothing new to save';
      lines.push(el('div', { class: 'fact' }, [
        `Last run ${r.last.when}: ${r.last.ok ? what : 'ended with a problem'}. `,
        r.last.folder ? el('a', { href: '#', text: 'Open folder', on: { click: (e) => { e.preventDefault(); send({ type: 'reveal', path: r.last.folder }); } } }) : null,
        r.last.folder && r.last.summary ? ' · ' : null,
        r.last.summary ? el('a', { href: '#', text: 'Read summary', on: { click: (e) => { e.preventDefault(); send({ type: 'reveal', path: r.last.summary }); } } }) : null,
      ]));
    } else if (r.state === 'approved') lines.push(el('div', { class: 'fact muted', text: 'Has not run yet.' }));
    const buttons = [];
    if (r.state !== 'approved') buttons.push(el('button', { class: 'primary', text: 'Review and approve', on: { click: () => send({ type: 'routine-describe', name: r.name }) } }));
    else if (state.openai) {
      buttons.push(el('button', { class: 'primary', text: 'Copy request', on: { click: () => copyAsk(`Run my Tandem routine "${r.name}".`) } }));
    } else {
      buttons.push(r.running
        ? el('button', { text: 'Stop', class: 'danger', on: { click: () => send({ type: 'routine-stop', name: r.name }) } })
        : el('button', { class: 'primary', text: 'Run now', on: { click: () => { if (!state.claude.found) return needsClaude(r.name); openJob = r.name; jobText[r.name] = ''; send({ type: 'routine-run', name: r.name }); showJob(r.name, ''); } } }));
      buttons.push(r.schedule
        ? el('button', { text: 'Stop schedule', on: { click: () => send({ type: 'routine-unschedule', name: r.name }) } })
        : el('button', { text: 'Schedule…', on: { click: () => (state.claude.found ? scheduleSheet(r) : needsClaude(r.name)) } }));
    }
    if (r.state === 'approved') buttons.push(el('button', { class: 'quiet', text: 'Details', on: { click: () => send({ type: 'routine-describe', name: r.name }) } }));
    if (r.hasLog || r.running) buttons.push(el('button', { class: 'quiet', text: 'Progress', title: 'What the last run did, step by step', on: { click: () => { openJob = r.name; send({ type: 'routine-log', name: r.name }); } } }));
    buttons.push(el('button', { class: 'quiet', text: 'Change', title: 'Change what it does, its sites or its folder. A changed routine has to be approved again.', on: { click: () => send({ type: 'routine-fields', name: r.name }) } }));
    list.append(el('div', { class: 'card', 'data-routine': r.name }, [
      el('div', { class: 'top' }, [el('span', { class: 'name', text: r.name }), el('span', { class: 'grow' }), r.running ? el('span', { class: 'tag wait', text: need ? 'waiting for you' : 'running' }) : tag]),
      ...lines,
      el('div', { class: 'row' }, buttons),
    ]));
  }
  if (!state.openai && !state.claude.found) list.append(el('p', { class: 'muted', text: 'Claude Code was not found on this Mac, so routines run from the Claude app: say Run my Tandem routine "name".' }));
}

function showRoutine(info) {
  const dl = el('dl', { class: 'facts' });
  for (const [k, v] of info.rows) dl.append(el('dt', { text: k }), el('dd', { text: v }));
  const body = el('div', {}, [dl, el('h3', { text: 'The job, in its own words' }), el('pre', { text: info.body || '(nothing written yet)' })]);
  const buttons = [el('button', { text: 'Close', on: { click: closeSheet } })];
  body.append(el('p', { class: 'muted' }, ['A routine is a text file. ', el('a', { href: '#', text: 'Open it in a text editor', on: { click: (e) => { e.preventDefault(); send({ type: 'routine-edit', name: info.name }); closeSheet(); } } }), ' to see or change every setting.']));
  if (info.approved) {
    buttons.unshift(el('button', { class: 'danger', text: 'Take approval back', on: { click: () => { send({ type: 'routine-revoke', name: info.name }); closeSheet(); } } }));
  } else if (info.usable) {
    const review = state.openai
      ? 'Approval lets ChatGPT or Codex use these permissions each time you ask for this routine. Any edits require a new approval.'
      : 'Read what this routine will do. If you approve, it runs on its own from now on, without asking each time. If its text is ever changed, by anyone, it stops and asks you again.';
    body.prepend(el('p', { text: info.changed ? 'This routine has changed since you approved it. Read it again:' : review }));
    buttons.push(el('button', { class: 'primary', text: 'Approve this routine', on: { click: () => { send({ type: 'routine-approve', name: info.name, hash: info.hash }); closeSheet(); } } }));
  } else {
    body.prepend(el('p', { text: info.problem }));
  }
  sheet(`Routine "${info.name}"`, body, buttons);
}

function scheduleSheet(r) {
  const time = el('input', { type: 'time', value: '07:00', id: 'schedTime' });
  const days = el('select', { id: 'schedDays' }, [el('option', { value: 'weekdays', text: 'Monday to Friday' }), el('option', { value: 'daily', text: 'Every day' })]);
  sheet(`Run "${r.name}" by itself`, el('div', {}, [
    el('p', { text: 'It runs at this time while this Mac is awake and you are logged in. If the site has signed you out, you get an alert and it waits for you.' }),
    el('label', { for: 'schedTime', text: 'Time' }), time,
    el('label', { for: 'schedDays', text: 'Days' }), days,
  ]), [
    el('button', { text: 'Cancel', on: { click: closeSheet } }),
    el('button', { class: 'primary', text: 'Schedule it', on: { click: () => { const [h, m] = time.value.split(':').map(Number); send({ type: 'routine-schedule', name: r.name, hour: h, minute: m, days: days.value }); closeSheet(); } } }),
  ]);
}

$('routineTeach').addEventListener('click', () => {
  go('claude');
  fillAsk('I want to teach you a job to repeat. First do it once with me: [describe the job: the address, what to click, what to download]. When it works, save it as a routine called [name].');
});
// Writing a routine by hand, or changing one: a short form instead of a text file.
let formFolderSet = null;
function routineForm(f) {
  let folder = f.folder || '';
  const name = el('input', { type: 'text', id: 'rfName', value: f.name || '', placeholder: 'for example: new applicant files', disabled: !!f.edit });
  const what = el('textarea', { id: 'rfWhat', rows: 7, placeholder: 'Describe the job as you would to a new colleague: where to go, who or what to look for, what to save, and what to tell you at the end.' });
  what.value = f.instructions || '';
  const sites = el('input', { type: 'text', id: 'rfSites', value: f.sites == null ? hostOf(hereUrl) : f.sites, placeholder: 'for example: portal.myschool.org' });
  const look = el('input', { type: 'checkbox', id: 'rfLook', checked: f.lookOnly !== false });
  const allow = el('input', { type: 'text', id: 'rfAllow', value: f.allow || '', placeholder: 'for example: Run, Export' });
  const where = el('div', { id: 'rfFolder', class: 'where' });
  const showFolder = () => { where.textContent = folder || 'No folder chosen: files go to the Tandem downloads folder.'; where.classList.toggle('muted', !folder); };
  showFolder();
  formFolderSet = (p) => { folder = p; showFolder(); };
  const save = () => {
    if (!name.value.trim()) { name.focus(); return toast('Give the routine a name.', 'bad'); }
    if (!what.value.trim()) { what.focus(); return toast('Describe what the routine should do.', 'bad'); }
    send({ type: 'routine-save', edit: !!f.edit, name: name.value.trim(), instructions: what.value, sites: sites.value, lookOnly: look.checked, allow: allow.value, folder });
  };
  sheet(f.edit ? `Change "${f.name}"` : 'Write a routine', el('div', { class: 'form' }, [
    el('p', { text: f.edit ? 'Change what you need. Because a routine runs without asking, a changed one has to be read and approved again.' : 'Describe the job in plain words. Next you will see exactly what the routine may do, and approve it.' }),
    el('label', { for: 'rfName', text: 'Name' }), name,
    el('label', { for: 'rfWhat', text: state.openai ? 'What should the routine do?' : 'What should Claude do?' }), what,
    el('label', { for: 'rfSites', text: 'Which sites may it open? (leave empty for any)' }), sites,
    el('label', { class: 'check' }, [look, ' Only look and download: never fill in a form, or press Send, Save or Delete']),
    el('label', { for: 'rfAllow', text: 'Buttons it may press without asking (optional)' }), allow,
    el('p', { class: 'muted hint', text: 'Their exact labels, with commas between. Only needed when a run stops to ask about a button such as Run or Export.' }),
    el('label', { text: 'Where should the files go?' }),
    el('div', { class: 'row wrap' }, [el('button', { id: 'rfChoose', text: 'Choose a folder…', on: { click: () => send({ type: 'choose-folder', for: 'routine', prompt: 'Where should this routine put its files?' }) } }), folder ? null : el('span', { class: 'muted', text: 'A window opens to pick it.' })]),
    where,
  ]), [
    el('button', { text: 'Cancel', on: { click: closeSheet } }),
    el('button', { class: 'primary', id: 'rfSave', text: 'Save and review', on: { click: save } }),
  ]);
  (f.edit ? what : name).focus();
}
$('routineNew').addEventListener('click', () => routineForm({}));

function showJob(name, text) {
  const wasHidden = $('jobBox').hidden || $('jobName').textContent !== name;
  $('jobBox').hidden = false;
  $('jobName').textContent = name;
  $('jobLog').textContent = text;
  $('jobLog').scrollTop = $('jobLog').scrollHeight;
  if (wasHidden) $('jobBox').scrollIntoView({ block: 'nearest' });
}
function onJob(msg) {
  if (msg.replace !== undefined) jobText[msg.name] = msg.replace;
  else if (msg.chunk) jobText[msg.name] = ((jobText[msg.name] || '') + msg.chunk).slice(-60000);
  // The card of a running routine shows its latest step.
  const live = document.querySelector(`[data-routine="${CSS.escape(msg.name)}"] .live`);
  if (live && state && !state.reasons.some((x) => x.who === msg.name)) { const t = lastStep(msg.name); if (t) live.lastChild.textContent = t; }
  if (msg.name !== openJob) return;
  if (msg.replace !== undefined) showJob(msg.name, msg.replace);
  else if (msg.chunk) { $('jobLog').textContent += msg.chunk; $('jobLog').scrollTop = $('jobLog').scrollHeight; }
}
$('jobClose').addEventListener('click', () => { $('jobBox').hidden = true; openJob = ''; });

// ---------------------------------------------------------------- sites

let hereUrl = '';
async function here() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    hereUrl = tab && /^https?:/.test(tab.url || '') ? tab.url : '';
  } catch { hereUrl = ''; }
  send({ type: 'here', url: hereUrl }); // so "this page" means the one you have in front
  renderSites();
}
if (chrome.tabs) {
  chrome.tabs.onActivated.addListener(() => { here(); refreshTabs(); });
  chrome.tabs.onUpdated.addListener((id, info) => { if (info.url || info.status === 'complete') here(); if (info.url || info.title || info.status === 'complete') refreshTabs(); });
  chrome.tabs.onRemoved.addListener(() => setTimeout(refreshTabs, 150));
  chrome.tabs.onCreated.addListener(() => setTimeout(refreshTabs, 150));
  refreshTabs();
}
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }
function renderSites() {
  if (!state) return;
  const host = hostOf(hereUrl);
  $('hereCard').hidden = !host;
  if (host) {
    $('hereHost').textContent = host;
    const p = state.policy;
    let mode = p.unlisted;
    for (const [k, v] of Object.entries(p.sites)) if (host === k || host.endsWith('.' + k)) mode = v;
    for (const b of $('hereMode').children) { b.classList.toggle('on', b.dataset.mode === mode); b.setAttribute('aria-pressed', b.dataset.mode === mode ? 'true' : 'false'); }
  }
  const list = $('siteList');
  list.replaceChildren();
  if (!state.sites.length) list.append(el('div', { class: 'empty', text: 'Tandem is not keeping an eye on any sign-in yet. Open a page that only works when you are signed in (your account page, or a report), then press "Keep an eye on this sign-in". You are told when it expires, before a job fails on it.' }));
  for (const s of state.sites) {
    const ok = s.status === 'signed in';
    const bad = s.status === 'needs sign-in' || s.status === 'needs you';
    list.append(el('div', { class: 'card' }, [
      el('div', { class: 'top' }, [el('span', { class: 'name', text: s.name }), el('span', { class: 'grow' }), el('span', { class: 'tag ' + (ok ? 'ok' : bad ? 'bad' : ''), text: s.status || 'not checked' })]),
      el('div', { class: 'meta', text: `${hostOf(s.url)}${s.checked ? ' · checked ' + new Date(s.checked).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}` }),
      el('div', { class: 'row' }, [
        bad ? el('button', { class: 'primary', text: 'Sign in again', on: { click: () => send({ type: 'site-open', name: s.name }) } }) : null,
        el('button', { class: 'quiet', text: 'Stop checking it', on: { click: () => send({ type: 'site-remove', name: s.name }) } }),
      ]),
    ]));
  }
}
for (const b of $('hereMode').children) b.addEventListener('click', () => { const host = hostOf(hereUrl); if (host) send({ type: 'policy-set', host, mode: b.dataset.mode }); });
$('sitesCheck').addEventListener('click', () => { send({ type: 'sites-check' }); toast('Checking your sign-ins…'); });
$('siteAdd').addEventListener('click', () => {
  if (!hereUrl) return;
  const name = el('input', { type: 'text', id: 'siteName', value: hostOf(hereUrl).split('.')[0] });
  const marker = el('input', { type: 'text', id: 'siteMarker', placeholder: 'for example: your name, or Sign out' });
  sheet('Keep an eye on this sign-in', el('div', {}, [
    el('p', { text: `Tandem will open ${hostOf(hereUrl)} now and then to see whether you are still signed in, so a job does not fail halfway. Use a page that only works when signed in.` }),
    el('label', { for: 'siteName', text: 'Name' }), name,
    el('label', { for: 'siteMarker', text: 'Words on this page that only show when you are signed in (optional)' }), marker,
  ]), [
    el('button', { text: 'Cancel', on: { click: closeSheet } }),
    el('button', { class: 'primary', text: 'Keep an eye on it', on: { click: () => { send({ type: 'site-add', name: name.value.trim(), url: hereUrl, marker: marker.value.trim() }); closeSheet(); } } }),
  ]);
});

// ---------------------------------------------------------------- activity

function reportSheet(r) {
  const box = el('div', { class: 'msg claude' });
  rich(r.report, box);
  sheet(`${r.label === 'panel chat' ? 'Chat' : r.label}: ${r.when}`, box, [el('button', { class: 'primary', text: 'Close', on: { click: closeSheet } })]);
}
function renderActivity() {
  const res = $('resultList');
  res.replaceChildren();
  if (!state.results.length) res.append(el('div', { class: 'empty', text: 'Nothing yet. When a job saves files, they are listed here with a button that opens their folder.' }));
  for (const r of state.results) {
    const what = r.count ? `${plural(r.count, 'file')} saved${r.folderName ? ` in "${r.folderName}"` : ''}` : 'No files saved';
    const rest = r.count - r.names.length;
    res.append(el('div', { class: 'card', 'data-result': r.id }, [
      el('div', { class: 'top' }, [el('span', { class: 'name', text: r.label === 'panel chat' ? 'Chat' : r.label }), el('span', { class: 'grow' }), el('span', { class: 'muted', text: r.when })]),
      el('div', { class: 'meta' }, [what, r.ok ? null : ' ', r.ok ? null : el('span', { class: 'tag bad', text: 'ended with a problem' })]),
      r.names.length ? el('div', { class: 'muted names', text: r.names.join(', ') + (rest > 0 ? ` and ${rest} more` : '') }) : null,
      el('div', { class: 'row' }, [
        r.folder ? el('button', { class: 'primary', text: 'Open folder', title: r.folder, on: { click: () => send({ type: 'reveal', path: r.folder }) } }) : null,
        r.summary ? el('button', { text: 'Read summary', on: { click: () => send({ type: 'reveal', path: r.summary }) } }) : r.report ? el('button', { text: 'Read report', on: { click: () => reportSheet(r) } }) : null,
        el('button', { class: 'quiet', text: 'Step by step', title: state.openai ? 'Open this job’s record' : 'Everything Claude did in this job, with pictures', on: { click: () => send({ type: 'run-open', id: r.id }) } }),
      ]),
    ]));
  }
  const rec = $('recent');
  rec.replaceChildren();
  const items = state.recent.slice(-12).reverse();
  if (!items.length) rec.append(el('li', { text: 'Nothing yet.' }));
  for (const t of items) rec.append(el('li', { text: t }));
  const runs = $('runList');
  runs.replaceChildren();
  if (!state.runs.length) runs.append(el('div', { class: 'empty', text: state.openai ? 'A record appears here after each job.' : 'Each time Claude uses this browser, a record of what it did appears here.' }));
  for (const r of state.runs) {
    runs.append(el('div', { class: 'card' }, [
      el('div', { class: 'top' }, [el('span', { class: 'name', text: r.label === 'panel chat' ? 'Chat' : r.label }), el('span', { class: 'grow' }), el('span', { class: 'muted', text: r.when })]),
      el('div', { class: 'meta', text: r.recap }),
      el('div', { class: 'row' }, [el('button', { text: 'Open the record', on: { click: () => send({ type: 'run-open', id: r.id }) } })]),
    ]));
  }
}

// ---------------------------------------------------------------- sheets and toasts

function sheet(title, body, buttons) {
  $('sheetTitle').textContent = title;
  $('sheetBody').replaceChildren(body);
  $('sheetButtons').replaceChildren(...buttons);
  $('sheet').hidden = false;
}
function closeSheet() { $('sheet').hidden = true; }
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });

let toastTimer = null;
function toast(text, kind) {
  const t = $('toast');
  t.textContent = text;
  t.className = 'toast' + (kind === 'bad' ? ' bad' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'bad' ? 7000 : 3500);
}

// ---------------------------------------------------------------- start

// This page has powers only as the side panel. Opened as an ordinary tab it stays inert,
// because tabs are where Claude's tools can click.
function begin0() {
  if (typeof window.__tandemPanel === 'function') window.tandemPanel.attach();
}
try {
  chrome.tabs.getCurrent((tab) => {
    if (tab) {
      document.body.replaceChildren(el('p', { style: 'padding:24px', text: 'This is the Tandem panel. It works only at the side of the window: click the Tandem button in the toolbar to open it there.' }));
      window.tandemPanel = { attach() {}, recv() {} };
      return;
    }
    begin0();
  });
} catch { begin0(); }
