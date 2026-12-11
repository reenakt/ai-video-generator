export async function reportOperationalAlerts(db, emit = console.log, clock = Date.now) {
  const now = clock();
  await db.run(`INSERT INTO operational_alerts (event_key,category,project_id,created_at)
    SELECT 'render:' || id || ':' || queue_order,'render_failed',project_id,?
    FROM jobs WHERE kind='render' AND state='failed'
    ON CONFLICT DO NOTHING`, now);
  await db.run(`INSERT INTO operational_alerts (event_key,category,project_id,created_at)
    SELECT 'delay:' || s.job_id || ':' || s.publish_at,'post_delayed',j.project_id,?
    FROM instagram_schedule s JOIN jobs j ON j.id=s.job_id
    LEFT JOIN instagram_publications p ON p.job_id=j.id
    WHERE s.state IN ('scheduled','running') AND s.publish_at<=?
      AND (p.state IS NULL OR p.state<>'published')
    ON CONFLICT DO NOTHING`, now, now - 15 * 60_000);
  await db.run(`INSERT INTO operational_alerts (event_key,category,project_id,created_at)
    SELECT 'instagram:' || s.job_id || ':' || s.publish_at,'instagram_error',j.project_id,?
    FROM instagram_schedule s JOIN jobs j ON j.id=s.job_id
    LEFT JOIN instagram_publications p ON p.job_id=j.id
    WHERE s.state='needs_review' AND (p.state IS NULL OR p.state<>'published')
    ON CONFLICT DO NOTHING`, now);
  await db.transaction(async () => {
    const events = await db.all(`SELECT event_key,category,project_id FROM operational_alerts
      WHERE reported_at IS NULL ORDER BY created_at,event_key LIMIT 50 FOR UPDATE SKIP LOCKED`);
    for (const event of events) {
      emit(JSON.stringify({severity: 'ERROR', message: 'Studio workflow alert',
        studio_alert: event.category, project_id: event.project_id}));
      await db.run('UPDATE operational_alerts SET reported_at=? WHERE event_key=?', now, event.event_key);
    }
  });
}
