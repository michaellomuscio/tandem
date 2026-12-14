// The browser tools Claude calls. Each entry says whether it works on a tab and whether it
// is allowed while the user has control; the daemon wraps them with the common checks.
import fs from 'node:fs';
import path from 'node:path';
import {
  S, Refuse, sleep, text, fail, quote, wrap, guard, getRec, newTab, cleanUrl, settle, where, snapshotAll, resolveRef,
  changesSince, afterAction, logEvent, noteActivity, labelOf, focusIsSensitive, HANDS_OFF, gateClick, needApproval, requireAct,
  requireAccess, askForUser, waitUntil, takeNote, shot, friendly, problemsSince, assessRisk,
  saveDirOf, moveFile, isTab, frontTab, noteFile, movedFile, fileShown, VIEWER,
  allowedByRoutine, pendingApproval,
  onChange,
} from './core.js';
import { isSensitiveElement, clickInfo, enterInfo, readElement, findByText, fieldPurpose } from './pageside.js';
import { hostOf, checkUploadPath, downloadDir, freshPath, safeName, loadSites, modeFor } from './config.js';
import { checkSite } from './sites.js';
import { fileURLToPath } from 'node:url';
import { checkNew, markSeen, writeRoutine, readRoutine, listRoutines, rulesFor, saveSummary } from './routines.js';
import { refreshRoutine } from './core.js';
import { runDirFor, runOf, filesOf, filesText, writeResult } from './record.js';
import { notify } from './notify.js';
import { OPENAI, ASSISTANT, CLI } from './paths.js';
import { scheduleOf } from './schedule.js';

const RECIPES = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'recipes');

const NAV_KEYS = /^(Escape|Tab|Shift\+Tab|PageDown|PageUp|Home|End|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Space)$/;
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

async function go(ctx, rec, target, verb) {
  requireAccess(ctx.session, target);
  guard(ctx);
  logEvent(ctx, rec, verb, target, `opened ${hostOf(target)}`);
  noteActivity(ctx.session, rec, 'opening ' + hostOf(target));
  rec.lastLines = [];
  rec.lastUrl = '';
  rec.status = 0;
  let warn = '';
  try { await rec.page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { warn = friendly(e); }
  // The site may have sent us somewhere the policy does not allow.
  requireAccess(ctx.session, rec.page.url());
  return afterAction(ctx, rec, warn ? `Opening ${target} had a problem: ${warn}` : `Opened ${hostOf(target)}.`);
}

function filterLines(lines, query) {
  let test;
  try { const re = new RegExp(query, 'i'); test = (l) => re.test(l); } catch { const q = query.toLowerCase(); test = (l) => l.toLowerCase().includes(q); }
  const keep = new Set();
  lines.forEach((l, i) => { if (test(l)) { keep.add(i - 1); keep.add(i); keep.add(i + 1); } });
  const out = [];
  let last = -2;
  let hits = 0;
  lines.forEach((l, i) => {
    if (!keep.has(i)) return;
    if (i > last + 1 && out.length) out.push('…');
    if (test(l)) hits++;
    out.push(l);
    last = i;
  });
  return { text: out.join('\n'), hits };
}

// The end of a routine run, however it was started: the report goes in the record, the
// summary (report plus Tandem's own list of the files saved) goes next to the files, and
// the outcome is kept for the panel.
export function finishRoutine(session, { name, report = '', ok = true, started = Date.now() } = {}) {
  const words = String(report || '').trim();
  const r = readRoutine(name);
  let files = [];
  let summary = '';
  try { files = filesOf(runOf(session), started); } catch {}
  try { if (words) fs.writeFileSync(path.join(runDirFor(session), 'result.md'), words + '\n', { mode: 0o600 }); } catch {}
  try { if (r && r.approved) summary = saveSummary(r, words, started, { files, ok }); } catch {}
  const result = writeResult(session, { ok, report: words, summary, routine: name, started });
  for (const fn of onChange) { try { fn(); } catch {} }
  return { files, summary, folder: result.folder };
}

const actionSummary = (a) => `${a.what} on ${a.host}${a.tab ? ' (tab ' + a.tab + ')' : ''}`;
const denialText = (a) => `The user said no to ${actionSummary(a)}. Do not retry. Ask the user what they want.`;

export const TOOLS = {
  status: {
    tab: 'none', free: true, passive: true,
    async fn(args, ctx) {
      const lines = [];
      if (S.mode !== 'claude') {
        const mine = S.reasons.find((r) => r.sessionId === ctx.session.id);
        lines.push(mine ? `The user is in control (you asked: ${mine.reason}). Wait with wait_for_user.` : 'The user has taken control. Do nothing in the browser until they hand back (wait_for_user).');
      } else lines.push(`${ASSISTANT} may drive the browser.`);
      if (OPENAI) {
        pendingApproval();
        for (const a of ctx.session.denials || []) lines.push(denialText(a));
      }
      for (const a of S.approvals.filter((x) => x.sessionId === ctx.session.id)) {
        lines.push(a.status === 'pending' ? `Waiting for the user to approve: ${actionSummary(a)}.` : `Approved by the user (make the same call again within 10 minutes): ${actionSummary(a)}.`);
      }
      const recs = [...S.pages.values()].filter(isTab);
      const front = recs.length ? await frontTab() : null;
      if (!recs.length) lines.push('No tabs are open.');
      for (const rec of recs) {
        let title = '';
        try { title = await rec.page.title(); } catch {}
        const whose = rec.owner === ctx.session.id ? (rec === ctx.session.current ? 'yours, current' : 'yours') : rec.owner ? `session ${(S.sessions.get(rec.owner) || {}).label || '?'}` : (rec === ctx.session.current ? 'opened by the user, your current tab' : 'opened by the user');
        const sheet = /^https:\/\/docs\.google\.com\/spreadsheets\//.test(rec.page.url()) ? ' [a Google Sheet: read its rows with read_table]' : '';
        lines.push(`${rec.id} (${whose}${rec === front ? ', in front' : ''}): ${title || '(untitled)'} | ${rec.page.url()}${sheet}`);
      }
      if (recs.filter((r) => !r.owner || r.owner === ctx.session.id).length > 1) lines.push('A job can use more than one of these: read a list from one tab and work in another, passing tab each time.');
      const theirs = front && front.owner !== ctx.session.id && !(front.owner && S.sessions.has(front.owner));
      if (theirs && /^https?:/i.test(front.page.url())) lines.push(`The user has ${front.id} in front of them. If they mean that page, work in it by passing tab: "${front.id}".`);
      const sites = loadSites();
      const names = Object.keys(sites);
      if (names.length) lines.push('Saved sites: ' + names.map((n) => `${n} (${sites[n].status || 'not checked'})`).join(', '));
      return text(lines.join('\n'));
    },
  },

  open_tab: {
    tab: 'none',
    async fn({ url }, ctx) {
      const target = cleanUrl(url);
      requireAccess(ctx.session, target);
      const rec = await newTab(ctx.session);
      return go(ctx, rec, target, 'open_tab');
    },
  },

  navigate: {
    async fn({ url }, ctx, rec) {
      return go(ctx, rec, cleanUrl(url), 'navigate');
    },
  },

  history: {
    async fn({ action }, ctx, rec) {
      if (!['back', 'forward', 'reload'].includes(action)) throw new Refuse('action must be back, forward or reload.');
      logEvent(ctx, rec, 'history', action, action === 'reload' ? 'reloaded the page' : `went ${action}`);
      noteActivity(ctx.session, rec, action === 'reload' ? 'reloading' : 'going ' + action);
      const opt = { waitUntil: 'domcontentloaded', timeout: 20000 };
      if (action === 'back') await rec.page.goBack(opt).catch(() => {});
      else if (action === 'forward') await rec.page.goForward(opt).catch(() => {});
      else await rec.page.reload(opt).catch(() => {});
      return afterAction(ctx, rec, action === 'reload' ? 'Reloaded.' : `Went ${action}.`);
    },
  },

  close_tab: {
    async fn({ tab }, ctx, rec) {
      if (!tab) throw new Refuse('Name the tab to close.');
      if (rec.owner !== ctx.session.id) throw new Refuse(`Tab ${tab} was not opened by you, so leave it open.`);
      logEvent(ctx, rec, 'close_tab', rec.page.url());
      await rec.page.close();
      return text(`Closed ${tab}.`);
    },
  },

  snapshot: {
    async fn({ max_chars, offset, query, viewport_only, include_links }, ctx, rec) {
      const maxChars = Math.min(Math.max(Number(max_chars) || 20000, 1000), 100000);
      const snap = await snapshotAll(rec, { includeLinks: !!include_links, viewportOnly: !!viewport_only });
      const lines = snap.text.split('\n');
      if (!include_links && !viewport_only) { rec.lastLines = lines; rec.lastUrl = rec.page.url(); }
      logEvent(ctx, rec, 'snapshot', rec.page.url());
      const head = await where(rec);
      if (query) {
        const f = filterLines(lines, String(query));
        if (!f.hits) return text(`${head}\n\nNothing on the page matches ${quote(query)}.`);
        const cut = f.text.length > maxChars;
        return text(`${head}\n\n${f.hits} matching line${f.hits === 1 ? '' : 's'} for ${quote(query)} (with the lines around them):\n${wrap(cut ? f.text.slice(0, maxChars) : f.text)}${cut ? '\n(More matches than fit. Narrow the query.)' : ''}`);
      }
      let start = Math.max(0, Number(offset) || 0);
      if (start > 0 && start < snap.text.length) { const nl = snap.text.lastIndexOf('\n', start); start = nl < 0 ? 0 : nl + 1; }
      let end = Math.min(snap.text.length, start + maxChars);
      if (end < snap.text.length) { const nl = snap.text.lastIndexOf('\n', end); if (nl > start + 200) end = nl; }
      const body = snap.text.slice(start, end);
      let foot = '';
      if (start > 0 || end < snap.text.length) {
        foot = `\nShowing characters ${start}–${end} of ${snap.text.length}.` + (end < snap.text.length ? ` For the next part, call snapshot with offset=${end}; to find something, call it with query.` : '');
      }
      return text(`${head}\n\n${wrap(body || '(the page has no readable content yet)')}${foot}`);
    },
  },

  read: {
    async fn({ ref, max_chars }, ctx, rec) {
      const el = await resolveRef(rec, ref);
      const r = await el.evaluate(readElement);
      if (r.secret) return fail('That holds a secret (a password, code or card number), which Tandem does not show.');
      const cap = Math.min(Math.max(Number(max_chars) || 30000, 500), 200000);
      const t = String(r.text || '');
      logEvent(ctx, rec, 'read', ref);
      return text(`Full text of ${ref} (${t.length} characters):\n${wrap(t.slice(0, cap) || '(empty)')}${t.length > cap ? `\n(Cut off at ${cap} characters.)` : ''}`);
    },
  },

  screenshot: {
    async fn({ full_page }, ctx, rec) {
      const opt = { type: 'jpeg', quality: 70, scale: 'css', timeout: 15000 };
      if (full_page) {
        const dim = await rec.page.evaluate(() => ({ w: window.innerWidth, h: document.documentElement.scrollHeight }));
        opt.fullPage = true;
        if (dim.h > 6000) opt.clip = { x: 0, y: 0, width: dim.w, height: 6000 };
      }
      const buf = await rec.page.screenshot(opt);
      logEvent(ctx, rec, 'screenshot', rec.page.url());
      return { content: [{ type: 'text', text: await where(rec) }, { type: 'image', data: buf.toString('base64'), mimeType: 'image/jpeg' }] };
    },
  },

  click: {
    async fn({ ref, double }, ctx, rec) {
      const el = await resolveRef(rec, ref);
      const info = await el.evaluate(clickInfo);
      if (info.isFile) throw new Refuse('That is a file picker. Use upload_file with this ref instead of clicking it.');
      await gateClick(ctx, rec, info);
      guard(ctx);
      const label = info.label || (await labelOf(el));
      logEvent(ctx, rec, 'click', `${ref} ${quote(label)}`, `clicked ${quote(label)}`);
      noteActivity(ctx.session, rec, `clicking ${quote(label)}`);
      const mark = Date.now();
      const before = new Set(S.pages.keys());
      let chooser = false;
      const onChooser = () => { chooser = true; };
      rec.page.once('filechooser', onChooser); // so a native file dialog never opens under Claude
      try {
        await el.click({ timeout: 8000, clickCount: double ? 2 : 1 });
        await sleep(250);
      } finally {
        rec.page.off('filechooser', onChooser);
      }
      if (chooser) return text(`Clicking ${quote(label)} opens a file picker. Nothing was chosen. Call upload_file with ref ${ref} and the file path.`);
      const res = await afterAction(ctx, rec, `Clicked ${quote(label)}.`, { mark });
      const opened = [...S.pages.values()].filter((r) => !before.has(r.page));
      if (opened.length) {
        const nt = opened[opened.length - 1];
        if (!nt.owner) { nt.owner = ctx.session.id; nt.madeBy = ctx.session.id; }
        ctx.session.current = nt;
        await settle(nt.page);
        nt.lastLines = [];
        nt.lastUrl = '';
        res.content[0].text += `\nThe click opened a new tab, which is now your current tab:\n${await where(nt)}\n${await changesSince(nt)}`;
      }
      return res;
    },
  },

  click_at: {
    async fn({ x, y }, ctx, rec) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Refuse('x and y must be numbers (CSS pixels, as in a screenshot).');
      const h = await rec.page.evaluateHandle(([px, py]) => document.elementFromPoint(px, py), [x, y]);
      const el = h.asElement();
      if (el) {
        if (await el.evaluate((e) => !!e.closest('[data-tandem-ui]'))) throw new Refuse("That spot is Tandem's own badge. Only the user may press it.");
        await gateClick(ctx, rec, await el.evaluate(clickInfo));
      }
      guard(ctx);
      logEvent(ctx, rec, 'click_at', `${x},${y}`, 'clicked on the page');
      noteActivity(ctx.session, rec, 'clicking');
      const mark = Date.now();
      await rec.page.mouse.click(x, y);
      return afterAction(ctx, rec, `Clicked at ${x},${y}.`, { mark });
    },
  },

  hover: {
    async fn({ ref }, ctx, rec) {
      const el = await resolveRef(rec, ref);
      guard(ctx);
      logEvent(ctx, rec, 'hover', ref);
      await el.hover({ timeout: 8000 });
      await sleep(300);
      return text(`Hovering over ${ref}.\n${await changesSince(rec)}`);
    },
  },

  type: {
    async fn({ ref, text: value, clear, submit }, ctx, rec) {
      const el = await resolveRef(rec, ref);
      await requireActOn(ctx, rec, el, 'type in');
      if (await el.evaluate(isSensitiveElement)) return fail(HANDS_OFF);
      const label = await labelOf(el);
      const str = String(value ?? '');
      guard(ctx);
      logEvent(ctx, rec, 'type', `${ref} ${quote(label)} (${str.length} characters)`, `typed in ${quote(label)} (${str.length} characters)`);
      noteActivity(ctx.session, rec, `typing in ${quote(label)}`);
      const mark = Date.now();
      if (clear === false) {
        await el.evaluate((e) => {
          e.focus();
          if (typeof e.value === 'string' && e.setSelectionRange) { try { e.setSelectionRange(e.value.length, e.value.length); } catch {} }
        });
        await rec.page.keyboard.type(str);
      } else {
        try { await el.fill(str, { timeout: 8000 }); } catch {
          await el.click({ timeout: 8000 });
          await rec.page.keyboard.press('ControlOrMeta+A');
          await rec.page.keyboard.insertText(str);
        }
      }
      let warn = '';
      const got = await el.evaluate((e) => (typeof e.value === 'string' ? e.value : e.innerText || '')).catch(() => null);
      const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
      if (got !== null && str && !norm(got).includes(norm(str).slice(0, 200))) {
        warn = `\nWarning: the field did not take the text (it now holds ${quote(got) || 'nothing'}). Try paste, or click the field first.`;
      }
      if (submit) {
        const info = await el.ownerFrame().then((f) => f.evaluate(enterInfo)).catch(() => null);
        if (info && info.isSubmit) await gateEnter(ctx, rec, info);
        guard(ctx);
        await rec.page.keyboard.press('Enter');
      }
      const res = await afterAction(ctx, rec, `Typed into ${quote(label)}${submit ? ' and pressed Enter' : ''}.`, { mark });
      res.content[0].text += warn;
      return res;
    },
  },

  paste: {
    async fn({ ref, text: value, html, clear }, ctx, rec) {
      requireAct(ctx, rec, 'paste');
      const el = await resolveRef(rec, ref);
      if (await el.evaluate(isSensitiveElement)) return fail(HANDS_OFF);
      const label = await labelOf(el);
      const str = String(value ?? '');
      guard(ctx);
      logEvent(ctx, rec, 'paste', `${ref} ${quote(label)} (${str.length} characters)`, `pasted into ${quote(label)} (${str.length} characters)`);
      noteActivity(ctx.session, rec, `pasting into ${quote(label)}`);
      const mark = Date.now();
      await el.click({ timeout: 8000 });
      if (clear) {
        await rec.page.keyboard.press('ControlOrMeta+A');
        await rec.page.keyboard.press('Delete');
      }
      // Rich editors take a paste event; plain fields and anything else get the text inserted.
      const handled = await el.evaluate((e, d) => {
        const target = e.ownerDocument.activeElement && e.contains(e.ownerDocument.activeElement) ? e.ownerDocument.activeElement : e;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return false;
        const dt = new DataTransfer();
        dt.setData('text/plain', d.text);
        if (d.html) dt.setData('text/html', d.html);
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        return !target.dispatchEvent(ev);
      }, { text: str, html: html ? String(html) : '' });
      if (!handled) await rec.page.keyboard.insertText(str);
      await sleep(300);
      const got = await el.evaluate((e) => (typeof e.value === 'string' ? e.value : e.innerText || '')).catch(() => null);
      const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
      const probe = norm(str).slice(0, 60);
      const res = await afterAction(ctx, rec, `Pasted ${str.length} characters into ${quote(label)}.`, { mark });
      if (got !== null && probe && !norm(got).includes(probe)) res.content[0].text += `\nWarning: the text does not seem to have landed (the field starts ${quote(got)}). Read it back with read before going on.`;
      return res;
    },
  },

  press: {
    async fn({ key }, ctx, rec) {
      const k = String(key || '');
      if (!k) throw new Refuse('Name a key, such as Enter, Tab, Escape or ArrowDown.');
      if (!NAV_KEYS.test(k)) requireAct(ctx, rec, 'press keys');
      const onBadge = await rec.page.evaluate(() => !!(document.activeElement && document.activeElement.closest('[data-tandem-ui]'))).catch(() => false);
      if (onBadge) throw new Refuse("The keyboard focus is on Tandem's own badge, which only the user may use. Click somewhere on the page first.");
      if ([...k].length === 1 && (await focusIsSensitive(rec.page))) return fail(HANDS_OFF);
      if (/^(Enter|NumpadEnter|Space| )$/.test(k)) {
        for (const f of rec.page.frames()) {
          const info = await f.evaluate(enterInfo).catch(() => null);
          if (!info) continue;
          if (info.onButton) {
            const h = await f.evaluateHandle(() => document.activeElement);
            const el = h.asElement();
            if (el) await gateClick(ctx, rec, await el.evaluate(clickInfo));
          } else if (/Enter/.test(k)) await gateEnter(ctx, rec, info);
          break;
        }
      }
      guard(ctx);
      logEvent(ctx, rec, 'press', [...k].length === 1 ? '(one character)' : k, [...k].length === 1 ? 'pressed a key' : `pressed ${k}`);
      const mark = Date.now();
      await rec.page.keyboard.press(k);
      return afterAction(ctx, rec, `Pressed ${k}.`, { mark });
    },
  },

  select: {
    async fn({ ref, option }, ctx, rec) {
      const el = await resolveRef(rec, ref);
      await requireActOn(ctx, rec, el, 'choose an option in');
      const want = String(option);
      guard(ctx);
      logEvent(ctx, rec, 'select', `${ref} ${quote(want)}`, `chose ${quote(want)}`);
      noteActivity(ctx.session, rec, `choosing ${quote(want)}`);
      const mark = Date.now();
      const isNative = await el.evaluate((e) => e.tagName === 'SELECT');
      if (isNative) {
        try { await el.selectOption({ label: want }, { timeout: 4000 }); } catch {
          try { await el.selectOption(want, { timeout: 4000 }); } catch {
            const opts = await el.evaluate((e) => Array.from(e.options).map((o) => o.textContent.trim()).slice(0, 40));
            throw new Refuse(`There is no option ${quote(want)}. The options are: ${opts.join(' | ')}`);
          }
        }
        return afterAction(ctx, rec, `Selected ${quote(want)}.`, { mark });
      }
      // A custom dropdown: open it, then click the option by its text.
      const frame = await el.ownerFrame();
      const prefix = (/^(f\d+)/.exec(ref) || [])[1] || '';
      const sel = '[role=option], [role=menuitem], [role=menuitemradio], [role=treeitem], li';
      let found = await frame.evaluate(findByText, { text: want, selector: sel, prefix });
      if (!found.found) {
        await el.click({ timeout: 8000 });
        await sleep(400);
        found = await frame.evaluate(findByText, { text: want, selector: sel, loose: true, prefix });
      }
      if (!found.found) {
        await rec.page.keyboard.press('Escape').catch(() => {});
        throw new Refuse(`No option ${quote(want)} appeared. What is showing: ${found.seen.slice(0, 20).join(' | ') || '(nothing that looks like options)'}`);
      }
      const opt = await resolveRef(rec, found.ref);
      await opt.click({ timeout: 8000 });
      return afterAction(ctx, rec, `Selected ${quote(want)}.`, { mark });
    },
  },

  drag: {
    async fn({ from_ref, to_ref, to_x, to_y }, ctx, rec) {
      requireAct(ctx, rec, 'drag things');
      const a = await resolveRef(rec, from_ref);
      await a.scrollIntoViewIfNeeded({ timeout: 5000 });
      const ba = await a.boundingBox();
      let end = null;
      if (to_ref) {
        const bb = await (await resolveRef(rec, to_ref)).boundingBox();
        if (bb) end = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
      } else if (Number.isFinite(to_x) && Number.isFinite(to_y)) end = { x: to_x, y: to_y };
      else throw new Refuse('Say where to drop it: to_ref, or to_x and to_y (CSS pixels, as in a screenshot).');
      if (!ba || !end) throw new Refuse('One of those elements is not visible, so it cannot be dragged.');
      guard(ctx);
      logEvent(ctx, rec, 'drag', `${from_ref} -> ${to_ref || `${to_x},${to_y}`}`, 'dragged an item');
      const mark = Date.now();
      const m = rec.page.mouse;
      await m.move(ba.x + ba.width / 2, ba.y + ba.height / 2);
      await m.down();
      await m.move(ba.x + ba.width / 2 + 6, ba.y + ba.height / 2 + 6, { steps: 3 });
      await m.move(end.x, end.y, { steps: 14 });
      await sleep(150);
      await m.up();
      return afterAction(ctx, rec, `Dragged ${from_ref} to ${to_ref || `${to_x},${to_y}`}.`, { mark });
    },
  },

  scroll: {
    async fn({ direction, pixels, ref }, ctx, rec) {
      guard(ctx);
      if (ref) {
        const el = await resolveRef(rec, ref);
        await el.scrollIntoViewIfNeeded({ timeout: 5000 });
        return text(`Scrolled ${ref} into view.`);
      }
      const page = rec.page;
      if (direction === 'top') await page.evaluate(() => window.scrollTo(0, 0));
      else if (direction === 'bottom') await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      else if (direction === 'up' || direction === 'down') {
        const dy = (Number(pixels) || 700) * (direction === 'up' ? -1 : 1);
        const vp = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
        await page.mouse.move(vp.w / 2, vp.h / 2);
        await page.mouse.wheel(0, dy);
      } else throw new Refuse('direction must be up, down, top or bottom (or pass a ref).');
      await sleep(350);
      const pos = await page.evaluate(() => ({ y: Math.round(window.scrollY), max: Math.max(0, document.documentElement.scrollHeight - window.innerHeight) }));
      return text(`Scrolled ${direction}. Position ${pos.y} of ${pos.max}.`);
    },
  },

  wait_for: {
    async fn({ text: want, text_gone, url_contains, timeout_seconds }, ctx, rec) {
      if (!want && !text_gone && !url_contains) throw new Refuse('Give text, text_gone or url_contains to wait for.');
      const limit = Math.min(Math.max(Number(timeout_seconds) || 15, 1), 90) * 1000;
      const has = async (needle) => {
        const low = String(needle).toLowerCase();
        for (const f of rec.page.frames()) {
          if (f.isDetached()) continue;
          try { if (await f.evaluate((n) => !!document.body && document.body.innerText.toLowerCase().includes(n), low)) return true; } catch {}
        }
        return false;
      };
      const start = Date.now();
      let ok = false;
      let told = 0;
      while (Date.now() - start < limit) {
        guard(ctx);
        if (Date.now() - told > 3000) { told = Date.now(); noteActivity(ctx.session, rec, `waiting for ${want ? quote(want) : text_gone ? `${quote(text_gone)} to go` : 'the page'}`); }
        const a = !want || (await has(want));
        const b = !text_gone || !(await has(text_gone));
        const c = !url_contains || rec.page.url().includes(String(url_contains));
        if (a && b && c) { ok = true; break; }
        await sleep(400);
      }
      const took = ((Date.now() - start) / 1000).toFixed(1);
      const what = [want && `${quote(want)} to appear`, text_gone && `${quote(text_gone)} to go away`, url_contains && `the address to contain ${quote(url_contains)}`].filter(Boolean).join(' and ');
      if (!ok) return fail(`Waited ${took}s for ${what}, and it did not happen.\n${await where(rec)}\n${problemsSince(rec, start) || ''}`.trim());
      return text(`Done after ${took}s: ${what.replace(' to appear', ' appeared').replace(' to go away', ' went away').replace(' to contain', ' contains')}.\n${await where(rec)}\n${await changesSince(rec)}`);
    },
  },

  upload_file: {
    async fn({ ref, paths, path: one }, ctx, rec) {
      requireAct(ctx, rec, 'upload files');
      const list = [].concat(paths || one || []).filter(Boolean);
      if (!list.length) throw new Refuse('Give the full path of the file to upload.');
      const real = list.map((p) => checkUploadPath(p));
      const el = await resolveRef(rec, ref);
      const info = await el.evaluate(clickInfo);
      if (!info.isFile) await gateClick(ctx, rec, info);
      guard(ctx);
      const names = real.map((p) => path.basename(p));
      const total = real.reduce((n, p) => n + fs.statSync(p).size, 0);
      logEvent(ctx, rec, 'upload', `${names.join(', ')} (${size(total)}) to ${hostOf(rec.page.url())}`, `uploaded ${quote(names.join(', '))} (${size(total)})`);
      noteActivity(ctx.session, rec, `uploading ${quote(names[0])}`);
      const mark = Date.now();
      if (info.isFile) await el.setInputFiles(real, { timeout: 30000 });
      else {
        let chooser;
        try {
          [chooser] = await Promise.all([rec.page.waitForEvent('filechooser', { timeout: 8000 }), el.click({ timeout: 8000 })]);
        } catch {
          throw new Refuse('Clicking that did not open a file picker. Find the upload button or the file input in a snapshot and use its ref.');
        }
        await chooser.setFiles(real, { timeout: 30000 });
      }
      const res = await afterAction(ctx, rec, `Gave the page ${names.length === 1 ? 'the file' : names.length + ' files'}: ${names.join(', ')} (${size(total)}).`, { mark });
      res.content[0].text += '\nA large upload keeps going in the page: use wait_for to see it finish before moving on.';
      return res;
    },
  },

  downloads: {
    tab: 'none', passive: true,
    async fn({ wait_seconds, into }, ctx) {
      const t0 = Date.now();
      const ms = Math.min(Math.max(Number(wait_seconds) || 0, 0), 120) * 1000;
      const mine = (d) => !d.owner || d.owner === ctx.session.id;
      if (ms) {
        await waitUntil(() => ctx.cancelled || (OPENAI && S.mode !== 'claude') || (S.downloads.some((d) => mine(d) && d.at > t0 - 20000 && d.state !== 'downloading') && !S.downloads.some((d) => mine(d) && d.state === 'downloading')), ms);
      }
      if (OPENAI) guard(ctx);
      const here = saveDirOf(ctx.session);
      const items = S.downloads.filter(mine).slice(-15).reverse();
      if (!items.length) return text(`No downloads yet${ms ? ` (waited ${Math.round((Date.now() - t0) / 1000)}s)` : ''}. Files this browser downloads for you are saved in ${here}.`);
      const fresh = [];
      for (const d of items) {
        if (d.state !== 'done' || d.told) continue;
        d.told = true;
        fresh.push(d);
        if (into) {
          try { const was = d.path; d.path = moveFile(d.path, freshPath(saveDirOf(ctx.session, into), path.basename(d.path))); movedFile(ctx.session, was, d.path); } catch (e) { d.note = `could not be moved into ${quote(into)}: ${String(e.message).split('\n')[0]}`; }
        }
        logEvent(ctx, null, 'download', d.path, `downloaded ${quote(d.name)}`);
      }
      const line = (d) => (d.state === 'done' ? `${d.name} (${size(d.size)}), saved to ${d.path}${d.note ? ` (${d.note})` : ''}` : d.state === 'failed' ? `${d.name}: failed (${d.error})` : `${d.name}: still downloading`) + ` [from ${d.host}]`;
      const rest = items.filter((d) => !fresh.includes(d));
      const out = [];
      if (fresh.length) out.push(`New since you last looked (${fresh.length}):`, ...fresh.map(line));
      else out.push('Nothing new since you last looked.');
      if (rest.length) out.push('', 'Earlier:', ...rest.slice(0, 8).map(line));
      return text(out.join('\n'));
    },
  },

  save_pdf: {
    async fn({ filename, into }, ctx, rec) {
      if (!rec.session) throw new Refuse('This tab is not ready yet. Try again in a moment.');
      const shows = await fileShown(rec);
      if (shows) throw new Refuse(`Nothing was saved. ${VIEWER(shows)} Printing the viewer would give a copy that is not the original.`);
      const title = await rec.page.title().catch(() => '');
      const r = await rec.session.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
      let name = safeName(filename || title || hostOf(rec.page.url()) || 'page', 'page');
      if (!/\.pdf$/i.test(name)) name += '.pdf';
      const dest = freshPath(saveDirOf(ctx.session, into), name);
      fs.writeFileSync(dest, Buffer.from(r.data, 'base64'), { mode: 0o600 });
      noteFile(ctx.session, { path: dest, size: fs.statSync(dest).size, kind: 'pdf', from: hostOf(rec.page.url()) });
      logEvent(ctx, rec, 'save_pdf', dest, `saved the page as a PDF`);
      return text(`Saved this page as a PDF (${size(fs.statSync(dest).size)}): ${dest}`);
    },
  },

  diagnostics: {
    async fn(args, ctx, rec) {
      const items = rec.diag.slice(-20);
      if (!items.length) return text('The page has reported no errors or failed requests.');
      return text(`Recent problems on ${rec.id} (newest last):\n${wrap(items.map((d) => `${new Date(d.at).toISOString().slice(11, 19)} ${d.kind}: ${d.text}`).join('\n'))}`);
    },
  },

  expect_dialog: {
    async fn({ accept }, ctx, rec) {
      if (accept) {
        requireAct(ctx, rec, 'accept dialogs');
        await needApproval(ctx, rec, 'accept the next confirmation dialog');
      }
      if (OPENAI) guard(ctx);
      rec.nextDialog = { accept: !!accept, until: Date.now() + 60000 };
      logEvent(ctx, rec, 'expect_dialog', accept ? 'accept' : 'dismiss');
      return text(`The next confirmation dialog on this tab (within a minute) will be ${accept ? 'accepted' : 'dismissed'}. Now do the step that brings it up.`);
    },
  },

  check_sign_in: {
    tab: 'none',
    async fn({ site, url }, ctx) {
      const r = await checkSite(ctx, site || url);
      return text(r.map((x) => `${x.name}: ${x.verdict}${x.detail ? ` (${x.detail})` : ''}`).join('\n'));
    },
  },

  request_user_takeover: {
    tab: 'none', free: true, passive: true,
    async fn({ reason }, ctx) {
      const why = askForUser(ctx.session, reason);
      return text(
        `The browser is now in the user's hands, with a note on the page that says: "${why}". They have been notified. ` +
          'Tell the user what you need in the conversation, then call wait_for_user. Do not act in the browser until they hand back.',
      );
    },
  },

  check_new: {
    tab: 'none', passive: true,
    async fn({ list, items, mark }, ctx) {
      if (!Array.isArray(items) || !items.length) throw new Refuse('Give items: the names, ids or addresses to check, as a list.');
      if (items.length > 2000) throw new Refuse('That is more than 2000 items in one call. Split it up.');
      const scope = ctx.session.routineName || ctx.session.label;
      const r = checkNew(scope, list, items);
      let tail = '';
      if (mark && r.fresh.length) { markSeen(scope, list, r.fresh); tail = '\nAll of them are now recorded as seen.'; }
      if (!r.fresh.length) return text(`Nothing new${list ? ` for ${quote(list)}` : ''}: all ${r.old.length} were already seen (${r.known} on record).`);
      return text(`${r.fresh.length} new${list ? ` for ${quote(list)}` : ''}, ${r.old.length} seen before${r.known ? '' : ' (this is the first time this list has been checked, so everything counts as new)'}:\n${r.fresh.map((x) => '- ' + x).join('\n')}${tail || '\nRecord each one with mark_seen once you have dealt with it, so it is not fetched again next time.'}`);
    },
  },

  mark_seen: {
    tab: 'none', passive: true,
    async fn({ list, items }, ctx) {
      if (!Array.isArray(items) || !items.length) throw new Refuse('Give items: the ones you have now dealt with.');
      const scope = ctx.session.routineName || ctx.session.label;
      const r = markSeen(scope, list, items);
      logEvent(ctx, null, 'mark_seen', `${r.added} item(s)${list ? ` in ${list}` : ''}`, r.added ? `recorded ${r.added} item${r.added === 1 ? '' : 's'} as done${list ? ` for ${quote(list)}` : ''}` : '');
      return text(`Recorded ${r.added} new item${r.added === 1 ? '' : 's'}${list ? ` for ${quote(list)}` : ''}; ${r.known} on record.`);
    },
  },

  save_routine: {
    tab: 'none', passive: true,
    async fn(a, ctx) {
      if (ctx.session.routineName) throw new Refuse('A routine cannot write routines.');
      let saved;
      try { saved = writeRoutine(a); } catch (e) { throw new Refuse(e.message); }
      const r = readRoutine(saved.name);
      logEvent(ctx, null, 'save_routine', saved.name, `${saved.existed ? 'rewrote' : 'wrote'} the routine ${quote(saved.name)} for you to approve`);
      return text(
        `${saved.existed ? 'Rewrote' : 'Saved'} the routine ${quote(saved.name)} at ${saved.file}. It will not run on its own until the user approves it; you cannot approve it for them.\n` +
          `Tell the user to read it and approve it, either in the Tandem panel at the side of the browser (Routines, then "Review and approve") or in Terminal with:  ${CLI} routines approve ${saved.name}\n` +
          (OPENAI ? 'After approval they can ask you to run it in a conversation with start_routine.' :
            `After that they can run or schedule it from the panel, ask you to run it (you then call start_routine), or use:  tandem run ${saved.name}   and   tandem schedule ${saved.name} --hour 7 --weekdays`) +
          (r && r.allow.length && !r.sites.length ? '\nNote: the allow list has no effect without a sites list.' : ''),
      );
    },
  },

  routines: {
    tab: 'none', free: true, passive: true,
    async fn() {
      const all = listRoutines();
      if (!all.length) return text('The user has no routines yet. To make one, do the job once with them and then call save_routine.');
      return text(all.map((r) => `- ${r.name}: ${r.approved ? 'approved' : r.changed ? 'changed since it was approved (the user must approve it again)' : 'not approved yet'}; sites: ${r.sites.join(', ') || 'any'}${r.mode ? '; look and download only' : ''}; ${scheduleOf(r.name) ? 'runs ' + scheduleOf(r.name) : 'not scheduled'}`).join('\n'));
    },
  },

  // Running an approved routine from inside a conversation (the Claude app has no command
  // line). The limits and the standing permission are exactly those of `tandem run`.
  start_routine: {
    tab: 'none', passive: true,
    async fn({ name }, ctx) {
      const s = ctx.session;
      if (s.routineFixed) throw new Refuse('This session is already running a routine.');
      if (s.routineName) throw new Refuse(`The routine ${quote(s.routineName)} is already running in this conversation. Finish it and call end_routine first.`);
      const r = readRoutine(name);
      if (!r) {
        const names = listRoutines().map((x) => x.name);
        throw new Refuse(`There is no routine called ${quote(name)}. ${names.length ? `The user's routines are: ${names.join(', ')}.` : 'The user has no routines yet.'}`);
      }
      if (!r.body) throw new Refuse(`The routine ${quote(r.name)} has no instructions in it.`);
      if (r.saveError) throw new Refuse(`The routine's save_to folder cannot be used: ${r.saveError}`);
      if (!r.approved) {
        throw new Refuse(
          `The routine ${quote(r.name)} ${r.changed ? 'has changed since the user approved it' : 'has not been approved by the user yet'}, so it cannot run on its own. Only the user can approve it: in the Tandem panel at the side of the browser (Routines, then "Review and approve"), or in Terminal with: ${CLI} routines approve ${r.name}. You cannot approve it for them. Tell them that, and stop.`,
        );
      }
      s.routineName = r.name;
      s.routineStarted = Date.now();
      refreshRoutine(s);
      logEvent(ctx, null, 'start_routine', r.name, `started the routine ${quote(r.name)}`);
      return text(`${rulesFor(r, { unattended: false, recipes: RECIPES })}\n\nThe routine's instructions, exactly as the user approved them:\n\n${r.body}`);
    },
  },

  end_routine: {
    tab: 'none', free: true, passive: true,
    async fn({ report }, ctx) {
      const s = ctx.session;
      if (s.routineFixed) throw new Refuse('This run ends when you give your final report; there is nothing to call.');
      if (!s.routineName) throw new Refuse('No routine is running in this conversation.');
      const name = s.routineName;
      const done = finishRoutine(s, { name, report, started: s.routineStarted || Date.now() });
      logEvent(ctx, null, 'end_routine', name, `finished the routine ${quote(name)}`);
      s.routineName = null;
      s.routine = null;
      s.overlay = null;
      notify({ kind: 'done', text: `Tandem routine "${name}" finished: ${done.files.length ? `${done.files.length} file${done.files.length === 1 ? '' : 's'} saved` : 'no files saved'}.${done.summary ? ' Summary: ' + done.summary : ''}` }).catch(() => {});
      return text(`The routine has ended${done.summary ? `, and your report was saved to ${done.summary}` : ''}. Its limits and its standing permission no longer apply to this conversation.\n${filesText(done.files, { max: 60 })}`);
    },
  },

  wait_for_user: {
    tab: 'none', free: true, passive: true,
    async fn({ timeout_seconds }, ctx) {
      const limit = Math.min(Math.max(Number(timeout_seconds) || 50, 1), OPENAI ? 50 : 110) * 1000;
      const mine = () => {
        if (OPENAI) pendingApproval();
        return S.approvals.some((a) => a.sessionId === ctx.session.id && a.status === 'pending');
      };
      const approved = () => S.approvals.filter((a) => a.sessionId === ctx.session.id && a.status === 'approved' && !a.used);
      const waitingOn = S.mode !== 'claude' ? 'control' : mine() ? 'approval' : '';
      await waitUntil(() => ctx.cancelled || (S.mode === 'claude' && (!mine() || (OPENAI && (ctx.session.denials?.length || approved().length)))), limit);
      if (ctx.cancelled) return fail('Stopped waiting.');
      const denied = ctx.session.denials || [];
      delete ctx.session.denials;
      const out = denied.map(denialText);
      if (S.mode !== 'claude') out.push('The user still has control. Wait longer (call wait_for_user again) or check in with them in the conversation.');
      else {
        const pending = mine();
        if (pending) out.push('The user has not answered the approval request yet. Wait longer (call wait_for_user again) or ask them in the conversation.');
        const ok = approved();
        if (ok.length && (OPENAI || !pending)) out.push(`The user approved: ${ok.map(actionSummary).join('; ')}. Make the same call again now.`);
        if (!out.length) {
          if (waitingOn === 'approval') out.push(OPENAI ? 'The approval request is no longer open. Do not retry it. Check status and ask the user what they want.' : 'The approval request was answered with no. Do not retry it; ask the user what they want.');
          else out.push(waitingOn === 'control' ? 'The user handed the browser back. Take a fresh snapshot before acting: the page may have changed.' : `${ASSISTANT} may drive the browser. Nothing is waiting on the user.`);
        }
      }
      const note = takeNote(ctx.session);
      if (note) out.push(`Note the user left for you when handing back (their own words): "${note}"`);
      return text(out.join('\n'));
    },
  },
};

async function gateEnter(ctx, rec, info) {
  const host = hostOf(rec.page.url());
  if (!assessRisk(info, host)) return;
  if (allowedByRoutine(ctx, rec, `press Enter to submit ${quote(info.label)}`)) return;
  if (modeFor(rec.page.url(), ctx.session.overlay) === 'read') throw new Refuse(`Pressing Enter would submit ${quote(info.label)}, and ${host} is read-only for ${ASSISTANT} here.`);
  await needApproval(ctx, rec, `press Enter to submit ${quote(info.label)}`);
}

// On a read-only site Claude may still use search boxes and filters: they only look things up.
async function requireActOn(ctx, rec, el, verb) {
  const url = rec.page.url();
  if (modeFor(url, ctx.session.overlay) !== 'read') return;
  const purpose = await el.evaluate(fieldPurpose).catch(() => 'form');
  if (purpose === 'form') throw new Refuse(`${hostOf(url)} is read-only for ${ASSISTANT} here: it may search, filter and download, but not ${verb} a form field. Tell the user if the task needs that.`);
}

export { shot };
