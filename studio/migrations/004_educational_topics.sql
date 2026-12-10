CREATE TABLE IF NOT EXISTS studio.educational_topic_picks (
  owner_id TEXT NOT NULL REFERENCES studio.accounts(id),
  topic_id TEXT NOT NULL,
  project_id TEXT NOT NULL UNIQUE REFERENCES studio.projects(id),
  source_url TEXT NOT NULL,
  PRIMARY KEY (owner_id, topic_id)
);
