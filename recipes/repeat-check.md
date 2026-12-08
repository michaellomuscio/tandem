# Recipe: go through a list of people or pages and fetch only what is new

Rehearsed end to end on the practice portal (six applicants; files behind download links,
viewer links and buttons; a second run fetched only what had been added). Not yet run on a
real school system: watch the first real run.

Goal: for each person or page on a list, save the files that were not there last time, in a
folder per person, and end with a summary.

1. `check_sign_in` for the site. If the sign-in has expired, hand over with
   `request_user_takeover` ("Sign in to the portal") and `wait_for_user`. If nobody comes,
   stop and say so; do not go on to report "nothing new".
2. Get the list. If the instructions give it, use that. If it lives in a spreadsheet (a
   Google Sheet tab or address, a table in another tab, or an .xlsx or .csv file the user
   put in the folder for Claude's files), read it with `read_table` now, so the run uses
   the list as it is today. Reading a tab this way does not move you off the tab you are
   working in; leave the list as you found it.
3. Work out each person's page address. If the instructions give the pattern
   (`…/applicants/<ID>`), build the addresses from the list. If people can only be found by
   searching, search for each one; if a search gives more than one match, or none, do not
   guess: note it and move on.
4. Try one page first: open it and call `save_files` with `dry_run: true`. What it would
   take should be exactly the files the page lists. If it takes too much or too little,
   narrow it with `match` (the words on the links), `in_row`, or a `selector` from `inspect`.
5. Then do them all in one call: `save_files` with `pages`, one entry per person,
   `{ "url": the person's page, "into": "Last, First (ID)", "list": the ID }`, plus whatever
   `match` or `selector` step 4 settled on. It fetches only files it has not fetched before
   and remembers each one once it is saved. If it says it paused, call it again with exactly
   the same arguments until it has finished.
6. Anything it reports as not saved: leave it. It was not remembered, so the next run tries
   again. Do not print a page to PDF in place of a file that would not download.
7. Summary, person by person: what was new (the file name, and the date the page shows if
   that matters), or "nothing new"; then anything that could not be fetched and why; then
   the folder everything is in.

Naming: the site's own file names are kept; if two would collide, Tandem adds a number. Put
ids in folder names when the instructions give them ("Lovelace, Ada (1001)").

If the files' addresses change at every visit (signed links that expire), everything will
look new on each run. In that case use `check_new` and `mark_seen` with the file names, and
`save_files` with `again: true` and `in_row` for just the new ones.

Do not open anything outside the list, edit any record, or press Save, Submit or Delete.
