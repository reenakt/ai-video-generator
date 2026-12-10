CREATE TABLE IF NOT EXISTS studio.instagram_publications (
  job_id TEXT PRIMARY KEY REFERENCES studio.jobs(id),
  state TEXT NOT NULL CHECK (state IN ('preparing','processing','publishing','published')),
  container_id TEXT,
  media_id TEXT,
  permalink TEXT
);

INSERT INTO studio.instagram_publications (job_id,state,media_id,permalink)
SELECT id,'published','17976673074202372','https://www.instagram.com/reel/DgwPkvZt1_v/'
FROM studio.jobs
WHERE kind='render' AND state='succeeded'
  AND artifact IN ('comparisons/butterfly-neural2-full-explainer-worker-7x877.mp4',
                   'comparisons/butterfly-neural2-full-explainer-worker-7x877-reel.mp4')
ON CONFLICT DO NOTHING;
