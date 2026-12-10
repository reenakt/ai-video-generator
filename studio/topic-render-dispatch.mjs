export async function dispatchTopicRender(db, url, fetcher = fetch) {
  const target = new URL(url);
  if (target.origin !== 'https://run.googleapis.com' || target.search || target.hash ||
      !/^\/v2\/projects\/[a-z0-9-]+\/locations\/[a-z0-9-]+\/jobs\/explainer-topic-render:run$/u.test(target.pathname)) {
    throw new Error('Invalid educational Cloud Run job URL.');
  }
  const time = Date.now();
  const pending = await db.get(`SELECT j.id FROM jobs j JOIN educational_topic_picks t ON t.project_id=j.project_id
    WHERE j.kind='render' AND (j.state='queued' OR (j.state='running' AND j.lease_until<=?))
    AND NOT EXISTS (
      SELECT 1 FROM jobs active JOIN educational_topic_picks pick ON pick.project_id=active.project_id
      WHERE active.kind='render' AND active.state='running' AND active.lease_until>?
    ) LIMIT 1`, time, time);
  if (!pending) return false;
  const metadata = await fetcher('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
    headers: {'Metadata-Flavor': 'Google'}, redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!metadata.ok) throw new Error('The dispatcher could not authenticate to Cloud Run.');
  const {access_token: token} = await metadata.json();
  if (!token) throw new Error('The dispatcher did not receive a Cloud Run credential.');
  const response = await fetcher(target, {
    method: 'POST', headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: '{}', redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Could not start the educational renderer (HTTP ${response.status}).`);
  return true;
}
