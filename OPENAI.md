# Use Tandem with ChatGPT desktop and Codex on your Mac

Ask for a job in a **local** conversation in ChatGPT desktop or Codex. Tandem opens a dedicated Chrome window on your Mac. Watch the job there, take over to sign in, and review requests before allowing changes.

This connection uses the Mac's local MCP settings. It needs no API key, public server or phone relay. It does not add a connector to ChatGPT web, cloud tasks or the iPhone app. You need a desktop version and account that allow local MCP tools. If your workspace manages tools, its permissions still apply.

## Set up once

1. Install [Google Chrome](https://www.google.com/chrome/) and [Node.js](https://nodejs.org/) version 22 or newer. Update ChatGPT desktop or install the [Codex CLI](https://developers.openai.com/codex/cli/). Sign in to the client you intend to use.
2. Keep this Tandem folder somewhere permanent. The installer records its location. The Claude extension file alone is for Claude.
3. Open Terminal in this folder. You can type `cd ` with a space after it, drag the folder into Terminal and press Return. Then run

   ```sh
   sh install.sh --openai
   ```

   This installs dependencies and sets up the OpenAI connection. You can leave Claude installed and signed in. The installer preserves a different existing `tandem` command. The examples below use this folder's command so they work in either case.

4. **With the Codex CLI**, the installer adds `tandem` to the local MCP settings shared with ChatGPT desktop. It leaves a matching entry and its settings alone. Restart ChatGPT desktop or start a new local Codex session.

   **With ChatGPT desktop alone**, use **Settings → MCP servers → Add server**. Choose **STDIO**. Copy the exact values printed by the installer. Set the name to `tandem`, the command to the full path to Node, and the single argument to the full path to `src/openai.js`. Keep the path together even if it has spaces. Save and select **Restart**.

5. In a local desktop Work or Codex conversation, use `/mcp` to check that **tandem** is enabled. The chat box inside the existing Claude window still talks to Claude.

## Try a report with made-up students

From the same Terminal folder, run

```sh
./bin/tandem.js --openai practice
```

Sign in to Practice Academy with any email address and the password `practice`. If you took control, hand it back using the panel. In ChatGPT desktop or Codex, ask

> Use Tandem on my Mac. In the practice portal, open Reports, run “Applicants pending review”, and save it as a CSV. Tell me how many rows you saved and where to find it.

Check **Results** for the file. Try **Take over** and ask the assistant to read the page. It should wait for you. Hand back with a note. If the client prompts for permission to call a tool, that is separate from Tandem's approval for a particular action in the browser.

## Keep the profiles separate

| | Claude | ChatGPT desktop and Codex |
|---|---|---|
| Default folder | `~/.tandem` | `~/.tandem-openai` |
| Local MCP entry | `src/mcp.js` | `src/openai.js` |
| Show the window | `./bin/tandem.js show` | `./bin/tandem.js --openai show` |
| Stop this browser | `./bin/tandem.js stop` | `./bin/tandem.js --openai stop` |
| Run a routine | Conversation, sidebar or schedule | Ask by name in a local conversation |

Each profile keeps its own sign-ins, settings, site policies, routine approvals, records, default downloads and upload folder. Sign in again in the new window. **Reapply any site restrictions you rely on** under Sites before opening real accounts. Leave the Claude profile in place. Copying it into the new folder would also copy sensitive data and approvals.

ChatGPT and Codex use the same OpenAI browser. Treat open tab titles and addresses, hand-back notes, files you put in **Files for Tandem**, and routines approved there as shared between these clients. Use separate Telegram bots if you enable notification buttons in both profiles.

Page content, screenshots and tool results you request can go to OpenAI under the account in use. Check your organization's data rules before using school records. Tandem's restrictions govern its own tools. A client with separate permissions for files, Terminal or computer control may have other ways to interact with your Mac. Keep those permissions narrow. Never put credentials in a prompt or hand-back note.

To reuse a job, ask the assistant to save it as a routine. Review its sites and actions in **Routines**. After approval, use **Copy request** to ask for another run. The Claude sidebar, terminal and automatic schedules remain in the Claude profile.

## Troubleshooting and removal

- **Missing tools.** Use a local session on the Mac where you installed Tandem. Check **Settings → MCP servers** or run `codex mcp get tandem`. The entry must point to `src/openai.js`. If you move Tandem or upgrade Node, update the absolute paths. Re-run `node tools/connect-openai.mjs` for registration without reinstalling dependencies. The helper stops when a different server already has the name `tandem`.
- **Long jobs.** The default Codex tool deadline is 60 seconds. For long file collections, add `tool_timeout_sec = 1300` directly under the existing `[mcp_servers.tandem]` heading in `~/.codex/config.toml` and restart the client. Avoid a second heading with the same name. Tandem can spend up to 20 minutes on a step.
- **A turn stopped or timed out.** Use **Take over** in Tandem to stop browser actions. Check the page and Results before retrying. Ending the conversation alone may leave an action running.
- **Find your folders or check the browser.** Run `./bin/tandem.js --openai where` or `./bin/tandem.js --openai status`. Use `--openai` before any command for this profile. Without it the CLI controls Claude's browser.
- **Disconnect.** Remove the matching server under MCP servers or run `codex mcp remove tandem`. Then run `./bin/tandem.js --openai stop`. This leaves files and sign-ins on disk and preserves Claude's separate connection.
- **Install both from source.** Use `sh install.sh --both` to register with both CLIs when available. Plain `sh install.sh` retains the Claude setup.

See [OpenAI's local MCP setup](https://developers.openai.com/codex/mcp/) for desktop and CLI configuration.

## For contributors

Run `npm ci` and `npm test` for installer, profile isolation, browser, data and panel tests. With Codex CLI installed, run `npm run test:codex` to exercise all 39 tools through the Codex app server. That test uses the experimental app-server interface, a temporary home and local fixtures. It needs no model turn. On macOS, also try the practice prompt in the signed-in desktop app and repeat it in Claude. Verify both windows, separate sign-ins, denial, takeover and the downloaded file.
