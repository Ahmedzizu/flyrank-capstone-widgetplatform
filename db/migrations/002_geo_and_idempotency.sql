-- 002_geo_and_idempotency.sql
-- * Persist the outcome of the geo-enrichment fallback chain on each row.
-- * Idempotency table so a retried public submission is stored exactly once.

ALTER TABLE submissions
  ADD COLUMN IF NOT EXISTS geo_status VARCHAR(20) NOT NULL DEFAULT 'unavailable';

ALTER TABLE submissions
  ADD COLUMN IF NOT EXISTS geo_source VARCHAR(40);

CREATE INDEX IF NOT EXISTS idx_submissions_country ON submissions(country);

CREATE TABLE IF NOT EXISTS submission_idempotency (
  idempotency_key TEXT NOT NULL,
  widget_id UUID NOT NULL REFERENCES widgets(id) ON DELETE CASCADE,
  submission_id UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  response JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (idempotency_key, widget_id)
);
