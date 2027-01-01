-- shipsite_events: first-party events stored by POST /api/_site/events (see
-- functions/api/_site/events.ts). Add-only schema: no delete triggers and no
-- purge job are installed here. Any 90-day cleanup requires explicit owner
-- consent and belongs in a separate, later migration.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  sid TEXT
);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at ON shipsite_events (occurred_at);

-- Rate limiting looks up recent events per visitor (QA's x-shipsite-qa-visit
-- value or the consented session id). sid stays empty in aggregate mode.
CREATE INDEX IF NOT EXISTS idx_shipsite_events_sid ON shipsite_events (sid);
