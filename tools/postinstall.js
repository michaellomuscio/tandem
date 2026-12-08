// node-pty ships its helper without the execute bit on some installs; without it no
// terminal can start. Harmless when the bit is already set or the file is not there.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
for (const arch of ['darwin-arm64', 'darwin-x64']) {
  try { fs.chmodSync(path.join(root, 'node_modules', 'node-pty', 'prebuilds', arch, 'spawn-helper'), 0o755); } catch {}
}
