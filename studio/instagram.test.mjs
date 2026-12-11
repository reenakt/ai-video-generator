import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {instagramPublishing} from './instagram.mjs';
import {instagramPublications} from './instagram-publication.mjs';

test('Instagram Reel requests check quota, create a container, read readiness, and publish by ID', async () => {
  const replies = [
    {data: [{id: '999', username: 'unrelated'}, {id: '111', username: 'reenakthakur2026'}]},
    {data: [{quota_usage: 1, config: {quota_total: 100}}]},
    {id: '222'}, {status_code: 'FINISHED'}, {id: '333'},
  ];
  const requests = [];
  const instagram = instagramPublishing({accessToken: 'test-token', fetcher: async (url, init) => {
    requests.push({url, init});
    return Response.json(replies.shift());
  }});
  assert.deepEqual(await instagram.account('reenakthakur2026'), {id: '111', username: 'reenakthakur2026'});
  assert.deepEqual(await instagram.publishingAllowance('111'), {used: 1, limit: 100, available: 99});
  const videoUrl = 'https://storage.example.test/butterfly.mp4?token=signed-fixture';
  const container = await instagram.createReel('111', {videoUrl, caption: 'Butterfly life cycle'});
  assert.equal(container, '222');
  assert.equal(await instagram.containerStatus(container), 'FINISHED');
  assert.equal(await instagram.publishReel('111', container), '333');
  assert.deepEqual(requests.map(({url}) => url.pathname), [
    '/v27.0/me/assigned_instagram_accounts', '/v27.0/111/content_publishing_limit',
    '/v27.0/111/media', '/v27.0/222', '/v27.0/111/media_publish',
  ]);
  for (const {url,init} of requests) {
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(url.searchParams.has('access_token'), false);
    assert.equal(init.headers.Authorization, 'Bearer test-token');
  }
  assert.deepEqual(JSON.parse(requests[2].init.body), {
    media_type: 'REELS', video_url: videoUrl, caption: 'Butterfly life cycle',
  });
  assert.deepEqual(JSON.parse(requests[4].init.body), {creation_id: '222'});
});

test('a failed Instagram publish makes one request and keeps provider details out of the error', async () => {
  let calls = 0;
  const instagram = instagramPublishing({accessToken: 'test-token', fetcher: async () => {
    calls++;
    return Response.json({error: {code: 80002, message: 'Private provider details'}}, {status: 429});
  }});
  await assert.rejects(instagram.publishReel('111', '222'), {
    message: 'Instagram request failed (HTTP 429).', providerCode: 80002, rejected: true,
  });
  assert.equal(calls, 1);
});

test('a missing publish receipt is reconciled from the same Meta container without submitting again', async () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(`CREATE TABLE instagram_publications (
      job_id TEXT PRIMARY KEY, state TEXT, container_id TEXT, media_id TEXT, permalink TEXT);
      CREATE TABLE instagram_schedule (job_id TEXT, state TEXT, detail TEXT, lease_id TEXT, lease_until INTEGER);
      INSERT INTO instagram_publications (job_id,state,container_id) VALUES ('render','publishing','222');
      INSERT INTO instagram_schedule (job_id,state) VALUES ('render','needs_review');`);
    let status = 'FINISHED';
    let calls = 0;
    const service = instagramPublications({
      accessToken: 'test-token',
      get: (sql, ...args) => database.prepare(sql).get(...args),
      run: (sql, ...args) => database.prepare(sql).run(...args),
      fetcher: async (url, init) => {
        calls++;
        assert.equal(url.pathname, '/v27.0/222');
        assert.equal(init.method, 'GET');
        return Response.json({status_code: status});
      },
    });
    assert.deepEqual(await service.reconcile('render'), {state: 'publishing'});
    status = 'PUBLISHED';
    assert.deepEqual(await service.publish({id: 'render'}), {state: 'published'});
    assert.deepEqual(await service.reconcile('render'), {state: 'published'});
    assert.equal(database.prepare('SELECT state FROM instagram_schedule').get().state, 'published');
    assert.equal(calls, 2);
  } finally {
    database.close();
  }
});

test('a recovered Reel link must belong to the configured account and cannot republish or replace a receipt', async () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(`CREATE TABLE instagram_publications (
      job_id TEXT PRIMARY KEY, state TEXT, container_id TEXT, media_id TEXT UNIQUE, permalink TEXT);
      INSERT INTO instagram_publications (job_id,state,media_id) VALUES
        ('render','published',NULL),('other','published','991'),('unconfirmed','publishing',NULL),
        ('known','published','992'),('duplicate','published',NULL);`);
    const calls = [];
    const service = instagramPublications({
      accessToken: 'test-token',
      get: (sql, ...args) => database.prepare(sql).get(...args),
      run: (sql, ...args) => database.prepare(sql).run(...args),
      fetcher: async (url, init) => {
        calls.push(init.method);
        assert.equal(init.method, 'GET');
        if (url.pathname.endsWith('/assigned_instagram_accounts')) {
          return Response.json({data: [{id: '17841421996551104', username: 'learncreatestudio'}]});
        }
        assert.equal(url.pathname, '/v27.0/17841421996551104/media');
        return Response.json({data: [
          {id: '990', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/right/'},
          {id: '991', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/used/'},
        ]});
      },
    });
    const link = 'https://www.instagram.com/reel/right/';
    await assert.rejects(service.attachReel('unconfirmed', link), {status: 409});
    await assert.rejects(service.attachReel('render', 'https://evil.test/reel/right/'), {status: 422});
    assert.equal(calls.length, 0);
    await assert.rejects(service.attachReel('render', 'https://www.instagram.com/reel/foreign/'), {status: 422});
    await assert.rejects(service.attachReel('known', link), {status: 409});
    await assert.rejects(service.attachReel('duplicate', 'https://www.instagram.com/reel/used/'), {status: 409});
    assert.deepEqual(await service.attachReel('render', 'https://instagram.com/reel/right?igsh=share'),
      {state: 'published', permalink: link});
    const count = calls.length;
    assert.deepEqual(await service.attachReel('render', link), {state: 'published', permalink: link});
    assert.deepEqual(await service.publish({id: 'render'}), {state: 'published', permalink: link});
    assert.equal(calls.length, count);
  } finally {
    database.close();
  }
});

test('the preview resumes processing and concurrent requests submit one Reel', async () => {
  const database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE instagram_publications (
    job_id TEXT PRIMARY KEY, state TEXT, container_id TEXT, media_id TEXT, permalink TEXT)`);
  const video = {id: 'render', title: 'Butterflies', artifact: 'private/butterflies.mp4'};
  let ready = false;
  let containers = 0;
  let posts = 0;
  const publication = instagramPublications({
    accessToken: 'test-token',
    videos: {async createSignedUrl(path) {
      assert.equal(path, video.artifact);
      return {data: {signedUrl: 'https://storage.example.test/video.mp4'}};
    }},
    get: (sql, ...args) => database.prepare(sql).get(...args),
    run: (sql, ...args) => database.prepare(sql).run(...args),
    fetcher: async (url) => {
      switch (url.pathname) {
        case '/v27.0/me/assigned_instagram_accounts':
          return Response.json({data: [{id: '111', username: 'learncreatestudio'},
            {id: '17841421996551104', username: 'renamed-again'}]});
        case '/v27.0/17841421996551104/content_publishing_limit':
          return Response.json({data: [{quota_usage: 0, config: {quota_total: 100}}]});
        case '/v27.0/17841421996551104/media':
          containers++;
          return Response.json({id: '222'});
        case '/v27.0/222':
          return Response.json({status_code: ready ? 'FINISHED' : 'IN_PROGRESS'});
        case '/v27.0/17841421996551104/media_publish':
          posts++;
          return Response.json({id: '333'});
        case '/v27.0/333':
          return Response.json({permalink: 'https://www.instagram.com/reel/example/'});
        default:
          assert.fail(url.pathname);
      }
    },
  });
  try {
    await Promise.all([publication.publish(video), publication.publish(video)]);
    assert.equal(containers, 1);
    assert.deepEqual(await publication.publish(video), {state: 'processing'});
    assert.equal(posts, 0);
    ready = true;
    await Promise.all([publication.publish(video), publication.publish(video)]);
    assert.deepEqual(await publication.status(video.id), {
      state: 'published', permalink: 'https://www.instagram.com/reel/example/',
    });
    await publication.publish(video);
    assert.equal(posts, 1);
  } finally {
    database.close();
  }
});
