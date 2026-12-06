-- Application fee waiver database (US first, built for more countries later).
-- See docs/fee-waivers/PROPOSAL.md for the design.
--
--   fee_waiver_schools   one row per institution
--   fee_waiver_entries   one row per school + unit (grad school / department) + degree levels + entry cycle
--   fee_waiver_routes    one row per way to avoid the fee (no fee, automatic, request, code, event, partner program)
--   fee_waiver_reports   "report a change" submissions from readers
--
-- Safe to re-run: types, tables, indexes, triggers and policies are created only if missing.
-- Run in the Supabase SQL editor. Run 20261206000002_fee_waiver_seed_us_verified.sql afterwards.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.fee_waiver_type AS ENUM (
    'no_fee',          -- the school charges nothing
    'automatic',       -- a fee exists but is waived without asking (early submission, stacked degree, cycle-wide waiver)
    'request',         -- applicant asks (hardship form, email)
    'code',            -- a code is handed out (department codes, published codes)
    'event',           -- attend an info session / open house / symposium
    'partner_program', -- McNair, REU, Fulbright and similar affiliations
    'none'             -- fee charged, no waiver available
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.fee_waiver_intl AS ENUM ('yes', 'no', 'unclear');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.fee_waiver_verification AS ENUM ('verified', 'needs_review', 'outdated', 'unverified');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.fee_waiver_source_type AS ENUM (
    'official_page', 'event_page', 'admissions_email', 'newsletter',
    'application_portal', 'user_report', 'social'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.fee_waiver_nationality_rule AS ENUM ('any', 'only_listed', 'excludes_listed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Schools
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waiver_schools (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name                TEXT NOT NULL,
  aliases             TEXT[] NOT NULL DEFAULT '{}',
  country_code        CHAR(2) NOT NULL,              -- ISO 3166-1 alpha-2: US, GB, CA, DE ...
  region              TEXT,                          -- state / province
  city                TEXT,
  website_url         TEXT,
  grad_admissions_url TEXT,
  university_id       UUID REFERENCES public.universities(id) ON DELETE SET NULL,
  blog_post_slug      TEXT,                          -- existing guide for this school; stays the ranking page
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_waiver_schools_country ON public.fee_waiver_schools (country_code);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_schools_name ON public.fee_waiver_schools (lower(name));
CREATE INDEX IF NOT EXISTS idx_fee_waiver_schools_aliases ON public.fee_waiver_schools USING GIN (aliases);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_schools_blog_post ON public.fee_waiver_schools (blog_post_slug);

-- ---------------------------------------------------------------------------
-- Entries: the row people search for
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waiver_entries (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id            UUID NOT NULL REFERENCES public.fee_waiver_schools(id) ON DELETE CASCADE,
  unit_name            TEXT NOT NULL,                -- 'Graduate School', 'Tandon School of Engineering', 'Statistics PhD'
  unit_slug            TEXT NOT NULL CHECK (unit_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  degree_levels        TEXT[] NOT NULL DEFAULT '{}'
                       CHECK (degree_levels <@ ARRAY['masters','phd','doctorate','mba','certificate','undergrad']::TEXT[]),
  entry_cycle          TEXT NOT NULL,                -- 'Fall 2027'
  cycle_year           INTEGER NOT NULL,
  fee_amount           NUMERIC(10,2) CHECK (fee_amount IS NULL OR fee_amount >= 0),  -- NULL = not published
  fee_currency         CHAR(3) NOT NULL DEFAULT 'USD',
  fee_notes            TEXT,
  headline_type        public.fee_waiver_type NOT NULL,   -- best route for an international applicant (list filter)
  intl_eligible        public.fee_waiver_intl NOT NULL DEFAULT 'unclear',
  summary              TEXT NOT NULL,
  official_source_url  TEXT NOT NULL,
  last_verified_on     DATE,
  verified_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  review_due_on        DATE,                         -- set to last_verified_on + 6 months by trigger unless given
  verification_status  public.fee_waiver_verification NOT NULL DEFAULT 'unverified',
  status               TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  editor_notes         TEXT,                         -- internal only
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, unit_slug, cycle_year)
);

CREATE INDEX IF NOT EXISTS idx_fee_waiver_entries_school ON public.fee_waiver_entries (school_id);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_entries_status ON public.fee_waiver_entries (status, verification_status);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_entries_review_due ON public.fee_waiver_entries (review_due_on);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_entries_headline ON public.fee_waiver_entries (headline_type, intl_eligible);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_entries_levels ON public.fee_waiver_entries USING GIN (degree_levels);

-- ---------------------------------------------------------------------------
-- Routes: each way to avoid the fee, with its own source and dates per cycle
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waiver_routes (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id          UUID NOT NULL REFERENCES public.fee_waiver_entries(id) ON DELETE CASCADE,
  waiver_type       public.fee_waiver_type NOT NULL,
  title             TEXT NOT NULL,
  eligibility       TEXT,
  intl_eligible     public.fee_waiver_intl NOT NULL DEFAULT 'unclear',
  nationality_rule  public.fee_waiver_nationality_rule NOT NULL DEFAULT 'any',
  countries         CHAR(2)[] NOT NULL DEFAULT '{}',  -- used with only_listed / excludes_listed
  nationality_notes TEXT,
  how_to_get        TEXT,
  code              TEXT,                             -- only when the school publishes it openly
  event_name        TEXT,
  event_url         TEXT,
  opens_on          DATE,                             -- window in which you can qualify (request / attend)
  closes_on         DATE,
  apply_by          DATE,                             -- date the application itself must be submitted for the waiver
  deadline_rule     TEXT,                             -- relative rules: '7 days before program deadline'
  limit_note        TEXT,                             -- 'one per person', 'first come, first served'
  source_type       public.fee_waiver_source_type NOT NULL DEFAULT 'official_page',
  source_url        TEXT,
  last_verified_on  DATE,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entry_id, title),
  CHECK (opens_on IS NULL OR closes_on IS NULL OR opens_on <= closes_on)
);

CREATE INDEX IF NOT EXISTS idx_fee_waiver_routes_entry ON public.fee_waiver_routes (entry_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_routes_type ON public.fee_waiver_routes (waiver_type);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_routes_window ON public.fee_waiver_routes (closes_on);

-- ---------------------------------------------------------------------------
-- Reader reports ("report a change")
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waiver_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id        UUID REFERENCES public.fee_waiver_entries(id) ON DELETE SET NULL,
  school_name     TEXT CHECK (char_length(school_name) <= 200),
  report_type     TEXT NOT NULL CHECK (report_type IN ('new_waiver', 'changed', 'ended', 'wrong_info')),
  message         TEXT NOT NULL CHECK (char_length(message) BETWEEN 5 AND 4000),
  evidence_url    TEXT CHECK (evidence_url IS NULL OR char_length(evidence_url) <= 1000),
  reporter_email  TEXT CHECK (reporter_email IS NULL OR char_length(reporter_email) <= 320),
  status          TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'rejected')),
  reviewed_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_waiver_reports_status ON public.fee_waiver_reports (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
-- Freshness: an entry is due for review 6 months after it was last verified,
-- unless the editor sets review_due_on explicitly (e.g. the day after a waiver window closes).
CREATE OR REPLACE FUNCTION public.fee_waiver_set_review_due()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.last_verified_on IS NOT NULL AND (
       (TG_OP = 'INSERT' AND NEW.review_due_on IS NULL)
    OR (TG_OP = 'UPDATE'
        AND NEW.last_verified_on IS DISTINCT FROM OLD.last_verified_on
        AND NEW.review_due_on IS NOT DISTINCT FROM OLD.review_due_on)
  ) THEN
    NEW.review_due_on := (NEW.last_verified_on + INTERVAL '6 months')::DATE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS fee_waiver_entries_review_due ON public.fee_waiver_entries;
CREATE TRIGGER fee_waiver_entries_review_due
  BEFORE INSERT OR UPDATE ON public.fee_waiver_entries
  FOR EACH ROW EXECUTE FUNCTION public.fee_waiver_set_review_due();

-- updated_at (function created by the blog system migration)
DROP TRIGGER IF EXISTS update_fee_waiver_schools_updated_at ON public.fee_waiver_schools;
CREATE TRIGGER update_fee_waiver_schools_updated_at
  BEFORE UPDATE ON public.fee_waiver_schools
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_fee_waiver_entries_updated_at ON public.fee_waiver_entries;
CREATE TRIGGER update_fee_waiver_entries_updated_at
  BEFORE UPDATE ON public.fee_waiver_entries
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_fee_waiver_routes_updated_at ON public.fee_waiver_routes;
CREATE TRIGGER update_fee_waiver_routes_updated_at
  BEFORE UPDATE ON public.fee_waiver_routes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
ALTER TABLE public.fee_waiver_schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_waiver_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_waiver_routes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_waiver_reports ENABLE ROW LEVEL SECURITY;

-- Public reads
DROP POLICY IF EXISTS "Anyone can read fee waiver schools" ON public.fee_waiver_schools;
CREATE POLICY "Anyone can read fee waiver schools"
  ON public.fee_waiver_schools FOR SELECT USING (true);

DROP POLICY IF EXISTS "Anyone can read published fee waiver entries" ON public.fee_waiver_entries;
CREATE POLICY "Anyone can read published fee waiver entries"
  ON public.fee_waiver_entries FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "Anyone can read routes of published entries" ON public.fee_waiver_routes;
CREATE POLICY "Anyone can read routes of published entries"
  ON public.fee_waiver_routes FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.fee_waiver_entries e
      WHERE e.id = fee_waiver_routes.entry_id AND e.status = 'published'
    )
  );

-- Anyone can file a report; only 'new' reports, and nobody but admins can read them
DROP POLICY IF EXISTS "Anyone can submit a fee waiver report" ON public.fee_waiver_reports;
CREATE POLICY "Anyone can submit a fee waiver report"
  ON public.fee_waiver_reports FOR INSERT WITH CHECK (status = 'new' AND reviewed_by IS NULL);

-- Admin writes (public.is_admin() = admin_users table or super-admin email)
DROP POLICY IF EXISTS "Admins manage fee waiver schools" ON public.fee_waiver_schools;
CREATE POLICY "Admins manage fee waiver schools"
  ON public.fee_waiver_schools FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage fee waiver entries" ON public.fee_waiver_entries;
CREATE POLICY "Admins manage fee waiver entries"
  ON public.fee_waiver_entries FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage fee waiver routes" ON public.fee_waiver_routes;
CREATE POLICY "Admins manage fee waiver routes"
  ON public.fee_waiver_routes FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage fee waiver reports" ON public.fee_waiver_reports;
CREATE POLICY "Admins manage fee waiver reports"
  ON public.fee_waiver_reports FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
