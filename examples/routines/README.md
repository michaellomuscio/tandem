# Example routines

A routine is a job you teach once. After you approve it, it runs without asking again.
It is a text file in `~/.tandem/routines/`: a few settings, then the job in plain words.

    ---
    sites: portal.example.com        the only sites it may open (strongly recommended)
    mode: read                       look, search, filter and download only; never fills in a form
    allow: Run, Export               buttons it may press without asking (exact labels, its sites only)
    save_to: ~/Desktop/Portal files  where downloads and the summary go
    screenshots: off                 keep no pictures of the pages in the record (private data)
    recipe: repeat-check             optional: a recipe from ../../recipes to follow
    model: sonnet                    optional: which Claude model runs it
    ---
    What you want done, in plain words: the addresses, the names or ids to go through,
    what to download, how to file it, what the summary should say.

Two ways to make one:

- Ask Claude. Do the job once together in the Tandem browser, then say "save this as a
  routine called portal-new-files". Claude writes the file; it cannot approve it.
- Write it yourself: "Write one myself" on the panel's Routines tab (a short form), or
  `tandem routines new <name>`, then edit the file.

Then:

    tandem routines show <name>       read what it does and may do
    tandem routines approve <name>    say yes once; it then runs without asking
    tandem run <name>                 run it now and watch
    tandem schedule <name> --hour 7 --weekdays --dry-run     look at the schedule first
    tandem schedule <name> --hour 7 --weekdays               7:00 every weekday
    tandem unschedule <name>

Your approval covers the exact text of the file. Change anything in it and it asks again.

While it runs it keeps a record of what it has already fetched, so the next run only
fetches what is new (`tandem routines forget <name>` clears that). When it needs you (an
expired sign-in, a human check) it notifies you and waits about ten minutes, then carries
on with whatever it can. When it ends you get a notification and a summary page in
`save_to` (the report, then a list of every file saved, each a link); the panel's Results
tab and `tandem runs` show what came back, and `tandem runs open` shows each step.

| Example | What it shows |
| --- | --- |
| `hello.md` | The smallest possible routine |
| `portal-new-files.md` | Go through a list of people, download only what is new, one folder each |
| `list-from-a-sheet.md` | The list of people is read from a Google Sheet each time it runs |
| `saved-reports.md` | Run saved reports and export each, with two pre-approved buttons |
| `monthly-invoices.md` | Download last month's invoices from two services |
| `dashboard-morning.md` | Read a dashboard and report, changing nothing |
