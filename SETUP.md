# Tandem: getting started

For **ChatGPT desktop or Codex**, use the [OpenAI setup guide](OPENAI.md). The instructions below are for Claude.

Tandem is a browser window that you share with Claude. You sign in to your sites in it
once; Claude can then do jobs in those sites for you: go through a list of people or
pages, save every document that is new, run a saved report and export it, and tell you
what it found. You can watch it work and take the wheel at any time.

It is for the sites that have no other way in: a school system, a portal, a vendor's
site, where getting the data out means signing in and clicking.

Its main use is the **routine**: a job you explain once in plain words, approve once, and
then run whenever you like, without being asked for permission at every step.

There are two ways to use it. Pick one; you can add the other later.

| | In the Claude app | With Claude Code |
| --- | --- | --- |
| You talk to Claude in | the Claude desktop app | the chat in the Tandem panel (or a terminal, if you prefer) |
| Install | double-click one file | run one script |
| You need | a Mac, Google Chrome, the Claude desktop app | a Mac, Google Chrome, Node.js 22 or newer, Claude Code |
| Run a routine by | asking: "Run my routine" | a button, a command, or a daily schedule |
| Runs by itself on a schedule | only if Claude Code and Node.js are also on the Mac | yes |

## A. In the Claude app

1. Double-click **Tandem-0.6.1.mcpb**. The Claude app opens and shows what it is; click
   **Install**.
2. In a chat, say: *Open the Tandem browser.* The first time Claude uses each Tandem tool,
   the app asks whether to allow it. Choose the option that always allows it and it will
   not ask again for that tool. (This is the app's own question. Tandem's own safeguards,
   below, stay on.)
3. A separate Chrome window opens, with the **Tandem panel** down its right side.

From then on, ask in the app's chat and say where: *In the Tandem browser, find the newest
file on the page I have open.* Claude in the app has other places it can look (its own
connectors, files on the Mac), so "in the Tandem browser" tells it which you mean. The
chat and terminal on the panel are run by Claude Code; with the app alone you do not need
them, and the panel's Claude tab shows requests you can copy into the app instead.

## B. With Claude Code

Unzip the folder somewhere it can stay (your home folder is fine), open Terminal, and run:

    cd ~/tandem-0.6.1
    ./install.sh

It tells you if anything is missing. When it finishes:

    tandem show

A separate Chrome window opens, with the **Tandem panel** down its right side.

## The Tandem window

The window is not your everyday Chrome and shares nothing with it. The panel at the side is
how you work with it. Close or reopen the panel with the Tandem button in Chrome's toolbar
(it is under the puzzle-piece menu until you pin it), or the ☰ on the small badge at the
bottom of every page.

- **The box at the top** says who has control. **Take over** stops Claude at once; **Hand
  back** lets it carry on, with a note if you want to tell it something. When Claude wants
  to do something that cannot be undone, **Approve** and **Deny** appear here.
- **Claude**: a chat. Type what you want and press Send; Claude answers there and shows
  each thing it does in the browser as a short line. Files it saves show as a card with a
  **Show in Finder** button. **Stop** stops it, **New chat** starts over. This chat needs
  Claude Code on the Mac (it is Claude Code, out of sight); with only the Claude app, ask
  in the app's chat instead. If you like a terminal, the **Terminal** switch at the top
  gives you one, with the full Claude Code in it.
- **Routines**: your saved jobs. Review and approve one, run it, give it a schedule, and
  see how its last run went.
- **Sites**: which sign-ins Tandem is keeping an eye on, and what Claude may do on the
  page you are looking at.
- **Results**: what each job brought back: how many files, in which folder, and its
  summary. Below that, every step Claude took.
- **Help**: what Tandem can do, and what it never does.

## Try it first, where nothing is real

Before pointing it at a real system, try a job on the practice site. On the Claude tab of
the panel press **open the practice site** (it is also on the Help tab; in a terminal,
`tandem practice`). A stand-in admissions portal opens, with made-up applicants, their
documents, and a few saved reports. Sign in with any email address and the password
`practice`. Then ask, in the panel's chat or in the Claude app (there, begin with "In the
Tandem browser"):

> Save every document for the first five applicants, in a folder named for each one.

In the panel's chat the steps go by as short lines, and at the end a card says how many
files were saved, with a button that opens the folder. In the Claude app, Claude tells you
the same, and the Results tab of the panel has the button. Nothing on the practice site is
real and it never leaves your Mac.

The practice site's first page also links to a short list of students kept outside the
portal, for trying a job that takes its list from one tab and works in another.

To try a job that fetches only what is new: do the job once, then open any applicant's page
and press **Add a made-up document** (it stands in for a family uploading something), and
ask for the same job again. Only the added document should come back.

## 1. Sign in to your site, once

Type the site's address in the Tandem window and sign in the way you normally do. If Chrome
offers to save the password, that is up to you: it is saved in this browser only, and Claude
can never read it or type it.

Tandem keeps you signed in for as long as the site does. When the site eventually signs you
out, Claude stops, tells you, and waits; you sign in again and it carries on. To have Tandem
check a sign-in before a job, open a page that only works when signed in and press **Keep
an eye on this sign-in** on the Sites tab.

## 2. Ask for the job

Say it the way you would to a new colleague: where to go, who or what to look for, what to
save. Three kinds of job cover most of what people need.

**Files.** Every document on a page, or for a whole list of people:

> On the page I have open, save every document. Then do the same for the next ten
> applicants in the list, each in a folder named for the applicant.

Files are kept exactly as the site has them (a PDF stays the same PDF, not a picture of
it), and Tandem remembers what it has fetched, so asking again later brings only what was
added.

**Reports and tables.** A saved report with its own Export button, or a table that runs
over many pages:

> Go to https://portal.example.org/reports/101, press Run, then Export, and save the file.
> Then do the same for reports 102 and 103.

> Collect the whole table on this page, every page of it, as one spreadsheet.

Tables are saved as Excel files, so ids such as 004213 keep their zeros.

**A list that lives somewhere else.** Often the names you need are in a spreadsheet. Open
it in a second tab of the Tandem window (a Google Sheet, for example: sign in to Google
there once), keep the site in the first tab, and say which is which:

> The students and their ids are in the Google Sheet tab. For each one, find them in the
> portal tab and save their transcript, in a folder named for the student.

When two or more pages are open, each one appears as a small button above the chat box;
press one to put that tab's name into your request. Claude reads the rows of the sheet,
does the work in the other tab, and leaves the sheet as it is.

If the list is an Excel or CSV file on your Mac instead, press **Files for Claude** on the
Results tab, put the file in the folder that opens, and say: *The list is in students.xlsx.*
Tandem's tools let Claude read a list only from that folder and from the files Tandem
saved itself, not from the rest of your Mac.

Watch it work. Correct it where it goes wrong: just say so in the chat.

## 3. See what came back

When a job ends, Claude says how many files it saved and what it could not get. The card
under its answer opens the folder. Later, the **Results** tab lists every job, newest
first, each with **Open folder**.

A one-off job saves into the Tandem downloads folder (**Downloads folder** on the Results
tab opens it). You can name a folder there in the request ("put them in a folder called
Transcripts, one folder per student"). To have files land somewhere of your own, such as a
folder on your Desktop, save the job as a routine and give the routine that folder: the
next step.

## 4. Save it as a routine, and approve it once

When Claude has done the job properly, say:

> Save this as a routine called morning-exports. Save files to ~/Desktop/Portal exports.

Claude writes the routine down as a small text file. A card appears in the chat, and the
routine appears on the Routines tab, marked "needs your approval". (**Write one myself** on
that tab is a short form for writing one without Claude: what to do, which sites, which
folder.)

Press **Review and approve**. Tandem shows you, in plain words, exactly what the routine
may do: which sites it can open, whether it can only look and download or can also fill in
forms, which buttons it may press without asking, and where it saves files. Press
**Approve this routine**.

From then on it runs without asking. Your approval covers the exact wording of the routine:
if anyone changes a word of it, including Claude, it stops and asks you again. Claude
cannot approve a routine; only you can.

## 5. Run it

- In the Claude app, say: *Run my routine morning-exports.*
- Or press **Run now** on the Routines tab (this way needs Claude Code on the Mac). Each
  step shows as it happens; **Stop** ends it.
- Or in a terminal: `tandem run morning-exports`

At the end the routine's card says how the run went, with **Open folder** and **Read
summary**. The summary is a page saved in the same folder as the files: Claude's report at
the top, then Tandem's own list of every file saved in that run, each one a link.

Run it a second time and it only fetches what has been added since: it remembers what it
already has. A file that could not be fetched is named in the summary and tried again next
time.

A routine can read its list from a spreadsheet each time it runs. Name the Google Sheet in
the routine's instructions, and list `docs.google.com` among its sites.

## 6. Let it run by itself

Press **Schedule…** on the Routines tab and pick a time, or:

    tandem schedule morning-exports --hour 7 --weekdays

That runs it at 7:00 every weekday, as long as the Mac is awake and you are logged in. Once
a run has started, Tandem keeps the Mac awake until it ends, and a run that goes on longer
than two hours is stopped. A scheduled run is done by Claude Code in the background, so it
needs Claude Code and Node.js on the Mac, and Claude Code must stay signed in (`claude
setup-token` makes a long-lived sign-in for exactly this).

## What it will and will not do

It will, without asking, inside an approved routine: open the routine's sites, search,
filter, read, download, save pages as PDF, and press any buttons you listed for it.

It will stop and ask you (with a notification) before anything else that looks
irreversible: send, submit, pay, delete, publish.

It will never: type a password, a one-time code or card details; answer an "are you human"
check; open a site outside the routine's list; read Chrome's own settings pages; or look
for a way round a refusal. Those moments are handed to you.

You can always: press **Take over** to stop Claude mid-step; open the Results tab to see
exactly what it did; take an approval back from the routine's **Details**.

## Private information

- Pages Claude reads are sent to Claude under your own Claude account, the same as when you
  paste something into a chat. That includes the rows of a spreadsheet you ask it to use.
  Use it only where your organization allows that.
- Downloaded files stay on your Mac, in the folder you chose. Claude is told a file's name
  and size, not what is in it.
- Tandem keeps a step-by-step record of each run on your Mac (`~/.tandem/runs`, removed
  after 30 days). Add `screenshots: off` to a routine so that record holds no pictures of
  the pages. Names you use for folders appear in the log.
- Nothing is sent anywhere else. Tandem has no server and no account.

## When something goes wrong

| What you see | What to do |
| --- | --- |
| "Claude needs you: Sign in to …" | The site signed you out. Sign in in the Tandem window, then press **Done, hand back**. |
| The Claude app asks whether to allow a Tandem tool | Choose the option that always allows it. It asks once per tool. |
| A routine "has changed since you approved it" | Read it again on the Routines tab and approve it again. |
| The scheduled run did not happen | The Mac was asleep or you were logged out. Press **Run now**. |
| It fetched everything again | Its memory was cleared, or the site changed its file addresses. Usually a one-off. |
| It keeps asking about a button | Press **Change** on the routine, add that button's exact label under "Buttons it may press without asking", then approve again. |
| It did not use my spreadsheet | Say which tab holds the list (press that tab's button above the chat box). A Google Sheet has to be open in the Tandem window, where you are signed in to Google. An Excel file has to be in the **Files for Claude** folder (Results tab). |
| A file is missing | The summary names anything that could not be fetched, and the next run tries it again. |
| I cannot find the files | The Results tab, then **Open folder** on the job. |
| Claude looked on the Mac, or somewhere else, instead of in the browser | Say "in the Tandem browser" and, for a page you already have open, "on the page I have open". |
| The panel is not there | Click the Tandem button in Chrome's toolbar (puzzle-piece menu), or run `tandem panel`. |
| The panel's chat says Claude Code is not signed in | Press **Terminal** at the top of the Claude tab, type `claude`, press Return and sign in. Then go back to **Chat**. |
| "Claude Code was not found" on the panel | Install Claude Code (https://claude.com/claude-code) and sign in, or use the Claude app. |
| Anything else | The Results tab, then **Step by step** on the job. |

If you installed with the script, `tandem help` lists every command.
