# Project status

Updated December 5, 2026. This is the status of the local technical pilot.

| Milestone | Status | Evidence and remaining work |
| --- | --- | --- |
| 1. Offline synchronization | Complete | The original and revised compound-interest videos rendered without API keys. The revision shifted the final scene by two seconds while preserving audio, caption, and graphic alignment. The butterfly sample exercises the offline path in the studio. |
| 2. Live generation | Validated at all three targets | Butterfly, water cycle, and TanStack Query completed live Gemini storyboard and ElevenLabs narration tests. The pipeline saves audio and timing checkpoints, reuses matching scene audio, and produces a validated MP4. The creator studio also supports 60- and 90-second targets and a three-template motion registry. Both longer targets also passed live render and scene-revision checks. |
| 3. Creator workflow | Working locally | Local sign-in, saved drafts, storyboard revision and approval, background rendering, preview, and MP4 download work through Idea → Storyboard → Preview → Share. The dark layout covers the full studio. The Moon explainer uses animated diagrams. New live storyboards can select a reusable diagram, sequence, or comparison graphic. Existing storyboards keep a compatible fallback. |
| 4. Instagram publishing | Planned | Share currently delivers the approved MP4. Professional-account connection, publish now, scheduling, and reconciliation are specified in the design docs. |
| 5. Creator pilot | Hosting integration in place | Supabase email authentication and PostgreSQL, private video storage, and separate Render web and worker services are configured in the repository. Provision the services and complete the hosted 90-second acceptance test before onboarding creators. |

The local app uses SQLite and a single worker process. See the [hosted pilot setup](hosted-pilot.md) for deployment and verification. The broader hosted system and publishing workflow are documented in the [architecture](architecture.md), [API contract](api-design.md), and [database design](database-design.md).

## PRD readiness review

| PRD area | Current behavior | Pilot acceptance still needed |
| --- | --- | --- |
| DASH-01–03 | Local account access, private projects, saved drafts, status and dates, and stale-write checks | Test session expiry and reopening as part of the hosted flow. Add draft-save recovery and publishing status to My videos. |
| IDEA-01–03 | A single brief field accepts a topic, notes, or script. New projects default to 60 seconds and support 30 and 90 seconds. | Add optional hooks or angles and focused clarification for consequential ambiguity. |
| STORY-01–03 | Ordered scene cards pair narration and an on-screen detail. Approval snapshots the revision and starts one render job. Creators can edit drafts manually or prompt a revision of one scene. | Add scene and total duration estimates and project-wide prompt revisions. Preserve the prior storyboard on provider failure. |
| VIDEO-01–04 | Project progress, ready video playback, export validation, previous-preview recovery, and MP4 download work locally | Let the creator explicitly select and share a previously validated render. Today it can still be downloaded, but the Share screen is gated to the active revision. The Preview screen links back to scene prompt editing. In the offline before-and-after render, a two-second scene change shifted both later scene offsets by exactly 60 frames while preserving caption and motion cue alignment. Live edits at the 60- and 90-second targets also preserved sync and reused audio outside the edited scene. |
| Generation pipeline | Scene WAVs, provider alignment, caption frames, and portrait MP4s were validated in 30-second tests. Motion is available in fixtures and selected demos. | The three typed templates use the two narration-line starts as cues. Extend cues to phrase occurrences within lines, handle normalized speech mapping, and validate the proposed 250 ms tolerance on live outputs at all duration targets. |
| IG-01–08 | Share offers the MP4 | Test Instagram Login and publish-now with an eligible professional account, then implement one-time scheduling, replacement, cancellation, revocation, and lost-response reconciliation. |
| Services and pilot | The prototype uses SQLite, local files, and one worker. The offline fixture path works without credentials. | Verify hosted relational persistence, private object storage, and durable job claims and leases on Render. Add retention and deletion and provider usage measurements. Verify instructor-managed live access and complete the five-to-ten-creator pilot. |

## Recommended implementation order

1. **Close the creator and generation gaps.** Add storyboard estimates, optional brainstorming, and project-wide prompt revisions. Improve first-pass duration estimates to reduce script trimming.
2. **Verify the hosted persistence path.** Apply the PostgreSQL migration in Supabase, configure the private bucket and authentication, deploy the web and worker services, and run the 90-second acceptance test. An eligible-account Instagram Login and publish-now proof can run in parallel.
3. **Complete hosted publishing and acceptance.** Add the frozen publish snapshot, schedule handling, and reconciliation. Test restart recovery, repeated approval and publish clicks, daylight-saving edge cases, cancellation races, and unknown outcomes before onboarding pilot creators.

Start with `npm ci` and `npm run studio` on Node 24. The butterfly sample runs without API keys. Run `npm test` for the mocked provider tests. Keep local configuration, creator databases, generated narration, and rendered exports out of the repository.
