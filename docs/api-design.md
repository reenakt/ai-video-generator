# AI Explainer Studio API design

**Status** — Proposed HTTP JSON contract for the technical pilot. Routes below are relative to `/api/v1`. See the [architecture](architecture.md) and [database design](database-design.md).

## Conventions

The browser uses an authenticated secure session cookie. Protect browser mutations with same-origin and CSRF checks. Derive ownership from the session. Return 404 for an inaccessible resource. The OAuth callback validates a one-time state and is handled separately from normal JSON routes.

Use opaque UUIDs and UTC ISO 8601 instants. Paginate collections with `limit` and `cursor`, returning `items` and `nextCursor`. Use a version-backed ETag plus `If-Match` for mutable drafts and pre-dispatch publish edits. Missing preconditions return 428 and stale versions return 412. Use an `Idempotency-Key` on commands that create jobs or publication requests. A matching replay returns the original resource. Reusing the key with a different command body or precondition returns 409. Persist keys with the accepted mutation, and check authorized replays before evaluating the current precondition.

Asynchronous commands return 202 with a job ID, status, and a Location header for the job resource. Resource creation returns 201, successful reads and updates return 200, and deletion or disconnect can return 204 once recorded. Expose safe errors with a stable code and request ID.

```json
{
  "error": {
    "code": "DURATION_OUT_OF_RANGE",
    "message": "The narration is 33.8 seconds. Shorten it to 30–33 seconds.",
    "requestId": "req_7gc",
    "details": {"actualSeconds": 33.8, "minSeconds": 30, "maxSeconds": 33}
  }
}
```

Use 400 for malformed requests, 401 for expired or missing session, 409 for incompatible state, 422 for domain validation, and 429 with Retry-After for request limits. Errors during accepted async work appear on the job or publishing resource. Keep raw provider responses out of browser payloads.

## Projects and creation

| Method and route | Input | Result |
| --- | --- | --- |
| GET /me | — | Creator profile and feature availability |
| GET /projects | Cursor and limit | Dashboard rows with title, updated time, active creation state, latest ready render, and share summary |
| POST /projects | Optional title, brief, targetSeconds | Created draft and its version |
| GET /projects/{projectId} | — | Brief, target, active revision, relevant job, latest ready render, and share summary |
| PATCH /projects/{projectId} | If-Match and changed title, brief, or targetSeconds | Updated draft and new ETag |
| DELETE /projects/{projectId} | If-Match | Hide project, cancel unclaimed sends, and enqueue cleanup atomically |
| POST /projects/{projectId}/ideas | Prompt or conversation context | Job that returns suggested angles |
| POST /projects/{projectId}/storyboards | If-Match and optional selected idea | Job bound to the saved brief snapshot |
| GET /projects/{projectId}/storyboards/{revisionId} | — | Immutable storyboard and approval metadata |
| POST /projects/{projectId}/storyboards/{revisionId}/revisions | If-Match, instruction, optional sceneId | Job that creates a draft based on that revision |
| POST /projects/{projectId}/storyboards/{revisionId}/renders | If-Match | Approve the active revision and create or return its render job |
| GET /jobs/{jobId} | — | State, stage, progress, result reference, or actionable error |
| GET /projects/{projectId}/renders | Cursor and limit | Ready and failed render history |
| GET /projects/{projectId}/renders/{renderId} | — | Revision, status, media metadata, and eligibility for sharing |
| POST /projects/{projectId}/renders/{renderId}/access | Mode of preview or download | Short-lived URL and expiration for a validated artifact |

Project versions advance on user-visible draft changes and active revision changes. Worker progress lives on jobs. A completed storyboard becomes active only if its captured project version remains current. Otherwise keep it accessible as a completed revision and surface the conflict without overwriting current work. For a preview-driven scene revision, target the revision behind that preview and supply the current project ETag. A successful revision creates a draft for review and approval. Duplicate render approvals converge on one job for the same revision and frozen recipe. A retry of a failed job preserves its inputs and creates a new attempt. Use `POST /jobs/{jobId}/retry` with an idempotency key for retryable failures.

The storyboard response includes `id`, `sourceRevisionId`, `title`, `targetSeconds`, and ordered `scenes`. A scene has stable `id`, `narration`, `estimatedDurationMs`, a `component` with a registry type and typed props, and `cues` with an ID, phrase, one-based occurrence, and a flag for a required cue. The renderer derives final times. For example, `{ "id": "balance", "phrase": "one hundred dollars", "occurrence": 2, "required": true }` resolves the second match within that scene.

Jobs expose `queued`, `running`, `succeeded`, `failed`, or `canceled`. Render stages use `synthesizing`, `aligning`, `rendering`, and `validating`. Job results reference a revision or render, or return ideas for brainstorming. Poll the job while active. Return prior ready render metadata on the project even when its active storyboard is newer.

## Instagram connection and publishing

| Method and route | Input | Result |
| --- | --- | --- |
| GET /instagram/connection | — | Handle, eligibility, and status without token data |
| POST /instagram/oauth/start | Project and ready render IDs | Authorization URL bound to that context |
| GET /instagram/oauth/callback | Provider code and state | Validate session and state, store connection, redirect to that project and render |
| DELETE /instagram/connection | — | Revoke local use and block pending dispatch |
| GET /projects/{projectId}/publishes | Cursor and limit | Publish history and next actions |
| POST /projects/{projectId}/publishes | Ready renderId, connectionId, caption, optional schedule | Frozen publish request plus status location |
| GET /projects/{projectId}/publishes/{publishId} | — | Destination snapshot, schedule, state, media ID or permalink, and next action |
| POST /projects/{projectId}/publishes/{publishId}/replace | If-Match, idempotency key, replacement render or schedule | Cancel and replace an unclaimed request atomically |
| POST /projects/{projectId}/publishes/{publishId}/cancel | If-Match and idempotency key | Cancel if dispatch has yet to start. Otherwise return 409 with current state |
| POST /projects/{projectId}/publishes/{publishId}/resume | If-Match and idempotency key | Approve resumption after reviewing a blocked request for the same destination |

A scheduled request accepts a `schedule` with `localDateTime`, `timeZone`, and optional `utcOffset`. Resolve on the server. Reject past times and nonexistent local times. For a repeated hour, return 422 with both eligible offsets and require the creator's choice. The response includes the original local time and resolved `scheduledAt`. Omit schedule for immediate dispatch. Confirm the destination and render revision in the UI before submitting.

Publish states are `queued`, `scheduled`, `publishing`, `reconciling`, `published`, `needs_attention`, `failed`, and `canceled`. `reconciling` is presented as publishing while automated reconciliation runs. If the outcome stays uncertain, return `needs_attention` with an explicit review action. No generic retry endpoint may send another publish call from an ambiguous state. A scheduled request that misses its grace window requires explicit rescheduling or confirmation to publish now.

### Example schedule request

Submit this body to `POST /projects/{projectId}/publishes` with an `Idempotency-Key`. The server derives the UTC instant and returns it alongside the unchanged local schedule and destination.

```json
{
  "renderId": "45365a78-d63d-4b51-b8b0-f8c07ee0e119",
  "connectionId": "a729dbea-5460-4da1-a4a7-d5300993ef3f",
  "caption": "How a butterfly grows, from egg to adult.",
  "schedule": {
    "localDateTime": "2027-01-15T10:00:00",
    "timeZone": "America/Chicago"
  }
}
```
