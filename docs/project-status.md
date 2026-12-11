# Project status

Updated December 10, 2026.

| Area | Status |
| --- | --- |
| Creator workflow | Hosted on Render with Supabase sign-in, private projects and MP4s, storyboard edits and approval, and Preview. |
| Narration and rendering | Cloud Run renders without a local worker. The educational queue uses the same `en-US-Neural2-F` narrator and normal playback. The 30-, 60-, and 90-second targets have been exercised. |
| Instagram | Manual and recurring scheduled Reel publishing work for @learncreatestudio. Cloud Scheduler checks every five minutes. The rainbow and ice lessons were each confirmed once on Instagram after scheduled publication. |
| Educational topic queue | Live under My videos. The initial curated catalog selects an unused, source-backed topic, renders a private draft, and waits for the creator to schedule it from Preview. |
| Dashboard and recovery | My videos lists render failures, publishing issues, and delayed schedules. Preview can check the original Meta container and confirm an uncertain submission without sending another publish request. |

## Remaining work

1. Monitor the email alerts and verify the first live missing-link recovery. Preview can attach a Reel URL after Meta confirms publication and verifies the Reel belongs to @learncreatestudio.
2. Expand the editorial catalog, improve topic-specific animations, and verify narration and caption cues at phrase level. Add generation quota handling and budget visibility.
3. Measure watch time, saves, shares, follows, and cost per video to find formats that support a sustainable publishing cadence.
4. Before onboarding other creators, add password recovery, account-specific Instagram connections and revocation, and broader hosted acceptance tests.

See the [hosted pilot setup](hosted-pilot.md) for deployment and scheduling, the [Cloud Run worker](cloud-run-worker.md) for narration and rendering, and the [architecture](architecture.md), [API contract](api-design.md), and [database design](database-design.md) for the broader system.
