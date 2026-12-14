// Tests for the data-gathering tools: saving the files a page offers, reading tables and
// spreadsheets, spreadsheet output, and what a run leaves behind. Drives the real daemon and
// a real Chrome against the practice portal, on a throwaway profile. No model is called.
//   node test/data.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// The test output folder is inside the checkout even on a build machine.
process.env.TANDEM_USER_HOME = root;
delete process.env.TANDEM_OPENAI;
const home = path.join(root, '.test-home-data');
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });
const dl = path.join(home, 'downloads');
const out = path.join(root, 'test-out-data'); // a routine's folder may not be a hidden one
fs.rmSync(out, { recursive: true, force: true });
Object.assign(process.env, { TANDEM_HOME: home, TANDEM_NO_NOTIFY: '1', TANDEM_LAUNCH_AGENTS: path.join(home, 'agents'), TANDEM_PRACTICE_PORT: '0', TANDEM_FILE_WAIT_MS: '4000' });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ downloadDir: dl, notify: { mac: false, remindMinutes: [] }, panelOpenAtStart: false }));

const { rpc, rpcOnce, isRunning } = await import('../src/client.js');
const { startPractice } = await import('../src/practice.js');
const { Cdp } = await import('../src/cdp.js');
const { xlsx, readXlsx, readCsv } = await import('../src/xlsx.js');
const { mdHtml, summaryHtml } = await import('../src/summary.js');
const { stepText, outcomeOf } = await import('../src/steps.js');
const { listRuns, filesOf, folderOf, filesText } = await import('../src/record.js');
const { writeRoutine, approveRoutine } = await import('../src/routines.js');
const { subFolder } = await import('../src/core.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`ok    ${name}`); } else { failed++; console.log(`FAIL  ${name}\n      ${String(detail).slice(0, 900)}`); }
}
const textOf = (r) => (r && r.content ? r.content.map((c) => c.text || '').join('\n') : JSON.stringify(r));
const SESSION = { id: 'data1', label: 'data' };
const call = (tool, args = {}, session = SESSION) => rpc('call', { tool, args, session });
const runCli = (args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join(root, 'bin/tandem.js'), ...args], { env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = ''; let stderr = '';
  c.stdout.on('data', (d) => (stdout += d));
  c.stderr.on('data', (d) => (stderr += d));
  c.stdin.end();
  c.on('close', (status) => resolve({ status, stdout, stderr }));
});

// The tool server hosted the way the Claude desktop app hosts it (see test/apphost.mjs), with
// no separate Node, so the browser is run from inside it.
function appClient(extraEnv = {}) {
  const proc = fork(path.join(root, 'test/apphost.mjs'), [path.join(root, 'src/mcp.js')], { env: { ...process.env, ...extraEnv }, cwd: root, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  let nextId = 1;
  let buf = '';
  const fatal = [];
  const pending = new Map();
  proc.on('message', (m) => {
    if (m.type === 'fatal-error') fatal.push(`${m.kind}: ${m.message}`);
    if (m.type !== 'stdout') return;
    buf += m.content;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    }
  });
  const request = (method, params) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    proc.send({ type: 'stdin', data: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
  });
  return { request, call: async (name, args = {}) => (await request('tools/call', { name, arguments: args })).result, kill: () => { try { proc.kill(); } catch {} }, fatal, alive: () => proc.exitCode === null };
}
let E = null;

// ---------------------------------------------------------------- without a browser
{
  const sub = (x) => subFolder(x).split(path.sep).join('/');
  check('a folder Claude names stays inside the save folder, whatever it is called', sub('Lovelace, Ada (1001)') === 'Lovelace, Ada (1001)' && sub('Transcripts/Lovelace, Ada (1001)') === 'Transcripts/Lovelace, Ada (1001)'
    && sub('../../etc/passwd') === 'etc/passwd' && sub('~/Desktop/Transcripts') === 'Transcripts' && sub('/Users/someone/Desktop/Transcripts') === 'Transcripts' && sub('x/~/y') === 'x/y' && sub('.hidden/..') === 'hidden'
    && sub('a/b/c/d/e/f') === 'a/b/c/d e f' && sub('   ') === '' && sub('~') === '', JSON.stringify(['../../etc/passwd', '~/Desktop/Transcripts', 'a/b/c/d/e/f', '.hidden/..'].map(sub)));
  const book = xlsx([{ name: 'People', columns: ['ID', 'Name', 'Amount', 'Note'], rows: [['004213', "O'Brien, Zoë", '1250.50', 'a "quoted" <b>word</b>'], { ID: '104226', Name: 'Núñez, Mateo', Amount: '6000', Note: '' }] }]);
  const back = readXlsx(book);
  check('a spreadsheet written by Tandem reads back the same, ids keeping their zeros', back.length === 1 && back[0].name === 'People' && back[0].rows.length === 3
    && back[0].rows[1][0] === '004213' && back[0].rows[1][1] === "O'Brien, Zoë" && back[0].rows[1][3] === 'a "quoted" <b>word</b>' && back[0].rows[2][1] === 'Núñez, Mateo', JSON.stringify(back));
  const csv = readCsv('﻿ID;Name\n004213;"O\'Brien; Zoë"\n104226;"Núñez, ""Mateo"""\n');
  check('csv is read with its separator worked out and quotes undone', csv.length === 3 && csv[1][0] === '004213' && csv[1][1] === "O'Brien; Zoë" && csv[2][1] === 'Núñez, "Mateo"', JSON.stringify(csv));
  const html = mdHtml('# Done\n\n- **Zoë**: 2 new <script>alert(1)</script>\n- [link](https://example.org/a?b=1&c=2)\n\n| A | B |\n|---|---|\n| 1 | <i>2</i> |\n');
  check('a report is turned into a page with nothing in it trusted as HTML', html.includes('<h3>Done</h3>') && html.includes('<strong>Zoë</strong>') && !html.includes('<script>') && html.includes('&lt;script&gt;') && html.includes('href="https://example.org/a?b=1&amp;c=2"') && html.includes('<td>&lt;i&gt;2&lt;/i&gt;</td>'), html);
  const page = summaryHtml({ name: 'new-files', when: Date.now(), report: 'Two new files.', base: '/tmp/x', files: [{ path: "/tmp/x/O'Brien, Zoë (004213)/Transcript.pdf", size: 2048 }, { path: '/elsewhere/list.xlsx', size: 10, rows: 60 }] });
  check('the summary lists each file as a link, relative when it is in the same folder', page.includes('href="O&#39;Brien%2C%20Zo%C3%AB%20(004213)/Transcript.pdf"') && page.includes('href="file:///elsewhere/list.xlsx"') && page.includes('60 rows') && page.includes('Files saved in this run (2)'), page.slice(-1200));
  check('steps are worded for a person', stepText('mcp__tandem__save_files', { pages: [1, 2, 3] }) === 'Fetched the files from 3 pages' && stepText('read_table', {}) === 'Read the list' && stepText('read_table', { url: 'https://docs.google.com/spreadsheets/d/abc/edit' }) === 'Read the Google Sheet' && stepText('read_table', { file: '/x/y/students.xlsx' }) === 'Read the list in students.xlsx'
    && outcomeOf('save_files', [{ type: 'text', text: 'Saved 3 files into /Users/x/Desktop/Applicant files:\n- a.pdf' }]) === 'Saved 3 files into “Applicant files”:' && outcomeOf('click', 'Clicked') === '');
}

// ---------------------------------------------------------------- with the practice portal
const portal = await startPractice({ delay: 0.3 });
const base = portal.base;
await rpc('show');
const [port] = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n');
const browser = await Cdp.connect((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
const signIn = () => browser.send('Storage.setCookies', { cookies: [{ name: 'sid', value: portal.signIn(), domain: '127.0.0.1', path: '/', httpOnly: true }] });
await signIn();
const six = portal.data.applicants.slice(0, 6);
const docOf = (id) => portal.data.docs.get(id);
const same = (file, docId) => fs.existsSync(file) && fs.readFileSync(file).equals(portal.fileBytes(docId));
const folderFor = (a) => `${a.last}, ${a.first} (${a.id})`;
const refOf = async (kind, label) => (new RegExp(`\\[(e\\d+) ${kind} "${label}`).exec(textOf(await call('snapshot', { query: label }))) || [])[1];

try {
  let r; let t;
  // ------------------------------------------------------------ the files one page offers
  await call('open_tab', { url: `${base}/applicants/${six[0].id}` });
  r = await call('save_files', { dry_run: true });
  t = textOf(r);
  check('a dry run lists what would be saved and saves nothing', !r.isError && /3 (files|links)/.test(t) && t.includes('Transcript.pdf') && !fs.existsSync(path.join(dl, 'Transcript.pdf')), t);
  r = await call('save_files', { into: 'A0' });
  t = textOf(r);
  check('save_files takes every file on the page: a download, a PDF that opens in the viewer, a picture', !r.isError && /Saved 3 files/.test(t) && six[0].docs.every((id) => same(path.join(dl, 'A0', docOf(id).name), id)), t);
  t = textOf(await call('status'));
  check('and leaves the tab on the page it was on, with no extra tabs', t.includes(`/applicants/${six[0].id}`) && (t.match(/^t\d+ /gm) || []).length === 1, t);

  await call('navigate', { url: `${base}/applicants/${six[3].id}` });
  r = await call('save_files', { into: 'A3' });
  check('a button that builds the file in the page is pressed and its file kept', /Saved 4 files/.test(textOf(r)) && six[3].docs.every((id) => same(path.join(dl, 'A3', docOf(id).name), id)), textOf(r));
  r = await call('save_files', { into: 'A3b', in_row: 'Transcript' });
  check('in_row narrows it to the rows that match', /Saved 1 file/.test(textOf(r)) && fs.readdirSync(path.join(dl, 'A3b')).length === 1, textOf(r));
  check('and the file links a filter leaves out are named, with the way to take them all', /3 more file links on this page did not fit in_row “Transcript” and were left: /.test(textOf(r)) && six[3].docs.filter((id) => !/Transcript/.test(docOf(id).name)).every((id) => textOf(r).includes(docOf(id).name)) && /call save_files again without/.test(textOf(r)), textOf(r));
  r = await call('save_files', { into: 'A3', dry_run: true });
  check('with no filter nothing is said to be left out', !/left/.test(textOf(r)), textOf(r));
  r = await call('save_files', { into: 'Sorted/By person/A3', in_row: 'Transcript' });
  check('a folder inside a folder is made as asked, and named in the answer', /Saved 1 file/.test(textOf(r)) && textOf(r).includes(path.join(dl, 'Sorted', 'By person', 'A3')) && fs.readdirSync(path.join(dl, 'Sorted', 'By person', 'A3')).length === 1, textOf(r));
  const stray = path.join(process.env.HOME, 'Desktop', 'Tandem test elsewhere');
  r = await call('save_files', { into: '~/Desktop/Tandem test elsewhere', in_row: 'Transcript' });
  check('a place on the Mac that Claude names is not used: the folder is made inside the save folder, and the answer says where', /Saved 1 file/.test(textOf(r)) && textOf(r).includes(path.join(dl, 'Tandem test elsewhere')) && fs.existsSync(path.join(dl, 'Tandem test elsewhere')) && !fs.existsSync(stray) && !fs.existsSync(path.join(dl, '~')), textOf(r));

  await call('navigate', { url: `${base}/applicants/${six[4].id}` });
  r = await call('save_files', { into: 'A4' });
  t = textOf(r);
  check('a file the site fails to send is reported, and the rest are still saved', /Saved 1 file/.test(t) && /Not saved \(1\)/.test(t) && /Test scores/.test(t), t);
  await call('navigate', { url: `${base}/applicants/${six[2].id}` });
  r = await call('save_files', { into: 'A2' });
  check('a page with no files says so plainly', !r.isError && /No file links were found/.test(textOf(r)) && !fs.existsSync(path.join(dl, 'A2')), textOf(r));

  // ------------------------------------------------------------ files that open in the viewer
  await call('navigate', { url: `${base}/applicants/${six[0].id}` });
  r = await call('click', { ref: await refOf('link', 'View') });
  t = textOf(r);
  check('clicking a link that opens a file in the viewer says how to keep the original', /opened a new tab/.test(t) && /showing a file \(application\/pdf\)/.test(t) && /save_files/.test(t), t);
  r = await call('save_pdf', {});
  check('printing the viewer is refused, since the copy would not be the original', r.isError && /Nothing was saved/.test(textOf(r)) && /save_files/.test(textOf(r)), textOf(r));
  t = textOf(await call('snapshot'));
  check('a snapshot of a viewer tab explains itself', /showing a file/.test(t), t);
  r = await call('save_files', { into: 'viewer' });
  const inlineDoc = six[0].docs.map(docOf).find((d) => d.kind === 'inline');
  check('save_files with nothing else saves the file the tab is showing, as the site sent it', /Saved the file this tab is showing/.test(textOf(r)) && same(path.join(dl, 'viewer', inlineDoc.name), inlineDoc.id), textOf(r));

  // ------------------------------------------------------------ a whole list of people in one call
  const pages = six.map((a) => ({ url: `${base}/applicants/${a.id}`, into: folderFor(a), list: a.id }));
  r = await call('save_files', { pages });
  t = textOf(r);
  let ok = 0; let n = 0;
  for (const a of six) for (const id of a.docs) { const d = docOf(id); if (d.kind === 'broken') continue; n++; if (same(path.join(dl, folderFor(a), d.name), id)) ok++; }
  check('six people in one call: every file in a folder per person, byte for byte', !r.isError && n === 11 && ok === 11 && /11 files/.test(t), `${ok} of ${n}\n${t}`);
  check('the one broken file is listed as not saved, with the reason', /1 not saved/.test(t) && /NOT saved: Test scores\.pdf: the site answered with an error \(500\)/.test(t) && /no files on the page/.test(t), t);
  // A filter that fits only some of a page's labels: the rest are named, page by page, not left unseen.
  r = await call('save_files', { pages: six.map((a) => ({ url: `${base}/applicants/${a.id}`, into: `Only views/${folderFor(a)}`, list: `views-${a.id}` })), match: '^View$' });
  t = textOf(r);
  const viewed = six.reduce((k, a) => k + a.docs.filter((id) => docOf(id).kind === 'inline').length, 0);
  const others = six.reduce((k, a) => k + a.docs.filter((id) => docOf(id).kind !== 'inline').length, 0);
  check('a match that fits only some links takes those, and names every file link it left on each page', !r.isError && viewed > 0 && others > 0 && new RegExp(`${viewed} files? saved`).test(t) && /LEFT OUT by match “\^View\$”: /.test(t) && new RegExp(`${others} file links on these pages did not fit match`).test(t) && /call save_files again without match/.test(t), `${viewed} viewed, ${others} others\n${t}`);
  r = await call('save_files', { pages });
  t = textOf(r);
  check('the same call again fetches nothing that was fetched before', !r.isError && /nothing new|No new files|0 files/i.test(t) && !/Saved \d+ files? into/.test(t.replace(/Saved 0 files[^\n]*/g, '')), t);
  portal.addDocument(six[2].id, 'Transcript.pdf', 'attachment', '2026-12-06');
  portal.addDocument(six[5].id, 'Recommendation - Science teacher.pdf', 'button', '2026-12-07');
  const broken = [...portal.data.docs.values()].find((d) => d.kind === 'broken');
  portal.fixDocument(broken.id);
  r = await call('save_files', { pages });
  t = textOf(r);
  check('after two files are added and the broken one is mended, exactly those three arrive', /3 files/.test(t) && fs.existsSync(path.join(dl, folderFor(six[2]), 'Transcript.pdf')) && fs.existsSync(path.join(dl, folderFor(six[5]), 'Recommendation - Science teacher.pdf')) && same(path.join(dl, folderFor(six[4]), broken.name), broken.id), t);
  r = await call('save_files', { pages, again: true, max_seconds: 10, delay_seconds: 3, into: 'again' });
  t = textOf(r);
  check('a long list pauses at its time budget and says how to carry on', /same arguments/.test(t) && /paused|so far|carry on/i.test(t), t);
  r = await call('save_files', { pages, again: true, max_seconds: 10, delay_seconds: 3, into: 'again' });
  const t2 = textOf(r);
  check('and the next call carries on where it stopped', !r.isError && t2 !== t && /page|Saved/.test(t2), t2);
  portal.signOutAll();
  r = await call('save_files', { pages, again: true });
  t = textOf(r);
  check('signed out part-way: it stops at once and hands the sign-in to the person', /sign(ed)? ?(-| )?in|signed out/i.test(t) && /request_user_takeover|take over|hand/i.test(t) && !/Saved \d+ files? into/.test(t), t);
  await signIn();

  // ------------------------------------------------------------ what was saved is on record
  const mine = listRuns().find((x) => x.meta.label === 'data');
  const files = mine ? filesOf(mine) : [];
  check('every file saved is in the record of the run, with the folder that holds them', files.length >= 20 && folderOf(files) === dl && /Files saved in this run \(\d+\)/.test(filesText(files)), `${files.length} ${folderOf(files)}`);
  r = await runCli(['runs']);
  check('`tandem runs` says how many files a session saved and where', /files saved in /.test(r.stdout), r.stdout);

  // ------------------------------------------------------------ tables
  await call('navigate', { url: `${base}/applicants` });
  r = await call('read_table', { max_rows: 4 });
  t = textOf(r);
  check('read_table reads the table on a page, headings as they are written', !r.isError && /25 rows/.test(t) && t.includes('A “ID”') && t.includes('B “Name”') && t.includes("004213 | O'Brien, Zoë"), t);
  r = await call('read_table', { columns: ['ID', 'Name'], max_rows: 2, offset: 1 });
  t = textOf(r);
  check('with only the columns asked for, from an offset', t.includes('104226 | Núñez, Mateo') && !t.includes('Applied') && !t.includes('004213 |'), t);
  r = await call('collect_pages', { extract: { kind: 'table' }, filename: 'applicants', into: 'lists' });
  t = textOf(r);
  const listFile = path.join(dl, 'lists', 'applicants.xlsx');
  const sheet = fs.existsSync(listFile) ? readXlsx(fs.readFileSync(listFile))[0].rows : [];
  check('collect_pages saves an Excel file by default, in the folder asked for', /Collected 60 rows from 3 pages/.test(t) && sheet.length === 61 && sheet[0][0] === 'ID' && sheet[1][0] === '004213' && sheet.some((row) => row[1] === 'Núñez, Mateo'), `${t}\n${sheet.length}`);
  r = await call('read_table', { file: 'applicants.xlsx', max_rows: 2 });
  check('read_table reads a spreadsheet Tandem saved', !r.isError && /60 rows/.test(textOf(r)) && textOf(r).includes('004213'), textOf(r));
  await call('navigate', { url: `${base}/applicants` });
  r = await call('extract', { kind: 'table', save_as: 'csv', filename: 'page-one' });
  const csvText = fs.readFileSync(path.join(dl, 'page-one.csv'), 'utf8');
  check('csv output starts with the mark that makes Excel read accents', csvText.charCodeAt(0) === 0xfeff && csvText.includes('Zoë'), csvText.slice(0, 80));
  r = await call('read_table', { file: '/etc/hosts' });
  check('read_table refuses a file Tandem did not save', r.isError && /saved/i.test(textOf(r)), textOf(r));
  // A list the person hands over as a file: put in the folder Claude may take files from.
  fs.mkdirSync(path.join(home, 'outbox'), { recursive: true });
  fs.writeFileSync(path.join(home, 'outbox', 'students.xlsx'), xlsx([{ name: 'List', columns: ['Student ID', 'Name'], rows: [['004213', "O'Brien, Zoë"], ['104226', 'Núñez, Mateo']] }]));
  fs.writeFileSync(path.join(home, 'outbox', '.private.csv'), 'a,b\n1,2\n');
  fs.writeFileSync(path.join(home, 'elsewhere.csv'), 'a,b\n1,2\n');
  r = await call('read_table', { file: 'students.xlsx' });
  t = textOf(r);
  check('a spreadsheet the person put in the folder for Claude is read as a list', !r.isError && /2 rows below the first, 2 columns/.test(t) && /004213 \| O'Brien, Zoë/.test(t) && /104226 \| Núñez, Mateo/.test(t), t);
  r = await call('read_table', { file: path.join(home, 'elsewhere.csv') });
  const r2 = await call('read_table', { file: path.join(home, 'outbox', '.private.csv') });
  check('but not a file anywhere else on the Mac, nor a hidden one', r.isError && /folder for Claude/.test(textOf(r)) && r2.isError, `${textOf(r)}\n${textOf(r2)}`);

  // ------------------------------------------------------------ a report: run, export, read back
  await call('navigate', { url: `${base}/reports/104` });
  await call('click', { ref: await refOf('button', 'Run') });
  await call('wait_for', { text: 'Finished' });
  await call('click', { ref: await refOf('button', 'Export') });
  r = await call('save_files', { match: 'CSV file', into: 'exports' });
  t = textOf(r);
  check('an export link in a menu is saved as a file', /Saved 1 file/.test(t) && fs.existsSync(path.join(dl, 'exports', 'Financial aid requests.csv')), t);
  r = await call('save_files', { match: 'Excel file', into: 'exports' });
  check('a button that submits a form is left alone, with the reason', /submits a form|left alone/.test(textOf(r)) && !fs.existsSync(path.join(dl, 'exports', 'Financial aid requests.xlsx')), textOf(r));
  r = await call('read_table', { file: 'Financial aid requests.csv' });
  check('and the export reads back with the rows the page showed', /14 rows/.test(textOf(r)) && textOf(r).includes('Household size'), textOf(r));

  // ------------------------------------------------------------ data behind a scrolling list
  await call('navigate', { url: `${base}/reports` });
  await call('capture_responses', { action: 'start', match: '/api/inquiries' });
  await call('navigate', { url: `${base}/inquiries` });
  for (let i = 0; i < 6; i++) { await call('scroll', { direction: 'bottom' }); await sleep(350); }
  r = await call('capture_responses', { action: 'save', index: 'all', save_as: 'xlsx', filename: 'inquiries', into: 'lists' });
  t = textOf(r);
  const inq = fs.existsSync(path.join(dl, 'lists', 'inquiries.xlsx')) ? readXlsx(fs.readFileSync(path.join(dl, 'lists', 'inquiries.xlsx')))[0].rows : [];
  check('the data behind a list that loads as you scroll becomes one spreadsheet', !r.isError && /Saved 150 rows/.test(t) && inq.length === 151 && inq[0].join(',') === 'n,date,family,source,grade,note' && new Set(inq.slice(1).map((row) => row.join('|'))).size === inq.length - 1, `${t}\n${inq.length}`);
  await call('capture_responses', { action: 'stop' });

  // ------------------------------------------------------------ several tabs, recipes
  await call('open_tab', { url: `${base}/reports` });
  t = textOf(await call('status'));
  check('with several tabs open, status says a job can use more than one', /more than one of these/.test(t) && (t.match(/^t\d+ /gm) || []).length >= 2, t);
  // A list in a tab the person has open, the work in another: the usual shape of a job with two sources.
  await browser.send('Target.createTarget', { url: `${base}/list` });
  const listTab = await (async () => { for (let i = 0; i < 40; i++) { const m = /^(t\d+) \(opened by the user[^\n]*\/list$/m.exec(textOf(await call('status'))); if (m) return m[1]; await sleep(150); } return ''; })();
  r = await call('read_table', { tab: listTab });
  t = textOf(r);
  const after = textOf(await call('status'));
  check('a list is read out of the person\'s tab without leaving the tab being worked in', !!listTab && !r.isError && /5 rows below the first, 3 columns/.test(t) && portal.listed.length === 5 && portal.listed.every((a) => t.includes(a.id) && t.includes(a.last)) && /without making it your current tab/.test(t) && new RegExp(`^t\\d+ \\(yours, current[^\\n]*/reports$`, 'm').test(after) && new RegExp(`^${listTab} \\(opened by the user\\)`, 'm').test(after), `${t}\n${after}`);
  check('the practice list keeps ids that start with a zero, and its people have files to fetch', portal.listed.some((a) => a.id.startsWith('0')) && portal.listed.every((a) => a.docs.length > 0), JSON.stringify(portal.listed.map((a) => [a.id, a.docs.length])));
  // ------------------------------------------------------------ a site that misbehaves
  {
    let pressed = 0;
    const odd = http.createServer((req, res) => {
      if (req.url === '/never.pdf') return; // never answers
      if (req.url === '/pressed') pressed++;
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(req.url === '/pressed' ? '<!doctype html><title>Elsewhere</title><p>Pressed.</p>' : '<!doctype html><title>Odd site</title><h1>Files</h1><table><tr><td>slow.pdf</td><td><a href="/never.pdf">Download</a></td></tr></table><p><button type="button" onclick="location.href=\'/pressed\'">Open</button> <a href="/record/save">Save</a></p>');
    });
    await new Promise((res) => odd.listen(0, '127.0.0.1', res));
    await call('open_tab', { url: `http://127.0.0.1:${odd.address().port}/` });
    const t0 = Date.now();
    r = await call('save_files', {});
    t = textOf(r);
    check('a file the site never sends is given up on, and the job moves on', /slow\.pdf: the site took too long to answer/.test(t) && Date.now() - t0 < 20000, `${Date.now() - t0} ms\n${t}`);
    check('a button that only says "Open", and a link that says "Save", are not taken for files', pressed === 0 && !/Open|Save:/.test(t.replace(/^Not saved.*$/m, '')) && /Not saved \(1\)/.test(t), `pressed ${pressed}\n${t}`);
    await call('close_tab', {});
    odd.closeAllConnections();
    odd.close();
  }

  r = await call('recipe', {});
  check('recipes are listed for Claude', !r.isError && /repeat-check/.test(textOf(r)) && /saved-reports/.test(textOf(r)), textOf(r));
  r = await call('recipe', { name: 'repeat-check' });
  check('and one can be read', !r.isError && /save_files/.test(textOf(r)) && /read_table/.test(textOf(r)), textOf(r).slice(0, 300));

  // ------------------------------------------------------------ a routine leaves a summary and a result
  writeRoutine({ name: 'new-files', sites: ['127.0.0.1'], mode: 'read', save_to: out, instructions: 'Save the new files for the six applicants.' });
  approveRoutine('new-files');
  const R = { id: 'data2', label: 'chat' };
  r = await call('start_routine', { name: 'new-files' }, R);
  check('a routine can be started from a conversation', !r.isError, textOf(r));
  await call('open_tab', { url: `${base}/applicants/${six[0].id}` }, R);
  r = await call('save_files', { into: folderFor(six[0]) }, R);
  check('inside a routine, files go to its own folder', /Saved 3 files/.test(textOf(r)) && fs.existsSync(path.join(out, folderFor(six[0]), 'Transcript.pdf')), textOf(r));
  r = await call('save_files', { into: folderFor(six[0]) }, R);
  check('and a routine remembers what it fetched without being told to', /nothing new|No new files|0 files/i.test(textOf(r)), textOf(r));
  r = await call('end_routine', { report: "**O'Brien, Zoë**: 3 new files.\n\nNobody else was checked." }, R);
  t = textOf(r);
  const summary = fs.readdirSync(out).find((f) => /^Summary .*\.html$/.test(f));
  const sumText = summary ? fs.readFileSync(path.join(out, summary), 'utf8') : '';
  check('ending it files a summary page with the report and the exact list of files', !r.isError && !!summary && sumText.includes('<strong>O&#39;Brien, Zoë</strong>') && sumText.includes('Files saved in this run (3)') && /href="O&#39;Brien[^"]*Transcript\.pdf"/.test(sumText), `${t}\n${sumText.slice(-900)}`);
  check('and tells Claude which files were saved', /Files saved in this run \(3\)/.test(t), t);
  const run2 = listRuns().find((x) => x.outcome && x.outcome.routine === 'new-files');
  check('the outcome is kept with the run for the panel', !!run2 && run2.outcome.ok === true && run2.outcome.files.length === 3 && run2.outcome.folder === path.join(out, folderFor(six[0])) && run2.outcome.summary === path.join(out, summary), JSON.stringify(run2 && run2.outcome).slice(0, 500));

  // two runs begun in the same minute: the folder names say the same minute, so only the moment each began tells them apart
  {
    const runsDir = path.join(home, 'runs');
    const mk = (id, started) => { const d = path.join(runsDir, `2031-01-06_0700_same-minute_${id}`); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ id, label: 'same-minute', started })); };
    mk('zz-first', '2031-01-06T12:00:05.000Z'); mk('aa-second', '2031-01-06T12:00:40.000Z');
    const order = listRuns().filter((x) => x.meta.label === 'same-minute').map((x) => x.meta.id);
    check('two runs begun in the same minute are kept in the order they happened', order.join(' ') === 'zz-first aa-second' && listRuns().slice(-1)[0].meta.id === 'aa-second', order.join(' '));
    for (const id of ['zz-first', 'aa-second']) fs.rmSync(path.join(runsDir, `2031-01-06_0700_same-minute_${id}`), { recursive: true, force: true });
  }

  // ------------------------------------------------------------ the practice site that comes with Tandem
  r = await runCli(['practice']);
  t = textOf(await call('status'));
  check('`tandem practice` opens the practice site in a tab of the person\'s own', r.status === 0 && /password: practice/.test(r.stdout) && /opened by the user\): Sign in · Practice Academy/.test(t), `${r.stdout}\n${r.stderr}\n${t}`);

  // ------------------------------------------------------------ the same tools with Tandem inside the Claude app
  // (a Mac with the Claude app and no Node.js: the tool server runs the browser itself, and
  // one stray rejected promise there would end it)
  try { browser.close(); } catch {}
  await rpcOnce('stop');
  for (let i = 0; i < 50 && (await isRunning()); i++) await sleep(100);
  await sleep(1200);
  E = appClient({ TANDEM_SESSION: 'Claude app', TANDEM_NODE: '' });
  await E.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'app', version: '0' } });
  r = await E.call('open_tab', { url: `${base}/list` });
  check('inside the Claude app, with no separate Node, a page opens', !r.isError && /Students to fetch/.test(textOf(r)), textOf(r));
  const port2 = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n')[0]; // a new browser, a new port
  const b2 = await Cdp.connect((await (await fetch(`http://127.0.0.1:${port2}/json/version`)).json()).webSocketDebuggerUrl);
  await b2.send('Storage.setCookies', { cookies: [{ name: 'sid', value: portal.signIn(), domain: '127.0.0.1', path: '/', httpOnly: true }] });
  r = await E.call('read_table', {});
  t = textOf(r);
  check('there the list is read from its tab', !r.isError && /5 rows below the first, 3 columns/.test(t) && portal.listed.every((a) => t.includes(a.id)), t);
  const wanted = portal.listed.reduce((n, a) => n + a.docs.length, 0);
  r = await E.call('save_files', { pages: portal.listed.map((a) => ({ url: `${base}/applicants/${a.id}`, into: `From the app/${folderFor(a)}`, list: `app-${a.id}` })) });
  t = textOf(r);
  const got = portal.listed.reduce((n, a) => { const dir = path.join(dl, 'From the app', folderFor(a)); return n + (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !f.startsWith('.')).length : 0); }, 0);
  check('and every file of the people on it is fetched, each into its folder inside the one asked for', !r.isError && new RegExp(`Went through 5 of 5 pages: ${wanted} files saved, 0 not saved`).test(t) && got === wanted && t.includes(`• ${path.join('From the app', folderFor(portal.listed[0]))} (page `), `${got} of ${wanted}\n${t}`);
  r = await E.call('navigate', { url: `${base}/applicants` });
  r = await E.call('collect_pages', { extract: { kind: 'table' }, filename: 'from-the-app', into: 'lists' });
  const appSheet = path.join(dl, 'lists', 'from-the-app.xlsx');
  check('a table over several pages is collected into a spreadsheet', !r.isError && /Collected 60 rows from 3 pages/.test(textOf(r)) && fs.existsSync(appSheet) && readXlsx(fs.readFileSync(appSheet))[0].rows.length === 61, textOf(r));
  {
    const odd = http.createServer((req, res) => {
      if (req.url === '/never.pdf') return; // never answers
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><title>Odd site</title><h1>Files</h1><table><tr><td>slow.pdf</td><td><a href="/never.pdf">Download</a></td></tr></table>');
    });
    await new Promise((res) => odd.listen(0, '127.0.0.1', res));
    await E.call('open_tab', { url: `http://127.0.0.1:${odd.address().port}/` });
    r = await E.call('save_files', {});
    await E.call('close_tab', {});
    odd.closeAllConnections();
    odd.close();
    await sleep(1500); // time for anything left dangling to surface
    check('a file that never arrives is given up on there too, and nothing is left to bring the app\'s server down', /slow\.pdf: the site took too long to answer/.test(textOf(r)) && E.fatal.length === 0 && E.alive(), `${textOf(r)}\n${E.fatal.join(' | ')}`);
  }
  r = await E.call('status');
  check('the tool server is still answering afterwards', !r.isError && /Claude may drive the browser/.test(textOf(r)) && E.fatal.length === 0, `${textOf(r)}\n${E.fatal.join(' | ')}`);
  try { b2.close(); } catch {}
} catch (e) {
  check('test run', false, e.stack);
} finally {
  try { browser.close(); } catch {}
  try { await rpcOnce('stop'); } catch {}
  for (let i = 0; i < 80 && (await isRunning()); i++) await sleep(100);
  await sleep(800);
  if (E) E.kill(); // only now: when it hosts the browser itself, ending it sooner leaves that browser open
  await portal.close();
  fs.rmSync(out, { recursive: true, force: true });
  if (!failed && !process.env.KEEP) fs.rmSync(home, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failed ? 1 : 0);
}
