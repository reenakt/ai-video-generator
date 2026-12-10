CREATE TABLE IF NOT EXISTS studio.instagram_schedule (
  job_id TEXT PRIMARY KEY REFERENCES studio.jobs(id),
  approved_by TEXT NOT NULL REFERENCES studio.accounts(id),
  publish_at BIGINT NOT NULL,
  next_attempt_at BIGINT NOT NULL,
  state TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (state IN ('scheduled','running','published','cancelled','needs_review')),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_id TEXT,
  lease_until BIGINT,
  detail TEXT
);

CREATE INDEX IF NOT EXISTS instagram_schedule_due
  ON studio.instagram_schedule (next_attempt_at)
  WHERE state IN ('scheduled','running');
