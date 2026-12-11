# Supabase and Render pilot setup

The pilot runs one studio web service and one background worker. Supabase Auth handles email signup and password sign-in. The studio uses PostgreSQL for projects, sessions, revisions, and jobs, and a private Supabase Storage bucket for validated MP4s. The local SQLite demo still uses `npm run studio`.

## Supabase setup

1. Create a dedicated pilot project in a region near the Render services. In **SQL Editor**, run [001_pilot.sql](../studio/migrations/001_pilot.sql) to create the private `studio` schema. Keep that schema outside the Data API's exposed schemas.
2. From **Connect**, copy the **Session pooler** connection string and fill in the database password. Use it as `STUDIO_DATABASE_URL` on both services. The app requires certificate verification. Set `STUDIO_DB_CA` to the Supabase database CA certificate if the pooler endpoint needs an explicit CA. [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)
3. Create a **private** Storage bucket named `studio-videos` with permission to store MP4 files and a file-size limit suitable for pilot renders. Browser playback and download go through an authenticated studio route. The worker publishes a video to that route only after validating and uploading it.
4. In **Authentication**, enable email/password signup and **Confirm email**. For a solo smoke test, Supabase’s built-in sender can deliver to your Supabase organization team email, subject to its project-wide rate limit. Configure custom SMTP before inviting outside addresses. After Render creates the web service, add its HTTPS URL to **URL Configuration** as the Site URL and an allowed redirect. [Supabase SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp)
5. Supply the Supabase Project URL, publishable key, and server-only secret key in Render. Only the web service needs the publishable key. The studio checks the email allowlist at registration, sign-in, and authenticated requests. An invited creator registers in the studio, confirms their email, and signs in with their password.

## Render setup

In Render, choose **New → Blueprint**, connect `reenakt/ai-video-generator`, and select `dev` with the [render.yaml](../render.yaml) Blueprint at the repository root. Review the two compute plans and charges before deploying the Blueprint. The Docker image includes Chromium and FFmpeg for the worker. The web service uses its Render-provided HTTPS URL by default. Set `STUDIO_ORIGIN` if using a custom domain. [Render Blueprint setup](https://render.com/docs/infrastructure-as-code)

| Setting | Service | Value |
| --- | --- | --- |
| `STUDIO_DATABASE_URL` | Web and worker | Supabase Session pooler URL |
| `SUPABASE_URL` | Web and worker | Supabase project HTTPS URL |
| `SUPABASE_SECRET_KEY` | Web and worker | Supabase server-only secret key |
| `SUPABASE_PUBLISHABLE_KEY` | Web | Supabase publishable key |
| `STUDIO_PILOT_EMAILS` | Web | Comma-separated emails allowed to use the pilot |
| `ELEVENLABS_VOICE_ID` | Web and worker | Approved narration voice |
| `GEMINI_API_KEY`, `ELEVENLABS_API_KEY` | Worker | Provider credentials with sufficient quota |

Use Render environment settings for credentials. Keep them out of Git and chat. The Blueprint configures the other required settings. Keep `ELEVENLABS_MODEL` consistent on both services if overriding it. The test uses a fresh hosted account. Local test accounts and SQLite project files are separate from the pilot database.

## Hosted acceptance test

1. Open the Render URL. Register with an allowlisted email, confirm through the email, and sign in. Check that an email outside the list is refused.
2. Create a project, choose **90 seconds**, generate a storyboard, and approve it. Reopen the project after closing the tab and again after signing out and in.
3. Check that the worker validates and uploads a portrait MP4 within the 90-second target tolerance. Play it, seek within it, and download it. Confirm the media route rejects a signed-out or different creator.
4. Restart the worker during a test job and check that the lease expires and the next worker can claim it without attaching two results.

This first hosted slice uses an opaque studio session with a lifetime capped at one hour. Email confirmation, hosted registration and password sign-in are supported. Self-service password reset, shared scene-audio caching across worker instances, and hosted acceptance are tracked separately.

## Instagram publishing

1. Apply [002_instagram.sql](../studio/migrations/002_instagram.sql) in Supabase. It records publish progress and links the original butterfly test where its exact render is present.
2. In the Render web service environment, set `STUDIO_INSTAGRAM_PUBLISHER_EMAIL` to the pilot studio login email authorized to post and `INSTAGRAM_ACCESS_TOKEN` to the Meta Unified Login token for @learncreatestudio. Add the token directly in Render's environment settings. Deploy the latest `dev` commit.
3. Sign in as that studio user and open the current rendered preview. **Publish to Instagram** uploads the MP4 as a public Reel to @learncreatestudio, using the video title as its caption. The publisher checks the permanent Instagram account ID. **Continue Instagram publish** resumes checking a video that is still processing. A successful publish displays the Reel link.

If a submission stays pending after a network failure or restart, check the Creator profile and Meta before clearing its database record. The studio retains the record when Meta might already have received the publish request.

### Scheduled posting

Apply [003_instagram_schedule.sql](../studio/migrations/003_instagram_schedule.sql) before enabling scheduling. An authenticated publishing account can approve the current render for a future time with `POST /api/projects/:id/instagram-schedule`. Send `jobId`, `operation: "schedule"`, and `publishAt` as a UTC epoch in milliseconds. The same endpoint supports `operation: "cancel"` before the first dispatch. Use `GET` to check the current render's schedule.

The pilot uses the `explainer-instagram-approved` Cloud Scheduler trigger in `us-east4` to run `explainer-instagram-publisher` every five minutes. The publisher checks due approvals, verifies that each render is still current, and shares publication records with the manual flow. A single render can receive one publication receipt. Uncertain submissions require review before another attempt.

The time chosen in Preview is the earliest time the dispatcher can submit the video. Allow up to one polling interval and additional time for Instagram to process it. To pause recurring dispatch, pause `explainer-instagram-approved` in Cloud Scheduler. This keeps pending schedules in Supabase and cannot stop an upload already submitted to Instagram.

### Educational topic queue

Apply [004_educational_topics.sql](../studio/migrations/004_educational_topics.sql). In **My videos**, the pilot publisher can choose **Pick an educational topic** to create and queue an unused, source-backed lesson. The finished MP4 appears privately in Preview with its source. Use the existing Preview controls to approve the finished video for posting by scheduling it.

The existing publisher invokes `explainer-topic-render` only when it finds queued educational renders and no active educational render. Set `STUDIO_TOPIC_RENDER_URL` on the publisher to the Google Cloud Run Jobs API URL for that renderer and grant the publisher identity Cloud Run Invoker on that job. Run the renderer with `STUDIO_TOPIC_WORKER=1`, `STUDIO_WORKER_ONCE=1`, and `STUDIO_NEURAL2_VOICE=en-US-Neural2-F`. It uses the database and storage secrets and its Cloud Run identity for narration. The topic worker does not claim manual projects or write publication schedules.

### Email alerts

Apply [005_operational_alerts.sql](../studio/migrations/005_operational_alerts.sql) before deploying the alert reporter. The recurring dispatcher reports failed renders, schedules still pending 15 minutes after their chosen time, and Instagram failures that need review. The web app also records failed manual Instagram requests. Each alert contains its category and project ID, and reporting is deduplicated in PostgreSQL.

Cloud Monitoring matches `jsonPayload.studio_alert` from the `explainer-instagram-publisher` Cloud Run job and emails the studio's alert recipient. The Cloud Scheduler tick picks up alerts even with the studio closed. A logged alert can take additional time to reach the inbox. Pausing the recurring dispatcher also pauses database-backed alert reporting.

## Free Render pilot

Set **Blueprint Path** to `render-free.yaml` on `dev`. It deploys one Free web service. Enter the web and shared variables listed above and use the assigned HTTPS URL for Supabase Auth.

For the 90-second test, run the existing worker on your Mac. In the ignored `.env.local` file, keep the existing Gemini and ElevenLabs settings and add `STUDIO_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `STUDIO_VIDEO_BUCKET=studio-videos`. Use the same values as the hosted web service. Start the worker from the repository with Node 24 and the installed Remotion dependencies:

```sh
STUDIO_MODE=hosted STUDIO_ROLE=worker npm run studio
```

Keep the worker running while you generate the storyboard and render from the hosted site. The worker claims jobs from Supabase PostgreSQL and uploads the video to the private bucket. The Mac must remain online during generation. Live narration still depends on the available ElevenLabs quota.
