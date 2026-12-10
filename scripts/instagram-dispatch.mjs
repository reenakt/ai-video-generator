import {createClient} from '@supabase/supabase-js';
import {postgresDatabase} from '../studio/database.mjs';
import {instagramPublications} from '../studio/instagram-publication.mjs';
import {instagramSchedule} from '../studio/instagram-schedule.mjs';

const {STUDIO_DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, STUDIO_VIDEO_BUCKET,
  INSTAGRAM_ACCESS_TOKEN, STUDIO_INSTAGRAM_PUBLISHER_EMAIL} = process.env;
const publisherEmail = STUDIO_INSTAGRAM_PUBLISHER_EMAIL?.trim().toLowerCase();
if (![STUDIO_DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, STUDIO_VIDEO_BUCKET,
  INSTAGRAM_ACCESS_TOKEN, publisherEmail].every(value => value?.trim())) {
  throw new Error('The scheduled Instagram publisher is missing configuration.');
}

const db = postgresDatabase({databaseUrl: STUDIO_DATABASE_URL});
try {
  const videos = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY).storage.from(STUDIO_VIDEO_BUCKET);
  const publication = instagramPublications({accessToken: INSTAGRAM_ACCESS_TOKEN.trim(), videos, get: db.get, run: db.run});
  const schedule = instagramSchedule({db, publication, publisherEmail});
  for (let count = 0; count < 10; count++) {
    const result = await schedule.dispatchOne();
    if (!result) break;
    console.log(JSON.stringify(result));
  }
} finally {
  await db.close();
}
