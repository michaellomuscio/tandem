# Tandem: the full manual

Everything Tandem does, how its permissions work, and how it is built. If you are new to
Tandem, start with the [README](README.md), which installs it step by step, or with the
short [getting-started guide](SETUP.md).

Tandem is a dedicated Chrome window that Claude can drive for you. It keeps its own
sign-ins, you can watch it work, and you can take it over at any moment. Jobs you teach it
once can then run by themselves, daily if you like, without asking permission at every step.

It runs on this Mac, not in the cloud: it works while the Mac is on, and nothing about your
sign-ins leaves the machine.

## Using it

There are two versions, and they share everything (the browser, your sign-ins, your
routines):

- **Claude Code** has it as the `tandem` tools (registered at user scope). Ask for something
  like "use Tandem to download last month's invoices from Vercel". The browser starts by
  itself.
- **The Claude desktop app** gets it by double-clicking `dist/Tandem-<version>.mcpb` (built
  with `node tools/build-app.mjs`). See [The Claude app version](#the-claude-app-version).

Your side is the **panel** at the side of the Tandem window, the badge in the corner of
every page, or the `tandem` command.

## Getting data out of a site that has no connector

This is what Tandem is mostly for: a school system, a portal or a vendor site where the only
way to the data is to sign in and click. You sign in once, in the Tandem window; Claude does
the clicking.

- **Files.** "Save every document on this applicant's page" or "for each of these twelve
  people, fetch whatever is new". One step takes every file on a page, or on a whole list
  of pages, and keeps each file exactly as the site sends it: ordinary downloads, PDFs
  and pictures that would only open in the browser's viewer, and buttons that build the
  file in the page. They are filed in a folder per person, and Tandem remembers what it
  has fetched, so the next run brings only what was added.
- **Tables and reports.** A table that runs over many pages, a list that loads as you
  scroll, or a saved report with its own Export button, as one spreadsheet. Tables are
  saved as `.xlsx`, which opens in Excel or Numbers with ids such as `004213` and names
  such as Zoë intact; `.csv` and `.json` are there for other programs.
- **Several tabs at once.** Keep the list in one tab and the site in another, and say so:
  "the students and their ids are in the Google Sheet tab; for each one, find them in the
  portal tab and save their transcript". Claude reads the sheet's rows (a Google Sheet,
  the table on any page, or a spreadsheet Tandem saved) and works in the other tab,
  leaving the list as it is. In the panel's chat the open tabs appear as buttons above
  the box; pressing one puts its name into your request. A list kept as an Excel or CSV
  file works too: put the file in the Files for Claude folder (a button on the Results
  tab opens it) and name it in the request.
- **What came back.** Each job ends by saying how many files it saved and where. The
  panel's Results tab lists every job with a button that opens its folder; a routine also
  leaves a `Summary <date>.html` in that folder: Claude's report, then Tandem's own list
  of the files saved, each one a link.
- **Try it first.** `tandem practice` (or "Open the practice site" in the panel) opens a
  stand-in admissions portal with made-up applicants, documents and reports, served only to
  this Mac. Sign in with any email and the password `practice`, and try a job there before
  doing it on a real system. Its dashboard links to a short list of students kept outside
  the portal, for practicing a job that uses two tabs.

The limits are the same as everywhere in Tandem: Claude does not type passwords, answer
human checks, or carry on when a site signs you out or says no; it stops and tells you.

## The panel

A side panel inside the Tandem window. Open or close it with the Tandem button in Chrome's
toolbar, the ☰ on the badge, or `tandem panel`. It opens by itself when the browser starts.

- **Who has control**, with Take over, Hand back (and a note), Approve and Deny.
- **Claude**: a chat, or a terminal; the switch is at the top and the panel remembers
  your choice.
  - *Chat* (the default) is a conversation: you type, Claude answers, and each thing it
    does in the browser shows as one plain line. Files it saves appear as a card with a
    Show in Finder button; a routine it writes appears with Review and approve. When more
    than one page is open, each is a button above the box that puts that tab's name into
    your request. It is Claude Code run out of sight under
    your own Claude account, given the Tandem browser tools and nothing else: no files or
    commands on the Mac, none of your other connectors. Stop ends what it is doing; New
    chat starts afresh; the conversation survives closing the panel and reloading Tandem.
    It is not the Claude desktop app's chat (that cannot be put inside another window) and
    it does not appear in the app's history. On a Mac that has the Claude app but not
    Claude Code, this tab shows instead how to ask in the app, with requests that can be
    copied there.
  - *Terminal* is a real terminal. Send starts Claude Code in that terminal
  with your request (`claude '<request>' --allowedTools mcp__tandem`), in the folder
  `~/.tandem/workspace`; Start Claude starts it empty. You can type in the terminal
  yourself. If Claude is already running, Send puts your words in its box and leaves
  Return to you. The terminal keeps running while the panel is closed. Claude started
  here is told it is in the Tandem panel, so a plain request ("find my agenda") is taken
  to be about the browser, and "this page" means the tab you have in front.
- **Routines**: review and approve, run now (each step shown as it happens), schedule,
  and for each routine how its last run went, with links to its folder and summary.
  "Write one myself" and "Change" are a short form (what to do, which sites, which
  buttons it may press, which folder), not a text file.
- **Sites**: keep an eye on a sign-in, check them all, and set what Claude may do on the
  site you are looking at (act, look only, nothing).
- **Results**: what each job brought back (how many files, in which folder, its summary),
  then recent steps and every past session step by step, with pictures.
- **Help**: what Tandem does and never does, and the practice site.

The panel is a small Chrome extension that Tandem loads into its own browser (the
`extension` folder). It has no network access of its own and talks only to Tandem on this
Mac. Claude's tools cannot reach it: they act only inside tabs, the panel is not a tab,
and the same file opened as a tab is inert. So a press on its Approve button is yours.

Settings in `~/.tandem/config.json`: `"panel": false` turns it off, `"panelOpenAtStart":
false` stops it opening by itself, `"panelFolder"` changes the terminal's folder, and
`"panelClaudeArgs"` adds options to the `claude` command the terminal types,
`"panelChatArgs"` adds options for the chat (for example `--model sonnet`), and `"panelContext":
false` leaves out the note that tells Claude it was started from the panel.

**Your own tabs.** Claude normally works in tabs it opens. `status` also lists the tabs you
opened and marks the one you have in front; Claude works in that one when you mean the page
you are looking at. Tandem's panel is not a tab and is never listed.

| You want to | Do this |
| --- | --- |
| See the browser | `tandem show` |
| Open or close the panel | `tandem panel` |
| Sign in to a site once, so Claude can use it later | `tandem open <url>`, sign in, then hand back |
| Take over | **Take over** on the badge, or `tandem take`. Claude finishes the step it is on, then stops |
| Hand back, with a note for Claude | **Hand back** on the badge (there is a note box), or `tandem give "note"` |
| Answer something Claude is asking permission for | **Approve** / **Deny** on the badge, or `tandem approve` / `tandem deny` |
| See what is going on | `tandem status` |
| See what Claude did | `tandem log`, `tandem log --recap`, `tandem runs` (with the files each session saved), `tandem runs open` (step by step, with pictures) |
| Find downloaded files | The Results tab of the panel, or `tandem downloads` |
| Try a job on a site where nothing is real | `tandem practice` |
| Check your sign-ins are still good | `tandem sites add <name> <url>`, then `tandem check` |
| Close it | `tandem stop` |

`tandem help` lists everything.

## Routines: teach once, approve once, then it just runs

A routine is a job written down in plain words, in `~/.tandem/routines/<name>.md`:

    ---
    sites: portal.example.com
    mode: read
    allow: Run, Export
    save_to: ~/Desktop/Portal files
    screenshots: off
    ---
    For each of these students, open their page and download any file that was not there
    last time, into a folder named for the student. Finish with a summary.
    - Ada Lovelace (ID 1001)
    - Grace Hopper (ID 1002)

Make one by doing the job once with Claude and saying "save this as a routine" (the best
way: Claude writes down what actually worked), with "Write one myself" on the panel's
Routines tab, or with `tandem routines new <name>`. Then, on the Routines tab or in a
terminal:

    tandem routines approve <name>     you read what it may do and say yes, once
    tandem run <name>                  run it now
    tandem schedule <name> --hour 7 --weekdays

In a conversation, "run my routine <name>" does the same: Claude calls `start_routine`,
works through the job with the routine's standing permission and limits, and ends with
`end_routine`, which files the summary. That is how the Claude app runs one.

How the permission works:

- **You approve the routine, not each step.** Inside an approved routine, opening its
  sites, searching, filtering, reading, downloading and saving need no further permission.
  Buttons on its `allow:` line are pressed without asking, on its own sites only.
- **The approval is tied to the exact text.** A hash of the file is stored when you say
  yes. Change one character and the routine refuses to run until you approve it again.
  Claude can write a routine but cannot approve one: approval needs a person, on the panel
  or at a keyboard.
- **`mode: read` means look, search, filter and download.** It can type in search boxes and
  use filters, but never fills in a form or presses a risky button that is not on `allow`.
- **Everything else still stops.** Anything irreversible that you did not list asks you
  (with a notification). Passwords, codes and human checks are always yours.
- **It remembers what it has fetched**, so each run takes only what is new
  (`tandem routines forget <name>` clears that).
- **Its list can live in a spreadsheet.** Name a Google Sheet in the instructions (and put
  `docs.google.com` on the `sites` line) and each run reads the list as it is that day.
- **You can watch it.** Each step is printed as it happens, in the panel, in the terminal
  and in the routine's log.
- **It ends with a summary**, saved next to the files as `Summary <date>.html` (Claude's
  report, then Tandem's own list of the files saved, each a link), and a notification
  that says how many files were saved.
- **It does not run for ever.** A run is stopped after two hours (`routineMaxMinutes` in
  `~/.tandem/config.json`), and the Mac is kept awake while it runs.

Settings: `sites` (the only sites it may open), `mode` (`read` or leave out), `allow`
(exact button labels), `save_to` (a folder of yours), `screenshots: off`, `recipe`, `model`.
Examples are in [examples/routines](examples/routines); recipes for common jobs are in
[recipes](recipes).

Scheduled runs use Claude Code in the background (`claude -p`), with only the Tandem tools.
For that to keep working unattended, Claude Code must stay signed in; `claude setup-token`
makes a long-lived sign-in for exactly this. If `claude` is not on the PATH, Tandem uses
the copy the Claude desktop app keeps for itself.

## The Claude app version

`node tools/build-app.mjs` writes `dist/Tandem-<version>.mcpb`: a desktop extension the
Claude app installs when the file is double-clicked. It contains the same code, the panel
and its two libraries; nothing is downloaded on install.

- The app runs the tool server in its own built-in runtime. If there is a Node.js on the
  Mac, Tandem's background process runs under that, as usual. If there is not, it runs
  inside the app's runtime instead: everything works while the app is open, and the
  browser window and its sign-ins outlive it.
- You talk to Claude in the app's chat, not in the panel: the panel's request box and
  terminal belong to Claude Code. The app has other ways to answer a request (its own
  connectors, files on the Mac), so say "in the Tandem browser" when that is what you mean.
- The app asks before the first use of each tool; "always allow" settles it per tool.
  Tandem's own approvals are separate and stay.
- Routines are run by asking ("run my routine <name>"). Run now and Schedule on the panel,
  and the panel's own chat and terminal, need Claude Code and Node.js on the Mac as well.
- Both versions can be installed together. They use the same `~/.tandem`.

## What Claude can do in it

Read pages as text (with search and paging for long ones), click, type, paste into rich
editors, choose from native and custom dropdowns, drag and drop, wait for something to
appear, upload files from folders you allow, download files, save a page as PDF, see page
errors, and check whether a sign-in is still good. After each action it is told what
changed, so it rarely has to re-read the page.

Fetching files: `save_files` saves what the links and buttons on a page give, as the site
sends them, for one page or up to 300 at a call; it files them in folders, remembers what
it fetched, pauses and carries on when a list is long, and stops at a sign-in wall. A tab
that is showing a file in the browser's viewer is saved as the original, never printed.

Collecting data: `extract` (a table, links, repeated cards, article text, metadata),
`collect_pages` (the same across many pages, into one file), `read_table` (a Google Sheet,
the table on a page, or a saved spreadsheet, as rows), `inspect`, and `capture_responses`
(the data a page loads behind the scenes, which can be saved as one table). Tables are
written as `.xlsx` unless asked otherwise. Collection is paced, capped at 100 pages a
call, checks `robots.txt`, and stops at a sign-in wall, a human check or a rate limit.

`recipe` gives Claude the step-by-step notes in [recipes](recipes) for jobs done often.

## What it will and will not do

- **Sign-ins are saved; Claude never types a password.** The profile in `~/.tandem/profile`
  is an ordinary Chrome profile. Tandem refuses to type into password, one-time-code, card
  and similar fields, and never shows their values to Claude. When a page needs one, Claude
  hands the browser to you and you are notified.
- **Irreversible steps wait for you.** A click or Enter that looks like publish, send, pay,
  delete or submit shows Approve / Deny on the badge and waits. Deny means stop, not "try
  another way". Per-site rules: `tandem policy`.
- **While you have control, Claude is blind and hands-off**, and a step already under way
  is stopped rather than left to land late.
- **Only you can hand back or approve.** The badge lives in an isolated world with a sealed
  shadow root and accepts only real clicks. A web page cannot press it, and neither can
  Claude. The panel is outside the page altogether.
- **Chrome's own pages are off limits to Claude**: settings, saved passwords, extensions.
- **Each Claude session has its own tabs.** One session cannot read or drive another's.
- **Everything is recorded locally**: `~/.tandem/activity.log` (who, which tab, what; never
  the text typed) and a run record per session with a picture after each change.
- **Files stay inside the lines.** Claude can use a file of yours only if it is in a folder
  you allow (`tandem allow-upload <folder>`; the outbox by default, which **Files for
  Claude** on the panel's Results tab opens): to upload it to a site, or, for a
  spreadsheet, to read a list from it. Apart from the spreadsheets Tandem saved itself,
  its tools read nothing else on the Mac. Downloads go to the Tandem downloads folder, or
  a routine's `save_to`.
- **No disguise.** Tandem launches a normal Chrome, solves no CAPTCHAs, and does not try to
  get round a site that says no.

## Notifications

A Mac banner by default. For your phone, `tandem notify setup` connects a Telegram bot: you
paste the bot token yourself and it is stored in `~/.tandem/telegram.env` (mode 600).
Approve / Deny buttons in Telegram are optional and only honored from your own chat.
`tandem notify test` sends a test. An alert carries the reason and the site, never what is
on a page. If a network cannot look up Telegram's address, Tandem asks Cloudflare's public
lookup service (cloudflare-dns.com) for it and tries once more.

## Things to know

- Claude can act on any site you are signed in to inside Tandem, within the rules above.
  Sign in only to what you want it to reach; your everyday Chrome is untouched.
- Tandem drives Chrome through Chrome's own remote-debugging connection. It is open only to
  this Mac (127.0.0.1, a random port) and only while Tandem runs; `tandem stop` closes it.
- The panel's chat keeps its conversation in `~/.tandem/panel-chat.json` (readable only by
  you) so it can be picked up again; New chat empties it. Claude Code keeps its own record
  of the conversation as usual.
- The panel's terminal is a real terminal, and Claude Code started there is ordinary
  Claude Code: it can do on this Mac whatever Claude Code can. It is started with the
  Tandem tools pre-allowed, so it does not ask before each browser step; Tandem's own
  rules (above) are what hold it. Reloading Tandem (`tandem restart`) ends that terminal.
- Run records can contain pictures of pages you were signed in to. They are kept 30 days
  (`keepRunsDays` in `~/.tandem/config.json`); turn them off with `runScreenshots: false`,
  or per routine with `screenshots: off`.
- Scheduled routines run only while the Mac is awake and you are logged in. Once one has
  started, the Mac is kept awake until it ends.
- A Google Sheet is read through the sheet's own "download as CSV", in the tab where you
  are signed in to Google: the sheet that is showing, values only (no formulas, colors or
  hidden sheets). Tandem keeps no copy; the rows go to Claude.
- The practice site (`tandem practice`) is a small web server inside Tandem that answers
  only this Mac, with made-up data. It stops when Tandem stops.
- To wipe every sign-in: `tandem stop`, then delete `~/.tandem/profile`.
- Mac only for now.

## Where things are

`tandem where` prints the paths. In `~/.tandem`: `profile/` (sign-ins), `downloads/`,
`outbox/` (files for Claude: to upload, or to read a list from), `routines/`, `approved.json` (which routines you
approved), `seen/` (what each routine has already fetched), `runs/`, `config.json`,
`policy.json`, `sites.json`, `activity.log`.

## How it is built

```
Claude session --stdio--> src/mcp.js --unix socket--> src/daemon.js --CDP--> Chrome
                                             ^                 |
                          bin/tandem.js -----'                 +--> badge in each page (src/pageside.js)
                                                               +--> side panel (extension/, src/panelhost.js)
```

- `src/daemon.js` owns Chrome and the control state; `src/core.js` holds the rules
  (take-over, approvals, sessions, downloads); `src/tools.js`, `src/scrape.js` and
  `src/files.js` are the tools (`files.js`: saving files, reading tables); `src/xlsx.js`
  writes and reads spreadsheets with no library; `src/routines.js` is routines and their
  approval; `src/schedule.js` is the schedule; `src/record.js`, `src/summary.js` and
  `src/notify.js` are the record, the summary page and the alerts; `src/practice.js` is
  the practice site;
  `src/panelhost.js` runs the panel (its terminal, its buttons), `src/panelchat.js` runs
  its chat, and `extension/` is the panel itself; `src/where.js` finds Node and Claude Code.
- One daemon serves every Claude session; it listens only on `~/.tandem/daemon.sock`
  (mode 600).
- `src/mcp.js` is a dependency-free MCP server; it starts the daemon when needed.
- Two dependencies: `playwright-core`, to drive the Chrome already installed, and
  `node-pty`, for the panel's terminal. The terminal's display (xterm.js) is copied into
  `extension/vendor`.

Tests, all on a throwaway profile:

- `npm test`: the end-to-end suite against a real Chrome and a local test site; the data
  suite (saving files, tables and spreadsheets, summaries, on the practice site); then the
  panel suite (the panel driven with real clicks and keys, routines from a conversation,
  and Tandem hosted the way the Claude app hosts it). No model is called.
- `node test/practice-live.mjs`: the real Claude doing four data jobs on the practice
  site, scored against what the site holds (costs a little). Use it to compare one
  version of Tandem with another.
- `node test/two-tabs-live.mjs`: the real Claude, asked in the panel's chat, doing a job
  that takes its list from one tab and works in another (costs a little).
- `node test/panel-live.mjs`: the real Claude Code behind the panel's chat, driving the
  test browser (costs a little); add `--terminal` to rehearse the terminal instead.
- `node test/panel-look.mjs <folder>`: pictures of the panel's tabs.
- `node test/routine-demo.mjs`: a real unattended routine on a stand-in school portal,
  run twice (uses Claude, so it costs a little).
- `node test/look.mjs <folder>`: pictures of the badge in each state.

Tests and recordings never touch your own folders. `TANDEM_HOME` puts Tandem's data
somewhere other than `~/.tandem`, and `TANDEM_USER_HOME` stands in for your home folder
(what `~` means in a routine's save folder), so a job that saves "on the Desktop" writes
into the stand-in. `TANDEM_LAUNCH_AGENTS` does the same for the folder where a schedule is
written, so a test can schedule a routine without the Mac ever running it.

`tools/package.sh` makes a zip to hand to someone else (the folder, plus the Claude app
file). To remove Tandem: `claude mcp remove tandem -s user`, `rm ~/.local/bin/tandem`,
remove the extension in the Claude app's settings, delete `~/.tandem`.

## License

Tandem is open source under the [MIT License](LICENSE): use it, change it and share it,
including in your own products, as long as the license notice stays with it. It comes with
no warranty. Copyright (c) 2026 Lomuscio Labs LLC.

It builds on other people's open-source work, each under its own license: `playwright-core`
(Apache 2.0) and `node-pty` (MIT), which `npm install` fetches, and xterm.js (MIT), whose
display code is in `extension/vendor` with its license beside it.
