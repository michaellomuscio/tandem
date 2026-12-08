// Tools for collecting data from pages: tables, links, repeated records, article text,
// page metadata, many pages in a row, and the JSON a page loads behind the scenes.
// They are deliberately polite: paced, capped, robots.txt-aware, and they stop at a
// sign-in wall or an "are you human" check instead of pushing through.
import fs from 'node:fs';
import {
  S, Refuse, sleep, text, quote, wrap, guard, resolveRef, logEvent, noteActivity, settle, where, wallOf, requireAccess, cleanUrl,
  gateClick, friendly, shot, saveDirOf,
  noteFile,
} from './core.js';
import { extractPage, inspectElement, findByText, clickInfo } from './pageside.js';
import { hostOf, downloadDir, freshPath, safeName } from './config.js';
import { robotsBars } from './sites.js';
import { xlsx } from './xlsx.js';

// The article body usually opens with the same heading as the title: say it once.
const untitled = (d) => { const head = `# ${d.title}`; return d.text.startsWith(head + '\n') ? d.text.slice(head.length).trimStart() : d.text; };

const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

const EXPLAIN = {
  'stale-ref': () => 'That ref is no longer on the page. Take a new snapshot.',
  'no-table': () => 'No table was found there. If the data is a list of cards or rows, use kind "records" with a selector (call inspect on one item\'s ref to work out the selector).',
  'need-selector': () => 'This kind needs a selector: the CSS selector that matches each item. Call inspect on one item\'s ref to work it out.',
  'bad-selector': (d) => `${quote(d)} is not a valid CSS selector.`,
  'no-match': (d) => `Nothing on the page matches ${quote(d)}.`,
  'bad-regex': (d) => `${quote(d)} is not a valid pattern.`,
  'bad-kind': (d) => `${quote(d)} is not a kind. Use table, links, records, text, article or metadata.`,
  failed: (d) => `The page could not be read that way (${d}).`,
};

function specFrom(a) {
  const spec = {
    kind: String(a.kind || '').toLowerCase(),
    ref: a.ref || '',
    within: a.within || '',
    selector: a.selector || '',
    fields: a.fields && typeof a.fields === 'object' ? a.fields : null,
    match: a.match || '',
    limit: Number(a.limit) || 0,
    with_links: !!a.with_links,
    include_hidden: !!a.include_hidden,
  };
  if (!spec.kind) throw new Refuse('Say what kind of data to extract: table, links, records, text, article or metadata.');
  return spec;
}

async function runExtract(rec, spec) {
  let frame = rec.page.mainFrame();
  const m = /^(f\d+)e\d+$/.exec(spec.ref || '');
  if (m) {
    frame = rec.frames.get(m[1]);
    if (!frame || frame.isDetached()) throw new Refuse('That ref is in a frame that has closed. Take a new snapshot.');
  }
  const res = await frame.evaluate(extractPage, spec);
  if (res.error) throw new Refuse((EXPLAIN[res.error] || EXPLAIN.failed)(res.detail || ''));
  return res;
}

const csvCell = (v) => {
  const s = String(v == null ? '' : v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (headers, rows) => [headers, ...rows].filter((r) => r && r.length).map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

function withHeaders(res) {
  let headers = res.headers && res.headers.length ? res.headers.slice() : [];
  const width = Math.max(headers.length, ...res.rows.map((r) => r.length), 0);
  for (let i = headers.length; i < width; i++) headers.push(`column ${i + 1}`);
  headers = headers.map((h, i) => h || `column ${i + 1}`);
  return headers;
}

function toObjects(headers, rows) {
  return rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] == null ? '' : r[i]])));
}

// xlsx is what a person opens in Excel or Numbers: ids keep their leading zeros and accents
// survive. csv is plain text for other programs (with a mark at the start so that Excel
// reads accents correctly). The ending of a file name given wins over the format asked for.
function save(res, format, filename, host, dir) {
  let fmt = String(format || '').toLowerCase();
  const named = /\.(csv|json|md|xlsx)$/i.exec(String(filename || ''));
  if (named) fmt = named[1].toLowerCase();
  let body;
  let ext = fmt;
  if (res.rows) {
    const headers = withHeaders(res);
    if (fmt === 'xlsx') body = xlsx([{ name: 'Data', columns: headers, rows: res.rows }]);
    else if (fmt === 'json') body = JSON.stringify(toObjects(headers, res.rows), null, 2) + '\n';
    else if (fmt === 'md') body = `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n` + res.rows.map((r) => `| ${headers.map((_, i) => String(r[i] == null ? '' : r[i]).replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ')} |`).join('\n') + '\n';
    else { body = '\ufeff' + toCsv(headers, res.rows); ext = 'csv'; }
  } else if (res.kind === 'article') {
    if (fmt === 'json') body = JSON.stringify(res.data, null, 2) + '\n';
    else { body = `# ${res.data.title}\n\nSource: ${res.data.url}\n\n${untitled(res.data)}\n`; ext = 'md'; }
  } else {
    body = JSON.stringify(res.data, null, 2) + '\n';
    ext = 'json';
  }
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  let name = safeName(filename || `${host || 'page'}-${res.kind}-${stamp}`, 'export');
  if (!new RegExp(`\\.${ext}$`, 'i').test(name)) name += '.' + ext;
  const dest = freshPath(dir || downloadDir(), name);
  fs.writeFileSync(dest, body, { mode: 0o600 });
  return dest;
}

function preview(res, maxChars, maxRows) {
  if (res.rows) {
    const headers = withHeaders(res);
    let out = headers.join(' | ');
    let shown = 0;
    for (const r of res.rows) {
      const line = r.map((c) => String(c == null ? '' : c).replace(/\s+/g, ' ').slice(0, 200)).join(' | ');
      if (shown >= maxRows || out.length + line.length > maxChars) break;
      out += '\n' + line;
      shown++;
    }
    return { body: out, shown };
  }
  if (res.kind === 'article') return { body: `# ${res.data.title}\n\n${untitled(res.data)}`.slice(0, maxChars), shown: 0 };
  return { body: JSON.stringify(res.data, null, 2).slice(0, maxChars), shown: 0 };
}

// Click a "Load more" style control until it goes away.
async function loadMore(ctx, rec, label, max) {
  let n = 0;
  for (; n < max; n++) {
    guard(ctx);
    const f = await rec.page.mainFrame().evaluate(findByText, { text: label, loose: true });
    if (!f.found || f.disabled) break;
    const el = await resolveRef(rec, f.ref);
    await gateClick(ctx, rec, await el.evaluate(clickInfo));
    try { await el.click({ timeout: 6000 }); } catch { break; }
    await sleep(1300);
  }
  return n;
}

// Scroll to the bottom until the page stops growing.
async function autoScroll(ctx, rec, max) {
  let still = 0;
  let n = 0;
  for (; n < max && still < 2; n++) {
    guard(ctx);
    const before = await rec.page.evaluate(() => document.documentElement.scrollHeight);
    await rec.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(1200);
    const after = await rec.page.evaluate(() => document.documentElement.scrollHeight);
    still = after > before ? 0 : still + 1;
  }
  return n;
}

async function prepare(ctx, rec, a) {
  const notes = [];
  if (a.load_more_text) {
    const n = await loadMore(ctx, rec, String(a.load_more_text), Math.min(Math.max(Number(a.max_loads) || 20, 1), 100));
    notes.push(`clicked ${quote(a.load_more_text)} ${n} time${n === 1 ? '' : 's'}`);
  }
  if (a.scroll_to_load) {
    const n = await autoScroll(ctx, rec, Math.min(Math.max(Number(a.scroll_to_load) || 10, 1), 60));
    notes.push(`scrolled to the bottom ${n} time${n === 1 ? '' : 's'}`);
  }
  return notes;
}

const WALL = {
  'sign-in': 'the page is asking for a sign-in (hand it to the user with request_user_takeover)',
  'human-check': 'the site showed an "are you human" check (stop; tell the user, and do not try to get past it)',
};

async function nextControl(rec, a) {
  if (a.next_selector) {
    let h;
    try { h = await rec.page.$(String(a.next_selector)); } catch { throw new Refuse(`${quote(a.next_selector)} is not a valid CSS selector.`); }
    return h;
  }
  if (a.next_text) {
    const f = await rec.page.mainFrame().evaluate(findByText, { text: String(a.next_text), loose: true });
    return f.found && !f.disabled ? resolveRef(rec, f.ref) : null;
  }
  const rel = await rec.page.$('a[rel~="next"][href]');
  if (rel) return rel;
  for (const label of ['Next', 'Next page', 'Next ›', 'Next »', '›', '»', 'Older', 'Older posts']) {
    const f = await rec.page.mainFrame().evaluate(findByText, { text: label, selector: 'a[href], button, [role=button], [role=link]' });
    if (f.found) return f.disabled ? null : resolveRef(rec, f.ref);
  }
  return null;
}

// The biggest list of records anywhere inside a piece of JSON (down a few levels).
function findRows(j, depth = 0) {
  if (Array.isArray(j)) return j.length && j.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? j : null;
  if (!j || typeof j !== 'object' || depth > 3) return null;
  let best = null;
  for (const v of Object.values(j)) { const r = findRows(v, depth + 1); if (r && (!best || r.length > best.length)) best = r; }
  return best;
}
function flatten(o, pre = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && pre.split('.').length < 3) flatten(v, `${pre}${k}.`, out);
    else out[pre + k] = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v;
  }
  return out;
}

export const SCRAPE_TOOLS = {
  extract: {
    async fn(a, ctx, rec) {
      const spec = specFrom(a);
      guard(ctx);
      const notes = await prepare(ctx, rec, a);
      const res = await runExtract(rec, spec);
      const host = hostOf(rec.page.url());
      const n = res.rows ? res.rows.length : 0;
      const maxChars = Math.min(Math.max(Number(a.max_chars) || 6000, 500), 60000);
      let out = res.rows ? `Extracted ${n} row${n === 1 ? '' : 's'} (${res.kind}) from ${host}.` : `Extracted the ${res.kind} of ${host}.`;
      if (res.kind === 'records' && res.matched !== undefined && !n) out = `The selector matched ${res.matched} element${res.matched === 1 ? '' : 's'} but no fields came back. Check the selector and fields with inspect.`;
      if (notes.length) out += ` First ${notes.join(' and ')}.`;
      let saved = '';
      if (a.save_as) {
        saved = save(res, a.save_as, a.filename, host, saveDirOf(ctx.session, a.into));
        noteFile(ctx.session, { path: saved, size: fs.statSync(saved).size, kind: res.rows ? 'table' : 'text', from: host, rows: res.rows ? n : undefined });
        out += `\nSaved to ${saved} (${size(fs.statSync(saved).size)}).`;
      }
      const p = preview(res, maxChars, saved ? 12 : 400);
      if (res.rows && p.shown < n) out += `\nShowing the first ${p.shown} of ${n} rows${saved ? '' : '. Pass save_as (xlsx, csv or json) to write them all to a file'}.`;
      logEvent(ctx, rec, 'extract', `${res.kind} ${n} rows${saved ? ' -> ' + saved : ''}`, `collected ${res.rows ? n + ' rows' : 'the ' + res.kind} from ${host}`);
      return text(`${out}\n${wrap(p.body || '(nothing)')}`);
    },
  },

  inspect: {
    async fn({ ref }, ctx, rec) {
      const el = await resolveRef(rec, ref);
      const r = await el.evaluate(inspectElement);
      logEvent(ctx, rec, 'inspect', ref);
      return text(
        `How ${ref} is built, for writing selectors (extract kind "records" takes a selector for each item, and fields as sub-selectors such as "h3", "a@href" or ".price"):\n` +
          wrap(
            `selector: ${r.selector}\nshort form: ${r.short} (matches ${r.matchesOnPage} element${r.matchesOnPage === 1 ? '' : 's'} on the page)\nparent: ${r.parent}\nchildren: ${r.childTags.join(', ') || '(none)'}\nattributes: ${JSON.stringify(r.attrs)}\nhtml: ${r.html}`,
          ),
      );
    },
  },

  collect_pages: {
    limit: 20 * 60000,
    async fn(a, ctx, rec) {
      if (!a.extract || typeof a.extract !== 'object') throw new Refuse('Give extract: the same options the extract tool takes (kind, selector, fields…).');
      const spec = specFrom(a.extract);
      if (!['table', 'links', 'records', 'text', 'article', 'metadata'].includes(spec.kind)) throw new Refuse((EXPLAIN['bad-kind'])(spec.kind));
      const urls = Array.isArray(a.urls) ? a.urls.map(cleanUrl) : null;
      const maxPages = Math.min(Math.max(Number(a.max_pages) || 10, 1), 100);
      const delay = Math.min(Math.max(Number(a.delay_seconds) || 2, 1), 30) * 1000;
      const override = String(a.robots_override || '').trim();
      const all = [];
      const seen = new Set();
      let headers = null;
      let pages = 0;
      let stop = '';
      const skipped = [];

      const robots = async (url) => {
        const bar = await robotsBars(url);
        if (!bar) return true;
        if (override) { logEvent(ctx, rec, 'robots_override', `${hostOf(url)} ${bar}: ${override.slice(0, 200)}`); return true; }
        return bar;
      };

      const takePage = async (source) => {
        const wall = await wallOf(rec);
        if (wall) { stop = WALL[wall]; return false; }
        if (rec.status === 403 || rec.status === 429) { stop = `the site answered with status ${rec.status} (it is refusing or rate-limiting); stop here`; return false; }
        if (a.extract.scroll_to_load || a.extract.load_more_text) await prepare(ctx, rec, a.extract);
        let res;
        try { res = await runExtract(rec, spec); } catch (e) {
          if (!pages && !urls) throw e;
          skipped.push(`${source}: ${e.message}`);
          return true;
        }
        let rows;
        let h;
        if (res.rows) { rows = res.rows; h = res.headers && res.headers.length ? res.headers : null; }
        else if (res.kind === 'article') { rows = [[res.data.title, res.data.text]]; h = ['title', 'text']; }
        else { rows = [[res.data.title, res.data.canonical || res.data.url, JSON.stringify(res.data.meta), JSON.stringify(res.data.jsonLd)]]; h = ['title', 'url', 'meta', 'jsonLd']; }
        if (urls) { rows = rows.map((r) => [source, ...r]); if (h) h = ['source_url', ...h]; }
        if (!headers && h) headers = h;
        let fresh = 0;
        for (const r of rows) {
          const key = JSON.stringify(r);
          if (seen.has(key)) continue;
          seen.add(key);
          all.push(r);
          fresh++;
        }
        pages++;
        noteActivity(ctx.session, rec, `collecting page ${pages} (${all.length} rows)`);
        return fresh;
      };

      if (urls) {
        for (const url of urls.slice(0, maxPages)) {
          guard(ctx);
          requireAccess(ctx.session, url);
          const ok = await robots(url);
          if (ok !== true) { skipped.push(`${url}: robots.txt bars automated collection (${ok})`); continue; }
          rec.status = 0;
          try { await rec.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { skipped.push(`${url}: ${friendly(e)}`); continue; }
          await settle(rec.page);
          requireAccess(ctx.session, rec.page.url());
          const r = await takePage(url);
          if (r === false) break;
          await sleep(delay);
        }
        if (!stop) stop = urls.length > maxPages ? `reached max_pages (${maxPages}); ${urls.length - maxPages} urls were not visited` : 'visited every url';
      } else {
        const ok = await robots(rec.page.url());
        if (ok !== true) {
          throw new Refuse(
            `robots.txt on ${hostOf(rec.page.url())} bars automated collection of this path (${ok}), so nothing was collected. ` +
              'If this is the user\'s own account data, or they have confirmed they are allowed to collect it, call again with robots_override set to that reason.',
          );
        }
        while (true) {
          guard(ctx);
          let r = await takePage(rec.page.url());
          if (r === false) break;
          if (r === 0 && pages > 1) {
            await sleep(2000);
            pages--;
            r = await takePage(rec.page.url());
            if (r === false) break;
            if (r === 0) { stop = 'the next page showed nothing new'; break; }
          }
          if (pages >= maxPages) { stop = `reached max_pages (${maxPages}); there may be more`; break; }
          const next = await nextControl(rec, a);
          if (!next) { stop = 'there was no further "next" control'; break; }
          if (await next.evaluate((e) => e.disabled || e.getAttribute('aria-disabled') === 'true' || /(^|\s)disabled(\s|$)/.test(e.className || ''))) { stop = 'the "next" control is disabled (last page)'; break; }
          await gateClick(ctx, rec, await next.evaluate(clickInfo));
          guard(ctx);
          rec.status = 0;
          try { await next.click({ timeout: 8000 }); } catch (e) { stop = `could not press "next": ${friendly(e)}`; break; }
          await settle(rec.page);
          requireAccess(ctx.session, rec.page.url());
          await sleep(delay);
        }
      }

      const host = hostOf(rec.page.url());
      const res = { kind: spec.kind, headers: headers || [], rows: all };
      const dest = all.length ? save(res, a.save_as || 'xlsx', a.filename, host, saveDirOf(ctx.session, a.into)) : '';
      if (dest) noteFile(ctx.session, { path: dest, size: fs.statSync(dest).size, kind: 'table', from: host, rows: all.length });
      await shot(ctx, rec);
      logEvent(ctx, rec, 'collect_pages', `${pages} pages, ${all.length} rows${dest ? ' -> ' + dest : ''}`, `collected ${all.length} rows from ${pages} page${pages === 1 ? '' : 's'} of ${host}`);
      let out = `Collected ${all.length} row${all.length === 1 ? '' : 's'} from ${pages} page${pages === 1 ? '' : 's'}. Stopped because ${stop}.`;
      if (dest) out += `\nSaved to ${dest} (${size(fs.statSync(dest).size)}).`;
      if (skipped.length) out += `\nSkipped: ${skipped.slice(0, 8).join('; ')}${skipped.length > 8 ? `; and ${skipped.length - 8} more` : ''}`;
      const p = preview(res, 3000, 8);
      return text(`${out}\n${await where(rec, { wall: false })}\nFirst rows:\n${wrap(p.body || '(nothing)')}`);
    },
  },

  capture_responses: {
    async fn({ action, match, index, filename, save_as, into }, ctx, rec) {
      const act = String(action || 'list').toLowerCase();
      if (act === 'start') {
        rec.capture = { on: true, match: String(match || '').toLowerCase(), items: [], seq: 0 };
        logEvent(ctx, rec, 'capture_responses', 'start');
        return text(`Now keeping the JSON this tab loads${match ? ` from addresses containing ${quote(match)}` : ''}. Reload or use the page (scroll, change a filter, go to the next page), then call capture_responses with action "list".`);
      }
      const cap = rec.capture;
      if (!cap) throw new Refuse('Nothing is being captured on this tab. Call capture_responses with action "start" first, then reload or use the page.');
      if (act === 'stop') {
        cap.on = false;
        return text(`Stopped. ${cap.items.length} response${cap.items.length === 1 ? '' : 's'} kept until this tab closes.`);
      }
      const describe = (it) => {
        let shape = '';
        try {
          const j = JSON.parse(it.body.toString('utf8'));
          shape = Array.isArray(j) ? `a list of ${j.length}` : j && typeof j === 'object' ? `keys: ${Object.keys(j).slice(0, 10).map((k) => (Array.isArray(j[k]) ? `${k}[${j[k].length}]` : k)).join(', ')}` : typeof j;
        } catch { shape = 'not valid JSON'; }
        return `#${it.n} ${it.method} ${it.where} (status ${it.status}, ${size(it.size)}) ${shape}`;
      };
      if (act === 'list') {
        if (!cap.items.length) return text('No JSON responses captured yet. Reload the page or do something on it that loads data.');
        return text(`${cap.items.length} captured (newest last). Save one with action "save" and its index, or index "all":\n${wrap(cap.items.slice(-40).map(describe).join('\n'))}`);
      }
      if (act === 'save') {
        const host = hostOf(rec.page.url());
        let body;
        let label;
        if (String(index) === 'all') {
          body = cap.items.map((it) => { let j = null; try { j = JSON.parse(it.body.toString('utf8')); } catch {} return { from: it.where, status: it.status, body: j }; });
          label = `${cap.items.length} responses`;
        } else {
          const it = cap.items.find((x) => x.n === Number(index));
          if (!it) throw new Refuse(`There is no captured response #${index}. Call with action "list" to see them.`);
          try { body = JSON.parse(it.body.toString('utf8')); } catch { throw new Refuse(`Response #${index} is not valid JSON.`); }
          label = `response #${it.n}`;
        }
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        const want = (/\.(xlsx|csv)$/i.exec(String(filename || '')) || [])[1] || (/^(xlsx|csv)$/i.test(String(save_as || '')) ? save_as : '');
        if (want) {
          // The records inside the data, as one table: every response's list joined together.
          const lists = (String(index) === 'all' ? body.map((b) => b.body) : [body]).map((j) => findRows(j)).filter(Boolean);
          if (!lists.length) throw new Refuse('That data does not hold a list of records, so it cannot be saved as a table. Save it as JSON (leave out save_as) and look at its shape.');
          const seenRow = new Set();
          const flatRows = [];
          for (const r of lists.flat()) { const f = flatten(r); const k = JSON.stringify(f); if (!seenRow.has(k)) { seenRow.add(k); flatRows.push(f); } }
          const cols = [...new Set(flatRows.flatMap((r) => Object.keys(r)))];
          const dest = save({ kind: 'data', headers: cols, rows: flatRows.map((r) => cols.map((c) => (r[c] == null ? '' : r[c]))) }, want, filename || `${host}-data-${stamp}`, host, saveDirOf(ctx.session, into));
          noteFile(ctx.session, { path: dest, size: fs.statSync(dest).size, kind: 'table', from: host, rows: flatRows.length });
          logEvent(ctx, rec, 'capture_responses', `saved ${flatRows.length} rows -> ${dest}`, `saved ${flatRows.length} rows of data the page loaded from ${host}`);
          return text(`Saved ${flatRows.length} rows from ${label} as a table: ${dest} (${size(fs.statSync(dest).size)}).\nColumns: ${cols.slice(0, 40).join(', ')}\nFirst row:\n${wrap(JSON.stringify(flatRows[0]).slice(0, 800))}`);
        }
        let name = safeName(filename || `${host}-data-${stamp}`, 'data');
        if (!/\.json$/i.test(name)) name += '.json';
        const dest = freshPath(saveDirOf(ctx.session, into), name);
        const out = JSON.stringify(body, null, 2);
        fs.writeFileSync(dest, out + '\n', { mode: 0o600 });
        noteFile(ctx.session, { path: dest, size: out.length, kind: 'data', from: host });
        logEvent(ctx, rec, 'capture_responses', `saved ${label} -> ${dest}`, `saved data the page loaded from ${host}`);
        return text(`Saved ${label} to ${dest} (${size(out.length)}). It starts:\n${wrap(out.slice(0, 1500))}`);
      }
      throw new Refuse('action must be start, list, save or stop.');
    },
  },
};

export { S };
