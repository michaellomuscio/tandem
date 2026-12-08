// A stand-in for the way the Claude desktop app runs an extension in its built-in runtime
// (copied from how the app itself does it): the server's stdin and stdout are not real
// pipes but messages, a stray rejected promise is fatal, and there is no separate Node to
// start. Used by the tests; messages travel over the parent's IPC channel.
//   forked with: [entry point]
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const entry = process.argv[2];
const post = (m) => { try { process.send(m); } catch {} };
process.on('uncaughtException', (e) => { post({ type: 'fatal-error', kind: 'uncaughtException', message: String(e && e.message) }); setImmediate(() => process.exit(1)); });
process.on('unhandledRejection', (e) => { post({ type: 'fatal-error', kind: 'unhandledRejection', message: String(e && e.message) }); setImmediate(() => process.exit(1)); });

process.stdout.write = function (chunk, a, b) {
  const s = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
  if (s.length) post({ type: 'stdout', content: s });
  const cb = typeof a === 'function' ? a : b;
  if (cb) process.nextTick(cb);
  return true;
};
const fake = new Readable({ read() {} });
for (const k of ['read', 'push', 'unshift', 'pause', 'resume', 'pipe', 'unpipe', 'on', 'once', 'removeListener', 'removeAllListeners', 'setEncoding', 'destroy', 'isPaused']) {
  if (typeof fake[k] === 'function') process.stdin[k] = fake[k].bind(fake);
}
process.on('message', (m) => { if (m && m.type === 'stdin') fake.push(m.data + '\n'); });
process.argv = ['node', entry];
import(pathToFileURL(path.resolve(entry)).toString()).catch((e) => { post({ type: 'fatal-error', kind: 'import-failed', message: String(e && e.message) }); setImmediate(() => process.exit(1)); });
