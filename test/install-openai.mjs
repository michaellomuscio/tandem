// Run the actual installer against throwaway Mac directories and stand-in CLIs.
// No installed Codex, Claude, Chrome, network access or real config is needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'Tandem install ')));
const bin = path.join(home, '.local', 'bin');
const root = path.join(home, 'Tandem & tools');
const script = path.join(root, 'tools/connect-openai.mjs');
const server = path.join(root, 'src/openai.js');
const log = path.join(home, 'calls');
const env = { HOME: home, PATH: bin + ':/usr/bin:/bin', TANDEM_CHROME: process.execPath };
function run(args, extra = {}, status = 0) {
  fs.writeFileSync(log, '');
  const r = spawnSync('/bin/sh', [path.join(root, 'install.sh'), ...args], {
    cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, ...extra },
  });
  assert.equal(r.status, status, r.stdout + r.stderr);
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return { calls, output: r.stdout + r.stderr };
}
function stub(name, code) {
  fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + code + '\n', { mode: 0o755 });
}

try {
  for (const dir of [bin, root + '/tools', root + '/bin', root + '/src']) fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(new URL('../install.sh', import.meta.url), root + '/install.sh');
  fs.copyFileSync(new URL('../tools/connect-openai.mjs', import.meta.url), script);
  fs.writeFileSync(root + '/bin/tandem.js', '');
  fs.writeFileSync(server, '');
  fs.symlinkSync(process.execPath, bin + '/node');
  stub('uname', 'echo Darwin');
  stub('npm', 'exit 0');
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env node
const args = process.argv.slice(2);
require('node:fs').appendFileSync(process.env.HOME + '/calls', JSON.stringify(['${name}', ...args]) + '\\n');
if (args[1] === 'get') process.exit(process.env.REGISTERED ? 0 : 1);
if (args[1] === 'list') console.log(process.env.SERVERS || '[]');
if (args[1] === process.env.FAIL) process.exit(1);
`, { mode: 0o755 });
  }

  const claude = [['claude', 'mcp', 'get', 'tandem'], ['claude', 'mcp', 'add', '--scope', 'user', 'tandem', '--', 'node', root + '/src/mcp.js']];
  const list = ['codex', 'mcp', 'list', '--json'];
  const openai = [list, ['codex', 'mcp', 'add', 'tandem', '--', process.execPath, server]];
  assert.deepEqual(run([]).calls, claude);
  assert.deepEqual(run(['--both']).calls, [...claude, ...openai]);
  assert.deepEqual(run(['--both'], { TANDEM_SKIP_CLAUDE: '1' }).calls, openai);
  assert.deepEqual(run(['--openai']).calls, openai);
  fs.renameSync(bin + '/tandem', bin + '/original-link');
  stub('tandem', 'echo existing');
  const separate = run(['--openai']);
  assert.match(separate.output, /Kept the existing tandem command/);
  assert.match(fs.readFileSync(bin + '/tandem', 'utf8'), /echo existing/);
  fs.renameSync(bin + '/original-link', bin + '/tandem');
  assert.deepEqual(run(['--unknown'], {}, 1).calls, []);
  assert.deepEqual(run(['--both', '--openai'], {}, 1).calls, []);
  assert.deepEqual(run(['--help']).calls, []);

  const transport = { type: 'stdio', command: process.execPath, args: [server] };
  const existing = { name: 'tandem', transport, enabled: false, tool_timeout_sec: 500 };
  const reinstall = run(['--both'], { SERVERS: JSON.stringify([existing]), REGISTERED: '1' });
  assert.deepEqual(reinstall.calls, [claude[0], list]);
  assert.match(reinstall.output, /Enable tandem/);
  const conflict = { name: 'tandem', transport: { ...transport, args: ['/other'], env: { SECRET: 'PRIVATE' } } };
  for (const extra of [{ SERVERS: JSON.stringify([conflict]) }, { SERVERS: 'bad JSON' }, { SERVERS: '[{}]' }, { FAIL: 'list' }]) {
    const failed = run(['--openai'], extra, 1);
    assert.deepEqual(failed.calls, [list]);
    assert.doesNotMatch(failed.output, /PRIVATE/);
  }
  assert.deepEqual(run(['--openai'], { FAIL: 'add' }, 1).calls, openai);

  // No Codex CLI. The desktop setup should show absolute paths, even from another folder.
  fs.renameSync(bin + '/codex', bin + '/codex.off');
  const manual = spawnSync(process.execPath, [script], { cwd: home, env: { ...env, PATH: bin }, encoding: 'utf8' });
  assert.equal(manual.status, 0);
  for (const s of ['STDIO', 'MCP servers', process.execPath, server, '1300']) assert.ok(manual.stdout.includes(s), s);
  console.log('PASS  Mac installer, Claude compatibility, Codex registration, conflicts and manual desktop setup');
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
