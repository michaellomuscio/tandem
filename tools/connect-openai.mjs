// ChatGPT desktop and Codex share the local MCP configuration. Let Codex edit
// its own file, and avoid replacing a server (and its settings) on reinstall.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../src/openai.js', import.meta.url));
const node = process.execPath;
const mcp = (...args) => spawnSync('codex', ['mcp', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 });

function connect() {
  const list = mcp('list', '--json');
  if (list.error?.code === 'ENOENT') {
    console.log('Codex CLI was not found. In ChatGPT desktop, open Settings → MCP servers → Add server.');
    console.log('Choose STDIO. If the name tandem is in use, check that server before continuing.');
    console.log('  Name      tandem');
    console.log('  Command   ' + node);
    console.log('  Argument  ' + server);
    console.log('Keep the entire path as one argument, even with spaces. Save and select Restart.');
    return;
  }

  // A failed lookup does not mean the name is free. Never print the response,
  // which can contain environment variables from unrelated servers.
  let servers;
  if (list.status === 0) {
    try { servers = JSON.parse(list.stdout); } catch {}
  }
  if (!Array.isArray(servers) || !servers.every((s) => typeof s?.name === 'string')) {
    throw new Error('Could not check existing Codex servers. Run "codex mcp list" and fix any errors before trying again.');
  }
  const current = servers.find((s) => s.name === 'tandem');
  if (current) {
    const t = current.transport;
    if (t?.type !== 'stdio' || t.command !== node || t.args?.length !== 1 || t.args[0] !== server) {
      throw new Error('Codex already has a different server named tandem. Left it unchanged. Review it with "codex mcp get tandem".');
    }
    console.log('Tandem is already registered with Codex. Your settings are unchanged.');
    if (current.enabled === false) console.log('Enable tandem in Settings → MCP servers when you want to use it.');
  } else {
    const add = mcp('add', 'tandem', '--', node, server);
    if (add.status !== 0) throw new Error('Could not register Tandem. Check your Codex configuration and run "node tools/connect-openai.mjs" again.');
    console.log('Registered Tandem with Codex and ChatGPT desktop.');
  }
  console.log('Restart ChatGPT desktop or start a new local Codex session. Use /mcp to check for tandem.');
}

try {
  connect();
  console.log('For long jobs or approvals, set tool_timeout_sec = 1300 under [mcp_servers.tandem] in the Codex config.toml.');
} catch (error) {
  console.error('Stopped: ' + error.message);
  process.exitCode = 1;
}
