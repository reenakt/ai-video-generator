# AI Explainer Studio system architecture

**Status** — Proposed design for the technical pilot. The architecture assumes one owner per project, one active Instagram connection per owner, English narration, and a single deployment region. The hosting vendor is an open decision.

See the [API contract](api-design.md) and [database design](database-design.md).

## Evidence and boundaries

The local Remotion fixture proved that a longer middle scene can shift later audio, captions, and visual cues together. The butterfly, water cycle, and TanStack Query tests exercised live Gemini storyboards, ElevenLabs character timings, scene-level narration reuse, and verified portrait MP4 exports around 30 seconds. The tests also surfaced two conditions the hosted product must handle in the UI: a provider rejecting a voice for the account's plan, and measured narration falling outside the target window. The current prototype uses local files and a fixed set of visuals per topic. The hosted pilot needs a typed motion component registry, persistent projects and jobs, and validation at the 60- and 90-second targets.

The pilot covers account access, draft autosave, optional brainstorming, one storyboard approval, background rendering, prompt revisions, preview, MP4 download, and publish-now or one-time scheduling for an eligible Instagram professional account. Avatars, dubbing, voice cloning, batch publishing, recurring schedules, team access, and timeline editing are outside pilot scope.

## Deployment

| Component | Proposed implementation | Responsibility |
| --- | --- | --- |
| Web and API | Next.js with TypeScript and managed sign-in | Session validation, ownership checks, creator workflow, OAuth callback, and short-lived asset access |
| Relational store | Managed PostgreSQL | Projects, immutable revisions, status, dispatch times, attempts, leases, and idempotency |
| Worker | Separate Node.js processes or containers using the same application package | Provider calls, alignment, Remotion and Chromium rendering, MP4 inspection, and scheduled publishing |
| File store | Private S3-compatible object storage | WAVs, provider timing, manifests, and validated output files |
| External providers | Gemini Flash-Lite, ElevenLabs, Instagram API with Instagram Login | Storyboards, timed speech, and professional-account Reel publishing |

Use PostgreSQL for the initial durable queue. Persist the user action and job in the same transaction. Separate worker pools for planning, rendering, and publishing prevent a long render from delaying a scheduled post. Deploy the API independently of rendering capacity. Run Remotion with pinned browser and encoder dependencies, bounded CPU and memory, and per-attempt temporary storage. Confirm Remotion licensing and provider usage terms before onboarding external creators.

```mermaid
flowchart LR
  Creator --> Web[Web app and API]
  Web --> DB[(PostgreSQL)]
  Web --> Files[(Private object storage)]
  DB --> Worker[Generation and render workers]
  DB --> Publisher[Publishing worker]
  Worker --> Gemini[Gemini]
  Worker --> Voice[ElevenLabs]
  Worker --> Renderer[Remotion and FFmpeg]
  Worker --> Files
  Publisher --> Meta[Instagram API]
  Files -->|Time-limited access to approved MP4| Meta
```

## Generation and revision

1. Save the brief and target length. Optional brainstorming produces suggestions in the planning screen. Storyboard generation takes a brief snapshot and writes a new immutable revision only after validating the title, scene order, narration, component props, and cue references. Give invalid model output one repair attempt.
2. The creator reviews narration and visuals together. Approving a revision creates a render request tied to its exact revision and frozen voice, component registry, and rendering settings. Further edits create new drafts. The in-flight render can still complete and remain available under its own revision.
3. Synthesize each scene with timestamps. Within a creator account, reuse audio when narration, voice, model, and synthesis settings match. Persist original and normalized character alignment, audio checksum, and sample count. Expose payment, quota, and permission failures with specific recovery actions.
4. Resolve cue anchors against the original narration using phrase plus occurrence. Map original character spans through provider alignment even when speech normalizes text such as $100. Convert measured sample duration to scene frames using ceiling, caption starts using floor, and caption ends using ceiling. Sum preceding scene lengths to obtain positions in the full video. When a scene changes length, regenerate global offsets even for reused assets.
5. Render from a versioned manifest using validated components for diagrams, numbered sequences, and number or comparison graphics. Use a safe animation for a missing optional cue. A missing core cue or unusable timing results in a retry or a simpler plan surfaced to the creator. Fit captions and graphics within safe margins. Treat 30–90 seconds as hard bounds and ±10% of the selected target as a proposed tolerance. Surface an out-of-window result for revision.
6. Validate the staged output for exact dimensions, codecs, duration, readable tracks, caption bounds, and expected content before committing a ready render. Default to 1080 × 1920 at 30 fps, H.264/AAC MP4. Keep the last ready render available while a newer job runs or fails. Show the revision on preview and share screens.

## Worker execution

Claim a due job in a short transaction, increment a lease generation, and renew the lease while working. Every checkpoint and completion update must match the active lease generation. Use attempt-specific staging keys so an expired worker cannot overwrite a newer result. Use bounded backoff for transient failures. Permanent failures and ambiguous publish outcomes require explicit state transitions. The web app polls authenticated status in the pilot and can restore progress after a browser closes. [PostgreSQL locking clauses](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)

## Instagram publishing

Connect via Instagram Login with a short-lived, one-time OAuth state tied to the signed-in creator and the intended project and render. Resolve and store the stable destination account ID. Encrypt provider credentials on the server. Confirm the permissions, review, account eligibility, quotas, asset specifications, and reconciliation behavior against the selected Meta API version before external onboarding. [Meta app development permissions](https://developers.facebook.com/docs/development/release/tech-providers/) · [Meta media publish reference](https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/media_publish/)

A publish request pins the render, caption, destination, and schedule. For scheduled actions, persist the creator's local wall time, IANA zone, disambiguating offset if needed, and resolved UTC instant. The displayed time is when dispatch starts. A creator can replace, reschedule, or cancel before the worker claims the request. Reconnecting as a different handle never changes a pinned destination.

At dispatch, revalidate account access, quota, and media compatibility. Create a Reel container near execution using a short-lived URL for the approved MP4, persist the container ID, and poll for readiness. Persist the intent to call the final publish endpoint before sending it. On a timeout or lost response, reconcile using the existing container and available provider evidence. An unconfirmed outcome moves to review without repeating publish. Retry transient preparation failures within a proposed 15-minute scheduled grace window. Pause pending dispatch when a connection is revoked. Require creator review before resuming a reconnected account.

## Access, retention, and operations

- Derive the owner from the authenticated session at every API boundary. Keep provider secrets on the server, redact logs, and issue short-lived URLs only after ownership and readiness checks. Keep the Meta delivery URL scoped to a single approved object and long enough for the validation-tested fetch window.
- Cancel unclaimed publishing requests on project deletion and purge files asynchronously after active work and reconciliation release their references. Treat published posts as managed on Instagram. Set retention periods for failed staging objects, drafts, assets, and request audit records before pilot onboarding.
- Measure p50 and p95 render and revision latency, asset reuse, provider usage, retry rates, failure codes, and scheduled dispatch delay. Use project, job, and attempt IDs to correlate activity.
- Ship saved projects and validated export first. Run an eligible-account publish proof in parallel. Before the pilot, verify 30-, 60-, and 90-second renders, the proposed 250 ms cue target, stale-tab edits, worker restarts, daylight-saving edge cases, and lost publish responses.
