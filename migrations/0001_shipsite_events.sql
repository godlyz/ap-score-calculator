-- First-party site events stored in Cloudflare D1 (preview and production).
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '/',
  props TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL,
  sid TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at
  ON shipsite_events (occurred_at);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_name_occurred_at
  ON shipsite_events (name, occurred_at);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_sid_occurred_at
  ON shipsite_events (sid, occurred_at);
