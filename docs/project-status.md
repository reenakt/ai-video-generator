# Project status

Updated December 4, 2026. This is the status of the local technical pilot.

| Milestone | Status | Evidence and remaining work |
| --- | --- | --- |
| 1. Offline synchronization | Complete | The original and revised compound-interest videos rendered without API keys. The revision shifted the final scene by two seconds while preserving audio, caption, and graphic alignment. The butterfly sample exercises the offline path in the studio. |
| 2. Live generation | Validated at the 30-second target | Butterfly, water cycle, and TanStack Query completed live Gemini storyboard and ElevenLabs narration tests. The pipeline saves audio and timing checkpoints, reuses matching scene audio, and produces a validated MP4. The 60- and 90-second targets and a general visual component registry remain open. |
| 3. Creator workflow | Working locally | Local sign-in, saved drafts, storyboard revision and approval, background rendering, preview, and MP4 download work through Idea → Storyboard → Preview → Share. The dark layout covers the full studio. The Moon explainer uses animated diagrams. Other live topics use the standard scene-card template. |
| 4. Instagram publishing | Planned | Share currently delivers the approved MP4. Professional-account connection, publish now, scheduling, and reconciliation are specified in the design docs. |
| 5. Creator pilot | Planned | Select hosting, confirm provider access and cost limits, validate longer outputs, and recruit five to ten creators after the required workflows are ready. |

The local app uses SQLite and a single worker process. The proposed hosted system and publishing workflow are documented in the [architecture](architecture.md), [API contract](api-design.md), and [database design](database-design.md).

Start with `npm ci` and `npm run studio` on Node 24. The butterfly sample runs without API keys. Run `npm test` for the mocked provider tests. Keep local configuration, creator databases, generated narration, and rendered exports out of the repository.
