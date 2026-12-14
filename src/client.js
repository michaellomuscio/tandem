// Talks to the daemon over its private socket, starting the daemon when it is not running.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOME, SOCK, DAEMON_LOG } from './paths.js';
import { findNode } from './where.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function rpcOnce(method, params = {}, timeoutMs = 330000, options = {}) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ method, params });
    const req = http.request(
      { socketPath: SOCK, path: '/rpc', method: 'POST', signal: options.signal, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('error', reject);
        res.on('data', (c) => {
          data += c;
          // Only a call with a live approval form has intermediate lines.
          // The last, unterminated JSON value is the normal tool result.
          if (res.headers['content-type'] !== 'application/x-ndjson') return;
          let end;
          while ((end = data.indexOf('\n')) >= 0) {
            const line = data.slice(0, end);
            data = data.slice(end + 1);
            try { options.onApproval?.(JSON.parse(line).prompt); }
            catch { req.destroy(new Error('Invalid approval message from Tandem')); return; }
          }
        });
        res.on('end', () => {
          try { resolve(JSON.parse(data)); } catch (e) { reject(new Error('Bad reply from the Tandem daemon')); }
        });
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('The Tandem daemon did not answer in time')));
    req.on('error', reject);
    req.end(body);
  });
}

export async function isRunning() {
  try { await rpcOnce('ping', {}, 1500); return true; } catch { return false; }
}

let embeddedStart = null;

export async function ensureDaemon() {
  if (await isRunning()) return;
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const node = findNode();
  if (!node) {
    // No Node on this Mac to run the daemon as its own program (we are inside the Claude
    // app's runtime): run it inside this process instead. It lasts as long as the app does;
    // the browser window and its sign-ins outlive it.
    if (!embeddedStart) embeddedStart = import('./daemon.js');
    const mod = await embeddedStart;
    await mod.startDaemon({ embedded: true });
    return;
  }
  const log = fs.openSync(DAEMON_LOG, 'a', 0o600);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(node, [path.join(here, 'daemon.js')], {
    detached: true,
    stdio: ['ignore', log, log],
    env,
  });
  child.unref();
  fs.closeSync(log);
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
    if (await isRunning()) return;
  }
  throw new Error(`The Tandem daemon did not start. See ${DAEMON_LOG}`);
}

export async function rpc(method, params = {}, timeoutMs, options = {}) {
  await ensureDaemon();
  options.signal?.throwIfAborted();
  return rpcOnce(method, params, timeoutMs, options);
}
