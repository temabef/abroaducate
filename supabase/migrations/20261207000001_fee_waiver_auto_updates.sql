-- Weekly fee waiver auto-updater: additive schema only (no existing column changes meaning).
-- Run in the Supabase SQL editor after 20261206000001 and 20261206000002. Safe to re-run.
--
--   fee_waiver_routes.status       active | closed (date passed) | ended (school dropped it, hidden from the public)
--   fee_waiver_entries.auto_update  set false to keep the weekly job away from a hand-edited entry
--   fee_waiver_sources              every page the job watches, with a hash of its fee-related text
--   fee_waiver_update_runs          one row per run (idempotent per ISO week), with stats and the summary sent
--   fee_waiver_changes              change log AND approval queue: every change the job made or proposes,
--                                   with old/new values, the quote it found on the page, and undo data

-- ---------------------------------------------------------------------------
-- Columns on existing tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.fee_waiver_routes
  ADD COLUMN IF NOT EXISTS status    TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS closed_on DATE;

DO $$ BEGIN
  ALTER TABLE public.fee_waiver_routes
    ADD CONSTRAINT fee_waiver_routes_status_check CHECK (status IN ('active', 'closed', 'ended'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_fee_waiver_routes_status ON public.fee_waiver_routes (status);

ALTER TABLE public.fee_waiver_entries
  ADD COLUMN IF NOT EXISTS auto_update     BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ;

ALTER TABLE public.fee_waiver_reports
  ADD COLUMN IF NOT EXISTS auto_checked_at TIMESTAMPTZ;

-- Ended routes disappear from the public pages (closed ones stay, shown as "Closed this cycle").
DROP POLICY IF EXISTS "Anyone can read routes of published entries" ON public.fee_waiver_routes;
CREATE POLICY "Anyone can read routes of published entries"
  ON public.fee_waiver_routes FOR SELECT USING (
    status <> 'ended' AND EXISTS (
      SELECT 1 FROM public.fee_waiver_entries e
      WHERE e.id = fee_waiver_routes.entry_id AND e.status = 'published'
    )
  );

-- ---------------------------------------------------------------------------
-- Watched pages
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waiver_sources (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  url                   TEXT NOT NULL UNIQUE,
  school_id             UUID REFERENCES public.fee_waiver_schools(id) ON DELETE CASCADE,
  kind                  TEXT NOT NULL DEFAULT 'cited'
                        CHECK (kind IN ('cited', 'admissions', 'discovered', 'report')),
  content_hash          TEXT,                 -- sha256 of the fee-related text on the page
  content_text          TEXT,                 -- that text (capped), kept for diffs in admin
  http_status           INTEGER,
  last_fetched_at       TIMESTAMPTZ,
  last_ok_at            TIMESTAMPTZ,
  last_changed_at       TIMESTAMPTZ,
  last_llm_checked_at   TIMESTAMPTZ,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  last_error            TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_waiver_sources_school ON public.fee_waiver_sources (school_id);

-- ---------------------------------------------------------------------------
-- Runs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waiver_update_runs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_key       TEXT NOT NULL UNIQUE,          -- 'weekly-2026-W50', or 'manual-<timestamp>'
  status        TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  publish_mode  TEXT NOT NULL,                 -- 'edu' (auto-publish .edu-backed) or 'review' (queue all)
  dry_run       BOOLEAN NOT NULL DEFAULT FALSE,
  stats         JSONB NOT NULL DEFAULT '{}'::JSONB,
  summary_text  TEXT,
  error         TEXT,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fee_waiver_update_runs_started ON public.fee_waiver_update_runs (started_at DESC);

-- ---------------------------------------------------------------------------
-- Change log + approval queue
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waiver_changes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id          UUID REFERENCES public.fee_waiver_update_runs(id) ON DELETE SET NULL,
  school_id       UUID REFERENCES public.fee_waiver_schools(id) ON DELETE CASCADE,
  entry_id        UUID REFERENCES public.fee_waiver_entries(id) ON DELETE CASCADE,
  route_id        UUID REFERENCES public.fee_waiver_routes(id) ON DELETE CASCADE,
  action          TEXT NOT NULL CHECK (action IN (
                    'close_route',    -- date passed
                    'reverify',       -- page unchanged / still matches: last_verified_on bumped
                    'update_entry',   -- fields on fee_waiver_entries
                    'update_route',   -- fields on fee_waiver_routes
                    'add_route',      -- new way to get the waiver at a known school
                    'end_route',      -- school no longer offers it
                    'add_school'      -- new school + entry + routes
                  )),
  changes         JSONB NOT NULL DEFAULT '{}'::JSONB,  -- { field: { "old": .., "new": .. } }
  payload         JSONB,                               -- full row(s) for add_route / add_school
  evidence_url    TEXT,
  evidence_quote  TEXT,                                -- verbatim text found on the page
  risk            TEXT NOT NULL DEFAULT 'low' CHECK (risk IN ('low', 'medium', 'high')),
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'applied', 'rejected', 'reverted', 'superseded', 'failed')),
  reason          TEXT,                                -- why it was queued / failed
  fingerprint     TEXT NOT NULL UNIQUE,                -- same proposal is never queued twice; rejected ones stay rejected
  model           TEXT,
  decided_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at      TIMESTAMPTZ,
  applied_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_waiver_changes_status ON public.fee_waiver_changes (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_changes_entry ON public.fee_waiver_changes (entry_id);
CREATE INDEX IF NOT EXISTS idx_fee_waiver_changes_run ON public.fee_waiver_changes (run_id);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS update_fee_waiver_sources_updated_at ON public.fee_waiver_sources;
CREATE TRIGGER update_fee_waiver_sources_updated_at
  BEFORE UPDATE ON public.fee_waiver_sources
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- RLS: admin only (the weekly job uses the service role key, which bypasses RLS)
-- ---------------------------------------------------------------------------
ALTER TABLE public.fee_waiver_sources     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_waiver_update_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_waiver_changes     ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage fee waiver sources" ON public.fee_waiver_sources;
CREATE POLICY "Admins manage fee waiver sources"
  ON public.fee_waiver_sources FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage fee waiver update runs" ON public.fee_waiver_update_runs;
CREATE POLICY "Admins manage fee waiver update runs"
  ON public.fee_waiver_update_runs FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage fee waiver changes" ON public.fee_waiver_changes;
CREATE POLICY "Admins manage fee waiver changes"
  ON public.fee_waiver_changes FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Backfill: routes whose dates are already past start as closed.
UPDATE public.fee_waiver_routes
SET status = 'closed', closed_on = CURRENT_DATE
WHERE status = 'active'
  AND COALESCE(closes_on, apply_by) IS NOT NULL
  AND COALESCE(closes_on, apply_by) < CURRENT_DATE
  AND (opens_on IS NULL OR opens_on <= CURRENT_DATE);
