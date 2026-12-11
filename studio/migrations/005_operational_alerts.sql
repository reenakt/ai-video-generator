CREATE TABLE IF NOT EXISTS studio.operational_alerts (
  event_key TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('render_failed','post_delayed','instagram_error')),
  project_id TEXT NOT NULL REFERENCES studio.projects(id),
  created_at BIGINT NOT NULL,
  reported_at BIGINT
);

CREATE INDEX IF NOT EXISTS operational_alerts_pending
  ON studio.operational_alerts (created_at) WHERE reported_at IS NULL;

-- Record pre-existing failures as seen so enabling email does not replay historical incidents.
INSERT INTO studio.operational_alerts (event_key,category,project_id,created_at,reported_at)
SELECT 'render:' || id || ':' || queue_order,'render_failed',project_id,
       (EXTRACT(EPOCH FROM now())*1000)::bigint,(EXTRACT(EPOCH FROM now())*1000)::bigint
FROM studio.jobs WHERE kind='render' AND state='failed'
ON CONFLICT DO NOTHING;
