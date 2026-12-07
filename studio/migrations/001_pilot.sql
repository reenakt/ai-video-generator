BEGIN;
CREATE SCHEMA IF NOT EXISTS studio;
REVOKE ALL ON SCHEMA studio FROM PUBLIC;
SET LOCAL search_path TO studio;
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id), title TEXT NOT NULL,
    brief TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0,
    revision_id TEXT, ready_job_id TEXT, updated_at TEXT NOT NULL,
    target_seconds INTEGER NOT NULL DEFAULT 30 CHECK (target_seconds IN (30,60,90))
  );
  CREATE TABLE IF NOT EXISTS revisions (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
    storyboard TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL,
    state TEXT NOT NULL, stage TEXT NOT NULL, project_version INTEGER NOT NULL, payload TEXT NOT NULL,
    revision_id TEXT REFERENCES revisions(id), recipe TEXT, sample INTEGER NOT NULL,
    error TEXT, created_at TEXT NOT NULL, queue_order BIGINT GENERATED ALWAYS AS IDENTITY,
    lease_id TEXT, lease_until BIGINT, artifact TEXT, attempts INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS jobs_revision_render
    ON jobs(revision_id) WHERE kind='render';
  CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner_id, updated_at);
  CREATE INDEX IF NOT EXISTS jobs_project ON jobs(project_id, created_at);

COMMIT;
