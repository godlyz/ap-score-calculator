-- Migration 0001: shipsite_events — first-party measurement storage for
-- apscorecalculator.store (POST /api/_site/events, D1 binding DB).
--
-- Add-only schema. Browser events (page_view, task_start, task_complete,
-- task_error, export, paywall_shown, cta_click, tool_job, use, ...) are
-- stored with "evt_" + 16 lowercase hex ids; server-only funnel events
-- (checkout_started, checkout_completed, checkout_error, checkout_expired,
-- payment_failed, purchase, refund, paid_task) are stored with "evs_" + 16
-- lowercase hex ids and are written only by Worker code.
--
-- sid is created exactly once here (this is the first migration in the
-- chain; there is no older schema to ALTER and no backfill into earlier
-- files).
--
-- No delete triggers. Deleting rows older than 90 days requires explicit
-- owner consent and must stay a separate, separately authorized migration —
-- never part of this setup.

CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  sid TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at ON shipsite_events (occurred_at);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_name ON shipsite_events (name);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_sid ON shipsite_events (sid);
