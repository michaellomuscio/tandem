# Recipe: collect data from a site into a file

The tools here are tested against a local test site; real sites vary. Check the first few
rows of every result against the page before trusting the rest.

Before starting, settle three things with the user if they are not already clear: what
exactly to collect, roughly how much (pages or rows), and that they may collect it (their
own account data, public data they may use, or a site whose terms allow it). Tandem reads
`robots.txt` before a multi-page run and stops if the path is barred; `robots_override` is
only for the user's own data or their stated permission, and the reason is logged.

1. Open the first page and look at it with `snapshot`.
2. Pick the simplest tool that fits:
   - The site's own Export or Download button, if it has one: that is the site's data as
     the site means it. See the `saved-reports` recipe.
   - A real table: `extract` kind `table` (add `with_links: true` to keep link addresses).
   - Repeated cards or rows: `inspect` one item to get its selector, then `extract` kind
     `records` with `selector` and `fields` (for example
     `{"title": "h3", "url": "a@href", "price": ".price"}`).
   - Everything a page links to: `extract` kind `links`, with `match` to narrow it.
   - The readable text of an article: `extract` kind `article`.
   - Data drawn in charts or loaded as you scroll: `capture_responses` start, reload (and
     scroll to the end), list, then save with `save_as: "xlsx"` and index `"all"`: the
     records behind the page become one spreadsheet. This is often the cleanest source.
   - A Google Sheet: `read_table` (a snapshot cannot see its cells).
3. Try it on one page first and compare three rows with what the page shows.
4. More on the same page: `load_more_text` for a "Load more" button, `scroll_to_load` for
   pages that grow as you scroll.
5. More pages: `collect_pages` with the same `extract` options. It follows "Next" by itself;
   give `next_text` or `next_selector` if the control is unusual, or `urls` for a known list.
   Keep the default pace. Start with a small `max_pages`, check the file, then run the rest.
6. Save tables as `xlsx` when a person will open the file (ids keep their leading zeros,
   accents survive); `csv` or `json` when another program will read it.
7. Report: the file path, rows collected, pages visited, why it stopped, and anything that
   looked off (empty columns, repeated rows, a page that returned nothing).

Stop and tell the user when a site shows a sign-in wall, a human check, a 403 or a 429. Do
not slow-walk around a limit, rotate anything, or retry in a loop: the site is saying no.
Do not collect personal data about people beyond what the user asked for and may hold.
