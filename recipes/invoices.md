# Recipe: download invoices

Not yet run end to end on the real sites through Tandem. First run: watch it.

Goal: every invoice or receipt for the period asked for, saved as files, with a list of what
was saved. Change nothing on the account.

1. `check_sign_in` for the site. If it needs a sign-in, `request_user_takeover` with the
   reason "Sign in to <site>", then `wait_for_user`. Never type a password or a code.
2. Open the billing page.
   - Vercel: `https://vercel.com/<team>/~/settings/invoices`. Ask the user for the team
     name if you do not have it. The list is short until you press **Load More**; press it
     until it is gone (or use `extract` with `load_more_text: "Load More"` to list the rows).
     Each row has a ⋯ menu with **Download PDF**.
   - Supabase: organization **Billing**, section **Past Invoices**. Rows have **Download
     invoice** and sometimes **Download receipt**. The list shows 5 rows a page; use its
     next-page control until the last page.
   - Other sites: look for Billing, Invoices, Receipts or Payment history under the account
     or organization settings.
3. First list what is there: `extract` kind `table` (or `records`) so you know how many rows
   to expect and their dates and amounts. Keep only the period the user asked for.
4. If each row has a plain download link, take them all at once: `save_files` with `match`
   set to the words on the links ("Download PDF", "Download invoice"), after a `dry_run`
   to check the count. If the download sits in a ⋯ menu, open each row's menu and press
   the item, then `downloads` with `wait_seconds: 30`; one row at a time.
5. If a row has no file to download, open the invoice page and use `save_pdf`.
6. Finish with: how many rows the page listed, how many files were saved, the full path of
   each file, and any row that failed and why. If the two counts differ, say so plainly.

Do not: open payment methods, change the plan, press anything named Pay, Upgrade, Cancel or
Delete, or retry a download more than twice.
