# On-demand Cloud Run worker

The Render site saves jobs in Supabase PostgreSQL. A Cloud Run Job claims queued work, renders with the existing Docker image, uploads the MP4 to the private `studio-videos` bucket, and exits when it has no more eligible jobs. The studio reports individual render failures even if the Cloud Run execution itself exits successfully. This pilot uses manual executions.

## Google Cloud setup

1. Create or select a billing-enabled project and enable **Cloud Run**, **Cloud Build**, **Artifact Registry**, and **Secret Manager**. Open Cloud Shell in that project and check out the repository's `dev` branch. Deploy from a clean checkout.
2. Create a dedicated runtime service account, for example `studio-worker`. In Secret Manager add `studio-db-url` (the full Supabase **Session pooler** URI), `studio-db-ca` (the official Supabase database CA PEM), and `studio-supabase-secret` (the Supabase server-only key). For a fresh storyboard also add `studio-gemini-key`. Grant the runtime service account **Secret Manager Secret Accessor** on those individual secrets. The account deploying the job needs permission to use that service account, deploy Cloud Run jobs, and build the source image. [Google Cloud secret setup](https://docs.cloud.google.com/run/docs/configuring/jobs/secrets)
3. In the hosted studio, create a project, select **90 seconds**, write the butterfly brief, and click **Generate storyboard**. Copy the project ID from the URL after `#`. Use it for both project settings below so this execution only processes the test project and uses offline narration for its render.

From Cloud Shell, replace `GOOGLE_PROJECT_ID` and `STUDIO_PROJECT_UUID` with your values. The example uses secret version 1 for new secrets. Use your actual version numbers if they differ.

```sh
gcloud run jobs deploy explainer-worker \
  --project=GOOGLE_PROJECT_ID --region=us-east4 --source=. \
  --service-account=studio-worker@GOOGLE_PROJECT_ID.iam.gserviceaccount.com \
  --tasks=1 --cpu=2 --memory=4Gi --task-timeout=15m --max-retries=0 \
  --set-env-vars=STUDIO_MODE=hosted,STUDIO_ROLE=worker,STUDIO_WORKER_ONCE=1,STUDIO_WORKER_PROJECT_ID=STUDIO_PROJECT_UUID,STUDIO_OFFLINE_PROJECT_ID=STUDIO_PROJECT_UUID,STUDIO_OFFLINE_VOICE=mespeak,SUPABASE_URL=https://uqggsivpeghdabnafagy.supabase.co,STUDIO_VIDEO_BUCKET=studio-videos \
  --set-secrets=STUDIO_DATABASE_URL=studio-db-url:1,STUDIO_DB_CA=studio-db-ca:1,SUPABASE_SECRET_KEY=studio-supabase-secret:1,GEMINI_API_KEY=studio-gemini-key:1
```

Run the job once to generate the storyboard. Review and approve it in the studio, then run the same job again for narration and rendering.

```sh
gcloud run jobs execute explainer-worker --project=GOOGLE_PROJECT_ID --region=us-east4 --wait
```

A render from an already-generated storyboard only needs the Supabase secrets. The Linux worker uses the bundled offline voice for the selected project and derives caption and animation timing from the generated audio. For a general worker that processes any project with live narration, omit both project ID settings and supply `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, and `ELEVENLABS_VOICE_ID` through the job configuration. The current Render service can continue to use its existing environment.

Check the preview, download the MP4, and verify its duration, portrait dimensions, narration and cue sync. Cloud Run Jobs bill while tasks run with a one-minute minimum per started instance. Cloud Build, image storage, and networking have their own usage rules. [Job deployment](https://docs.cloud.google.com/sdk/gcloud/reference/run/jobs/deploy) · [Cloud Run pricing](https://cloud.google.com/run/pricing)

Set `STUDIO_NEURAL2_VOICE=en-US-Neural2-F` on the worker to use the voice from the approved butterfly Reel. The worker uses its attached service account to call Cloud Text-to-Speech and derives captions and animation cues from the returned audio. A Neural2 failure stops the render so a different voice cannot reach the preview. Keep any project-scoping overrides needed for the job. [Cloud Text-to-Speech authentication](https://docs.cloud.google.com/text-to-speech/docs/authentication)
