# Tandem

**A browser on your Mac that you share with Claude, ChatGPT desktop or Codex.** You sign in to your school's systems. Your assistant does the clicking and brings back the reports and files.

**Using ChatGPT desktop or Codex?** [Follow the Mac setup and try a practice report](OPENAI.md). The new connection uses a separate browser profile. The steps below cover Claude, including the built-in chat and scheduled routines.

**Using ChatGPT on iPhone?** [Pair your phone with your Mac and test the connection](OPENAI.md#use-chatgpt-on-iphone). The browser and downloads stay on the Mac. You'll need access to Codex in ChatGPT.

> **Not a technical person? You are in the right place.** This page is on GitHub, a website where software is shared. You do not need a GitHub account, and you can ignore the list of files at the top of the page. Everything you need is in the links and steps below.

<p align="center">
  <a href="https://michaellomuscio.github.io/tandem/"><img src="docs/images/tandem-window.jpg" width="900" alt="The Tandem window: a practice admissions portal on the left, and on the right a panel where Claude reports that it ran a saved report and saved it as a file."></a>
</p>
<p align="center"><em>The Tandem window. On the left, a practice admissions portal. On the right, Claude has run a saved report and saved it as a file.</em></p>

**Start here, in this order:**

1. **See it.** [Watch the course](https://michaellomuscio.github.io/tandem/): five short videos, 14 minutes in all. The first one shows what Tandem does.
2. **Check [what you need](#what-you-need):** a Mac, Google Chrome, the Claude desktop app, a paid Claude plan, and about 20 minutes.
3. **[Install it step by step](#install-it-step-by-step).** Every click and every line to copy is written out for someone who has never opened a Terminal. The Tandem file itself is downloaded in Part 3.

**On this page:** [What Tandem is for](#what-tandem-is-for) · [Watch the course](#watch-the-course) · [What you need](#what-you-need) · [Install it step by step](#install-it-step-by-step) · [Before you use it with real school data](#before-you-use-it-with-real-school-data) · [If something goes wrong](#if-something-goes-wrong) · [Questions people ask](#questions-people-ask) · [For the technically minded](#for-the-technically-minded) · [Open source](#open-source) · [About and fine print](#about-and-fine-print)

## What Tandem is for

Some school systems have no connection for Claude: a student information system, an admissions portal, a vendor's site. The only way to get information out of them is to sign in and click. Run the report. Open each student. Download each document. Do it again tomorrow.

Tandem lets Claude do that clicking for you, in a browser window you can watch.

- **Run a report and save it.** You type: *Open Reports, run the saved report "Applicants pending review", then export it as a CSV file and save it.* Claude does it and tells you where the file is. (A CSV file is a plain spreadsheet file. Excel and Numbers open it.)
- **Work from a list of students.** Keep your list of names and IDs open in one tab (a Google Sheet, for example) and the school system in another. Claude finds each student and saves every document on their page, in a folder for each student.
- **Fetch only what is new, every day.** Save a job as a *routine*: a job you explain once and approve once. After that it can run by itself each morning, as long as your Mac is awake, and bring back only the documents added since last time.

<p align="center">
  <img src="docs/images/student-files.jpg" width="820" alt="The Tandem window showing a student's page in the practice portal, with a list called Students to fetch open in another tab. The panel lists five students and says 12 files saved in Student files.">
</p>
<p align="center"><em>A list of five students in one tab, the portal in another. Claude saved 12 documents into a folder for each student.</em></p>

### You stay in charge

- **You sign in, not Claude.** Tandem never types a password, a one-time code or card details, and never answers an "are you human" check. Those moments are handed to you.
- **You can watch, and take over.** Each step shows as it happens. One button, **Take over**, stops Claude at once.
- **Anything that cannot be undone waits for you.** Before a click that looks like send, submit, pay, delete or publish, Tandem asks you to approve or deny it.
- **A routine does only what you approved.** You read, in plain words, which sites it may open and what it may do there, and you approve it once. If a single word of it changes, it stops and asks you again.
- **It is a separate window.** The Tandem browser shares nothing with your everyday Chrome. Claude can get into an account only if you signed in to it inside the Tandem window.
- **Downloaded files stay on your Mac.** Tandem has no server and no account of its own. The pages Claude reads do go to Claude, under your own Claude account, the same as when you paste something into a chat. [Before you use it with real school data](#before-you-use-it-with-real-school-data) says more.

## Watch the course

**[Tandem for School Leaders](https://michaellomuscio.github.io/tandem/)** is five short videos that start from nothing. Everything in them happens on a practice site with made-up students, so you can follow along without touching anything real.

<table>
  <tr>
    <td width="250"><a href="https://michaellomuscio.github.io/tandem/#t01"><img src="docs/images/lesson-01.jpg" width="230" alt="A frame from lesson 1"></a></td>
    <td><a href="https://michaellomuscio.github.io/tandem/#t01"><b>1. Meet Tandem, install Claude Code</b></a> (3:05)<br>See what Tandem does. Install Claude Code in the Terminal and sign in.</td>
  </tr>
  <tr>
    <td width="250"><a href="https://michaellomuscio.github.io/tandem/#t02"><img src="docs/images/lesson-02.jpg" width="230" alt="A frame from lesson 2"></a></td>
    <td><a href="https://michaellomuscio.github.io/tandem/#t02"><b>2. Install Tandem and open its browser</b></a> (2:51)<br>Install Node.js and the Tandem file. Open the Tandem browser and sign in to the practice site.</td>
  </tr>
  <tr>
    <td width="250"><a href="https://michaellomuscio.github.io/tandem/#t03"><img src="docs/images/lesson-03.jpg" width="230" alt="A frame from lesson 3"></a></td>
    <td><a href="https://michaellomuscio.github.io/tandem/#t03"><b>3. Run a report and save it as a routine</b></a> (2:50)<br>Have Claude run a saved report and export it. Save the job as a routine, read it, approve it, run it.</td>
  </tr>
  <tr>
    <td width="250"><a href="https://michaellomuscio.github.io/tandem/#t04"><img src="docs/images/lesson-04.jpg" width="230" alt="A frame from lesson 4"></a></td>
    <td><a href="https://michaellomuscio.github.io/tandem/#t04"><b>4. Work from a list of students</b></a> (2:35)<br>Give Claude a list of five students in one tab. It saves every document for each one, in folders.</td>
  </tr>
  <tr>
    <td width="250"><a href="https://michaellomuscio.github.io/tandem/#t05"><img src="docs/images/lesson-05.jpg" width="230" alt="A frame from lesson 5"></a></td>
    <td><a href="https://michaellomuscio.github.io/tandem/#t05"><b>5. Fetch only what is new, every day</b></a> (2:42)<br>Turn that into a routine that brings back only what is new, and set it to run every weekday morning.</td>
  </tr>
</table>

## What you need

- **A Mac** running macOS 13 or later. Tandem does not run on Windows, a Chromebook, an iPad or a phone.
- **[Google Chrome](https://www.google.com/chrome/)**.
- **The [Claude desktop app](https://claude.com/download)**, signed in.
- **A paid Claude plan**: Pro, Max, Team or Enterprise ([Claude's plans](https://claude.com/pricing)). The free plan does not include Claude Code, which Tandem uses.
- **Permission to install software on this Mac.** If your school manages your laptop, talk to your IT department before you start. They may need to approve the installs, or do them with you.
- **About 20 minutes**, and the password you use to log in to your Mac. One installer asks for it.

The steps below install three things:

| What | What it is | Why Tandem needs it |
|---|---|---|
| **Claude Code** | Claude in another form: it works from the Mac's Terminal instead of a chat window. It is made by Anthropic, the company that makes Claude, and it is part of your paid plan. | It does the work behind the scenes when you ask for something in the Tandem window, and when a saved routine runs. After the sign-in in Part 1 you do not have to use it yourself. |
| **Node.js** | A free, widely used program that other programs run on. | The chat in the Tandem window needs it, and so do routines you run from the panel or on a schedule. |
| **Tandem** | A small add-on for the Claude desktop app. The app calls add-ons "extensions". | It opens the Tandem browser and gives Claude the means to use it. |

## Install it step by step

There are five parts. Do them in order. Each step says what to press and what you should see. If something looks different, go to [If something goes wrong](#if-something-goes-wrong).

Two keys come up often. **Command** is the key beside the space bar, marked ⌘. **Return** is the large key at the right of the letters. Some keyboards call it Enter.

About the pictures: the ones of the Tandem window are the real thing. The ones of the Terminal, the Claude app, Finder and web pages are simplified drawings from the course, where gray bars stand in for text. Your own screen will show more words than those drawings do.

### Before you start

1. **Check your Mac.** Click the Apple menu at the top left corner of the screen, then **About This Mac**. The line that begins **macOS** should show the number 13 or higher.
2. **Check for Google Chrome.** Open **Finder**, click **Applications**, and look for **Google Chrome**. If it is not there, install it from [google.com/chrome](https://www.google.com/chrome/).
3. **Open the Claude desktop app** and check that you are signed in to your paid account. If you do not have the app yet, get it from [claude.com/download](https://claude.com/download).

### Part 1. Install Claude Code

*About 5 minutes. Almost all of the Terminal work is in this part.*

You already have Claude in the desktop app. Claude Code is the form of Claude that can carry out work on a Mac, and it is what answers when you type in the Tandem window. You install it once and sign in once.

It is installed from the **Terminal**, an app that comes with every Mac. Instead of clicking buttons, you type or paste a line of text and press Return, and the Mac carries it out. Nothing happens until you press Return. In this part you will paste one line and type two short ones.

**Step 1. Open the Terminal.**

1. Hold down **Command** and press the **space bar**. A search box appears in the middle of the screen.
2. Type `Terminal` and press **Return**.

<p align="center">
  <img src="docs/images/open-terminal.jpg" width="620" alt="The Mac's search box with the word Terminal typed in it and the Terminal application listed below.">
</p>

A plain window opens. It shows a line of text ending in `%`, something like `dana@Danas-MacBook-Air ~ %` but with your own name. (There may be a line above it that begins `Last login`.) The line ending in `%` is called the prompt. It means the Mac is waiting for you.

**Step 2. Copy the install line.** This is it:

```
curl -fsSL https://claude.ai/install.sh | bash
```

Move your pointer over the gray box above. A small copy button (two overlapping squares) appears at its right edge. Click it.

That line is Anthropic's own instruction for installing Claude Code. It fetches Anthropic's installer from claude.ai and runs it. If you would like to check it, the same line is on [Anthropic's Claude Code page](https://claude.com/product/claude-code) and in [Anthropic's Terminal guide for new users](https://code.claude.com/docs/en/terminal-guide). (claude.ai and claude.com both belong to Anthropic.) As a rule, paste a line into the Terminal only when you trust where it came from.

<p align="center">
  <img src="docs/images/claude-code-install-line.jpg" width="700" alt="Anthropic's Claude Code web page, drawn for the course, with the one-line install command and its Copy button outlined.">
</p>
<p align="center"><em>The same line on Anthropic's Claude Code page, as drawn in the course.</em></p>

**Step 3. Paste it and press Return.**

1. Click once anywhere inside the Terminal window.
2. Hold **Command** and press **V**. The line appears after the `%`.
3. Press **Return**.

Then wait. For a minute or two nothing seems to happen, because the installer shows no progress while it downloads. That is normal. Leave the window open. It has finished when you see this, with the prompt back below it:

```
Claude Code successfully installed!
```

<p align="center">
  <img src="docs/images/terminal-installed.jpg" width="700" alt="A Terminal window showing the install line, then the words Claude Code successfully installed, then the prompt again.">
</p>

**Step 4. Check that it worked.**

1. With the Terminal in front, hold **Command** and press **N**. A second Terminal window opens. Use this one from here on: a window opened after the install is sure to find Claude Code.
2. Type `claude --version` and press **Return**.

You should see a version number followed by `(Claude Code)`, for example `2.1.329 (Claude Code)`. Your number will be different.

If you see `command not found: claude` instead, the Mac does not yet know where Claude Code was put, and the installer has printed the fix. Go back to the first Terminal window and look near the end of what it printed for a part headed `Setup notes`, with a line of text under it. Drag across that line with the pointer to select it, then hold Command and press C to copy it. Click in the second window, hold Command and press V, and press Return. Then open one more window (Command and N) and try `claude --version` again. If you cannot find `Setup notes`, [Anthropic's Terminal guide](https://code.claude.com/docs/en/terminal-guide) gives the same fix under "command not found: claude".

**Step 5. Sign in.** In the same window, type `claude` and press **Return**. Claude Code starts and shows you a few screens, one after another. You cannot click inside the Terminal, so answer each one with the keyboard:

| You see | What to do |
|---|---|
| A choice of how the text should look | One choice is already marked, to suit your Terminal. It only changes colors. Press **Return**. |
| A choice of how to sign in | **Claude account with subscription** is already marked. It is the one for a paid plan. Press **Return**. |
| A Claude page opens in your web browser | Sign in if it asks, with the same account you use in the Claude app. Then approve the request. In the drawing below the button reads **Authorize**. |
| Back in the Terminal: `Login successful` | You are signed in. Press **Return**. |
| A few short screens of notes | Read them, and press **Return** on each. |
| A question about trusting a folder | **No, exit** is already marked. Press **Return**. More on this below. |

Claude Code changes often, so you may meet a screen that is not in this table. Most only need **Return**. If one asks something you are unsure about, stop there and look at [Anthropic's quickstart](https://code.claude.com/docs/en/quickstart), which shows the current sign-in.

<p align="center">
  <img src="docs/images/claude-code-approve.jpg" width="340" alt="The approval page in the web browser, drawn for the course: an account card for the fictional Dana Whitlock and an Authorize button.">
  &nbsp;
  <img src="docs/images/login-successful.jpg" width="416" alt="The Terminal showing the words Login successful.">
</p>
<p align="center"><em>Left: the approval page in the browser, as drawn in the course. Your own name will be on it. Right: the Terminal afterwards.</em></p>

The last screen is a safety question. It asks whether Claude Code may read and change the files in your home folder. Tandem does not need that, so the answer here is **No, exit**, which is already marked:

<p align="center">
  <img src="docs/images/trust-question.jpg" width="700" alt="The Terminal showing Claude Code's safety question about the home folder, with the answer No, exit marked.">
</p>

When you press **Return**, Claude Code prints two lines and closes:

```
Claude Code didn't start because this folder isn't trusted.
Run claude again and choose Yes, or run it in another folder.
```

It reads like an error, but it is what you want. You opened Claude Code only to sign in, and you are signed in.

You can close the Terminal windows: click the red button at the top left of each.

### Part 2. Install Node.js

*About 3 minutes.*

1. Go to **[nodejs.org](https://nodejs.org/)** and click **Get Node.js®**.
2. On the download page, look below the dark box for two buttons, and click **macOS Installer (.pkg)**. (The dark box is another way to install it, through the Terminal. You do not need it.)

   <p align="center"><img src="docs/images/nodejs-download.jpg" width="640" alt="The Node.js download page, drawn for the course, with the macOS Installer (.pkg) button outlined."></p>

3. When the download finishes, open the file: double-click it in your **Downloads** folder, or click it in your browser's list of downloads. An installer window opens.
4. Click **Continue**, **Agree** and **Install** as it asks. The Mac then asks for the password you use to log in to your Mac, or for Touch ID. Type it yourself.

   <p align="center"><img src="docs/images/nodejs-password.jpg" width="640" alt="The Node.js installer asking for the Mac's password, drawn for the course, with a tag that says YOU on the password box."></p>

5. When it says **The installation was successful**, close the window. If the Mac asks whether to move the installer to the Trash, either answer is fine.
6. To check, open a Terminal window (Command and the space bar, type `Terminal`, Return), type `node --version` and press **Return**. You should see `v` and a number that is 22 or higher, for example `v26.14.0`. Then close the Terminal window.

### Part 3. Install Tandem

*About 2 minutes.*

1. **Download the Tandem file: [Tandem-0.6.1.mcpb](https://michaellomuscio.github.io/tandem/Tandem-0.6.1.mcpb).** It is saved in your **Downloads** folder. If your browser asks whether to keep a file of a kind it does not know, this is the file you want.
2. Make sure the **Claude desktop app is open**.
3. Open your **Downloads** folder in Finder and double-click **Tandem-0.6.1.mcpb**.

   <p align="center"><img src="docs/images/tandem-file-in-downloads.jpg" width="640" alt="A Finder window showing the Downloads folder with the file Tandem-0.6.1.mcpb outlined."></p>

4. The Claude app comes to the front and shows a card for **Tandem Browser**. Your card will show more words than the drawing below. Read what the app tells you about the extension, then click **Install**.

   <p align="center"><img src="docs/images/tandem-install-card.jpg" width="640" alt="The Claude desktop app, drawn for the course, showing a card titled Tandem Browser with an Install button."></p>

That is all there is to install. Part 4 is the test that it worked.

**If double-clicking does not bring up that card:** with the Claude app in front, click **Claude** in the menu bar at the top of the screen, then **Settings…**. Choose **Desktop app**, and click **Manage** next to **Extensions**. Then click **Advanced settings**, then **Install Extension…**, and pick the Tandem file. Anthropic's [help page on extensions](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop) has more.

**If your school has a Team or Enterprise plan:** the plan's owner can switch extensions off, or allow only certain ones. If the app will not install Tandem, ask the person who manages your school's Claude plan.

### Part 4. Open the Tandem browser

*About 1 minute.*

1. In the Claude app, start a **new chat**.
2. Type `Open the Tandem browser.` and press **Return**.
3. The app asks whether Claude may do this. Choose **Always allow**. Tandem gives Claude a set of separate abilities (open a page, click, read a table, save a file and so on), which the app calls tools, and the app asks about each one the first time Claude uses it. So you will see this question several times at first, and then less and less.

   <p align="center"><img src="docs/images/always-allow.jpg" width="640" alt="A chat in the Claude desktop app, drawn for the course. The request reads Open the Tandem browser. Below it the app offers Allow once, Always allow and Decline, with Always allow outlined."></p>
   <p align="center"><em>As drawn in the course: one tool has already been allowed, and the app is asking about the next.</em></p>

4. A separate Chrome window opens. It looks like ordinary Chrome, but its first tab is titled **Tandem** and the **Tandem panel** runs down its right side. This is the Tandem browser, and it is where Claude works.

   <p align="center"><img src="docs/images/tandem-first-open.jpg" width="820" alt="The Tandem browser just after it opens: a welcome page on the left and the Tandem panel on the right, with a Take over button, five tabs and a box for typing a request."></p>

If the window is there but the panel is not, see [If something goes wrong](#if-something-goes-wrong).

A quick tour of the panel:

- **The box at the top** says who has control. **Take over** stops Claude at once. **Hand back to Claude** lets it carry on.
- **Claude** is where you ask for things. A switch at its top reads **Chat** and **Terminal**. Leave it on **Chat**.
- **Routines** holds the jobs you have saved.
- **Sites** shows which sign-ins Tandem is keeping an eye on, and lets you limit what Claude may do on the site you are looking at.
- **Results** lists what each job brought back, with a button that opens its folder.
- **Help** says what Tandem does and never does.

To open the Tandem browser on another day, ask the same way in the Claude app: *Open the Tandem browser.*

### Part 5. Your first job, on the practice site

*About 3 minutes. Nothing here is real, so you cannot harm anything.*

Tandem comes with a practice site: a made-up admissions portal called Practice Academy, with invented applicants, documents and reports. It exists only on your Mac.

From here on you type in the **Tandem panel**, inside the Tandem window, and not in the Claude app. Asking in the app also works, but the panel shows each step as it happens.

1. Look at the **Claude** tab of the panel. Under the three numbered steps is a line that begins *Or try it first*. Click the underlined words **open the practice site** in that line. The portal's sign-in page opens.
2. **Sign in yourself.** Type any email address (a made-up one is fine) and the password `practice`, then click **Sign in**. The portal's dashboard opens, with **Dashboard**, **Applicants** and **Reports** along its top. Signing in is always your job: Claude never types a password.

   <p align="center"><img src="docs/images/practice-sign-in.jpg" width="820" alt="The practice portal's sign-in page in the Tandem browser, with a made-up email address typed in and the password box filled."></p>

3. Click in the box at the bottom of the panel, the one that says *Ask Claude to do something in this browser…*, and type this (or copy it from here and paste it):

   > Open Reports, run the saved report "Applicants pending review", then export it as a CSV file and save it.

   <p align="center"><img src="docs/images/first-job-request.jpg" width="820" alt="The practice portal's dashboard in the Tandem browser, with the request typed into the box at the bottom of the panel, next to the Send button."></p>

4. Click **Send**, and watch. On the left, the pages change as Claude works. On the right, each thing it does appears as a short line.
5. After a short wait (about 20 seconds when the course was recorded), Claude says what it did, and a card appears: **1 file saved in downloads**, with the name of the file, *Applicants pending review.csv*. Click **Show in Finder** to see the file. The "downloads" on the card is Tandem's own folder, not the Downloads folder of your Mac, so that button is the way to find it.

   <p align="center"><img src="docs/images/first-job-result.jpg" width="420" alt="A close view of the panel: Claude's answer, then a card that reads 1 file saved in downloads, Applicants pending review.csv, with a Show in Finder button."></p>
   <p align="center"><em>A close view of the panel when the job is done.</em></p>

That is the whole idea. You asked in plain words, Claude did the clicking, and a file landed in a folder.

Three more things to try while you are here:

- While Claude is working, press **Take over**. It stops at once. **Hand back to Claude** lets it carry on.
- Ask for something else in your own words. For example: *Save every document for the first five applicants, in a folder named for each one.*
- If the box at the top of the panel shows **Approve** and **Deny**, Claude is asking before it presses something that looks like it cannot be undone. On the practice site either answer is safe.

### Where to go next

- **Make it a routine.** [Lesson 3](https://michaellomuscio.github.io/tandem/#t03) saves that report job so it can run again without being asked each step. You read exactly what it may do, and approve it once.
- **Use a list.** [Lesson 4](https://michaellomuscio.github.io/tandem/#t04) opens a list of students in a second tab and has Claude fetch every document for each one.
- **Only what is new, every day.** [Lesson 5](https://michaellomuscio.github.io/tandem/#t05) turns that into a routine that brings back only what was added, and schedules it for weekday mornings.
- **The written guide to all of this** is [SETUP.md](SETUP.md).

## Before you use it with real school data

1. **Get your school's approval first.** Talk to your school's attorney and your IT department, and follow your school's policies on AI and on student information. Laws and contracts about student and employee records apply to your school in ways this page cannot judge. The company that runs your school system may also have rules about automated use. Read them first.
2. **Know where the information goes.** The pages Claude reads are sent to Claude under your own Claude account, the same as when you paste something into a chat. That includes the rows of a spreadsheet you ask it to use. The files it downloads stay on your Mac, in the folder you chose: Claude is told a file's name and size, not what is in it. Tandem also keeps a step-by-step record of each job on your Mac for 30 days, with pictures of the pages unless you turn the pictures off. Nothing is sent anywhere else.
3. **Sign in inside the Tandem window.** Type your system's address into the Tandem browser and sign in the way you normally do. Tandem keeps you signed in for as long as the site does. Sign in only to what you want Claude to reach.
4. **Start small, and watch.** Try one report, or two students. Check what came back before you rely on it. Claude makes mistakes.
5. **Treat the first real job as a rehearsal.** Everything in the course was recorded on Tandem's practice site, and every school system is different. Three things have not yet been tried: a school's own live system, a private Google Sheet as the list (a public sample sheet and the practice list were used), and a schedule left to run day after day.

## If something goes wrong

| What you see | What to do |
|---|---|
| The install line seems stuck | It shows no progress while it downloads. Give it a few minutes. If it ends with an error instead of the success line, see [Anthropic's install troubleshooting](https://code.claude.com/docs/en/troubleshoot-install). |
| `command not found: claude` | See the paragraph under [Step 4 of Part 1](#part-1-install-claude-code): the installer printed the fix under `Setup notes`. |
| The sign-in page did not open in your browser | In the Terminal, press the **C** key to copy the sign-in address. Paste it into your browser's address bar. |
| `command not found: node` after Part 2 | Close the Terminal window, open another and try again. If it still says so, run the Node.js installer again. |
| Double-clicking the Tandem file does nothing | Open the Claude app first and try again, or use **Settings** as described in [Part 3](#part-3-install-tandem). |
| The Claude app will not install Tandem | On a Team or Enterprise plan the owner may have switched extensions off. Ask the person who manages your school's Claude plan. |
| The Claude app keeps asking whether to allow a Tandem tool | Choose **Always allow**. It asks once for each tool. |
| Claude answers in the app but nothing happens in the browser | Say where: *In the Tandem browser, ...* |
| The Tandem panel is not there | In the Tandem window, click the Tandem button in Chrome's toolbar. It is under the puzzle-piece button at the top right until you pin it. |
| The panel says *this Mac also needs Node.js* | Do [Part 2](#part-2-install-nodejs). Then quit the Claude app, open it again, and ask it to open the Tandem browser. |
| The panel says *Claude Code is not signed in on this Mac* | Press **Terminal** at the top of the panel's Claude tab, type `claude`, press Return and sign in. Then go back to **Chat**. |
| The panel says Claude Code *was not found on this Mac* | Do [Part 1](#part-1-install-claude-code). |
| *Claude needs you: Sign in to …* | The site signed you out. Sign in again in the Tandem window, then press **Done, hand back**. |
| You cannot find the files | Open the **Results** tab of the panel and press **Open folder** on the job. |
| Anything else | The **Results** tab, then **Step by step** on the job, shows exactly what Claude did. [SETUP.md](SETUP.md) has a longer list. |

## Questions people ask

**Does it cost anything?** Tandem is free. It uses your paid Claude plan, and the work Claude does in Tandem counts toward that plan's limits like any other work you give Claude.

**Does it work on Windows, a Chromebook or an iPad?** No. It runs on a Mac.

**Can Claude see my passwords?** No. Tandem refuses to type into password, code and card boxes, and never shows Claude what is in them. If you let Chrome save a password in the Tandem window, it is saved in that browser only, and Claude cannot read it.

**Does it change my everyday Chrome?** No. The Tandem browser is a separate window with its own sign-ins.

**Can it change things in my school system?** Claude can click and type on the pages it works in, so yes, it could. Three things limit that. Anything that looks like it cannot be undone (send, submit, pay, delete, publish) waits for your approval. A routine saved for looking and downloading refuses to fill in forms at all. And on the panel's **Sites** tab you can set the site you are looking at to **Look only**, which lets Claude read, search and download there and nothing else.

**Where do my files go?** A one-off job saves into Tandem's own downloads folder, which the **Downloads folder** button on the Results tab opens. A routine saves into the folder you name when you save it, for example a folder on your Desktop.

**Can it run while I am away from my desk?** Yes. A routine can be given a schedule, for example weekdays at 7:00. It runs only if the Mac is awake and you are logged in at that time. A laptop that is asleep with its lid closed will miss the run.

**How do I update Tandem?** Download the newest file from [the course page](https://michaellomuscio.github.io/tandem/) and open it as in [Part 3](#part-3-install-tandem). Your sign-ins, your routines and the files you saved stay where they are. Then look at the list of extensions (step 3 just below shows where it is). If **Tandem Browser** is there twice, remove the one whose **Made by** line does not end in "LLC", which is an earlier copy, and restart your Mac. If one of your routines runs on a schedule, press **Stop schedule** on it and give it its schedule again, so that it uses the new copy.

**How do I remove it?**

1. Save any files you want to keep. On the **Results** tab of the panel, **Downloads folder** opens the files from one-off jobs. Files from routines are already in the folders you chose.
2. If you gave any routine a schedule, press **Stop schedule** on it.
3. With the Claude app in front, click **Claude** in the menu bar, then **Settings…**. Choose **Desktop app**, click **Manage** next to **Extensions**, and remove Tandem there.
4. Restart your Mac, so that nothing of Tandem is still running.
5. Tandem keeps its sign-ins, routines and one-off downloads in a hidden folder named `.tandem` in your home folder. To delete it: in Finder choose **Go**, then **Home**. Hold **Command** and **Shift** and press the period key, so that hidden items show. Move the folder named `.tandem` to the Trash. The same three keys hide the hidden items again.

Claude Code and Node.js are separate programs. Anthropic's [setup page](https://code.claude.com/docs/en/setup#uninstall-claude-code) explains how to remove Claude Code.

**What is GitHub, and do I need an account?** GitHub is a website where people publish software. You do not need an account to read this page, watch the course or download Tandem.

## For the technically minded

- **[MANUAL.md](MANUAL.md)** is the full manual: everything Tandem does, how its permissions work, the `tandem` command, and how it is built.
- **[SETUP.md](SETUP.md)** is the short guide to jobs and routines.
- **Get the code:** `git clone --single-branch https://github.com/michaellomuscio/tandem.git` (the other branch, `gh-pages`, holds the course's videos, about 140 MB, which the code does not need), or use GitHub's **Download ZIP**.
- **Install from source for Claude Code** instead of the app file: run `./install.sh` in the folder. It needs Node.js 22 or newer and Google Chrome. It adds a `tandem` command and registers Tandem's tools with Claude Code. Both ways of installing can be used together.
- **Build and test:** `npm install`, then `npm test` runs the test suites against a real Chrome on a throwaway profile. Keep the folder somewhere ordinary inside your home folder: a few checks save files beside the code, and Tandem refuses to save a routine's files in a hidden folder or outside the home folder. `node tools/build-app.mjs` builds the `.mcpb` file for the Claude desktop app.
- **How it fits together:** a Claude session talks to a small MCP server (`src/mcp.js`), which talks to one local background process (`src/daemon.js`), which drives the Chrome already on the Mac. The panel is a small Chrome extension (`extension/`).

## Open source

Tandem is open source under the [MIT License](LICENSE). You may use it, change it and share it, including in your own products, as long as the license notice stays with it. It comes with no warranty.

It builds on other people's open-source work, each under its own license: `playwright-core` (Apache 2.0), `node-pty` (MIT) and xterm.js (MIT).

The course is a separate work. Its videos, words and pictures are © 2026 Lomuscio Labs LLC. You are welcome to watch it, share links to it, and show it in your own school's meetings, classes and training. The [terms on the course page](https://michaellomuscio.github.io/tandem/#terms) say more.

## About and fine print

Tandem was made by Michael Lomuscio, a school leader, researcher and educator who writes [Fullstack Educator](https://fullstackeducator.substack.com).

Tandem and its course are a project of Lomuscio Labs LLC. Fullstack Educator is a publication of Lomuscio Labs LLC.

- **For education only.** Nothing here is legal, technology, security, privacy or compliance advice. Talk to your school's attorney and IT department before you use Claude or Tandem at school.
- **No warranty.** Tandem and everything on this page are provided "as is". You use them at your own risk. To the fullest extent the law allows, Lomuscio Labs LLC and Michael Lomuscio are not liable for any loss or damage arising from their use.
- **Independent.** Tandem is not affiliated with, sponsored by or endorsed by Anthropic, Google, Apple, the Node.js project, or the maker of any school system.
- **The examples are invented.** The school, the people and the data in the pictures and videos are fictional.
- **The full terms** are on [the course page](https://michaellomuscio.github.io/tandem/#terms). Using Tandem means you accept them.
