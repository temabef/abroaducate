# Application fee waiver database: step 1 proposal

Status: draft for review (6 Dec 2026). No migration has been written or applied yet.

## 1. What already exists and what this reuses

| Existing pattern | Where | Reused how |
|---|---|---|
| `blog_posts` (slug URLs, `status` draft/published, public-read RLS on published rows) | `supabase/migrations/20250815000001_simple_blog_system.sql` | Same `status` + public-read-only-published RLS, same `update_updated_at_column()` trigger |
| `programs` deadline lifecycle (`deadline_status` enum, `deadline_cycle_year`, `deadline_last_evaluated_date`, `deadline_next_refresh_due`) | `20260503000001_add_program_deadline_lifecycle.sql` | Same idea for freshness: `last_verified_on`, `review_due_on`, cycle year, a verification-status enum |
| `universities` table | `20260409000001_create_universities_table.sql` | **Not reused for US schools.** It holds 261 European schools only, needs `city`, has no slug, and feeds `/universities` (low/zero-tuition Europe). Instead the new schools table has an optional `university_id` link so European schools can join later without duplicating. |
| Admin check | `public.is_admin()` (admin_users table + super-admin emails) | Used in write policies |
| URLs | `/blog/[slug]`, `/scholarships/[slug]` (UUID), `/programs/[id]` | New pages use readable slugs, not UUIDs, because these pages exist to rank for "<school> application fee waiver" |

## 2. Proposed schema (four tables)

```
fee_waiver_schools     one row per institution
  └─ fee_waiver_entries   one row per school + unit (grad school / department) + degree levels + entry cycle
        └─ fee_waiver_routes   one row per way to avoid the fee (no fee, automatic, request, code, event, partner program)
fee_waiver_reports     "report a change" submissions from readers
```

Why routes are a separate table: one school often has several ways in, each with its own eligibility, window and source. UWM alone has four (info session, open house, prep-program grant, alumni PhD). Event and code waivers also open and close each cycle, so each route carries its own dates and source.

### fee_waiver_schools
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| slug | text unique | `duke-university` |
| name | text | |
| aliases | text[] | for search: `{UWM, UW-Milwaukee}` |
| country_code | char(2) | `US` now; `GB`, `CA`, `DE` later |
| region | text | state / province |
| city | text null | |
| website_url, grad_admissions_url | text | |
| university_id | uuid null → universities | link for European schools later |
| blog_post_slug | text null | the existing guide for this school, if any |
| created_at, updated_at | timestamptz | |

### fee_waiver_entries (the row people search for)
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| school_id | uuid → schools | |
| unit_name | text | `Graduate School`, `Tandon School of Engineering`, `Statistics PhD` |
| unit_slug | text | unique per school; `graduate-school` |
| degree_levels | text[] | `{masters,phd}`. One row covers several levels when the rules are identical, a split row when they differ (JHU master's $0 vs PhD $75). This is the one change from the "one row per degree level" plan, to avoid copying the same facts twice. |
| entry_cycle | text | `Fall 2027` |
| cycle_year | int | 2027 |
| fee_amount | numeric null | null = not published |
| fee_currency | char(3) | `USD` |
| fee_notes | text | `$80 before Nov 18 early deadline`, `per program` |
| headline_type | enum `waiver_type` | the best route for an international applicant, kept for list filters |
| intl_eligible | enum `yes / no / unclear` | headline answer for the list |
| summary | text | one or two sentences shown in the list |
| official_source_url | text not null | the page that proves the fee |
| last_verified_on | date | shown on the page as "Last verified 1 Dec 2026" |
| verified_by | uuid null → auth.users | |
| review_due_on | date | default `last_verified_on + 6 months`, pulled earlier to the day after any route window closes |
| verification_status | enum `verified / needs_review / outdated / unverified` | |
| status | text `draft / published / archived` | same as blog_posts |
| editor_notes | text | internal only |

### fee_waiver_routes
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| entry_id | uuid → entries | |
| waiver_type | enum `waiver_type` | `no_fee`, `automatic`, `request`, `code`, `event`, `partner_program`, `none` |
| title | text | `Virtual info session waiver` |
| eligibility | text | who qualifies |
| intl_eligible | enum `yes / no / unclear` | |
| nationality_rule | enum `any / only_listed / excludes_listed` | |
| countries | char(2)[] | for country lists (Cambridge's 51 countries, UBC's least-developed list) |
| nationality_notes | text | `F-1/J-1 excluded`, `must have lived there since birth` |
| how_to_get | text | steps |
| code | text null | only when the school publishes it openly |
| event_name, event_url | text null | for event-based waivers |
| opens_on, closes_on | date null | the request or event window for this cycle |
| apply_by | date null | when the application itself must be in (Rice: 27 Nov) |
| deadline_rule | text | relative rules: `7 days before program deadline` |
| limit_note | text | `one per person`, `first come, first served`, `while supplies last` |
| source_type | enum `source_type` | `official_page`, `event_page`, `admissions_email`, `newsletter`, `application_portal`, `user_report`, `social` |
| source_url | text | |
| last_verified_on | date | |
| is_active | bool generated | true when `closes_on` is null or in the future |

### fee_waiver_reports
`id, entry_id null, school_name text, report_type (new_waiver / changed / ended / wrong_info), message, evidence_url, reporter_email null, status (new / accepted / rejected), created_at`. Anyone can insert, only admins can read. Rate limiting and Turnstile reuse the existing `PUBLIC_TURNSTILE_SITE_KEY`.

### Later (not in the first migration)
- `fee_waiver_source_checks` for the weekly re-check: `source_url, last_checked_at, content_hash, changed_at, needs_review`. A scheduled job hashes each `official_source_url` / `source_url` and flags changes into the admin queue.
- A changelog table so each school page can show "Changed on 3 Oct 2026: Engineering master's fee waived".

### RLS
Public can read schools, published entries and their routes. Only `public.is_admin()` can write. Reports: public insert, admin read/update.

## 3. Pages and URLs

| URL | What it is |
|---|---|
| `/fee-waivers` | Hub: search box plus filters (country, degree level, waiver type, open to international, open now). Server-rendered list for crawlers, like `/scholarships` does today. |
| `/fee-waivers/us` | Country page "US universities with application fee waivers 2027". Same filters, country fixed. `/fee-waivers/uk` and `/fee-waivers/canada` later. |
| `/fee-waivers/us/duke-university` | School page "Duke application fee waiver 2027": every unit and route, fee, deadlines, source links, last-verified date, report-a-change button. |
| `/admin/fee-waivers` | Edit entries and routes, a "Mark verified today" button, the stale queue (review_due_on passed), and the reports inbox. |

Sitemap: add the hub, country pages and every published school page in `src/routes/sitemap.xml/+server.ts`.

**One decision for you: blog posts vs school pages.** About 30 US schools already have their own blog post ranking for "<school> application fee waiver", and that cluster is ~24% of search clicks. A new school page at a different URL would compete with its own post. Recommendation: for schools that already have a post, the post stays the ranking page and gets a live "Current status" box pulled from the database (fee, open routes, last verified). School pages are created only for schools with no post, and the hub links to whichever URL exists. That keeps current rankings safe and still makes the database the single source of truth.

## 4. Seed list

`seed_us_v0.csv` in this folder: **78 rows across 57 US schools** pulled from 46 fee waiver posts (the GRE waiver post, the email-templates post and the scholarship story were skipped; 7 non-US posts are listed below for later).

Confidence column:
- **A (29 rows):** from posts re-checked against official pages on 1 Dec 2026, with source links. Ready to load as `verified`, dated 1 Dec 2026.
- **B (23 rows):** single-school posts from 2025 to early 2026 with an official link, but not re-checked for the 2027 cycle. Load as `needs_review`.
- **C (26 rows):** claims that appear only in the October to December 2026 roundup posts, with no source link, or are undergraduate. Load as `unverified` drafts and keep them off the public site until checked.

### Facts that look outdated
- **Wayne State**: fee waived for 2026 terms only.
- **UVA Engineering**: no-fee stated for 2026 admission only.
- **BU Engineering**: waiver request dates are for Fall 2026.
- **University of San Francisco**: info-session window was Aug–Sep 2025.
- **Georgia State Robinson**: the event list is for 2025–26.
- **Troy**: code TU12 expired 12 Sep 2025 (the post already says so).
- **South Carolina**: the $50 fee came back on 1 Aug 2026 (the post already says so).
- **Rice Fee Waiver Weeks** and **Rochester URSMD early waiver**: both closed for the Fall 2027 cycle. They come back next autumn, so they should show as "closed, expected again Oct/Nov 2027".

### Contradictions between our own posts
These matter because the database will show one answer:
- **UWM**: the top-10 STEM and top-15 roundups call it "automatic", but the 1 Dec post says it is event-only, with no general waiver.
- **Rochester URSMD**: the STEM roundup says "$0 for all PhD applicants", but the 1 Dec post says only for applications in by 15 Nov.
- **Case Western**: the roundups say "automatic by priority deadline", but the school post says it is request-only ($50).
- **Rice**: the 6 Dec post says the fee is $85–100 and centres GCURS, the diversity roundup says $85–130, and the 1 Dec post says $85 with Fee Waiver Weeks.
- **CMU SCS**: the diversity roundup says "form before Nov 15", but the 1 Dec post says the waiver is inside the application, with a final deadline of 9 Dec.
- **Dayton**: one post says the funding deadline is Feb 1, the other says May 1 for Fall.
- **Fairleigh Dickinson**: one post says early-applicant or info-session waivers, the other says automatic for all international online applicants.

### High-risk roundup claims to verify before publishing
Princeton "P3 guaranteed waiver", Northwestern "IGEN", Vanderbilt "Discover Vanderbilt" codes, Southwestern University (probably has no graduate programs), and the whole info-session list (Northeastern, BU MET, JHU Carey, George Mason, Stevens, RPI, Bentley, Fordham, Drexel).

### Out of scope for a postgraduate database
American University (EGLS is for undergraduates), the University of Rochester undergraduate waiver, and Ole Miss Tupelo (regional campus, mostly undergraduate). Recommendation: drop them.

### Non-US posts to keep for later countries
- **Cambridge** (UK): automatic waiver for 51 countries, checked 1 Dec 2026.
- **Queen Mary** (UK): no fee, checked 1 Dec 2026.
- **UBC** (Canada): automatic waiver for least-developed countries.
- **Saint Mary's University** (Canada): event waivers, undergraduate.
- **Fairleigh Dickinson Vancouver** (Canada).

TUM, Heidelberg and RWTH are about tuition waivers, not application fees.

## 5. Next steps after your OK
1. Write the migration (four tables, enums, RLS) for you to run in the Supabase SQL editor.
2. Write a seed script that loads the A and B rows, plus C rows as hidden drafts.
3. Build `/fee-waivers` and the US page, plus the live status box for existing posts.
4. Build the admin editor and the stale queue.
