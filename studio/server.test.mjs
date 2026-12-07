import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Readable} from 'node:stream';
import {test} from 'node:test';

test('render approval rejects missing configuration and promotes a retried render', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'studio-approval-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  process.env.STUDIO_DATA_DIR = directory;
  process.env.STUDIO_PORT = '4173';
  process.env.ELEVENLABS_API_KEY = 'fixture-key';
  delete process.env.ELEVENLABS_VOICE_ID;
  const {server} = await import('./server.mjs');
  const handleRequest = server.listeners('request')[0];
  const db = new DatabaseSync(join(directory, 'studio.sqlite'));
  t.after(() => db.close());

  const project = '12345678-1234-1234-1234-123456789abc';
  const session = 'a'.repeat(64);
  const timestamp = new Date().toISOString();
  db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run('owner', 'test@example.com', '', '');
  db.prepare('INSERT INTO sessions VALUES (?,?,?)')
    .run(createHash('sha256').update(session).digest('hex'), 'owner', Date.now() + 60_000);
  db.prepare(`INSERT INTO projects (id,owner_id,title,brief,revision_id,updated_at)
    VALUES (?,'owner','Example','Example','rev',?)`).run(project, timestamp);
  db.prepare("INSERT INTO revisions VALUES ('rev',?, '{}',?)").run(project, timestamp);

  async function request(path, method = 'GET', data) {
    const req = Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []);
    Object.assign(req, {method, url: '/api/projects/' + project + path,
      headers: {host: 'localhost:4173', cookie: 'studio_session=' + session, 'content-type': 'application/json'}});
    const response = {};
    await handleRequest(req, {
      setHeader() {},
      writeHead(status) { response.status = status; },
      end(body) { response.body = JSON.parse(body); },
    });
    return response;
  }

  const approve = () => request('/approve', 'POST', {version: 1, revisionId: 'rev'});
  const rejected = await approve();
  assert.equal(rejected.status, 422);
  assert.match(rejected.body.error, /ELEVENLABS_VOICE_ID/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM jobs').get().count, 0);

  await t.test('queues the same revision once credentials are configured', async () => {
    process.env.ELEVENLABS_VOICE_ID = 'voice-one';
    const response = await approve();
    assert.equal(response.status, 202);
    assert.equal(response.body.job.state, 'queued');
    const recipe = db.prepare('SELECT recipe FROM jobs').get().recipe;
    assert.equal(JSON.parse(recipe).voice, 'voice-one');
  });

  await t.test('surfaces an older failed render when it is retried and repairs its legacy recipe', async () => {
    const render = db.prepare('SELECT id FROM jobs').get().id;
    db.prepare(`UPDATE jobs SET state='failed',recipe='{"voiceModel":"legacy"}' WHERE id=?`).run(render);
    db.prepare(`INSERT INTO jobs (id,project_id,kind,state,stage,project_version,payload,sample,created_at)
      VALUES ('edit',?,'scene-revision','failed','Needs attention',1,'{}',0,?)`).run(project, timestamp);
    assert.equal((await request('')).body.job.id, 'edit');

    process.env.ELEVENLABS_VOICE_ID = 'voice-two';
    const retried = await approve();
    assert.equal(retried.status, 202);
    assert.equal(retried.body.job.id, render);
    assert.equal(retried.body.job.state, 'queued');
    assert.equal((await request('')).body.job.id, render);
    assert.equal(JSON.parse(db.prepare('SELECT recipe FROM jobs WHERE id=?').get(render).recipe).voice, 'voice-two');

    db.prepare("UPDATE jobs SET state='failed' WHERE id=?").run(render);
    process.env.ELEVENLABS_VOICE_ID = 'voice-three';
    assert.equal((await approve()).body.job.id, render);
    assert.equal(JSON.parse(db.prepare('SELECT recipe FROM jobs WHERE id=?').get(render).recipe).voice, 'voice-two');

    db.prepare("UPDATE jobs SET state='succeeded' WHERE id=?").run(render);
    db.prepare('UPDATE projects SET ready_job_id=? WHERE id=?').run(render, project);
    const completed = (await request('')).body;
    assert.equal(completed.job.state, 'succeeded');
    assert.equal(completed.preview.revisionId, 'rev');
  });
});
