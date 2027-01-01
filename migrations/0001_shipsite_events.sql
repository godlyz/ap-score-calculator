-- shipsite_events: add-only schema for first-party site measurement.
-- The intake function functions/api/_site/events.ts inserts browser rows
-- here (id "evt_" + 16 lowercase hex); server-only funnel writers
-- (checkout_started, checkout_completed, purchase, refund, paid_task,
-- checkout_expired, payment_failed, checkout_error) use "evs_" + 16 hex
-- ids in the same table and are refused at the browser route.
-- No delete triggers: the 90-day purge is a separate job that requires
-- explicit owner consent and must never be installed as part of setup.

CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,          -- "evt_" (browser) or "evs_" (server) + 16 lowercase hex
  name TEXT NOT NULL,           -- ^[a-z][a-z0-9_]{1,39}$; server-only names refused at intake
  path TEXT NOT NULL,           -- page path that produced the event
  props TEXT,                   -- JSON object of a few short values
  occurred_at TEXT NOT NULL,    -- Worker ISO time
  sid TEXT NOT NULL DEFAULT ''  -- visit id, consented "session" mode only; empty in aggregate mode
);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at ON shipsite_events (occurred_at);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_name ON shipsite_events (name);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_sid ON shipsite_events (sid);
