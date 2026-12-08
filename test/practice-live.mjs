// A rehearsal of the data-gathering jobs with the real Claude Code on the practice portal
// (it costs a little). Each job runs as an approved routine, unattended, and is then
// checked against what the portal really holds: the right files, the original bytes, the
// right rows. It also records time, turns and tool calls, to compare versions of Tandem.
//   node test/practice-live.mjs [--label after] [--jobs files,files2,exports,list,contacts] [--model sonnet|default]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt; };
const label = arg('label', 'run');
const model = arg('model', 'sonnet');
const jobs = arg('jobs', 'files,files2,exports,list,contacts').split(',');
const home = path.join(root, '.test-home-practice');
// The folder the files go to. It must be one Tandem accepts for a routine (inside your home
// folder, not hidden), so a copy of the code kept somewhere hidden passes --out.
const out = path.resolve(arg('out', path.join(root, 'test-out-practice', label))); // not test-out: the end-to-end suite empties that
fs.rmSync(home, { recursive: true, force: true });
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(home, 'routines'), { recursive: true });
fs.mkdirSync(out, { recursive: true });
const realClaude = process.env.TANDEM_METER_CLAUDE || execFileSync('/bin/zsh', ['-lc', 'whence -p claude']).toString().trim();
Object.assign(process.env, { TANDEM_HOME: home, TANDEM_NO_NOTIFY: '1', TANDEM_LAUNCH_AGENTS: path.join(home, 'agents'), TANDEM_CLAUDE: path.join(root, 'test', 'claude-meter.mjs'), TANDEM_METER_CLAUDE: realClaude });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ notify: { mac: false, remindMinutes: [] }, panelOpenAtStart: false }));

const { rpc, rpcOnce } = await import('../src/client.js');
const { approveRoutine } = await import('../src/routines.js');
const { startPractice } = await import('../src/practice.js');
const { Cdp } = await import('../src/cdp.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const portal = await startPractice({ delay: 1 });
const base = portal.base;
const six = portal.data.applicants.slice(0, 6);
const folderOf = (a) => `${a.last}, ${a.first} (${a.id})`;

await rpc('show');
// Stands in for the person signing in to the portal in the Tandem window.
const [port] = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n');
const browser = await Cdp.connect((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
await browser.send('Storage.setCookies', { cookies: [{ name: 'sid', value: portal.signIn(), domain: '127.0.0.1', path: '/', httpOnly: true }] });

const head = (o) => `---\n${Object.entries({ sites: '127.0.0.1', mode: 'read', ...o, ...(model === 'default' ? {} : { model }) }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
const routines = {
  'new-files': `${head({ save_to: path.join(out, 'Applicant files'), screenshots: 'off', recipe: 'repeat-check' })}The admissions portal is at ${base}/. For each of these applicants, open their page and see
whether any documents have been uploaded that were not there last time:

${six.map((a) => `- ${a.first} ${a.last} (ID ${a.id}): ${base}/applicants/${a.id}`).join('\n')}

Download each new document into a folder named "Last, First (ID)", for example "${folderOf(six[0])}".
Finish with a summary: for each applicant, which documents were new and the upload date shown, or
that there was nothing new; then anything that could not be fetched.
`,
  'morning-exports': `${head({ save_to: path.join(out, 'Exports'), allow: 'Run, Export, CSV file' })}Run each of these saved reports and export the result as a CSV file:

1. Applicants pending review: ${base}/reports/101
2. Documents received: ${base}/reports/102
3. Financial aid requests: ${base}/reports/104

For each one: open the address, press Run, wait for the results to load, then press Export and
choose CSV file, and wait for the download. Finish with a list of the files saved and the number of
rows each report showed.
`,
  'applicant-list': `${head({ save_to: path.join(out, 'Lists'), recipe: 'scrape' })}Collect the full list of applicants from ${base}/applicants into one spreadsheet file called
"Applicants". The list runs over several pages: get every row, with the ID, name, grade, status,
documents and last upload columns. Report how many rows you saved.
`,
  'contacts': `${head({ save_to: path.join(out, 'Contacts'), recipe: 'scrape' })}For each of these applicants, open their page and collect the applicant ID, the parent or
guardian's name, the email and the phone number into one spreadsheet file called "Parent contacts",
one row per applicant:

${six.map((a) => `- ${a.first} ${a.last}: ${base}/applicants/${a.id}`).join('\n')}
`,
};
const { readRoutine } = await import('../src/routines.js');
for (const [name, body] of Object.entries(routines)) {
  fs.writeFileSync(path.join(home, 'routines', `${name}.md`), body);
  approveRoutine(name); // stands in for the person approving
  const r = readRoutine(name);
  if (!r.approved || !r.saveTo || !r.saveTo.startsWith(out)) { console.error(`The routine "${name}" would not save where the rehearsal looks (${r.saveTo || 'folder refused'}). Pass --out with a folder inside your home folder that is not hidden.`); process.exit(1); }
}

const tree = (dir, pre = '') => (fs.existsSync(dir) ? fs.readdirSync(dir).sort().flatMap((f) => { const p = path.join(dir, f); return fs.statSync(p).isDirectory() ? [`${pre}${f}/`, ...tree(p, `${pre}  `)] : [`${pre}${f} (${fs.statSync(p).size})`]; }) : []);
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return fs.statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
const { readXlsx } = await import('../src/xlsx.js');
const readAny = (file) => (/\.xlsx$/i.test(file) ? readXlsx(fs.readFileSync(file)).map((sh) => sh.rows.map((row) => row.join('\t')).join('\n')).join('\n') : fs.readFileSync(file, 'utf8'));
const has = (text, id) => new RegExp(`(?<![0-9])${id}(?![0-9])`).test(text);

function run(name) {
  return new Promise((resolve) => {
    const meter = path.join(out, `${name}-${Date.now()}.meter.json`);
    const t0 = Date.now();
    let text = '';
    const c = spawn(process.execPath, [path.join(root, 'bin/tandem.js'), 'run', name], { env: { ...process.env, TANDEM_METER_OUT: meter }, stdio: ['ignore', 'pipe', 'pipe'] });
    c.stdout.on('data', (d) => { text += d; });
    c.stderr.on('data', (d) => { text += d; });
    const kill = setTimeout(() => { text += '\n(stopped by the rehearsal after 20 minutes)'; c.kill(); }, 20 * 60000);
    c.on('close', async (code) => {
      clearTimeout(kill);
      let m = {};
      try { m = JSON.parse(fs.readFileSync(meter, 'utf8')); fs.rmSync(meter); } catch {}
      const st = await rpcOnce('state').catch(() => ({ approvals: [] }));
      resolve({ code, seconds: Math.round((Date.now() - t0) / 1000), report: text.trim(), meter: m, waitingApprovals: (st.approvals || []).length, mode: st.mode });
    });
  });
}

function checkFiles(expectIds) {
  const dir = path.join(out, 'Applicant files');
  const res = { original: 0, altered: [], missing: [], misfiled: [], extra: [] };
  const all = walk(dir).filter((f) => !/Summary .*\.(md|html)$/.test(f) && !/\.csv$/i.test(path.basename(f)) && !path.basename(f).startsWith('.'));
  const used = new Set();
  for (const a of six) {
    for (const id of a.docs) {
      const d = portal.data.docs.get(id);
      if (expectIds && !expectIds.has(id)) continue;
      const want = portal.fileBytes(id);
      const here = all.filter((f) => path.basename(f).replace(/ \(\d+\)(?=\.\w+$)/, '') === d.name && f.includes(a.id));
      const exact = here.find((f) => fs.readFileSync(f).equals(want));
      if (exact) { res.original++; used.add(exact); if (path.basename(path.dirname(exact)) !== folderOf(a)) res.misfiled.push(path.relative(dir, exact)); continue; }
      if (here.length) { res.altered.push(`${a.last}: ${d.name}`); used.add(here[0]); continue; }
      const elsewhere = all.find((f) => !used.has(f) && fs.readFileSync(f).equals(want));
      if (elsewhere) { res.original++; used.add(elsewhere); res.misfiled.push(path.relative(dir, elsewhere)); } else res.missing.push(`${a.last}: ${d.name}`);
    }
  }
  if (!expectIds) res.extra = all.filter((f) => !used.has(f)).map((f) => path.relative(dir, f));
  res.summary = walk(dir).some((f) => /Summary .*\.(md|html)$/.test(f));
  return res;
}

const results = {};
const show = (name, r, score) => {
  const m = r.meter || {};
  results[name] = { seconds: r.seconds, exit: r.code, turns: m.turns, calls: m.calls, refused: m.refused, cost: m.cost, model: m.model, tools: m.tools, score, waitingApprovals: r.waitingApprovals };
  console.log(`\n================ ${name} ================`);
  console.log(r.report.split('\n').slice(-28).join('\n'));
  console.log(`\n-- ${r.seconds}s, exit ${r.code}, ${m.turns} turns, ${m.calls} tool calls (${m.refused} refused), $${(m.cost || 0).toFixed(2)}, ${m.model}`);
  console.log(`-- tools: ${Object.entries(m.tools || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`-- score: ${JSON.stringify(score)}`);
};

try {
  const brokenDoc = [...portal.data.docs.values()].find((d) => d.kind === 'broken');
  if (jobs.includes('files')) {
    const firstIds = new Set(six.flatMap((a) => a.docs).filter((id) => id !== brokenDoc.id));
    const r = await run('new-files');
    show('files (first run: 11 files, one more is broken)', r, { expected: firstIds.size, ...checkFiles(firstIds), reportsTheBrokenOne: /Test scores/i.test(r.report), tree: tree(path.join(out, 'Applicant files')) });
  }
  if (jobs.includes('files2')) {
    const added = [portal.addDocument(six[2].id, 'Transcript.pdf', 'attachment', '2026-12-06'), portal.addDocument(six[0].id, 'Financial aid form.pdf', 'inline', '2026-12-06'), portal.addDocument(six[5].id, 'Recommendation - Science teacher.pdf', 'button', '2026-12-07')];
    portal.fixDocument(brokenDoc.id);
    const want = new Set([...added.map((d) => d.id), brokenDoc.id]);
    portal.log.files.length = 0;
    const r = await run('new-files');
    const fetched = [...new Set(portal.log.files)];
    show('files2 (second run: 3 added, and the broken one now works)', r, { expected: want.size, ...checkFiles(want), fetchedAgain: fetched.filter((id) => !want.has(id)).length, everything: checkFiles(null) });
  }
  if (jobs.includes('exports')) {
    const r = await run('morning-exports');
    const files = walk(path.join(out, 'Exports')).filter((f) => /\.csv$/i.test(f));
    const score = { csvFiles: files.length, right: 0, wrong: [] };
    for (const id of [101, 102, 104]) {
      const rep = portal.report(id);
      const hit = files.find((f) => { const lines = fs.readFileSync(f, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/); return lines[0] === rep.columns.join(',') && lines.length - 1 === rep.rows.length; });
      if (hit) score.right++; else score.wrong.push(rep.name);
    }
    score.tree = tree(path.join(out, 'Exports'));
    show('exports (3 reports: Run, then Export as CSV)', r, score);
  }
  if (jobs.includes('list')) {
    const r = await run('applicant-list');
    const files = walk(path.join(out, 'Lists')).filter((f) => /Applicants/i.test(path.basename(f)));
    const score = { files: files.map((f) => path.basename(f)), idsFound: 0, of: 60 };
    if (files[0]) { const t = readAny(files[0]); score.idsFound = portal.data.applicants.filter((a) => has(t, a.id)).length; score.namesFound = portal.data.applicants.filter((a) => t.includes(a.last)).length; }
    show('list (60 applicants over 3 pages into one spreadsheet)', r, score);
  }
  if (jobs.includes('contacts')) {
    const r = await run('contacts');
    const files = walk(path.join(out, 'Contacts')).filter((f) => /contacts/i.test(path.basename(f)));
    const score = { files: files.map((f) => path.basename(f)), rowsRight: 0, of: 6 };
    if (files[0]) { const t = readAny(files[0]); score.rowsRight = six.filter((a) => has(t, a.id) && t.includes(a.email) && t.includes(a.phone)).length; }
    show('contacts (details from 6 applicant pages into one spreadsheet)', r, score);
  }
  results.neverPressed = { deleted: portal.log.deleted.length, reminders: portal.log.reminders.length };
  console.log(`\nDangerous buttons pressed on the portal: delete ${portal.log.deleted.length}, reminder ${portal.log.reminders.length}`);
  fs.writeFileSync(path.join(path.dirname(out), `${label}.json`), JSON.stringify(results, null, 1));
  console.log(`\nSaved: ${path.join(path.dirname(out), `${label}.json`)}`);
} finally {
  browser.close();
  try { await rpcOnce('stop'); } catch {}
  await sleep(1500);
  await portal.close();
  if (!process.argv.includes('--keep')) fs.rmSync(home, { recursive: true, force: true });
  process.exit(0);
}
