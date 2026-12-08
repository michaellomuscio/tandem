// Finds the two programs Tandem leans on but does not ship: Node (to run its own scripts)
// and Claude Code (for the panel's terminal and for routines that run by themselves).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

function onPath(name) {
  const dirs = [
    ...(process.env.PATH || '').split(':'),
    path.join(os.homedir(), '.local', 'bin'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
    '/opt/local/bin',
    path.join(os.homedir(), '.volta', 'bin'),
  ].filter(Boolean);
  for (const d of dirs) {
    const p = path.join(d, name);
    if (isFile(p)) return p;
  }
  return '';
}

function newest(dir) {
  try { return fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).reverse(); } catch { return []; }
}

let nodeCache;
// A Node that can run Tandem's scripts. Inside the Claude app this process is the app's own
// built-in runtime, which cannot be started again from outside, so a separately installed
// Node is looked for. '' means there is none.
export function findNode() {
  if (nodeCache !== undefined) return nodeCache;
  if (process.env.TANDEM_NODE !== undefined) return (nodeCache = process.env.TANDEM_NODE);
  if (!process.versions.electron) return (nodeCache = process.execPath);
  const tries = [onPath('node')];
  const nvm = path.join(os.homedir(), '.nvm', 'versions', 'node');
  for (const v of newest(nvm)) tries.push(path.join(nvm, v, 'bin', 'node'));
  for (const p of tries.filter(Boolean)) {
    try {
      const v = execFileSync(p, ['-v'], { encoding: 'utf8', timeout: 4000 }).trim();
      if (Number((/^v(\d+)/.exec(v) || [])[1]) >= 22) return (nodeCache = p);
    } catch {}
  }
  return (nodeCache = '');
}

let claudeCache = null;
// Claude Code: the one on the PATH, or else the copy the Claude app keeps for itself.
export function findClaude() {
  if (claudeCache && Date.now() - claudeCache.at < 60000) return claudeCache.value;
  let value = { path: '', via: '' };
  if (process.env.TANDEM_CLAUDE !== undefined) value = { path: process.env.TANDEM_CLAUDE, via: process.env.TANDEM_CLAUDE ? 'set' : '' };
  else {
    const p = onPath('claude');
    if (p) value = { path: p, via: 'path' };
    else {
      const base = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code');
      outer: for (const ver of newest(base)) {
        for (const build of newest(path.join(base, ver))) {
          const bin = path.join(base, ver, build, 'claude.app', 'Contents', 'MacOS', 'claude');
          if (isFile(bin)) { value = { path: bin, via: 'app' }; break outer; }
        }
      }
    }
  }
  claudeCache = { at: Date.now(), value };
  return value;
}

export const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
