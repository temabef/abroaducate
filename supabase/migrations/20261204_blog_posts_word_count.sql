-- Lets list pages (homepage, /blog, related posts) show reading time and a
-- fallback excerpt without downloading each post's full `content`.
-- Postgres keeps both columns up to date on every insert/update.
-- Run this in the Supabase SQL editor BEFORE deploying the code that reads them.

alter table public.blog_posts
  add column if not exists word_count integer
    generated always as (
      coalesce(array_length(regexp_split_to_array(btrim(coalesce(content, '')), '\s+'), 1), 0)
    ) stored,
  add column if not exists auto_excerpt text
    generated always as (
      left(btrim(regexp_replace(regexp_replace(coalesce(content, ''), '[#*`_\[\]]', '', 'g'), '\s+', ' ', 'g')), 200)
    ) stored;

-- /programs needs only the distinct country list for its filter sidebar.
-- Reading it from programs pulled ~1,000 rows (~25 KB) on every visit, and
-- the 1,000-row cap could drop countries. This view returns one row per country.
create or replace view public.program_countries
  with (security_invoker = true) as
  select distinct country
  from public.programs
  where is_active = true and country is not null;

grant select on public.program_countries to anon, authenticated;
