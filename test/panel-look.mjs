// Pictures of the Tandem panel in each of its states, on a throwaway profile, with the
// practice site as the page being worked on. No model is called.
//   node test/panel-look.mjs <folder for the pictures>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.resolve(process.argv[2] || path.join(root, 'test-out-look', 'pictures'));
const home = path.join(root, '.test-home-look');
const saved = path.join(root, 'test-out-look', 'Applicant files'); // a routine's folder may not be hidden
fs.rmSync(home, { recursive: true, force: true });
fs.rmSync(saved, { recursive: true, force: true });
fs.mkdirSync(path.join(home, 'routines'), { recursive: true });
fs.mkdirSync(out, { recursive: true });
Object.assign(process.env, { TANDEM_HOME: home, TANDEM_NO_NOTIFY: '1', TANDEM_LAUNCH_AGENTS: path.join(home, 'agents'), TANDEM_CLAUDE: path.join(root, 'test', 'fake-claude.sh'), TANDEM_TEST_FOLDER: saved });

const { rpc, rpcOnce, isRunning } = await import('../src/client.js');
const { approveRoutine } = await import('../src/routines.js');
const { startPractice } = await import('../src/practice.js');
const { Cdp } = await import('../src/cdp.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const portal = await startPractice({ delay: 0.3 });
const base = portal.base;

let c = null;
let browser = null;
async function connect() {
  await rpc('show');
  let st;
  for (let i = 0; i < 60; i++) { st = await rpcOnce('state'); if (st.panel && st.panel.open) break; await sleep(250); }
  if (!st.panel.open) { console.log('the panel did not open'); await rpcOnce('stop'); process.exit(1); }
  const [port] = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n');
  browser = await Cdp.connect((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  c = await Cdp.connect(targets.find((x) => x.url.endsWith('/panel.html')).webSocketDebuggerUrl);
  for (let i = 0; i < 40 && !(await ev('!!state')); i++) await sleep(200);
}
const ev = async (expression) => (await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
const click = async (sel) => {
  const box = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (!box) throw new Error('not found: ' + sel);
  for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(350);
};
const clickText = async (text, scope = 'body') => {
  const ok = await ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button, ' + scope + ' a')})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)}) && x.getClientRects().length); if (!b) return ''; b.id = b.id || 'look' + Math.random().toString(36).slice(2, 8); return b.id; })()`);
  if (!ok) throw new Error('no button: ' + text);
  await click('#' + ok);
};
const shot = async (name) => {
  const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64'));
  console.log('saved', name);
};
const call = (tool, args, session) => rpc('call', { tool, args, session });
const textOf = (r) => (r && r.content ? r.content.map((x) => x.text || '').join('\n') : '');

// ---------------------------------------------------------------- someone new
await connect();
await sleep(1500);
console.log('size', await ev('innerWidth + "x" + innerHeight'));
await shot('01-new-here');
// The same first screen on a Mac that has only the Claude app (no Claude Code to chat with here).
await ev(`chatAll({ items: [], busy: false, blocked: 'To chat right here in the panel instead, install Claude Code (claude.com/claude-code) and sign in once. It was not found on this Mac.' })`);
await sleep(300);
await shot('01b-new-here-with-only-the-claude-app');
c.close(); browser.close();
await rpcOnce('stop');
for (let i = 0; i < 60 && (await isRunning()); i++) await sleep(100);
await sleep(1200);

// ---------------------------------------------------------------- in use
const six = portal.data.applicants.slice(0, 6);
fs.writeFileSync(path.join(home, 'routines', 'new-applicant-files.md'), `---\nsites: 127.0.0.1, docs.google.com\nmode: read\nsave_to: ${saved}\nrecipe: repeat-check\n---\nThe list of applicants is in the Google Sheet "Applicants to fetch". For each one, open\ntheir page on the admissions portal and save any document that was not there last time,\nin a folder named "Last, First (ID)". Finish with a summary: who had new documents and\nwhat they were, and who had none.\n`);
fs.writeFileSync(path.join(home, 'routines', 'morning-reports.md'), `---\nsites: 127.0.0.1\nmode: read\nallow: Run, Export, CSV file\nsave_to: ${saved}\n---\nRun the reports "Applicants pending review" and "Documents received" and export each one.\n`);
approveRoutine('new-applicant-files');
fs.writeFileSync(path.join(home, 'sites.json'), JSON.stringify({ sites: { 'Admissions portal': { url: `${base}/applicants`, marker: 'Sign out', status: 'signed in', checked: new Date().toISOString() }, 'Billing site': { url: 'https://billing.example.com/', marker: '', status: 'needs sign-in', checked: new Date().toISOString() } } }));
fs.writeFileSync(path.join(home, 'panel-chat.json'), JSON.stringify({ sessionId: '', items: [
  { role: 'you', text: 'The list of students and their ids is in the tab "Applicants · Practice Academy". For each of the first six, open their page and save their documents, in a folder named for the student.' },
  { role: 'step', text: 'Read the list', state: 'ok', note: 'The table on “Applicants · Practice Academy”: 25 rows below the first, 6 columns.' },
  { role: 'step', text: 'Fetched the files from 6 pages', state: 'ok', note: 'Went through 6 of 6 pages: 11 files saved, 1 not saved, 0 fetched before and skipped.' },
  { role: 'claude', text: 'Done. I saved **11 documents** for the six students, each in a folder named for the student.\n\n- One could not be fetched: Priya Haddad\'s "Test scores.pdf" (the site answered with an error). I left it, so the next run tries again.\n- Amara Okafor has no documents yet.\n\nWould you like this saved as a routine, so it can run each morning and bring only what is new?' },
  { role: 'files', text: '11 files saved in Applicant files', count: 11, folder: saved, names: ['Report card 2025-26.pdf', 'Transcript.pdf', 'Birth certificate.pdf'] },
  { role: 'you', text: 'Yes. Call it morning-reports... no wait, that is the other job. Save the reports job too.' },
  { role: 'step', text: 'Wrote the routine "morning-reports"', state: 'ok' },
  { role: 'routine', name: 'morning-reports', text: 'Claude wrote the routine "morning-reports". It will not run until you have read it and approved it.' },
] }), { mode: 0o600 });

await connect();
await browser.send('Storage.setCookies', { cookies: [{ name: 'sid', value: portal.signIn(), domain: '127.0.0.1', path: '/', httpOnly: true }] });
// The person's own two tabs: the list, and a report.
await browser.send('Target.createTarget', { url: `${base}/applicants` });
await browser.send('Target.createTarget', { url: `${base}/reports/101` });
// A routine run, started from a conversation, that really fetches the files.
const R = { id: 'look0002', label: 'Claude app' };
await call('start_routine', { name: 'new-applicant-files' }, R);
const pages = six.map((a) => ({ url: `${base}/applicants/${a.id}`, into: `${a.last}, ${a.first} (${a.id})`, list: a.id }));
console.log(textOf(await call('save_files', { pages }, R)).split('\n')[0]);
await call('end_routine', { report: "**New documents for 5 of 6 applicants.**\n\n- O'Brien, Zoë: Transcript, Recommendation (English teacher), Passport photo\n- Núñez, Mateo: Transcript, Essay\n- Lindqvist, Lucas: Transcript, Recommendation (Math teacher), Financial aid form, Report card\n- Haddad, Priya: Transcript. \"Test scores.pdf\" could not be fetched (the site answered with an error); it will be tried again next time.\n- St. James, Jonah: Birth certificate\n- Okafor, Amara: nothing yet" }, R);
await sleep(4500); // the panel's slower parts refresh every few seconds

await click('[data-tab="claude"]');
await sleep(600);
await ev(`document.getElementById('chatScroll').scrollTop = 0`);
await shot('02-chat-a-job-with-two-tabs');
await ev(`document.getElementById('chatScroll').scrollTop = 1e6`);
await shot('03-chat-files-and-routine-cards');
await click('#modeTerm');
await sleep(1500);
await shot('04-terminal');
await click('#modeChat');
await click('[data-tab="routines"]');
await sleep(400);
await shot('05-routines');
await clickText('Review and approve', '#routineList');
await sleep(500);
await shot('06-review-routine');
await clickText('Close', '#sheetButtons');
await click('#routineNew');
await sleep(400);
await shot('07-write-a-routine');
await clickText('Cancel', '#sheetButtons');
await clickText('Run now', '#routineList');
await sleep(900);
await shot('08-routine-running');
await sleep(2500);
await ev(`document.getElementById('tab-routines').scrollTop = 1e6`);
await shot('09-routine-finished');
await click('[data-tab="sites"]');
await shot('10-sites');
await click('[data-tab="activity"]');
await sleep(4200);
await shot('11-results');
await click('[data-tab="help"]');
await shot('12-help');
await click('#btnTake');
await sleep(600);
await shot('13-you-have-control');
const summary = fs.readdirSync(saved).find((f) => f.startsWith('Summary'));
console.log('summary page:', summary ? path.join(saved, summary) : '(none)');
c.close(); browser.close();
if (!process.env.KEEP) { await rpcOnce('stop'); await sleep(1200); }
await portal.close();
process.exit(0);
