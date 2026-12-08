# Recipe: check a dashboard

Not yet run end to end on a real dashboard through Tandem. First run: watch it.

Goal: read the numbers that matter and report them. This is a read-only job: run it with
`mode: read` in the routine so Tandem refuses typing and risky buttons even by mistake.

1. `check_sign_in` for the site. If it needs a sign-in, hand over and wait; if nobody comes,
   stop and report that the sign-in has expired.
2. Open the dashboard page. `wait_for` a piece of text that only shows once the numbers have
   loaded (a heading, a unit, "Last updated"), so you do not read a half-loaded page.
3. Read it with `snapshot`. For a table use `extract` kind `table`. If the numbers are drawn
   in a chart with no text, `capture_responses` (start, then `history` reload, then list)
   usually shows the data the chart was drawn from; otherwise take a `screenshot` and read it.
4. Changing a date range or a filter is fine. Do not save views, edit settings, acknowledge
   alerts, or export on a schedule.
5. Report: each number with its label and the period it covers, when the page says it was
   last updated, anything that looks wrong (errors, empty panels, a number at zero that is
   normally not), and where you could not read something.

Say "I could not read X" rather than estimating from a chart.
