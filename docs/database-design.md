# AI Explainer Studio database design

**Status** — Proposed logical PostgreSQL schema for the technical pilot. See the [architecture](architecture.md) and [API contract](api-design.md).

## Storage conventions

Use UUID primary keys, UTC `timestamptz` for instants, and `timestamp without time zone` for a creator's original scheduled wall time. Store IANA time zone and selected offset separately. Keep provider IDs as text, frame positions as integers, and flexible versioned payloads as validated JSONB. Store binary media and provider timing files in private object storage. Record integrity checks and provenance in PostgreSQL.

## Data model

| Table | Key fields and constraints |
| --- | --- |
| `accounts` | `id`, unique auth subject including issuer, access status, created time |
| `projects` | `id`, `owner_id`, title, brief, target seconds checked against 30/60/90, `version`, `active_revision_id`, `latest_ready_render_id`, timestamps, deletion marker |
| `storyboard_revisions` | `id`, `project_id`, parent revision, optional source job, revision number, title, target, schema version, creation timestamp. Unique project and revision number. Unique source job when present |
| `storyboard_scenes` | `revision_id`, stable `scene_id`, position, narration, estimated milliseconds, component type, typed props and cue anchors. Primary key on revision and scene. Unique position per revision |
| `render_requests` | `id`, `project_id`, `revision_id`, approver, approval time, frozen voice and render recipe, recipe hash. Unique revision and recipe hash |
| `renders` | `id`, `project_id`, unique `render_request_id`, readiness state, final asset ID, validation report, measured frame count, completion timestamp |
| `assets` | `id`, `owner_id`, unique private object key, kind, integrity hash, bytes, MIME type, media metadata, validation state, creation time |
| `scene_synthesis` | `id`, `owner_id`, cache key, audio asset ID, timing asset ID, measured sample count and rate, settings snapshot. Unique owner and cache key for reusable completed synthesis |
| `render_scenes` | `render_id`, `scene_id`, synthesis ID, start frame, duration frames, resolved cue and caption ranges. Primary key on render and scene |
| `instagram_connections` | `id`, `owner_id`, remote destination account ID, handle, encrypted credentials, key version, expiry, permissions, connection state. Unique owner and destination. Partial unique index for one active connection per owner |
| `oauth_states` | Hashed random state, owner, bound session, project and render context, expiry, consumed time. Atomically consume once |
| `publish_requests` | `id`, `project_id`, `render_id`, `connection_id`, destination ID and handle snapshots, caption, schedule fields, state, version, optional replaced request ID, remote media ID and permalink |
| `publish_attempts` | `id`, `publish_request_id`, attempt number, provider container ID, publish intent timestamp, remote evidence, error code, timestamps. Unique request and attempt number |
| `jobs` | `id`, owner, project, kind, typed target reference or snapshot, state, stage, `run_after`, `lease_until`, `lease_generation`, attempt count, sanitized error code, result reference |
| `job_attempts` | `job_id`, attempt number, lease generation, times, terminal status, diagnostics. Distinct from provider publish attempts |
| `job_checkpoints` | `job_id`, stage or scene key, recipe fingerprint, artifact reference and validation metadata. Unique job, stage or scene key, and fingerprint |
| `idempotency_keys` | Owner, operation scope including resource and method, key, canonical request hash including precondition, result reference, expiry. Unique owner, scope, and key |

Use composite foreign keys where identity crosses boundaries. For example, `(project_id, revision_id)` on a render request references the same project and revision pair, and `(project_id, render_id)` on a publish request references a render of that project. Constrain connection and asset ownership against the project owner. Project pointers and revision parent IDs must refer to the same project. Stable scene IDs are scoped to a project lineage and can appear in multiple revisions. Keep immutable revision rows and approved input snapshots append-only. Use restricted deletion for pinned renders and assets.

## Core relationships

```mermaid
erDiagram
  ACCOUNTS ||--o{ PROJECTS : owns
  PROJECTS ||--o{ STORYBOARD_REVISIONS : stores
  STORYBOARD_REVISIONS ||--|{ STORYBOARD_SCENES : contains
  STORYBOARD_REVISIONS ||--o{ RENDER_REQUESTS : approved_for
  RENDER_REQUESTS ||--|| RENDERS : produces
  RENDERS ||--o{ RENDER_SCENES : aligns
  SCENE_SYNTHESIS ||--o{ RENDER_SCENES : supplies
  ACCOUNTS ||--o{ INSTAGRAM_CONNECTIONS : connects
  RENDERS ||--o{ PUBLISH_REQUESTS : pins
  INSTAGRAM_CONNECTIONS ||--o{ PUBLISH_REQUESTS : targets
  PUBLISH_REQUESTS ||--o{ PUBLISH_ATTEMPTS : tracks
  PROJECTS ||--o{ JOBS : schedules
  JOBS ||--o{ JOB_CHECKPOINTS : resumes_from
```

## Transaction boundaries

1. **Autosave and revision completion.** Autosave updates the project only when the submitted version still matches. Revision completion allocates its revision number under a project row lock, writes all scenes, then advances the active pointer only if the captured version remains current. An out-of-date job can still return its own revision.
2. **Approval and render.** Lock the project, verify ownership, version, and active revision, then insert or reuse the render request, render record, and job. Commit approval and async dispatch together. When the validated render is ready, finalize the job and output under its lease fence. Update the latest-ready pointer by revision number, using approval order for recipes of the same revision. An older completion cannot replace a newer ready result.
3. **Worker claim and completion.** Scan due work by state, kind, and `run_after`. Claim via row locks with `SKIP LOCKED`, set the lease and increment its generation in the same transaction. Heartbeats and result updates compare generation and require a live lease. An expired lease can return render work to the queue. Checkpoint writes occur after staging and validating the object. An orphaned staging object ages out. [PostgreSQL locking clauses](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)
4. **Publish claim versus edits.** Lock the publish request before changing either its dispatch state or schedule and acquire locks in the same order in worker and API transactions. A replacement cancels the original and creates a successor with a new frozen snapshot and job. A worker verifies the request is still due and eligible in the same transaction that claims it. A disconnected or revoked connection blocks pending dispatch. A same-destination reconnect requires review. The job acquires a fresh lease for any resumption.
5. **Remote publish.** Store the remote container ID before polling. Before the irreversible call, persist publish intent under the active lease and recheck eligibility. Once intent exists, an expired lease or uncertain wire outcome can only schedule reconciliation. Preserve attempts and provider evidence so a lost success response cannot trigger another send. Treat any new send after an inconclusive outcome as a separately confirmed creator action after review.
6. **Delete and purge.** Soft-delete the project and cancel work that has yet to dispatch. Workers check deletion before work and before finalizing an output or dispatching. Retain assets referenced by active renders, pending or reconciling posts, and other projects' same-owner cache references. Garbage-collect only unreferenced objects after retention expires, and retry deletion idempotently. Preserve required audit data and release the corresponding object references when permitted.

## Indexes and checks

- Dashboard index on `(owner_id, updated_at DESC, id)` for visible projects. History indexes on `(project_id, created_at DESC, id)` for revisions, renders, and publish requests.
- Partial due-job index on `(kind, run_after, id)` for queued jobs and a lease-expiry index for running jobs. Keep attempt and checkpoint lookup indexes on their job IDs.
- Require media metadata and a validated asset for ready renders. Require a documented provider success record for published state, with remote media ID when available. Schedule fields are all present for scheduled requests, with the offset retained for disambiguation.
- Unique remote media ID per destination when available. Add foreign-key indexes for render, connection, and asset references that must be checked during deletion.
- Expire OAuth states and idempotency keys under a retention policy. Keep command-specific uniqueness and the publish attempt audit after key expiry. Use render input and ownership constraints to protect against late retries.
