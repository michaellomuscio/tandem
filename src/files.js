// Getting files out of a site, many at a time: whatever links and buttons give (including
// files the browser would only show in its viewer), filed in folders, remembering what was
// fetched before. Also: reading a spreadsheet tab or a saved table as rows, and the recipes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  S, Refuse, sleep, text, quote, wrap, guard, settle, wallOf, waitUntil, logEvent, noteActivity, requireAccess, assessRisk, allowedByRoutine,
  saveDirOf, subFolder, moveFile, movedFile, friendly, cleanUrl, getRec, withTab, attach, resolveRef, shot,
} from './core.js';
import { clickInfo, extractPage } from './pageside.js';
import { hostOf, downloadDir, freshPath, safeName, modeFor, checkUploadPath, loadConfig } from './config.js';
import { expand, ASSISTANT, OPENAI } from './paths.js';
import { checkNew, markSeen } from './routines.js';
import { readXlsx, readCsv } from './xlsx.js';

const RECIPES = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'recipes');
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);
const HTML = /^(text\/html|application\/xhtml\+xml)$/;
const LOGIN = /(^|[/._-])(log[-_]?in|sign[-_]?in|signin|sso|auth|authorize|session\/new)([/._?-]|$)/i;
const FILE_EXT = /\.(pdf|docx?|xlsx?|xlsm|csv|tsv|txt|rtf|pptx?|zip|png|jpe?g|gif|heic|tiff?|bmp|webp|mp3|mp4|mov|m4a|wav|ics|vcf|odt|ods|pages|numbers|key|eml|msg|json|xml)$/i;
const EXT = {
  'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'text/csv': '.csv', 'text/plain': '.txt', 'application/json': '.json', 'application/zip': '.zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx', 'application/msword': '.doc', 'application/vnd.ms-excel': '.xls',
};
const norm = (k) => String(k == null ? '' : k).replace(/\s+/g, ' ').trim().slice(0, 500);
const NAV_WAIT = Number(process.env.TANDEM_FILE_WAIT_MS) || 120000;
const typeOf = (page) => page.evaluate(() => document.contentType).catch(() => '');

// ---------------------------------------------------------------- in the page

// Runs inside the page. With an element: describes it. With options: finds the links and
// buttons that give files, and describes each. `key` is what a file is remembered by.
function describeFiles(first, second) {
  const FILE = /\.(pdf|docx?|xlsx?|xlsm|csv|tsv|txt|rtf|pptx?|zip|png|jpe?g|gif|heic|tiff?|bmp|webp|mp3|mp4|mov|m4a|wav|ics|vcf|odt|ods|pages|numbers|key|eml|msg)$/i;
  const WORD = /^((download|view|open|export)( (the |as |to )?(file|document|pdf|attachment|original|csv|excel|transcript))?|save (the |as )?(file|document|pdf|attachment|original))$/i;
  const ACTION = 'a[href], button, [role="button"], [role="link"], input[type="button"], input[type="submit"]';
  const one = (el) => {
    const a = el.closest('a[href]');
    let href = '';
    if (a) {
      try {
        const u = new URL(a.href, location.href);
        const same = u.origin + u.pathname + u.search === location.origin + location.pathname + location.search;
        if (/^https?:$/.test(u.protocol) && !same) href = u.href;
      } catch {}
    }
    const label = (el.innerText || el.value || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const row = el.closest('tr, li, [role="row"], [role="listitem"], article') || el.parentElement;
    const rowText = row ? (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400) : '';
    let last = '';
    if (href) { try { last = decodeURIComponent(new URL(href).pathname.split('/').pop() || ''); } catch {} }
    const named = a ? a.getAttribute('download') || '' : '';
    const leaves = row ? [...row.querySelectorAll('td, th, span, div, a, strong, b, p')].map((c) => (c.children.length ? '' : (c.textContent || '').trim())).filter(Boolean) : [];
    let guess = '';
    for (const t of [named, label, ...leaves]) { if (t && t.length < 160 && FILE.test(t) && !/[\\/]/.test(t)) { guess = t; break; } }
    const data = el.id || [...el.attributes].filter((x) => /^data-/.test(x.name) && x.value && x.value.length < 80).map((x) => x.value).join('|');
    return {
      href, label, rowText, guess,
      key: href ? href.split('#')[0] : `button:${data || rowText || label}`,
      // A link is only ever asked for (a GET). A button is pressed, so it has to look more
      // like a file: its label names one, says download or export, or its row names a file.
      looksFile: href || named ? FILE.test(last) || !!named || FILE.test(label) || WORD.test(label) : FILE.test(label) || /^(download|export)\b/i.test(label) || (WORD.test(label) && !!guess),
    };
  };
  if (first instanceof Element) return one(first);
  const opts = first || second || {};
  const rx = (p) => {
    if (!p) return null;
    try { return new RegExp(p, 'i'); } catch { const q = String(p).toLowerCase(); return { test: (s) => String(s).toLowerCase().includes(q) }; }
  };
  const m = rx(opts.match);
  const rowM = rx(opts.inRow);
  let pool;
  try { pool = [...document.querySelectorAll(opts.selector || ACTION)]; } catch { return { error: 'bad-selector', els: [], info: [] }; }
  const els = [];
  const info = [];
  const seen = new Set();
  for (const raw of pool) {
    const el = raw.matches(ACTION) ? raw : raw.querySelector(ACTION) || raw;
    if (el.closest('[data-tandem-ui]') || !el.getClientRects().length) continue;
    const d = one(el);
    if (!opts.selector && !m && !d.looksFile) continue;
    if (m && !(m.test(d.label) || m.test(d.href))) continue;
    if (rowM && !rowM.test(d.rowText)) continue;
    if (seen.has(d.key)) continue;
    seen.add(d.key);
    els.push(el);
    info.push(d);
    if (els.length >= 400) break;
  }
  // With a filter on, the file links it left out are named too: a match that fits only some
  // of a page's labels (pages mix Download, View and Open) must not leave files behind unseen.
  const passed = [];
  if (opts.selector || m || rowM) {
    const taken = new Set(els);
    for (const el of document.querySelectorAll(ACTION)) {
      if (taken.has(el) || el.closest('[data-tandem-ui]') || !el.getClientRects().length) continue;
      const d = one(el);
      if (!d.looksFile || seen.has(d.key)) continue;
      seen.add(d.key);
      passed.push(d.guess || (d.rowText && d.rowText !== d.label ? `${d.label} (${d.rowText.slice(0, 60)})` : d.label) || 'a file link');
      if (passed.length >= 40) break;
    }
  }
  return { els, info, passed };
}

async function collect(rec, opts) {
  const out = [];
  out.passed = []; // file links on the page that a match, in_row or selector left out
  for (const frame of rec.page.frames()) {
    if (frame.isDetached()) continue;
    let h;
    try { h = await frame.evaluateHandle(describeFiles, opts); } catch { continue; }
    const info = await h.evaluate((x) => ({ error: x.error, info: x.info, passed: x.passed || [] })).catch(() => null);
    if (!info) continue;
    if (info.error === 'bad-selector') throw new Refuse(`${quote(opts.selector)} is not a valid CSS selector.`);
    const props = await (await h.getProperty('els')).getProperties();
    info.info.forEach((d, i) => { const el = props.get(String(i)); if (el && el.asElement()) out.push({ el: el.asElement(), info: d }); });
    out.passed.push(...info.passed);
  }
  return out;
}

// ---------------------------------------------------------------- fetching one file

// Turns "show this in the browser" into "save this" for the answer to one request.
const asAttachment = (headers) => {
  const cd = (headers.find((x) => x.name.toLowerCase() === 'content-disposition') || {}).value || '';
  const out = headers.filter((x) => x.name.toLowerCase() !== 'content-disposition');
  out.push({ name: 'Content-Disposition', value: !cd ? 'attachment' : /^\s*attachment/i.test(cd) ? cd : /^\s*inline/i.test(cd) ? cd.replace(/^\s*inline/i, 'attachment') : `attachment; ${cd}` });
  return { headers: out, named: /filename/i.test(cd) };
};

async function finish(ctx, item) {
  item.claimed = true;
  item.told = true;
  await waitUntil(() => ctx.cancelled || item.state !== 'downloading', 10 * 60000);
  if (item.state !== 'done') return { error: item.error || 'the download did not finish' };
  return { path: item.path, size: item.size, name: path.basename(item.path), host: item.host };
}

// Asks the browser for an address from this tab and keeps what comes back as a file, even
// when the browser would only have displayed it. The tab stays on the page it was on.
async function fetchUrl(ctx, rec, url, { into = '', hold = false } = {}) {
  const s = rec.session;
  if (!s) return { error: 'this tab is not ready yet; try again' };
  const seen = { status: 0, type: '', final: url, named: false, page: false };
  const subframes = new Set();
  try {
    const walk = (n) => { for (const c of n.childFrames || []) { subframes.add(c.frame.id); walk(c); } };
    walk((await s.send('Page.getFrameTree')).frameTree);
  } catch {}
  const onPaused = (ev) => {
    (async () => {
      const h = ev.responseHeaders || [];
      const code = ev.responseStatusCode || 0;
      if (subframes.has(ev.frameId) || ev.responseErrorReason || (code >= 300 && code < 400)) return s.send('Fetch.continueRequest', { requestId: ev.requestId });
      const cd = (h.find((x) => x.name.toLowerCase() === 'content-disposition') || {}).value || '';
      seen.status = code;
      seen.type = ((h.find((x) => x.name.toLowerCase() === 'content-type') || {}).value || '').split(';')[0].trim().toLowerCase();
      seen.final = ev.request.url;
      if (code >= 400 || (HTML.test(seen.type) && !/^\s*attachment/i.test(cd))) {
        seen.page = code < 400;
        return s.send('Fetch.failRequest', { requestId: ev.requestId, errorReason: 'Aborted' }); // stay on the page we are on
      }
      const r = asAttachment(h);
      seen.named = r.named;
      return s.send('Fetch.continueResponse', { requestId: ev.requestId, responseCode: code, responseHeaders: r.headers });
    })().catch(() => s.send('Fetch.continueRequest', { requestId: ev.requestId }).catch(() => {}));
  };
  const t0 = Date.now();
  const here = rec.page.url();
  let item = null;
  rec.dlInto = into;
  rec.dlHold = hold;
  s.on('Fetch.requestPaused', onPaused);
  try {
    await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Response' }] });
    // A site that never answers must not hold the whole job: two minutes, then move on.
    const going = s.send('Page.navigate', { url, ...(/^https?:/.test(here) ? { referrer: here } : {}) });
    going.catch(() => {});
    let timer;
    const nav = await Promise.race([going, new Promise((r) => { timer = setTimeout(() => r(null), NAV_WAIT); })]);
    clearTimeout(timer);
    if (!nav) { await s.send('Page.stopLoading').catch(() => {}); return { error: 'the site took too long to answer', slow: true }; }
    const aborted = nav.errorText === 'net::ERR_ABORTED';
    if (seen.page) {
      let signIn = false;
      try { signIn = LOGIN.test(new URL(seen.final).pathname) && seen.final.split('?')[0] !== url.split('?')[0]; } catch {}
      return signIn ? { error: 'the site asked for a sign-in instead of giving the file', signIn: true } : { error: 'it opens a web page, not a file (open it and use save_pdf if a copy of the page is wanted)', page: true };
    }
    if (seen.status >= 400) return { error: `the site answered with an error (${seen.status})`, status: seen.status };
    if (nav.errorText && !aborted) return { error: friendly(new Error(nav.errorText)) };
    if (!nav.isDownload && !aborted) return { error: 'it opened as a page instead of a file', navigated: true };
    for (let i = 0; i < 80 && !item; i++) {
      item = S.downloads.find((d) => d.at >= t0 - 300 && !d.claimed && d.frame === nav.frameId);
      if (!item) await sleep(100);
    }
    if (!item) return { error: 'the browser did not start a download' };
    item.claimed = true;
  } catch (e) {
    return { error: friendly(e) };
  } finally {
    s.off('Fetch.requestPaused', onPaused);
    await s.send('Fetch.disable').catch(() => {});
    rec.dlInto = '';
    rec.dlHold = false;
  }
  const got = await finish(ctx, item);
  return got.error ? got : { ...got, named: seen.named, type: seen.type };
}

// Presses a button (or a link that only works as a click) and keeps the file that results:
// a download, a file opened in this tab, or a file opened in a new tab.
async function clickForFile(ctx, rec, el, { into = '' } = {}) {
  const s = rec.session;
  if (!s) return { error: 'this tab is not ready yet; try again' };
  const before = new Set(S.pages.keys());
  const startUrl = rec.page.url();
  const t0 = Date.now();
  const mine = (d) => d.at >= t0 - 100 && !d.claimed && (!d.rec || d.rec === rec || d.rec.owner === ctx.session.id) && (!d.owner || d.owner === ctx.session.id);
  const seen = { type: '', named: true };
  const onPaused = (ev) => {
    (async () => {
      const h = ev.responseHeaders || [];
      const code = ev.responseStatusCode || 0;
      const type = ((h.find((x) => x.name.toLowerCase() === 'content-type') || {}).value || '').split(';')[0].trim().toLowerCase();
      if (ev.responseErrorReason || code >= 300 || HTML.test(type) || !type) return s.send('Fetch.continueRequest', { requestId: ev.requestId });
      const r = asAttachment(h);
      seen.type = type;
      seen.named = r.named;
      return s.send('Fetch.continueResponse', { requestId: ev.requestId, responseCode: code, responseHeaders: r.headers });
    })().catch(() => s.send('Fetch.continueRequest', { requestId: ev.requestId }).catch(() => {}));
  };
  let item = null;
  let opened = null;
  rec.dlInto = into;
  s.on('Fetch.requestPaused', onPaused);
  try {
    await s.send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Response' }] });
    try { await el.click({ timeout: 8000 }); } catch (e) { return { error: friendly(e) }; }
    for (let i = 0; i < 80; i++) {
      item = S.downloads.find(mine);
      opened = [...S.pages.values()].find((r) => !before.has(r.page));
      if (item || opened || (i > 8 && rec.page.url() !== startUrl)) break;
      await sleep(100);
    }
    if (opened && !item) {
      // A new tab: either it becomes a download by itself, or it is showing the file.
      for (let i = 0; i < 15 && !item; i++) { item = S.downloads.find(mine); if (!item) await sleep(100); }
    }
    if (item) item.claimed = true;
  } finally {
    s.off('Fetch.requestPaused', onPaused);
    await s.send('Fetch.disable').catch(() => {});
    rec.dlInto = '';
  }
  let got = null;
  if (item) got = await finish(ctx, item);
  else if (opened) {
    await settle(opened.page);
    const type = await typeOf(opened.page);
    if (type && !HTML.test(type)) got = await fetchUrl(ctx, opened, opened.page.url(), { into });
    else got = { error: `pressing it opened a web page (${quote(await opened.page.title().catch(() => '') || opened.page.url())}), not a file`, page: true };
  }
  if (opened) { try { await opened.page.close(); } catch {} ctx.session.current = rec; }
  if (!got) return rec.page.url() !== startUrl ? { error: 'pressing it went to another page instead of giving a file', navigated: true } : { error: 'pressing it did not produce a file' };
  if (got.error) return got;
  if (path.dirname(got.path) !== saveDirOf(ctx.session, into)) {
    try { const to = freshPath(saveDirOf(ctx.session, into), got.name); moveFile(got.path, to); movedFile(ctx.session, got.path, to); got = { ...got, path: to, name: path.basename(to) }; } catch {}
  }
  return { named: seen.named, type: seen.type, ...got };
}

// The site's own file name is kept. Only when it gave none is the name shown on the page used.
function settleName(session, got, guess) {
  let want = '';
  if (!got.named && guess && !FILE_EXT.test(got.name)) want = guess;
  else if (!path.extname(got.name) && EXT[got.type]) want = got.name + EXT[got.type];
  if (!want) return got;
  if (!path.extname(want) && EXT[got.type]) want += EXT[got.type];
  try {
    const to = freshPath(path.dirname(got.path), safeName(want, got.name));
    moveFile(got.path, to);
    movedFile(session, got.path, to);
    return { ...got, path: to, name: path.basename(to) };
  } catch { return got; }
}

// ---------------------------------------------------------------- reading tables

const letters = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

// Said after a table is read out of a tab other than the one Claude is working in.
function asideNote(ctx, rec) {
  const cur = ctx.session.current;
  return `\nThis was read from tab ${rec.id} without making it your current tab${cur ? ` (that is still ${cur.id})` : ''}. Leave ${rec.id} as it is and do the work in the other tab.`;
}

function tableText(rows, a, what, after = '') {
  const all = rows.map((r) => r.map((c) => String(c == null ? '' : c).replace(/\s+/g, ' ').trim()));
  while (all.length && !all[all.length - 1].some(Boolean)) all.pop();
  if (!all.length) return text(`${what} is empty.`);
  const width = Math.max(...all.map((r) => r.length));
  const head = all[0];
  let keep = [...Array(width).keys()];
  if (Array.isArray(a.columns) && a.columns.length) {
    const want = a.columns.map((c) => String(c).trim().toLowerCase());
    keep = keep.filter((i) => want.includes(letters(i).toLowerCase()) || want.some((w) => w.length > 1 && String(head[i] || '').toLowerCase().includes(w)));
    if (!keep.length) throw new Refuse(`None of those columns were found. The first row is: ${head.map((h, i) => `${letters(i)} ${quote(h)}`).join(', ')}`);
  }
  const body = all.slice(1);
  const from = Math.max(0, Number(a.offset) || 0);
  const max = Math.min(Math.max(Number(a.max_rows) || 300, 1), 2000);
  const lines = [];
  let chars = 0;
  let shown = 0;
  for (const r of body.slice(from, from + max)) {
    const line = keep.map((i) => r[i] || '').join(' | ');
    if (chars + line.length > 40000) break;
    lines.push(line);
    chars += line.length + 1;
    shown++;
  }
  let out = `${what}: ${body.length} row${body.length === 1 ? '' : 's'} below the first, ${width} column${width === 1 ? '' : 's'}.`;
  out += shown < body.length ? ` Showing rows ${from + 1} to ${from + shown}${from + shown < body.length ? `; call again with offset ${from + shown} for the next` : ''}.` : '';
  out += `\nThe first row (usually the headings): ${keep.map((i) => `${letters(i)} ${quote(head[i] || '')}`).join(', ')}`;
  return text(`${out}\n${wrap(lines.join('\n') || '(no rows)')}${after}`);
}

const SHEET = /^https:\/\/docs\.google\.com\/spreadsheets\/((?:u\/\d+\/)?d\/[^/]+)/;

async function readGoogleSheet(ctx, rec, url) {
  const m = SHEET.exec(url);
  const gid = (/[#&?]gid=(\d+)/.exec(url) || [])[1];
  const got = await fetchUrl(ctx, rec, `https://docs.google.com/spreadsheets/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`, { hold: true });
  if (got.error) {
    throw new Refuse(got.signIn || got.page
      ? 'Google did not give the sheet\'s contents: it answered with a sign-in or a "you need access" page. The user may need to sign in to Google in this browser (request_user_takeover), or the owner has switched off downloading for viewers.'
      : `The sheet could not be read (${got.error}).`);
  }
  try { return readCsv(fs.readFileSync(got.path, 'utf8')); } finally { try { fs.rmSync(got.path, { force: true }); } catch {} }
}

// A file Claude may read as a table: one Tandem itself saved (in the downloads folder, the
// routine's folder, or this session's list), or one the person handed over by putting it in
// a folder Claude may upload from (the "files for Claude" folder, and any they added).
function findSavedFile(session, name) {
  const roots = [saveDirOf(session), downloadDir()].map((r) => { try { return fs.realpathSync(r); } catch { return r; } });
  const handed = (loadConfig().uploadRoots || []).map((r) => expand(r));
  const tries = [];
  const want = String(name).replace(/^~(?=\/)/, process.env.HOME || '~');
  if (path.isAbsolute(want)) tries.push(want);
  else {
    for (const f of (session.files || []).slice().reverse()) if (path.basename(f.path) === want || f.path.endsWith(path.sep + want)) tries.push(f.path);
    for (const r of [...roots, ...handed]) tries.push(path.join(r, want));
  }
  for (const t of tries) {
    let real;
    try { real = fs.realpathSync(t); } catch { continue; }
    if (!fs.statSync(real).isFile()) continue;
    if (roots.some((r) => real === r || real.startsWith(r + path.sep)) || (session.files || []).some((f) => f.path === real)) return real;
    try { return checkUploadPath(real); } catch {}
    throw new Refuse(`Only files that Tandem saved, or that the user put in the ${OPENAI ? 'Files for Tandem folder' : "folder for Claude's files"} (${handed[0] || 'the Tandem outbox'}), can be read this way. Ask the user to put the file there.`);
  }
  throw new Refuse(`No file called ${quote(name)} was found among the files Tandem saved or in the ${OPENAI ? 'Files for Tandem folder' : "folder for Claude's files"} (${handed[0] || 'the Tandem outbox'}). If it is a list the user has on their computer, ask them to put it in that folder (the panel's Results tab has a button that opens it).`);
}

function readSavedTable(file, sheet) {
  if (fs.statSync(file).size > 40 * 1024 * 1024) throw new Refuse('That file is too large to read here (over 40 MB).');
  const ext = path.extname(file).toLowerCase();
  if (ext === '.xlsx' || ext === '.xlsm') {
    let sheets;
    try { sheets = readXlsx(fs.readFileSync(file)); } catch (e) { throw new Refuse(`That file could not be read as a spreadsheet (${String(e.message).split('\n')[0]}).`); }
    if (!sheets.length) throw new Refuse('That spreadsheet has no sheets.');
    const pick = sheet ? sheets.find((s) => s.name.toLowerCase() === String(sheet).toLowerCase()) || sheets[Number(sheet) - 1] : sheets[0];
    if (!pick) throw new Refuse(`There is no sheet ${quote(sheet)}. The sheets are: ${sheets.map((s) => quote(s.name)).join(', ')}.`);
    return { rows: pick.rows, note: sheets.length > 1 ? ` (sheet ${quote(pick.name)} of ${sheets.length}: ${sheets.map((s) => s.name).join(', ')})` : '' };
  }
  if (['.csv', '.tsv', '.txt'].includes(ext)) return { rows: readCsv(fs.readFileSync(file, 'utf8')), note: '' };
  if (ext === '.json') {
    let j;
    try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Refuse('That file is not valid JSON.'); }
    const list = Array.isArray(j) ? j : Object.values(j || {}).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object');
    if (!Array.isArray(list)) throw new Refuse('That JSON file does not hold a list of records.');
    const cols = [...new Set(list.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : [])))];
    return { rows: [cols, ...list.map((r) => cols.map((c) => (r && r[c] != null ? (typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c]) : '')))], note: '' };
  }
  throw new Refuse('Only .xlsx, .csv, .tsv, .txt and .json files can be read as a table.');
}

// ---------------------------------------------------------------- the tools

export const FILE_TOOLS = {
  save_files: {
    limit: 16 * 60000,
    async fn(a, ctx, rec) {
      const budget = Math.min(Math.max(Number(a.max_seconds) || 50, 10), 900) * 1000;
      const started = Date.now();
      const opts = { selector: String(a.selector || ''), match: String(a.match || ''), inRow: String(a.in_row || '') };
      const refs = Array.isArray(a.refs) && a.refs.length ? a.refs.map(String) : a.ref ? [String(a.ref)] : null;
      const dry = !!a.dry_run;
      const scope = ctx.session.routineName || ctx.session.label;
      const gap = Math.min(Math.max(Number(a.delay_seconds) || 0.3, 0.2), 30) * 1000;
      let jobs = null;
      if (Array.isArray(a.pages) && a.pages.length) {
        if (refs) throw new Refuse('refs only work for the page that is open. With pages, describe the links with match or selector.');
        if (a.pages.length > 300) throw new Refuse('That is more than 300 pages in one call. Split the list.');
        jobs = a.pages.map((p) => (typeof p === 'string' ? { url: cleanUrl(p), into: String(a.into || ''), list: '' } : { url: cleanUrl(p && p.url), into: String((p && p.into) || a.into || ''), list: String((p && p.list) || '') }));
      }
      const listOf = (job) => (a.again ? '' : job.list || String(a.list || '') || (ctx.session.routineName ? job.into || (job.url ? new URL(job.url).pathname : new URL(rec.page.url()).pathname) : ''));

      // The tab is itself showing a file (a PDF in the viewer, a picture): save that.
      if (!jobs && !refs && !opts.selector && !opts.match) {
        const type = await typeOf(rec.page);
        if (type && !HTML.test(type)) {
          if (dry) return text(`This tab is showing a file (${type}). Without dry_run it would be saved.`);
          let got = await fetchUrl(ctx, rec, rec.page.url(), { into: String(a.into || '') });
          if (got.error) throw new Refuse(`The file in this tab could not be saved: ${got.error}.`);
          got = settleName(ctx.session, got, String(a.filename || ''));
          logEvent(ctx, rec, 'save_files', got.path, `saved ${quote(got.name)}`);
          return text(`Saved the file this tab is showing, as the site sent it: ${got.name} (${size(got.size)})\n${got.path}`);
        }
      }

      const key = jobs ? crypto.createHash('sha1').update(JSON.stringify([jobs, opts, dry])).digest('hex') : '';
      const prior = jobs && ctx.session.saveJob && ctx.session.saveJob.key === key ? ctx.session.saveJob : null;
      let at = prior ? prior.next : 0;
      const todo = jobs || [{ url: '', into: String(a.into || ''), list: '' }];
      const done = [];
      let stop = '';

      for (; at < todo.length; at++) {
        const job = todo[at];
        guard(ctx);
        const out = { job, label: job.into ? subFolder(job.into) || 'files' : '', title: '', saved: [], failed: [], would: [], passed: [], skipped: 0, found: 0, problem: '' }; // the folder as it really is on disk
        if (job.url) {
          requireAccess(ctx.session, job.url);
          noteActivity(ctx.session, rec, `page ${at + 1} of ${todo.length}`);
          rec.status = 0;
          rec.lastLines = [];
          rec.lastUrl = '';
          try { await rec.page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { out.problem = friendly(e); done.push(out); continue; }
          await settle(rec.page);
          requireAccess(ctx.session, rec.page.url());
        }
        const wall = await wallOf(rec);
        if (wall) { stop = wall; break; }
        if (rec.status === 403 || rec.status === 429) { stop = `status ${rec.status}`; break; }
        if (job.url && rec.status >= 400) { out.problem = `the site answered with an error (${rec.status})`; done.push(out); continue; }
        out.title = ((await rec.page.title().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 70);
        if (!out.label) out.label = out.title || rec.page.url();
        const host = hostOf(rec.page.url());

        let found;
        if (refs) {
          found = [];
          for (const ref of refs) { const el = await resolveRef(rec, ref); found.push({ el, info: await el.evaluate(describeFiles) }); }
        } else {
          if (a.wait_for) await rec.page.getByText(String(a.wait_for)).first().waitFor({ timeout: 15000 }).catch(() => {});
          await rec.page.waitForLoadState('networkidle', { timeout: a.wait_for ? 2500 : 4000 }).catch(() => {});
          found = await collect(rec, opts);
          if (!found.length) { await sleep(700); found = await collect(rec, opts); }
          // A list that is still filling in (a heading can show before its rows do): take it once it has stopped growing.
          else if (a.wait_for) { for (let i = 0; i < 6; i++) { await sleep(350); const more = await collect(rec, opts); if (more.length <= found.length) break; found = more; } }
          out.passed = found.passed || [];
        }
        out.found = found.length;
        const list = listOf(job);
        let fresh = null;
        if (list) fresh = new Set(checkNew(scope, list, found.map((f) => f.info.key)).fresh);

        for (const f of found) {
          if (fresh && !fresh.has(norm(f.info.key))) { out.skipped++; continue; }
          guard(ctx);
          const label = f.info.guess || f.info.label || 'file';
          if (dry) { out.would.push(f.info.guess ? label : `${label}${f.info.rowText && f.info.rowText !== label ? ` (${f.info.rowText.slice(0, 70)})` : ''}`); continue; }
          const ci = await f.el.evaluate(clickInfo).catch(() => null);
          const risk = ci ? assessRisk(ci, host) : null;
          if (risk && !allowedByRoutine(ctx, rec, `click ${quote(ci.label)}`)) {
            out.failed.push(`${label}: left alone, because ${risk === 'form' ? `${quote(ci.label)} submits a form (if it is the export you want, press it with click; Tandem may ask the user first)` : `${quote(ci.label)} reads like an action rather than a file`}`);
            continue;
          }
          if (f.info.href && modeFor(f.info.href, null) === 'blocked') { out.failed.push(`${label}: it is on ${hostOf(f.info.href)}, which is blocked for ${ASSISTANT}`); continue; }
          noteActivity(ctx.session, rec, `saving ${quote(label)}`);
          const get = () => (f.info.href ? fetchUrl(ctx, rec, f.info.href, { into: job.into }) : clickForFile(ctx, rec, f.el, { into: job.into }));
          let got = await get();
          if (got.error && (got.status >= 500 || /could not be loaded/.test(got.error))) { await sleep(1500); guard(ctx); got = await get(); } // one more try for a passing fault
          if (got.error) {
            out.failed.push(`${label}: ${got.error}`);
            if (got.signIn) { stop = 'sign-in'; break; }
            if (got.navigated) break; // the page we were working through has gone
            continue;
          }
          got = settleName(ctx.session, got, f.info.guess);
          if (list) markSeen(scope, list, [f.info.key]);
          out.saved.push(got);
          await sleep(gap);
        }
        done.push(out);
        if (stop) break; // stopped part-way through a page: that page is done again when carrying on
        if (jobs && at + 1 < todo.length) {
          if (Date.now() - started > budget) { at++; stop = 'time'; break; }
          await sleep(Math.max(gap, 700));
        }
      }
      const from = prior ? prior.next : 0;
      if (jobs) ctx.session.saveJob = at < todo.length ? { key, next: at } : null;

      const saved = done.flatMap((o) => o.saved);
      const failed = done.reduce((n, o) => n + o.failed.length + (o.problem ? 1 : 0), 0);
      const skipped = done.reduce((n, o) => n + o.skipped, 0);
      const names = (list) => list.map((g) => g.name).join(', ');
      const filterWords = [opts.match ? `match ${quote(opts.match)}` : '', opts.inRow ? `in_row ${quote(opts.inRow)}` : '', opts.selector ? 'the selector' : ''].filter(Boolean).join(' and ') || 'the filter';
      const leftOut = (list) => `${list.length} more file link${list.length === 1 ? '' : 's'} on this page did not fit ${filterWords} and ${list.length === 1 ? 'was' : 'were'} left: ${list.slice(0, 12).join(', ')}${list.length > 12 ? ` and ${list.length - 12} more` : ''}. If every document is wanted, call save_files again without ${filterWords}: what is already saved is skipped.`;
      const lines = [];
      if (!jobs) {
        const o = done[0];
        if (!o) lines.push('Nothing was done.');
        else if (dry) lines.push(o.would.length ? `Would save ${o.would.length} file${o.would.length === 1 ? '' : 's'}${o.skipped ? ` (${o.skipped} more were fetched before)` : ''}:\n${o.would.map((w) => `- ${w}`).join('\n')}` : `Nothing to save: ${o.found ? `all ${o.found} were fetched before` : 'no file links were found on this page'}.`);
        else {
          if (o.saved.length) lines.push(`Saved ${o.saved.length} file${o.saved.length === 1 ? '' : 's'} into ${path.dirname(o.saved[0].path)}:\n${o.saved.map((g) => `- ${g.name} (${size(g.size)})`).join('\n')}`);
          else if (!o.failed.length) lines.push(o.found ? `Nothing new: all ${o.found} file${o.found === 1 ? '' : 's'} on this page were fetched before.` : 'No file links were found on this page. If the files sit behind another kind of link, take a snapshot and pass refs, or pass match (the words on the links) or a selector from inspect.');
          if (o.failed.length) lines.push(`Not saved (${o.failed.length}):\n${o.failed.map((x) => `- ${x}`).join('\n')}`);
          if (o.saved.length && o.skipped) lines.push(`${o.skipped} other${o.skipped === 1 ? '' : 's'} on this page had been fetched before and were skipped.`);
        }
        if (o && o.passed.length) lines.push(leftOut(o.passed));
      } else {
        const span = from ? `pages ${from + 1} to ${from + done.length}` : `${done.length}`;
        lines.push(dry
          ? `Looked at ${span} of ${todo.length} pages. Would save ${done.reduce((n, o) => n + o.would.length, 0)} files; ${skipped} were fetched before.`
          : `Went through ${span} of ${todo.length} pages: ${saved.length} file${saved.length === 1 ? '' : 's'} saved, ${failed} not saved, ${skipped} fetched before and skipped.`);
        for (const o of done) {
          const bits = [];
          if (o.problem) bits.push(`the page could not be opened (${o.problem})`);
          if (dry && o.would.length) bits.push(`would save ${o.would.join(', ')}`);
          if (o.saved.length) bits.push(`saved ${names(o.saved)}`);
          if (o.failed.length) bits.push(`NOT saved: ${o.failed.join('; ')}`);
          if (!bits.length) bits.push(o.found ? 'nothing new' : 'no files on the page');
          if (o.passed.length) bits.push(`LEFT OUT by ${filterWords}: ${o.passed.slice(0, 8).join(', ')}${o.passed.length > 8 ? ` and ${o.passed.length - 8} more` : ''}`);
          // The page's own title beside the folder it was filed under, so a wrong page shows.
          lines.push(`• ${o.label}${o.title && o.title !== o.label ? ` (page ${quote(o.title)})` : ''}: ${bits.join('; ')}`);
        }
        if (saved.length) lines.push(`Everything is under ${saveDirOf(ctx.session)}.`);
        const left = done.reduce((n, o) => n + o.passed.length, 0);
        if (left) lines.push(`${left} file link${left === 1 ? '' : 's'} on these pages did not fit ${filterWords} and ${left === 1 ? 'was' : 'were'} left (named above). If every document is wanted, call save_files again without ${filterWords}: what is already saved is skipped. Tell the user if any are left on purpose.`);
      }
      const again = 'call save_files again with exactly the same arguments and it carries on from where it stopped';
      if (stop === 'sign-in') lines.push(`Stopped: the site is asking for a sign-in. That step is the user's: call request_user_takeover (reason: "Sign in to ${hostOf(rec.page.url())}"), then wait_for_user${jobs ? `, then ${again}` : ', then try again'}.`);
      else if (stop === 'human-check') lines.push(`Stopped: the site is showing an "are you human" check. Do not attempt it: call request_user_takeover, then wait_for_user${jobs ? `, then ${again}` : ''}.`);
      else if (/^status/.test(stop)) lines.push(`Stopped: the site answered with ${stop} (it is refusing or rate-limiting this browser). Tell the user; do not keep retrying.`);
      else if (stop === 'time') lines.push(`Paused after ${Math.round((Date.now() - started) / 1000)} seconds with ${todo.length - at} page${todo.length - at === 1 ? '' : 's'} still to do. Nothing is lost: ${again}.`);
      if (!dry) {
        await shot(ctx, rec);
        logEvent(ctx, rec, 'save_files', `${saved.length} saved, ${failed} not saved, ${skipped} skipped${jobs ? `, ${done.length} pages` : ''}`, saved.length ? `saved ${saved.length} file${saved.length === 1 ? '' : 's'} from ${hostOf(rec.page.url())}` : undefined);
      }
      return text(lines.join('\n'));
    },
  },

  read_table: {
    tab: 'none',
    async fn(a, ctx) {
      if (a.file) {
        const file = findSavedFile(ctx.session, a.file);
        const r = readSavedTable(file, a.sheet);
        return tableText(r.rows, a, `${path.basename(file)}${r.note}`);
      }
      let rec;
      let temp = false;
      let aside = false;
      // Reading another tab (the one that holds the list, say) must not move the session
      // off the tab it is working in.
      const prev = ctx.session.current;
      const pick = async () => {
        const got = await getRec(ctx.session, a.tab);
        if (a.tab && prev && got !== prev && S.pages.has(prev.page)) { ctx.session.current = prev; aside = true; }
        return got;
      };
      if (a.url) {
        const url = cleanUrl(a.url);
        requireAccess(ctx.session, url);
        if (SHEET.test(url)) { rec = attach(await S.context.newPage(), ctx.session.id); temp = true; }
        else {
          rec = await pick();
          await withTab(rec, async () => { guard(ctx); try { await rec.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { throw new Refuse(`That address could not be opened: ${friendly(e)}`); } await settle(rec.page); });
        }
        a = { ...a, sheetUrl: url };
      } else rec = await pick();
      const after = () => (aside ? asideNote(ctx, rec) : '');
      try {
        return await withTab(rec, async () => {
          guard(ctx);
          const url = a.sheetUrl && temp ? a.sheetUrl : rec.page.url();
          requireAccess(ctx.session, url);
          const title = temp ? 'The Google Sheet' : (await rec.page.title().catch(() => '')) || hostOf(url);
          if (SHEET.test(url)) {
            for (let i = 0; i < 20 && !rec.session; i++) await sleep(100);
            const rows = await readGoogleSheet(ctx, rec, url);
            logEvent(ctx, rec, 'read_table', `${rows.length} rows from a Google Sheet`, 'read a Google Sheet');
            return tableText(rows, a, quote(title.replace(/ - Google (Sheets|Tabellen)$/, '')), after());
          }
          const res = await rec.page.mainFrame().evaluate(extractPage, { kind: 'table', ref: a.ref || '', within: '', selector: a.selector || '', fields: null, match: '', limit: 0, with_links: false, include_hidden: false });
          if (res.error) throw new Refuse(res.error === 'no-table' ? 'No table was found on this page. If it is a Google Sheet, give its address or tab. If the rows are cards or a grid without a real table, use extract with kind "records".' : `The table could not be read (${res.error}).`);
          logEvent(ctx, rec, 'read_table', `${res.rows.length} rows from ${hostOf(url)}`);
          return tableText([res.headers && res.headers.length ? res.headers : (res.rows[0] || []).map((_, i) => `column ${i + 1}`), ...res.rows], a, `The table on ${quote(title)}`, after());
        });
      } finally {
        if (temp) { try { await rec.page.close(); } catch {} }
      }
    },
  },

  recipe: {
    tab: 'none', passive: true, free: true,
    async fn({ name }) {
      let names = [];
      try { names = fs.readdirSync(RECIPES).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => f.slice(0, -3)).sort(); } catch {}
      const want = String(name || '').toLowerCase().replace(/\.md$/, '').replace(/[^a-z0-9-]/g, '');
      if (!want || !names.includes(want)) {
        const about = names.map((n) => { let first = ''; try { first = fs.readFileSync(path.join(RECIPES, `${n}.md`), 'utf8').split('\n')[0].replace(/^#\s*(Recipe:\s*)?/, ''); } catch {} return `- ${n}: ${first}`; });
        return text(`${want ? `There is no recipe called ${quote(name)}. ` : ''}Recipes are step-by-step notes for jobs done often. Call recipe with one of these names:\n${about.join('\n')}`);
      }
      return text(fs.readFileSync(path.join(RECIPES, `${want}.md`), 'utf8'));
    },
  },
};
