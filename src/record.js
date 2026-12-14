// The record of what Claude did: one line per action in activity.log, and for each Claude
// session a run folder with a timeline and a picture after each change.
import fs from 'node:fs';
import path from 'node:path';
import { ACTIVITY_LOG, RUNS, ASSISTANT } from './paths.js';
import { loadConfig } from './config.js';

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function logLine(who, tab, action, detail = '') {
  const line = [new Date().toISOString(), who || '-', tab || '-', action, detail].join('\t').replace(/\n/g, ' ') + '\n';
  try { fs.appendFileSync(ACTIVITY_LOG, line, { mode: 0o600 }); } catch {}
}

export function runDirFor(session) {
  if (session.runDir) return session.runDir;
  const d = new Date();
  const label = String(session.label || 'claude').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 40) || 'claude';
  const dir = path.join(RUNS, `${stamp(d)}_${pad(d.getHours())}${pad(d.getMinutes())}_${label}_${session.id}`);
  fs.mkdirSync(path.join(dir, 'shots'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ id: session.id, label: session.label, started: d.toISOString() }) + '\n', { mode: 0o600 });
  session.runDir = dir;
  return dir;
}

export function recordEvent(session, ev) {
  try {
    const dir = runDirFor(session);
    fs.appendFileSync(path.join(dir, 'timeline.jsonl'), JSON.stringify({ t: new Date().toISOString(), ...ev }) + '\n', { mode: 0o600 });
  } catch {}
}

export async function recordShot(session, page) {
  if (!loadConfig().runScreenshots) return null;
  try {
    const dir = runDirFor(session);
    const name = `shots/${String(++session.shotN).padStart(4, '0')}.jpg`;
    const buf = await page.screenshot({ type: 'jpeg', quality: 45, scale: 'css', timeout: 5000 });
    fs.writeFileSync(path.join(dir, name), buf, { mode: 0o600 });
    return name;
  } catch {
    return null;
  }
}

export const runOf = (session) => readRun(runDirFor(session));

function readRun(dir) {
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8')); } catch {}
  let events = [];
  try {
    events = fs.readFileSync(path.join(dir, 'timeline.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch {}
  let result = '';
  try { result = fs.readFileSync(path.join(dir, 'result.md'), 'utf8'); } catch {}
  let outcome = null;
  try { outcome = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')); } catch {}
  return { dir, name: path.basename(dir), meta, events, result, outcome };
}

// The files a run saved, in the order they arrived, each where it finally ended up (a file
// moved into a folder afterwards is listed once, at its new place). Files that are no longer
// there are left out.
export function filesOf(run, since = 0) {
  const out = [];
  for (const e of (run && run.events) || []) {
    if (e.action !== 'file' || !e.file) continue;
    if (since && !e.was && new Date(e.t).getTime() < since - 1000) continue;
    const was = e.was ? out.find((f) => f.path === e.was) : null;
    if (was) { was.path = e.file; continue; }
    if (!out.some((f) => f.path === e.file)) out.push({ path: e.file, size: e.size || 0, kind: e.kind || 'download', host: e.host || '', rows: e.rows });
  }
  return out.filter((f) => { try { return fs.statSync(f.path).isFile(); } catch { return false; } });
}

// The folder that holds all of them (their nearest common folder), or ''.
export function folderOf(files) {
  if (!files.length) return '';
  let parts = path.dirname(files[0].path).split(path.sep);
  for (const f of files.slice(1)) {
    const p = path.dirname(f.path).split(path.sep);
    let i = 0;
    while (i < parts.length && i < p.length && parts[i] === p[i]) i++;
    parts = parts.slice(0, i);
  }
  return parts.join(path.sep) || path.sep;
}

const sizeOf = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// The exact list of what was saved, as plain text for the end of a summary. Written by
// Tandem from its own record, not by Claude, so it is right even if the report is not.
export function filesText(files, { max = 400 } = {}) {
  if (!files.length) return 'Files saved in this run: none.';
  const folder = folderOf(files);
  const lines = [`Files saved in this run (${files.length}), in ${folder}:`];
  const by = new Map();
  for (const f of files) {
    const rel = path.relative(folder, path.dirname(f.path)) || '.';
    if (!by.has(rel)) by.set(rel, []);
    by.get(rel).push(f);
  }
  let n = 0;
  for (const [rel, list] of by) {
    if (rel !== '.') lines.push(`${rel}/`);
    for (const f of list) {
      if (++n > max) break;
      lines.push(`${rel === '.' ? '' : '  '}- ${path.basename(f.path)} (${f.rows != null ? `${f.rows} rows, ` : ''}${sizeOf(f.size)})`);
    }
  }
  if (files.length > max) lines.push(`…and ${files.length - max} more.`);
  return lines.join('\n');
}

// What a finished job left behind, for the panel and for `tandem runs`.
export function writeResult(session, { ok = true, report = '', summary = '', routine = '', started = 0 } = {}) {
  const dir = runDirFor(session);
  const files = filesOf(readRun(dir), started);
  const result = {
    routine: routine || '',
    ok: !!ok,
    started: new Date(started || Date.now()).toISOString(),
    ended: new Date().toISOString(),
    files: files.map((f) => ({ path: f.path, size: f.size, kind: f.kind, rows: f.rows })),
    folder: folderOf(files),
    summary: summary || '',
    report: String(report || '').slice(0, 20000),
  };
  try { fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result, null, 1) + '\n', { mode: 0o600 }); } catch {}
  return result;
}

// When a run began: its own record of it, or (for a run without one) the minute in its folder's name.
function begunAt(run) {
  const t = Date.parse((run.meta && run.meta.started) || '');
  if (!Number.isNaN(t)) return t;
  const m = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)_/.exec(run.name);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0;
}

/** Every recorded run, oldest first. */
export function listRuns() {
  let names = [];
  try { names = fs.readdirSync(RUNS).filter((n) => fs.existsSync(path.join(RUNS, n, 'run.json'))); } catch {}
  // By the moment each began, not by folder name: the name carries only the minute, so two runs begun in the same
  // minute would be ordered by their random ids, and "the last run" of a routine could be the earlier of the two.
  return names.sort().map((n) => readRun(path.join(RUNS, n))).sort((a, b) => begunAt(a) - begunAt(b));
}

export function findRun(which) {
  const runs = listRuns();
  if (!runs.length) return null;
  if (!which) return runs[runs.length - 1];
  if (/^\d+$/.test(which)) return runs[runs.length - Number(which)] || null; // 1 = latest
  return runs.reverse().find((r) => r.name.includes(which)) || null;
}

export function recap(run) {
  const said = run.events.filter((e) => e.say);
  const label = run.meta.label || 'claude';
  if (!run.events.length) return `Session ${label}: nothing recorded.`;
  const a = new Date(run.events[0].t);
  const b = new Date(run.events[run.events.length - 1].t);
  const steps = [];
  for (const e of said) {
    const last = steps[steps.length - 1];
    if (last && last.say === e.say) last.n++;
    else steps.push({ say: e.say, n: 1 });
  }
  const body = steps.length ? steps.map((s) => (s.n > 1 ? `${s.say} (${s.n} times)` : s.say)).join('; ') : 'only read pages';
  return `Session ${label}, ${stamp(a)} ${hhmm(a)}–${hhmm(b)}: ${body}.`;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function buildHtml(run) {
  const rows = run.events
    .filter((e) => e.say || e.shot)
    .map((e) => {
      const t = new Date(e.t);
      return `<li><div class="t">${hhmm(t)}:${pad(t.getSeconds())}</div><div class="b"><p>${esc(e.say || e.action)}${e.host ? ` <span class="h">${esc(e.host)}</span>` : ''}</p>${e.shot ? `<a href="${esc(e.shot)}"><img loading="lazy" src="${esc(e.shot)}" alt="The page after this step"></a>` : ''}</div></li>`;
    })
    .join('\n');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tandem run: ${esc(run.meta.label || run.name)}</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 0 auto; max-width: 860px; padding: 28px 20px 60px; }
  h1 { font-size: 22px; margin: 0 0 6px; } .sum { margin: 0 0 22px; opacity: .85; }
  pre { white-space: pre-wrap; background: rgba(127,127,127,.12); padding: 14px; border-radius: 10px; font: 14px/1.5 ui-monospace, Menlo, monospace; }
  ol { list-style: none; padding: 0; margin: 0; } li { display: flex; gap: 14px; padding: 12px 0; border-top: 1px solid rgba(127,127,127,.25); }
  .t { flex: none; width: 74px; font: 13px ui-monospace, Menlo, monospace; opacity: .7; padding-top: 3px; } .b { flex: 1; min-width: 0; } .b p { margin: 0 0 8px; }
  .h { font-size: 13px; opacity: .65; margin-left: 6px; } img { max-width: 100%; border: 1px solid rgba(127,127,127,.35); border-radius: 8px; }
</style></head><body>
<h1>${esc(run.meta.label || ASSISTANT)} in Tandem</h1>
<p class="sum">${esc(recap(run))}</p>
${run.result ? `<h2>What ${ASSISTANT} reported</h2><pre>${esc(run.result)}</pre>` : ''}
${filesOf(run).length ? `<h2>Files saved</h2><pre>${esc(filesText(filesOf(run)))}</pre>` : ''}
<h2>Step by step</h2>
<ol>
${rows || '<li>No changes were made.</li>'}
</ol></body></html>`;
  const file = path.join(run.dir, 'index.html');
  fs.writeFileSync(file, html, { mode: 0o600 });
  return file;
}

export function pruneRuns() {
  const days = Number(loadConfig().keepRunsDays) || 30;
  const cutoff = Date.now() - days * 86400000;
  let names = [];
  try { names = fs.readdirSync(RUNS); } catch { return; }
  for (const n of names) {
    const dir = path.join(RUNS, n);
    try {
      if (fs.existsSync(path.join(dir, 'run.json')) && fs.statSync(dir).mtimeMs < cutoff) fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
}
