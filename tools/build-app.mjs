// Builds the Claude desktop app version of Tandem: one file the app installs when it is
// double-clicked (dist/Tandem-<version>.mcpb). It carries everything it needs; nothing is
// downloaded when it is installed. No personal data goes in.
//   node tools/build-app.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const stage = path.join(root, 'dist', 'app-stage');
const out = path.join(root, 'dist', `Tandem-${pkg.version}.mcpb`);
fs.rmSync(stage, { recursive: true, force: true });
fs.rmSync(out, { force: true });
fs.mkdirSync(stage, { recursive: true });

const copy = (rel, to = rel) => fs.cpSync(path.join(root, rel), path.join(stage, to), { recursive: true, filter: (src) => !src.endsWith('.DS_Store') });
for (const dir of ['src', 'bin', 'extension', 'recipes', 'examples']) copy(dir);
// The README is the project's web page (its pictures are not in this file), so it stays out.
for (const file of ['MANUAL.md', 'SETUP.md', 'OPENAI.md', 'LICENSE']) copy(file);
copy('extension/icons/icon256.png', 'icon.png');
copy('node_modules/playwright-core');
fs.rmSync(path.join(stage, 'node_modules/playwright-core/types'), { recursive: true, force: true });
// The terminal component: only what runs on a Mac.
for (const part of ['package.json', 'LICENSE', 'lib', 'prebuilds/darwin-arm64', 'prebuilds/darwin-x64']) copy(`node_modules/node-pty/${part}`);
for (const arch of ['darwin-arm64', 'darwin-x64']) fs.chmodSync(path.join(stage, 'node_modules/node-pty/prebuilds', arch, 'spawn-helper'), 0o755);
fs.chmodSync(path.join(stage, 'bin/tandem.js'), 0o755);
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, private: true, description: pkg.description, type: 'module', bin: pkg.bin, dependencies: pkg.dependencies }, null, 2) + '\n');

// The tool list comes from the server itself, so the two can never disagree.
const tools = await new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [path.join(stage, 'src/mcp.js')], { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  p.stdout.on('data', (d) => {
    buf += d;
    const line = buf.split('\n').find((l) => l.includes('"tools"'));
    if (line) { p.kill(); resolve(JSON.parse(line).result.tools); }
  });
  p.on('error', reject);
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) + '\n');
  setTimeout(() => reject(new Error('the server did not list its tools')), 10000);
});
const short = (d) => { const s = String(d).split(/(?<=\.)\s/)[0]; return s.length > 160 ? s.slice(0, 157) + '…' : s; };

const manifest = {
  manifest_version: '0.3',
  name: 'tandem',
  display_name: 'Tandem Browser',
  version: pkg.version,
  description: 'A browser on this Mac that Claude can drive for you: it keeps your sign-ins, you can watch and take over, and jobs you teach it once can run without asking at every step.',
  long_description:
    'Tandem opens its own Google Chrome window, separate from your everyday browser. You sign in to your sites there once; Claude then does jobs in them for you: saving the documents for a list of people, running and exporting saved reports, collecting tables into a spreadsheet, checking and searching. The list can come from a second tab, such as a Google Sheet.\n\n' +
    'You stay in charge. A panel at the side of the window shows what Claude is doing, with Take over, Approve and Deny. Claude never types a password or a one-time code and never answers an "are you human" check: those are handed to you.\n\n' +
    'Routines are jobs you teach once. You read what a routine may do and approve it once, in the panel; after that, "Run my routine" does the whole job without stopping to ask at each step, fetches only what is new, and leaves a summary with the files.\n\n' +
    'To try it where nothing is real, press "open the practice site" in the Tandem panel: a stand-in school portal with made-up applicants, documents and reports.\n\n' +
    'Everything runs on this Mac. Requires Google Chrome.\n\n' +
    'Tandem is free and open source (MIT License), a project of Lomuscio Labs LLC. By using it you agree to the disclaimer and terms of use at https://michaellomuscio.github.io/tandem/#terms',
  // Shown as "Made by" in the Claude app. The app files an installed extension under local.mcpb.<author>.<name>
  // (seen: local.mcpb.lomuscio-labs.tandem), so changing this name or `name` above makes the next file install as a
  // second extension beside the old one. The README's "How do I update Tandem?" tells people what to do then.
  author: { name: 'Lomuscio Labs LLC' },
  homepage: 'https://michaellomuscio.github.io/tandem/',
  documentation: 'https://github.com/michaellomuscio/tandem#readme',
  repository: { type: 'git', url: 'https://github.com/michaellomuscio/tandem' },
  license: 'MIT',
  icon: 'icon.png',
  keywords: ['browser', 'automation', 'downloads', 'routines'],
  server: {
    type: 'node',
    entry_point: 'src/mcp.js',
    mcp_config: { command: 'node', args: ['${__dirname}/src/mcp.js'], env: { TANDEM_SESSION: 'Claude app' } },
  },
  tools: tools.map((t) => ({ name: t.name, description: short(t.description) })),
  compatibility: { platforms: ['darwin'], runtimes: { node: '>=22.0.0' } },
};
fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

execFileSync('zip', ['-qr', '-X', out, '.'], { cwd: stage });
const mb = (fs.statSync(out).size / 1048576).toFixed(1);
console.log(`${out}  (${mb} MB, ${tools.length} tools)`);
if (!process.env.KEEP_STAGE) fs.rmSync(stage, { recursive: true, force: true });
