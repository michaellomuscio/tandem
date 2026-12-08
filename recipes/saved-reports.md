# Recipe: run saved reports and export each one

Rehearsed on the practice portal (three reports: Run, wait, Export, CSV). Not yet run on a
real system: watch the first real run.

Goal: for each report on a list, run it, export the result as a file, and say how many rows
each one had. Change nothing.

1. `check_sign_in` for the site. If it needs a sign-in, hand over and wait; if nobody comes,
   stop and say the sign-in has expired.
2. For each report, in order:
   a. Open its address, or find it by name in the site's list of reports.
   b. If the results are not already showing, press its Run button (it may be called
      Search, Refresh or View), then `wait_for` something that only shows once it has
      finished: a row count, "Finished", the first column heading. Never export a report
      that is still loading.
   c. Note the number of rows the page says it has.
   d. Press Export (or Download) and choose the format the instructions ask for; Excel or
      CSV if they do not say. Then `downloads` with `wait_seconds: 60`. If the export opens
      in a new tab instead of downloading, `save_files` on that tab keeps it.
   e. If the site has no export at all, collect the table instead: `collect_pages` (it
      follows "Next") with `extract` kind `table`, named after the report.
3. If a report shows an error, or no rows, say so and go on to the next.
4. Summary: each report, its row count and the file saved; then anything that failed.

A routine needs the buttons it presses listed on its `allow:` line (for example
`allow: Run, Export, CSV file`), or Tandem stops to ask each time.

To check an export against the page, `read_table` with `file` reads the saved file back:
its row count should match what the page showed.

Do not save views, change filters that are stored with the report, schedule anything, or
press Delete.
