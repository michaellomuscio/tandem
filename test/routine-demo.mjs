// A live rehearsal of a taught routine: a stand-in school portal, three students, and a real
// unattended Claude run, twice. The second run should fetch only what was added in between.
// Uses a throwaway profile and writes into ./test-out.   node test/routine-demo.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const home = path.join(root, '.test-home');
const out = path.join(root, 'test-out', 'Portal files');
fs.rmSync(home, { recursive: true, force: true });
fs.rmSync(path.join(root, 'test-out'), { recursive: true, force: true });
fs.mkdirSync(path.join(home, 'routines'), { recursive: true });
process.env.TANDEM_HOME = home;
process.env.TANDEM_NO_NOTIFY = '1';
const { approveRoutine } = await import('../src/routines.js');
const { rpcOnce } = await import('../src/client.js');

const students = { 1001: 'Ada Lovelace', 1002: 'Grace Hopper', 1003: 'Alan Turing' };
const files = {
  1001: [['Transcript 2025-26.pdf', '2026-11-02'], ['Teacher recommendation.pdf', '2026-11-20']],
  1002: [['Transcript 2025-26.pdf', '2026-11-05']],
  1003: [],
};
const page = (t, b) => `<!doctype html><title>${t}</title><body style="font:15px system-ui;margin:32px"><p><a href="/">Portal home</a></p>${b}</body>`;
const site = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const html = (b, t = 'School Portal') => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(t, b)); };
  if (u.pathname === '/') return html('<h1>School Portal</h1><form action="/search" method="get" role="search"><label>Find a student <input type="search" name="q"></label> <button>Search</button></form>');
  if (u.pathname === '/search') {
    const q = (u.searchParams.get('q') || '').toLowerCase();
    const hits = Object.entries(students).filter(([, n]) => q && n.toLowerCase().includes(q));
    return html(`<h1>Results</h1>${hits.length ? `<ul>${hits.map(([id, n]) => `<li><a href="/student/${id}">${n}</a> (ID ${id})</li>`).join('')}</ul>` : '<p>No students found.</p>'}`);
  }
  let m = /^\/student\/(\d+)$/.exec(u.pathname);
  if (m && students[m[1]]) {
    const rows = files[m[1]].map(([n, d], i) => `<tr><td>${n}</td><td>${d}</td><td><a href="/file/${m[1]}/${i}">Download</a></td></tr>`).join('');
    return html(`<h1>${students[m[1]]}</h1><h2>Uploaded files</h2>${rows ? `<table border="1" cellpadding="6"><tr><th>File</th><th>Uploaded</th><th></th></tr>${rows}</table>` : '<p>No files uploaded yet.</p>'}`, students[m[1]]);
  }
  m = /^\/file\/(\d+)\/(\d+)$/.exec(u.pathname);
  if (m && files[m[1]] && files[m[1]][m[2]]) {
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${files[m[1]][m[2]][0]}"` });
    return res.end(`%PDF-1.4 stand-in for ${students[m[1]]}: ${files[m[1]][m[2]][0]}`);
  }
  res.writeHead(404); res.end('not found');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${site.address().port}`;

fs.writeFileSync(path.join(home, 'routines', 'portal-new-files.md'), `---
sites: 127.0.0.1
mode: read
save_to: ${out}
---
The school portal is at ${base}/. For each of these students, search for them by name, open
their page, and see whether any files have been uploaded that were not there last time:

- Ada Lovelace
- Grace Hopper
- Alan Turing

Download each new file into a folder named for the student. Finish with a summary: for each
student, which files were new (with the upload date shown), or that there was nothing new.
`);
approveRoutine('portal-new-files'); // stands in for the person typing "y" at `tandem routines approve`

const tree = (dir, pre = '') => fs.existsSync(dir) ? fs.readdirSync(dir).sort().flatMap((f) => { const p = path.join(dir, f); return fs.statSync(p).isDirectory() ? [`${pre}${f}/`, ...tree(p, pre + '  ')] : [`${pre}${f}`]; }) : [];
const run = (label) => new Promise((resolve) => {
  console.log(`\n================ ${label} ================`);
  const t0 = Date.now();
  const c = spawn(process.execPath, [path.join(root, 'bin/tandem.js'), 'run', 'portal-new-files'], { env: process.env, stdio: ['ignore', 'inherit', 'inherit'] });
  c.on('close', (code) => { console.log(`\n(exit ${code}, ${Math.round((Date.now() - t0) / 1000)}s)\nFiles now in the save folder:\n${tree(out).map((l) => '  ' + l).join('\n')}`); resolve(code); });
});

try {
  await run('First run: everything is new');
  files[1002].push(['Financial aid form.pdf', '2026-12-06']);
  files[1003].push(['Transcript 2025-26.pdf', '2026-12-06']);
  await run('Second run: two files were added in between');
  const st = await rpcOnce('state');
  console.log(`\nApprovals asked for during both runs: ${st.approvals.length}`);
} finally {
  try { await rpcOnce('stop'); } catch {}
  await new Promise((r) => setTimeout(r, 1500));
  site.close();
  process.exit(0);
}
