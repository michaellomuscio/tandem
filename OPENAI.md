# Use Tandem on your Mac from ChatGPT or Codex

Ask for a job in a **local** conversation in ChatGPT desktop or Codex. Tandem opens a dedicated Chrome window on your Mac. Watch the job there, take over to sign in, and review requests before allowing changes.

To [use ChatGPT on iPhone](#use-chatgpt-on-iphone), connect to that same Mac conversation through **Codex** in ChatGPT. Tandem uses the Mac's local MCP settings. It needs no API key, public server or separate iPhone installation. An ordinary mobile chat or a cloud task without access to this Mac cannot see its local tools. Your account and workspace must allow local tools.

**Already set up on the Mac?** Wait for jobs to finish. In your original Tandem folder run `./bin/tandem.js --openai stop` before updating. This closes the OpenAI browser. Keep your Tandem folder at the same path when installing the update, then rerun `sh install.sh --openai` and restart ChatGPT. If you moved the folder, edit the existing **tandem** server to point to the new `src/openai.js`. The installer won't overwrite an entry that points elsewhere. Leave Claude's installation in place.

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

## Use ChatGPT on iPhone

Do the [Mac setup](#set-up-once) first. Update **ChatGPT** on your Mac and iPhone. You'll need Codex access and the same account and workspace on both devices. A managed workspace may require your administrator to enable Remote Control. Availability varies by rollout. [OpenAI's connection guide](https://developers.openai.com/codex/remote-connections/) covers the current requirements.

1. **On your Mac**, open ChatGPT desktop and go to **Settings → Connections → Control this Mac → Set up** (or **Add**). Complete any verification. Pairing starts in the desktop app, even if you installed Tandem with the Codex CLI.
2. **On your iPhone**, scan the QR code displayed by ChatGPT on your Mac. Finish pairing in ChatGPT. Keep the QR code private.
3. **On the Mac**, open **Start → Set up and test iPhone access** in the OpenAI Tandem panel. You can also open the test from Terminal in the Tandem folder.

   ```sh
   ./bin/tandem.js --openai phone
   ```

   Leave the **Tandem phone check** tab open. If you have control, hand it back. The local test page needs no website credentials. It observes the result of a click and has no access to the pairing process. If you block unlisted sites, check the policy for `127.0.0.1` before testing.
4. **On your iPhone**, open **ChatGPT → Codex** (older versions may say **Remote**). Choose **your Mac** as the host. Open the project and conversation where you verified Tandem on the Mac. Send this request.

   > Use only Tandem. In the Tandem phone check tab, click Show test phrase once and tell me the phrase.

5. **Compare the reply with the Mac screen.** A matching phrase means the request reached that browser. For a second test, try the [practice report](#try-a-report-with-made-up-students) from your phone. The CSV will be in **Results** on your Mac.

**Optional approval test.** Enable the one-time approval setting described below, then ask “Use Tandem to click Confirm test once in the Tandem phone check tab.” Under the default site rules you should get a request to review. Deny the first request and check that **Test clicks** stays at zero. Ask again and approve once. The counter should reach one. If only the Mac shows a request, use the panel there. This test only changes a counter in that tab.

### While you're away

- Leave ChatGPT desktop running, signed in, online and awake. Plug the Mac in and enable **Keep this Mac awake** under **Connections** if available. On a MacBook, leave the lid open unless you have an external display connected. The paired device can access other permitted resources on the host. Review permissions and remove unused devices under **Connections**. Tandem needs no public port or additional Computer Use permission.
- Sign in to sites on the Mac in advance. For a password, MFA, CAPTCHA, expired session or manual takeover, return to the Mac and hand back control when ready. Never send login information in chat.
- **Approvals** are handled on the Mac by default. For an optional one-time form, select **Allow one-time approvals in ChatGPT or Codex** under **Start**. This trusts all form-capable MCP clients using that OpenAI profile to answer requests. Enable it only for trusted clients. Mobile form display depends on the app and workspace. If the form doesn't appear or expires, check the Mac panel. Permission to call a tool and a chat message saying “yes” do not approve a Tandem action.
- **If the phone disconnects**, a running job may continue on the Mac. Return to the same Mac and thread. Ask “Use Tandem to check status, take a fresh snapshot and check downloads. Tell me what finished before doing anything else.” Check **Results** before repeating a submission. Use **Take over** on the Mac to stop further steps. A canceled tool request cannot undo a click or transfer that already happened.
- **If the Mac is missing**, check the account, workspace, app versions, host power and **Connections** settings. If the Mac appears but Tandem is missing, try the same conversation on the Mac, verify the server under **MCP servers**, and restart the app after configuration changes.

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

Run `npm ci` and `npm test` for installer, profile isolation, browser, data, panel and cancellation tests. With Codex CLI installed, run `npm run test:codex` for all 39 tools and `npm run test:remote` for two clients sharing a running thread, reconnecting and answering approval forms. These tests use the experimental Codex app-server interface, temporary homes, local fixtures and scripted clients. They don't use a model or test Apple's camera, account pairing, the iPhone UI or the remote service. On macOS, also pair a real phone, try the phone check, then run the practice report from both ChatGPT and Claude. Verify separate sign-ins, denial, takeover and the downloaded file.
