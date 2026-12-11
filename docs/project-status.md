# Project status

Updated December 10, 2026.

| Area | Status |
| --- | --- |
| Creator workflow | Hosted on Render with Supabase sign-in, private projects and MP4s, storyboard edits and approval, and Preview. |
| Narration and rendering | Cloud Run renders without a local worker. The educational queue uses the same `en-US-Neural2-F` narrator and normal playback. The 30-, 60-, and 90-second targets have been exercised. |
| Instagram | Manual and recurring scheduled Reel publishing work for @learncreatestudio. Cloud Scheduler checks every five minutes. The rainbow and ice lessons were each confirmed once on Instagram after scheduled publication. |
| Educational topic queue | Live under My videos. The initial curated catalog selects an unused, source-backed topic, renders a private draft, and waits for the creator to schedule it from Preview. |
| Dashboard and recovery | Project cards surface render and publishing issues. A failed schedule can be requeued when the recorded Instagram state permits it. An uncertain submission directs the creator to check the account. |

## Remaining work

1. Add failure alerts and reconcile ambiguous Instagram submissions against Meta before deciding whether they can be retried.
2. Expand the editorial catalog, improve topic-specific animations, and verify narration and caption cues at phrase level. Add generation quota handling and budget visibility.
3. Measure watch time, saves, shares, follows, and cost per video to find formats that support a sustainable publishing cadence.
4. Before onboarding other creators, add password recovery, account-specific Instagram connections and revocation, and broader hosted acceptance tests.

See the [hosted pilot setup](hosted-pilot.md) for deployment and scheduling, the [Cloud Run worker](cloud-run-worker.md) for narration and rendering, and the [architecture](architecture.md), [API contract](api-design.md), and [database design](database-design.md) for the broader system.
