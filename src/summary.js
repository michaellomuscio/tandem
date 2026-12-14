// The summary of a run, as a page a person can open from the folder the files are in:
// Claude's report in readable form, then Tandem's own exact list of the files saved, each a
// link. Nothing in a report is trusted as HTML: every word is escaped before it is placed.
import { ASSISTANT } from './paths.js';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function inline(text) {
  const re = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    out += esc(text.slice(last, m.index));
    if (m[1]) out += `<strong>${esc(m[1])}</strong>`;
    else if (m[2]) out += `<code>${esc(m[2])}</code>`;
    else if (m[3]) out += `<a href="${esc(m[4])}" rel="noopener noreferrer">${esc(m[3])}</a>`;
    else out += `<a href="${esc(m[5])}" rel="noopener noreferrer">${esc(m[5])}</a>`;
    last = re.lastIndex;
  }
  return out + esc(text.slice(last));
}

// A small, safe subset of Markdown: headings, lists, tables, code blocks, bold, links.
export function mdHtml(text) {
  const out = [];
  let para = [];
  let list = '';
  let pre = null;
  let table = null;
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const endList = () => { if (list) { out.push(`</${list}>`); list = ''; } };
  const endTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    table = null;
  };
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    if (pre !== null) { if (/^\s*```/.test(line)) { out.push(`<pre>${esc(pre)}</pre>`); pre = null; } else pre += line + '\n'; continue; }
    if (/^\s*```/.test(line)) { flush(); endList(); endTable(); pre = ''; continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush(); endList();
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // the rule under the headings
      (table = table || []).push(cells);
      continue;
    }
    endTable();
    const li = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const kind = li[1] ? 'ol' : 'ul';
      if (list !== kind) { endList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(li[2])}</li>`);
      continue;
    }
    if (!line.trim()) { flush(); endList(); continue; }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { flush(); endList(); out.push('<hr>'); continue; }
    const h = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flush(); endList(); out.push(`<h3>${inline(h[2])}</h3>`); continue; }
    if (list && /^\s{2,}\S/.test(line)) { out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, ` ${inline(line.trim())}</li>`); continue; }
    endList();
    para.push(line.trim());
  }
  if (pre !== null) out.push(`<pre>${esc(pre)}</pre>`);
  flush(); endList(); endTable();
  return out.join('\n');
}

const sizeOf = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// A link from the summary to a file: relative when the file is under the same folder (so
// the folder can be moved or shared whole), otherwise the file's full address.
function linkTo(base, file) {
  const rel = path.relative(base, file);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).map(encodeURIComponent).join('/');
  return pathToFileURL(file).href;
}

export function summaryHtml({ name, when, report, files = [], base, ok = true }) {
  const d = new Date(when);
  const groups = new Map();
  for (const f of files) {
    const rel = path.relative(base, path.dirname(f.path));
    const g = !rel ? '' : rel.startsWith('..') || path.isAbsolute(rel) ? path.dirname(f.path) : rel;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  const filesHtml = files.length
    ? [...groups].map(([g, list]) => `${g ? `<h3 class="folder">${esc(g)}</h3>` : ''}<ul class="files">${list.map((f) => `<li><a href="${esc(linkTo(base, f.path))}">${esc(path.basename(f.path))}</a> <span>${f.rows != null ? `${f.rows} rows · ` : ''}${sizeOf(f.size || 0)}</span></li>`).join('')}</ul>`).join('\n')
    : '<p class="none">No files were saved in this run.</p>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(name)}: ${esc(d.toLocaleDateString())}</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 0 auto; max-width: 760px; padding: 32px 22px 60px; }
  h1 { font-size: 24px; margin: 0 0 2px; } .when { margin: 0 0 26px; opacity: .7; }
  h2 { font-size: 18px; margin: 30px 0 10px; padding-top: 18px; border-top: 1px solid rgba(127,127,127,.3); }
  h3 { font-size: 16px; margin: 18px 0 6px; } h3.folder::before { content: "📁 "; }
  ul, ol { padding-left: 22px; margin: 6px 0 12px; } li { margin: 3px 0; }
  ul.files span { opacity: .6; font-size: 13px; margin-left: 6px; }
  table { border-collapse: collapse; margin: 10px 0; font-size: 14px; } th, td { border: 1px solid rgba(127,127,127,.35); padding: 5px 9px; text-align: left; }
  pre, code { font: 13px/1.5 ui-monospace, Menlo, monospace; background: rgba(127,127,127,.13); border-radius: 5px; } code { padding: 1px 4px; } pre { padding: 12px; white-space: pre-wrap; }
  .bad { color: #b3261e; font-weight: 600; } .none { opacity: .7; } .foot { margin-top: 36px; font-size: 13px; opacity: .6; }
  @media print { body { max-width: none; } a { color: inherit; text-decoration: none; } }
</style></head><body>
<h1>${esc(name)}</h1>
<p class="when">${esc(d.toLocaleString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}${ok ? '' : ' · <span class="bad">this run ended with a problem</span>'}</p>
${String(report || '').trim() ? mdHtml(report) : '<p class="none">There was no report for this run.</p>'}
<h2>Files saved in this run${files.length ? ` (${files.length})` : ''}</h2>
${filesHtml}
<p class="foot">The report above was written by ${ASSISTANT}. The list of files was written by Tandem from its own record of what was saved.</p>
</body></html>
`;
}
