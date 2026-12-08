# Recipes

Step-by-step notes for jobs Tandem does often. Each one was written from notes on how the
site behaves and from Tandem's tested tools. `repeat-check`, `saved-reports` and `scrape`
have been rehearsed on the practice portal that comes with Tandem; **none has been run end
to end on the real site yet**. Treat the first run of each as a rehearsal: watch it, and fix
the recipe where the site differs.

| Recipe | Job |
| --- | --- |
| [invoices](invoices.md) | Download every invoice from a billing page (Vercel, Supabase, similar) |
| [dashboard-check](dashboard-check.md) | Look at a dashboard and report the numbers, changing nothing |
| [substack-draft](substack-draft.md) | Put a post into Substack as a draft, never published |
| [youtube-private-upload](youtube-private-upload.md) | Upload a video to YouTube as Private |
| [scrape](scrape.md) | Collect a table or a list of records from a site into a file |
| [repeat-check](repeat-check.md) | Go through a list of people or pages, fetch only what is new since last time |
| [saved-reports](saved-reports.md) | Run saved reports and export each one |

A routine uses one by naming it: `recipe: invoices` at the top of the routine file. Claude
can also read one at any time with the `recipe` tool.
