// Routines: jobs you teach once and then let run on their own.
//
// A routine is a text file in ~/.tandem/routines: a few settings, then the instructions in
// plain words. Your approval is tied to the exact text of that file. Change a word and the
// approval lapses, so a routine can never quietly turn into a different job.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, ROUTINES, PROFILE, USER_HOME, expand } from './paths.js';
import { summaryHtml } from './summary.js';

export const APPROVED = path.join(HOME, 'approved.json');
const SEEN = path.join(HOME, 'seen');

export function cleanName(name) {
  return path.basename(String(name || ''), '.md').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60);
}

export const routineFile = (name) => path.join(ROUTINES, cleanName(name) + '.md');

const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

function loadApproved() {
  try { return JSON.parse(fs.readFileSync(APPROVED, 'utf8')) || {}; } catch { return {}; }
}

// Where a routine may save files: a real folder of yours, never a hidden one or Tandem's own.
export function checkSaveTo(p) {
  const dir = path.resolve(expand(String(p || '').trim()));
  const home = USER_HOME;
  const rel = path.relative(home, dir);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    if (!dir.startsWith('/Volumes/')) throw new Error(`save_to must be a folder inside your home folder or on an external drive, not ${dir}.`);
  }
  if (dir.split(path.sep).some((seg) => seg.startsWith('.'))) throw new Error(`save_to cannot be a hidden folder (${dir}).`);
  if (dir === PROFILE || dir.startsWith(PROFILE + path.sep)) throw new Error('save_to cannot be inside the browser profile.');
  if (/\/Library(\/|$)/.test(dir)) throw new Error('save_to cannot be inside a Library folder.');
  return dir;
}

export function readRoutine(name) {
  const clean = cleanName(name);
  if (!clean) return null;
  const file = routineFile(clean);
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const meta = {};
  let body = raw;
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (m) {
    body = m[2];
    for (const line of m[1].split(/\r?\n/)) {
      const kv = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(line.trim());
      if (kv) meta[kv[1].toLowerCase().replace(/-/g, '_')] = kv[2].trim();
    }
  }
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const grant = loadApproved()[clean];
  let saveTo = '';
  let saveError = '';
  if (meta.save_to) {
    try { saveTo = checkSaveTo(meta.save_to); } catch (e) { saveError = e.message; }
  }
  return {
    name: clean,
    file,
    hash,
    meta,
    body: body.trim(),
    sites: list(meta.sites).map((s) => s.toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '')).filter(Boolean),
    mode: (meta.mode || '').toLowerCase() === 'read' ? 'read' : '',
    recipe: (meta.recipe || '').replace(/[^a-zA-Z0-9_-]/g, ''),
    model: meta.model || '',
    allow: list(meta.allow),
    saveTo,
    saveError,
    screenshots: !/^(off|no|false)$/i.test(meta.screenshots || ''),
    approved: !!(grant && grant.hash === hash),
    approvedAt: grant && grant.hash === hash ? grant.at : '',
    changed: !!(grant && grant.hash !== hash),
  };
}

export function listRoutines() {
  let files = [];
  try { files = fs.readdirSync(ROUTINES).filter((f) => f.endsWith('.md')).sort(); } catch {}
  return files.map((f) => readRoutine(f)).filter(Boolean);
}

export function approveRoutine(name) {
  const r = readRoutine(name);
  if (!r) throw new Error(`There is no routine "${name}".`);
  const all = loadApproved();
  all[r.name] = { hash: r.hash, at: new Date().toISOString() };
  fs.writeFileSync(APPROVED, JSON.stringify(all, null, 2) + '\n', { mode: 0o600 });
  return readRoutine(name);
}

export function revokeRoutine(name) {
  const all = loadApproved();
  const clean = cleanName(name);
  if (!all[clean]) return false;
  delete all[clean];
  fs.writeFileSync(APPROVED, JSON.stringify(all, null, 2) + '\n', { mode: 0o600 });
  return true;
}

// What you are agreeing to, in plain words, shown before you approve.
export function describe(r) {
  const out = [`Routine "${r.name}"`, ''];
  out.push(r.sites.length ? `May open only:      ${r.sites.join(', ')}` : 'May open:           any site your site rules allow  (add a "sites:" line to limit it)');
  out.push(r.mode === 'read' ? 'May do:             look, search, filter and download only; never fills in a form or presses a risky button' : 'May do:             browse, search, fill in forms and download');
  if (r.allow.length && r.sites.length) out.push(`Without asking:     may press ${r.allow.map((a) => `"${a}"`).join(', ')} on those sites`);
  else if (r.allow.length) out.push('Without asking:     (the "allow:" line is ignored because there is no "sites:" line)');
  out.push(`Anything else that looks irreversible (send, submit, pay, delete, publish): ${r.mode === 'read' ? 'refused' : 'stops and asks you'}`);
  out.push(`Saves files to:     ${r.saveTo || (r.saveError ? `(not usable: ${r.saveError})` : 'the Tandem downloads folder')}`);
  out.push(`Pictures of each step kept in the record: ${r.screenshots ? 'yes' : 'no'}`);
  if (r.recipe) out.push(`Follows the recipe: ${r.recipe}`);
  out.push('Never:              types a password or a code, answers a "are you human" check, or goes round a refusal');
  out.push('', 'Instructions:', '', ...r.body.split('\n').map((l) => '  ' + l), '');
  return out.join('\n');
}

// The same, as label and value pairs, for the panel (which is too narrow for columns).
export function describeRows(r) {
  const rows = [];
  rows.push(['May open', r.sites.length ? `only ${r.sites.join(', ')}` : 'any site your site rules allow']);
  rows.push(['May do', r.mode === 'read' ? 'look, search, filter and download only; never fills in a form or presses a risky button' : 'browse, search, fill in forms and download']);
  if (r.allow.length && r.sites.length) rows.push(['Without asking', `may press ${r.allow.map((a) => `"${a}"`).join(', ')} on those sites`]);
  rows.push(['Anything else irreversible', r.mode === 'read' ? 'refused (send, submit, pay, delete, publish)' : 'stops and asks you (send, submit, pay, delete, publish)']);
  rows.push(['Saves files to', r.saveTo || (r.saveError ? `(not usable: ${r.saveError})` : 'the Tandem downloads folder')]);
  rows.push(['Pictures of each step', r.screenshots ? 'kept in the record' : 'not kept']);
  if (r.recipe) rows.push(['Follows the recipe', r.recipe]);
  rows.push(['Never', 'types a password or a code, answers an "are you human" check, or goes round a refusal']);
  return rows;
}

export function writeRoutine({ name, sites, mode, allow, save_to, recipe, screenshots, model, instructions }) {
  const clean = cleanName(name);
  if (!clean) throw new Error('Give the routine a short name (letters, numbers, dashes).');
  if (!String(instructions || '').trim()) throw new Error('The routine needs instructions.');
  const head = [];
  const add = (k, v) => { const s = Array.isArray(v) ? v.join(', ') : String(v || '').trim(); if (s) head.push(`${k}: ${s.replace(/[\r\n]+/g, ' ')}`); };
  add('sites', sites);
  if (mode === 'read') add('mode', 'read');
  add('allow', allow);
  if (save_to) { checkSaveTo(save_to); add('save_to', save_to); }
  add('recipe', String(recipe || '').replace(/[^a-zA-Z0-9_-]/g, ''));
  if (screenshots === false) add('screenshots', 'off');
  add('model', String(model || '').replace(/[^a-zA-Z0-9._-]/g, ''));
  fs.mkdirSync(ROUTINES, { recursive: true, mode: 0o700 });
  const file = routineFile(clean);
  const existed = fs.existsSync(file);
  fs.writeFileSync(file, `---\n${head.join('\n')}\n---\n${String(instructions).trim()}\n`, { mode: 0o600 });
  return { name: clean, file, existed };
}

// ---------------------------------------------------------------- what has been seen before
//
// So a daily job can ask "which of these are new since last time?" and fetch only those.

function seenFile(scope) {
  const clean = cleanName(scope) || 'general';
  return path.join(SEEN, clean + '.json');
}

function loadSeen(scope) {
  try { return JSON.parse(fs.readFileSync(seenFile(scope), 'utf8')) || {}; } catch { return {}; }
}

const keyOf = (item) => String(item == null ? '' : item).replace(/\s+/g, ' ').trim().slice(0, 500);

export function checkNew(scope, group, items) {
  const all = loadSeen(scope);
  const have = all[keyOf(group) || 'default'] || {};
  const fresh = [];
  const old = [];
  for (const it of items.map(keyOf).filter(Boolean)) (have[it] ? old : fresh).push(it);
  return { fresh: [...new Set(fresh)], old: [...new Set(old)], known: Object.keys(have).length };
}

export function markSeen(scope, group, items) {
  const all = loadSeen(scope);
  const g = keyOf(group) || 'default';
  all[g] = all[g] || {};
  const day = new Date().toISOString().slice(0, 10);
  let added = 0;
  for (const it of items.map(keyOf).filter(Boolean)) if (!all[g][it]) { all[g][it] = day; added++; }
  fs.mkdirSync(SEEN, { recursive: true, mode: 0o700 });
  fs.writeFileSync(seenFile(scope), JSON.stringify(all, null, 1) + '\n', { mode: 0o600 });
  return { added, known: Object.keys(all[g]).length };
}

export function forgetSeen(scope) {
  try { fs.rmSync(seenFile(scope)); return true; } catch { return false; }
}

// ---------------------------------------------------------------- starting points and rules

export const TEMPLATE = `---
sites: portal.example.com
mode: read
save_to: ~/Desktop/Portal files
---
Open https://portal.example.com/reports and, for each of these people, open their page and
see whether any files have been added since last time:

- Ada Lovelace (id 1001)
- Grace Hopper (id 1002)

Download each new file into a folder named for the person. Finish with a summary: who had
new files and what they were, and who had none.
`;

export function newRoutine(name) {
  const clean = cleanName(name);
  if (!clean) throw new Error('Give the routine a short name (letters, numbers, dashes).');
  const file = routineFile(clean);
  if (fs.existsSync(file)) throw new Error(`A routine called "${clean}" already exists.`);
  fs.mkdirSync(ROUTINES, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, TEMPLATE, { mode: 0o600 });
  return { name: clean, file };
}

const RULES = `- The user has approved this routine in advance: opening its sites, searching, reading and downloading need no further permission. Just do them.
- Use only the Tandem browser tools. Start with check_sign_in for the site, so an expired sign-in is found before anything else.
- If a step truly needs the user (a sign-in, a one-time code, a human check, or an approval Tandem asks for), use request_user_takeover or let the approval stand, then wait_for_user. They are notified. Wait up to about ten minutes in total; if they have not come, skip that part, carry on with whatever does not depend on it, and say so in the report.
- Never work around a refusal, a read-only site, a blocked site, a sign-in wall or a human check.
- To fetch files use save_files: it takes every file on a page, or on a whole list of pages given as pages, in one call; files them in the folder you name with into; keeps the site's own files, including ones that only open in the browser's viewer; and remembers what it has fetched, so a later run brings only what is new. Do not click file links one at a time, and never print a viewer page in place of a file. If it says it paused, call it again with exactly the same arguments.
- If the list of people or pages lives in a spreadsheet, read it with read_table at the start of every run, so the run uses the list as it is now.
- For other things that repeat, use check_new to find what was not there on earlier runs and handle only that; call mark_seen for each item once it is done. Use the "into" option of save_files, downloads, save_pdf, extract and collect_pages to file things in a folder per person or source when the instructions ask for that. Tables you collect are saved as xlsx unless the instructions ask for another format.
- Save only what the instructions ask for. Do not leave notes, lists or check files of your own in the user's folder: when you need to check something, read it (snapshot, extract without save_as, read_table) rather than saving it.
- If one item fails, note it and go on to the next. Do not stop the whole job for one failure, and do not retry anything more than twice.
- End with a short plain report: what was new (by person or source), how many files and the folder they are in, anything that failed or was skipped and why, and anything left for the user to do. Tandem adds the exact list of files saved underneath, so do not list every path. Report only what you saw; never guess at something you could not read.`;

// The standing instructions for a routine run. `unattended` is a run nobody is watching
// (the command line or the scheduler); otherwise it was started from a conversation.
export function rulesFor(r, { unattended = true, recipes = '' } = {}) {
  let sys = unattended
    ? `You are running a saved Tandem routine by yourself. Nobody is watching this conversation and nobody will answer a question, so do not ask any: work through the instructions and finish with a report.\n${RULES}`
    : `You are now running the user's saved Tandem routine "${r.name}". Work through its instructions without stopping to ask for permission at each step: that is what the routine is for.\n${RULES}\n- When you have finished, call end_routine with your report as its text: that files the summary next to the downloads and lifts the routine's limits. Then give the user the same report in the conversation.`;
  if (r.saveTo) sys += `\n- Files you download or export are saved in ${r.saveTo}. The report you end with is saved there too.`;
  if (r.recipe && recipes) {
    const rf = path.join(recipes, r.recipe + '.md');
    if (fs.existsSync(rf)) sys += `\n\nFollow this recipe:\n\n${fs.readFileSync(rf, 'utf8')}`;
  }
  return sys;
}

// Files the summary of a run next to its downloads: Claude's report and the exact list of
// what was saved, as a page that opens with a double-click. Returns the path, or ''.
export function saveSummary(r, text, started = Date.now(), { files = [], ok = true } = {}) {
  if (!r || !r.saveTo || (!String(text || '').trim() && !files.length)) return '';
  fs.mkdirSync(r.saveTo, { recursive: true });
  // The summary carries the time the run finished, which is the time the routine's card shows
  // ("Last run today, 7:02 AM"), so the page, its file name and the card all agree.
  const d = new Date(Math.max(Number(started) || 0, Date.now()));
  const pad = (n) => String(n).padStart(2, '0');
  let file = path.join(r.saveTo, `Summary ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}.html`);
  for (let i = 2; fs.existsSync(file); i++) file = file.replace(/( \(\d+\))?\.html$/, ` (${i}).html`);
  fs.writeFileSync(file, summaryHtml({ name: r.name, when: d, report: text, files, base: r.saveTo, ok }));
  return file;
}
