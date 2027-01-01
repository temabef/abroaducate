# Fee waiver weekly update

`.github/workflows/fee-waiver-weekly-update.yml` runs `weekly-update.ts` every Monday at 04:23 UTC, with backup triggers on Monday 09:47 UTC and Tuesday 06:11 UTC in case GitHub delays or drops a scheduled run (only the first one in each week does any work).
It writes straight to Supabase. The `/fee-waivers` pages and blog status boxes read Supabase on every
request, so data changes go live at once, with no PR or deploy. Only code changes need a PR.

## What a run does

1. **Closes past routes.** A route whose `closes_on` (or `apply_by`) has passed gets `status = closed`.
   The pages already show "Closed this cycle" from the dates; the status is used for the log and summary.
2. **Finds inputs.** Follows "fee waiver" / "application fee" links on each school's admissions page
   (up to 2 per school) and reads new reader reports that include a `.edu` evidence link.
3. **Re-checks entries.** Fetches every page an entry cites. The fee/waiver/deadline text is hashed
   (`fee_waiver_sources.content_hash`).
   - Unchanged → the entry is re-confirmed (`last_verified_on = today`, which also moves `review_due_on`).
   - Changed, never seen, or a route closed and the page was not read by the model in 4 weeks → the model
     compares page and record and proposes changes. Each proposed value needs a quote that must appear
     verbatim on the fetched page, and dates, fees and codes must appear in that quote. Anything that fails
     these checks is dropped.
4. **Finds new schools.** One Claude web search for US `.edu` fee waiver pages not in the database (max 5
   new schools a run), then the same quote-checked extraction.
5. **Publishes or queues** (`FEE_WAIVER_PUBLISH_MODE`):
   - `edu` (default, chosen 2026-12-06): changes backed by a verified quote on a `.edu` page go live.
     Only removals wait: a waiver the school dropped (`end_route`) or a change to "no waiver". US-only waivers publish too, labelled as not open to international applicants.
   - `review`: every fact change waits; only closing past routes and re-confirming happen automatically.
   Evidence from another website (event platforms, newsletters, blogs, reader reports) is never trusted on its
   own: the job follows that page's links to the university's own `.edu` pages and must find the quote there.
6. **Logs and reports.** Every change is a row in `fee_waiver_changes` with old and new values, the quote,
   and the source. `/admin/fee-waivers` lists pending changes (Approve / Reject / Approve all), recent
   changes (Undo) and runs. A summary email goes out after each run, and the GitHub run page shows it too.

## Safety, idempotency, limits

- One completed run per ISO week (`fee_waiver_update_runs.run_key`); a re-run that week exits unless forced.
  The workflow's `concurrency` group stops overlapping runs.
- `fee_waiver_changes.fingerprint` is unique: the same proposal is never queued twice, and rejected or
  undone changes are never re-applied.
- Applying checks the current value still equals the value the change was proposed against, so a hand edit
  is never overwritten. Set `fee_waiver_entries.auto_update = false` to keep the job off an entry entirely.
- Fetching: honours robots.txt, 3 s between requests to one host, 25 s timeout, 3 MB cap, 400 pages per run.
  Model: max 120 calls per run, retries with backoff on 429/5xx. A failed model check leaves the old hash so
  the page is retried next week.

## Setup (once)

GitHub → repo Settings → Secrets and variables → Actions:

| Secret | Where to copy it from |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → service_role |
| `ANTHROPIC_API_KEY` | Claude Console (platform.claude.com) → API Keys → Create key |
| `CUSTOMER_IO_API_KEY` | Same as the Cloudflare variable of that name (Customer.io App API key) |

Optional repository **variables**: `FEE_WAIVER_REPORT_EMAIL` (defaults to the site's from address),
`FEE_WAIVER_PUBLISH_MODE` (`edu` or `review`), `FEE_WAIVER_MODEL` (default `claude-opus-5-5`),
`FEE_WAIVER_MAX_NEW_SCHOOLS` (default 5, 0 turns new-school search off), `FEE_WAIVER_MAX_NEW_ROUTES` (default 3 new routes per school unit per run; related service and partner programs are grouped into one route).

Then run `supabase/migrations/20261207000001_fee_waiver_auto_updates.sql` in the Supabase SQL editor.

## Running by hand

Actions → Fee waiver weekly update → Run workflow. Tick **dry run** to see what it would do without
writing anything. `only` limits a run to one school slug.

Locally: `SUPABASE_SERVICE_ROLE_KEY=… ANTHROPIC_API_KEY=… node scripts/fee-waivers/weekly-update.ts --dry-run`.
Tests: `npm run test:fee-waivers`.

## Model

Claude (`claude-opus-5-5` by default) with medium effort. Requests opt into server-side refusal fallbacks
(`fallbacks: "default"`), so a rare safety decline is retried on a fallback model in the same call. Rough cost:
a full re-check of ~25 entries plus one search is about $1 to $3; weeks where pages are unchanged cost almost
nothing, because unchanged pages skip the model.
