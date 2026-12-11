import {createClient} from '@supabase/supabase-js';
import {postgresDatabase} from '../studio/database.mjs';
import {instagramPublications} from '../studio/instagram-publication.mjs';
import {instagramSchedule} from '../studio/instagram-schedule.mjs';
import {dispatchTopicRender} from '../studio/topic-render-dispatch.mjs';
import {reportOperationalAlerts} from '../studio/operational-alerts.mjs';

const {STUDIO_DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, STUDIO_VIDEO_BUCKET,
  INSTAGRAM_ACCESS_TOKEN, STUDIO_INSTAGRAM_PUBLISHER_EMAIL} = process.env;
const publisherEmail = STUDIO_INSTAGRAM_PUBLISHER_EMAIL?.trim().toLowerCase();
const jobId = process.env.STUDIO_INSTAGRAM_DISPATCH_JOB_ID?.trim();
const wait = process.argv.includes('--wait');
if (jobId && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(jobId)) {
  throw new Error('The Instagram dispatcher needs a valid render job ID.');
}
if (wait && !jobId) throw new Error('Waiting requires an exact render job ID.');
if (![STUDIO_DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, STUDIO_VIDEO_BUCKET,
  INSTAGRAM_ACCESS_TOKEN, publisherEmail].every(value => value?.trim())) {
  throw new Error('The scheduled Instagram publisher is missing configuration.');
}

const db = postgresDatabase({databaseUrl: STUDIO_DATABASE_URL});
try {
  const videos = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY).storage.from(STUDIO_VIDEO_BUCKET);
  const publication = instagramPublications({accessToken: INSTAGRAM_ACCESS_TOKEN.trim(), videos, get: db.get, run: db.run});
  const schedule = instagramSchedule({db, publication, publisherEmail, jobId});
  const deadline = Date.now() + 10 * 60_000;
  for (let count = 0; count < (wait ? 12 : 10); count++) {
    if (wait) {
      const pending = await db.get("SELECT next_attempt_at FROM instagram_schedule WHERE job_id=? AND state='scheduled'", jobId);
      if (!pending) break;
      const remaining = Number(pending.next_attempt_at) - Date.now();
      if (Date.now() + remaining > deadline) throw new Error('The next attempt is outside this one-off execution.');
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    }
    const result = await schedule.dispatchOne();
    if (!result) break;
    console.log(JSON.stringify(result));
  }
  if (!jobId) await reportOperationalAlerts(db);
  if (!jobId && process.env.STUDIO_TOPIC_RENDER_URL && await dispatchTopicRender(db, process.env.STUDIO_TOPIC_RENDER_URL)) {
    console.log('Educational topic renderer requested.');
  }
} finally {
  await db.close();
}
