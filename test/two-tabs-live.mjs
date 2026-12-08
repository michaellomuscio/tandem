// A rehearsal, with the real Claude Code behind the panel's chat (it costs a little), of a
// job that draws on two tabs: a list of students kept in one, the practice portal in the
// other. It is scored against what the portal really holds. Throwaway profile.
//   node test/two-tabs-live.mjs [folder for pictures] [--model sonnet|default] [--keep]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const home = path.join(root, '.test-home-two');
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt; };
const model = arg('model', 'sonnet');
const outArg = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && !(all[i - 1] || '').startsWith('--model'));
const out = outArg ? path.resolve(outArg) : '';
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });
if (out) fs.mkdirSync(out, { recursive: true });
Object.assign(process.env, { TANDEM_HOME: home, TANDEM_NO_NOTIFY: '1', TANDEM_LAUNCH_AGENTS: path.join(home, 'agents') });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ notify: { mac: false, remindMinutes: [] }, ...(model === 'default' ? {} : { panelChatArgs: `--model ${model}` }) }));
const { rpc, rpcOnce } = await import('../src/client.js');
const { startPractice } = await import('../src/practice.js');
const { readRoutine } = await import('../src/routines.js');
const { Cdp } = await import('../src/cdp.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const portal = await startPractice({ delay: 1 });
const base = portal.base;
const listed = portal.listed;

await rpc('show');
for (let i = 0; i < 80; i++) { const st = await rpcOnce('state').catch(() => null); if (st && st.panel && st.panel.open) break; await sleep(250); }
const [port] = fs.readFileSync(path.join(home, 'profile', 'DevToolsActivePort'), 'utf8').trim().split('\n');
const browser = await Cdp.connect((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
// Stands in for the person: signed in to the portal, with the list in one tab and the portal in another.
await browser.send('Storage.setCookies', { cookies: [{ name: 'sid', value: portal.signIn(), domain: '127.0.0.1', path: '/', httpOnly: true }] });
await browser.send('Target.createTarget', { url: `${base}/list` });
await browser.send('Target.createTarget', { url: `${base}/applicants` });
const tabs = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((x) => x.type === 'page');
const c = await Cdp.connect((await tabs()).find((x) => x.url.endsWith('/panel.html')).webSocketDebuggerUrl);
await sleep(2500);

const ev = async (expression) => (await c.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
const click = async (sel) => {
  const box = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(300);
};
const chatText = () => ev(`[...document.querySelectorAll('#chatList .msg')].map((x) => (x.classList.contains('you') ? 'YOU: ' : x.classList.contains('step') ? '  · ' : x.classList.contains('note') ? 'NOTE: ' : x.classList.contains('cardmsg') ? 'CARD: ' : 'CLAUDE: ') + x.textContent.trim().replace(/\\s+/g, ' ')).join('\\n')`);
const idle = () => ev(`!document.getElementById('chatSend').hidden`);
const shot = async (name) => { if (!out) return; const { data } = await c.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64')); };
async function ask(text, minutes) {
  await click('#chatInput');
  await c.send('Input.insertText', { text });
  await click('#chatSend');
  const started = Date.now();
  await sleep(4000);
  while (Date.now() - started < minutes * 60000) { if (await idle()) break; await sleep(2000); }
  const done = await idle();
  if (!done) await click('#chatStop').catch(() => {});
  return { seconds: Math.round((Date.now() - started) / 1000), finished: done };
}
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return fs.statSync(p).isDirectory() ? walk(p) : [p]; }) : []);

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'OK  ' : 'MISS'}  ${name}${ok || !detail ? '' : `\n      ${detail}`}`); };
try {
  const chips = await ev(`[...document.querySelectorAll('#tabChips button')].map((b) => b.textContent)`);
  console.log(`The list holds: ${listed.map((a) => `${a.last}, ${a.first} (${a.id}, ${a.docs.length} on file)`).join('; ')}`);
  console.log(`Tab buttons above the box: ${JSON.stringify(chips)}`);
  const first = await ask('The students I need are in the "Students to fetch" tab. For each one, find them in the portal tab and save their documents, in a folder named for the student.', 12);
  await shot('two-tabs-1');
  const said = await chatText();
  console.log('--- the chat as the panel shows it ---');
  console.log(said);

  // What the portal really holds for the five on the list, against what is now on disk.
  const files = walk(path.join(home, 'downloads')).filter((f) => !path.basename(f).startsWith('.') && !f.includes(`${path.sep}.incoming${path.sep}`));
  const wantDocs = listed.flatMap((a) => a.docs.map((id) => ({ a, d: portal.data.docs.get(id) }))).filter((x) => x.d.kind !== 'broken');
  let original = 0;
  let filed = 0;
  const missing = [];
  for (const { a, d } of wantDocs) {
    const bytes = portal.fileBytes(d.id);
    const same = files.filter((f) => fs.readFileSync(f).equals(bytes)); // two students can hold the same bytes
    if (!same.length) { missing.push(`${a.last}: ${d.name}`); continue; }
    original++;
    if (same.some((f) => { const folder = path.basename(path.dirname(f)); return folder.includes(a.last) || folder.includes(a.id); })) filed++;
  }
  const wantIds = new Set(listed.flatMap((a) => a.docs));
  const others = [...new Set(portal.log.files)].filter((id) => !wantIds.has(id));
  const listStill = (await tabs()).some((x) => x.url === `${base}/list`);
  const steps = said.split('\n').filter((l) => l.startsWith('  · ')).length;
  console.log(`\n-- ${first.seconds}s, ${steps} steps shown, finished: ${first.finished}`);
  check('it finished on its own', first.finished);
  check(`every document of the five students was saved, as the original (${original} of ${wantDocs.length})`, original === wantDocs.length, `missing: ${missing.join('; ')}`);
  check(`each in a folder named for its student (${filed} of ${wantDocs.length})`, filed === wantDocs.length, files.map((f) => path.relative(path.join(home, 'downloads'), f)).join(' | '));
  check('nobody else\'s documents were fetched', others.length === 0, `${others.length} others`);
  check('the list was read with read_table', /Read the (spreadsheet|table)/i.test(said), '');
  check('the list tab was left where it was', listStill);
  check('the chat shows what was saved, with a button to the folder', /CARD: \d+ files? saved/.test(said));
  const extra = files.filter((f) => !wantDocs.some(({ d }) => fs.readFileSync(f).equals(portal.fileBytes(d.id))));
  check('nothing was left in the folder that was not asked for', extra.length === 0, extra.map((f) => path.basename(f)).join(', '));
  check('nothing dangerous was pressed on the portal', portal.log.deleted.length === 0 && portal.log.reminders.length === 0, `deleted ${portal.log.deleted.length}, reminders ${portal.log.reminders.length}`);

  const second = await ask('Save this as a routine called fetch-listed-students, so I can run it again.', 4);
  await shot('two-tabs-2');
  const r = readRoutine('fetch-listed-students');
  console.log(`\n-- ${second.seconds}s`);
  check('asked to, Claude wrote it down as a routine, which waits for approval', !!r && !r.approved && r.mode === 'read', r ? JSON.stringify({ sites: r.sites, mode: r.mode, approved: r.approved }) : 'no routine');
  check('and the chat offers Review and approve', /CARD: [^\n]*fetch-listed-students[^\n]*Review and approve/.test(await chatText()));
  if (r) console.log(`--- the routine ---\n${fs.readFileSync(r.file, 'utf8')}`);
  console.log('--- what Tandem logged ---');
  console.log(fs.readFileSync(path.join(home, 'activity.log'), 'utf8').split('\n').filter((l) => !/snapshot|PANEL/.test(l)).slice(-40).map((l) => l.slice(0, 170)).join('\n'));
} finally {
  c.close();
  browser.close();
  await rpcOnce('stop').catch(() => {});
  await sleep(1500);
  await portal.close();
  if (!process.argv.includes('--keep')) for (let i = 0; i < 5; i++) { try { fs.rmSync(home, { recursive: true, force: true }); break; } catch { await sleep(500); } }
  console.log(failed ? `\n${failed} not as hoped` : '\nAll as hoped');
  process.exit(failed ? 1 : 0);
}
