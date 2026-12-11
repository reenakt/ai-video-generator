import {instagramPublishing, reelPermalink} from './instagram.mjs';

export const instagramHandle = 'learncreatestudio';
const instagramAccountId = '17841421996551104';
const problem = (status, message) => Object.assign(new Error(message), {status});

export function instagramPublications({accessToken, videos, get, run, fetcher}) {
  const client = instagramPublishing({accessToken, fetcher});
  const read = (jobId) => get('SELECT * FROM instagram_publications WHERE job_id=?', jobId);

  async function view(row, resolvePermalink = true) {
    if (row?.state !== 'published') return {state: row?.state ?? 'ready'};
    if (row.permalink) return {state: 'published', permalink: row.permalink};
    if (!resolvePermalink || !row.media_id) return {state: 'published'};
    try {
      const permalink = await client.permalink(row.media_id);
      await run('UPDATE instagram_publications SET permalink=? WHERE job_id=?', permalink, row.job_id);
      return {state: 'published', permalink};
    } catch {
      return {state: 'published'};
    }
  }

  async function confirmPublished(row) {
    await run(`UPDATE instagram_publications SET state='published'
      WHERE job_id=? AND container_id=? AND state IN ('processing','publishing')`, row.job_id, row.container_id);
    await run(`UPDATE instagram_schedule SET state='published',detail=NULL,lease_id=NULL,lease_until=NULL
      WHERE job_id=? AND state IN ('scheduled','running','needs_review')`, row.job_id);
    return view(await read(row.job_id));
  }

  async function reconcile(row) {
    if (row?.state !== 'publishing' || !row.container_id) return view(row);
    const status = await client.containerStatus(row.container_id);
    return status === 'PUBLISHED' ? confirmPublished(row) : view(row);
  }

  async function advance(video, account) {
    const row = await read(video.id);
    if (!row) {
      const {data, error} = await videos.createSignedUrl(video.artifact, 900);
      if (error || !data?.signedUrl) throw problem(502, 'Could not share the video with Instagram.');
      const claim = await run(
        "INSERT INTO instagram_publications (job_id,state) VALUES (?,'preparing') ON CONFLICT DO NOTHING", video.id);
      if (!claim.changes) return view(await read(video.id));
      let container;
      try {
        container = await client.createReel(account.id, {videoUrl: data.signedUrl, caption: video.title});
      } catch (error) {
        if (error.rejected) await run("DELETE FROM instagram_publications WHERE job_id=? AND state='preparing'", video.id);
        throw error;
      }
      await run("UPDATE instagram_publications SET state='processing',container_id=? WHERE job_id=?", container, video.id);
      return {state: 'processing'};
    }
    if (row.state !== 'processing') return view(row);
    const status = await client.containerStatus(row.container_id);
    if (status === 'PUBLISHED') return confirmPublished(row);
    if (['ERROR', 'EXPIRED'].includes(status)) {
      await run("DELETE FROM instagram_publications WHERE job_id=? AND state='processing' AND container_id=?", video.id, row.container_id);
      throw problem(422, 'Instagram could not process the video. You can retry from the preview.');
    }
    if (status !== 'FINISHED') return {state: 'processing'};
    const claim = await run(
      "UPDATE instagram_publications SET state='publishing' WHERE job_id=? AND state='processing' AND container_id=?",
      video.id, row.container_id);
    if (!claim.changes) return view(await read(video.id));
    let mediaId;
    try {
      mediaId = await client.publishReel(account.id, row.container_id);
    } catch (error) {
      if (error.rejected) await run("UPDATE instagram_publications SET state='processing' WHERE job_id=? AND state='publishing'", video.id);
      throw error;
    }
    await run("UPDATE instagram_publications SET state='published',media_id=? WHERE job_id=?", mediaId, video.id);
    return view({state: 'published', job_id: video.id, media_id: mediaId});
  }

  return {
    async status(jobId, {resolvePermalink = true} = {}) {
      return view(await read(jobId), resolvePermalink);
    },
    async reconcile(jobId) {
      try {
        return await reconcile(await read(jobId));
      } catch {
        throw problem(502, 'Could not verify the submission with Instagram. Check the Reel on your profile.');
      }
    },
    async attachReel(jobId, url) {
      const permalink = typeof url === 'string' && reelPermalink(url);
      if (!permalink) throw problem(422, 'Paste the direct Instagram Reel link.');
      const row = await read(jobId);
      if (row?.state !== 'published') throw problem(409, 'Check with Instagram to confirm publication first.');
      if (row.permalink === permalink) return view(row);
      if (row.permalink) throw problem(409, 'This preview already has a verified Reel link.');
      let mediaId;
      try {
        const account = await client.account(instagramHandle, instagramAccountId);
        mediaId = await client.findReel(account.id, permalink);
      } catch {
        throw problem(502, 'Could not verify this Reel with Instagram. Try again later.');
      }
      if (!mediaId) throw problem(422, `This link is not among the recent Reels on @${instagramHandle}.`);
      if (row.media_id && row.media_id !== mediaId) throw problem(409, 'This link points to a different Reel.');
      try {
        await run(`UPDATE instagram_publications SET media_id=?,permalink=?
          WHERE job_id=? AND state='published' AND permalink IS NULL AND (media_id IS NULL OR media_id=?)`,
        mediaId, permalink, jobId, mediaId);
      } catch (error) {
        if (error.code === '23505' || /UNIQUE constraint failed/u.test(error.message)) {
          throw problem(409, 'This Reel is already attached to another preview.');
        }
        throw error;
      }
      const saved = await read(jobId);
      if (saved?.permalink !== permalink) throw problem(409, 'This preview already has a different Reel link.');
      return view(saved);
    },
    async publish(video) {
      try {
        const row = await read(video.id);
        if (row && row.state !== 'processing') return reconcile(row);
        const account = await client.account(instagramHandle, instagramAccountId);
        if (!(await client.publishingAllowance(account.id)).available) {
          throw problem(429, 'This Instagram account has reached its publishing limit.');
        }
        return await advance(video, account);
      } catch (error) {
        if (error.status) throw error;
        throw problem(502, 'Could not complete the Instagram request. Check the publish status before retrying.');
      }
    },
  };
}
