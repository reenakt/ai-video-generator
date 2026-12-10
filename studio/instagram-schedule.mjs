import {randomUUID} from 'node:crypto';

export function instagramSchedule({db, publication, publisherEmail, jobId, clock = Date.now}) {
  async function claim() {
    return db.transaction(async () => {
      const now = clock();
      const filter = jobId ? 'AND job_id=?' : '';
      const row = await db.get(`SELECT * FROM instagram_schedule
        WHERE next_attempt_at<=? AND
          (state='scheduled' OR (state='running' AND lease_until<=?))
          ${filter}
        ORDER BY next_attempt_at,job_id LIMIT 1 FOR UPDATE SKIP LOCKED`, now, now, ...(jobId ? [jobId] : []));
      if (!row) return null;
      const leaseId = randomUUID();
      await db.run(`UPDATE instagram_schedule SET state='running',lease_id=?,lease_until=?,attempts=attempts+1
        WHERE job_id=?`, leaseId, now + 180_000, row.job_id);
      return {...row, leaseId, attempts: row.attempts + 1};
    });
  }

  async function finish(row, state, detail, wait = 0) {
    await db.run(`UPDATE instagram_schedule SET state=?,detail=?,next_attempt_at=?,lease_id=NULL,lease_until=NULL
      WHERE job_id=? AND lease_id=? AND state='running'`, state, detail, clock() + wait, row.job_id, row.leaseId);
    return {jobId: row.job_id, state, detail};
  }

  return {
    async dispatchOne() {
      const row = await claim();
      if (!row) return null;
      const video = await db.get(`SELECT j.id,j.artifact,p.title FROM jobs j JOIN projects p
        ON p.id=j.project_id AND p.ready_job_id=j.id AND p.revision_id=j.revision_id
        JOIN accounts a ON a.id=p.owner_id
        WHERE j.id=? AND p.owner_id=? AND a.email=? AND j.kind='render' AND j.state='succeeded'`,
      row.job_id, row.approved_by, publisherEmail);
      if (!video?.artifact) return finish(row, 'needs_review', 'The approved render is no longer the current preview.');
      try {
        const state = await publication.publish(video);
        if (state.state === 'published') return finish(row, 'published', null);
        if (state.state === 'processing' && row.attempts < 12) {
          return finish(row, 'scheduled', 'Instagram is processing the video.', 60_000);
        }
        return finish(row, 'needs_review', 'Check the Instagram submission before retrying.');
      } catch {
        if (row.attempts < 4) return finish(row, 'scheduled', 'Instagram request failed. Will retry.', 120_000);
        return finish(row, 'needs_review', 'Instagram request failed repeatedly.');
      }
    },
  };
}
