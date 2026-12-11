import {createServer} from 'node:http';
import {createHash, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {createReadStream, mkdirSync, readFileSync, statSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {sqliteDatabase, postgresDatabase} from './database.mjs';
import {hostedSettings, authenticateHosted, uploadVideo, streamHostedVideo} from './hosted.mjs';
import {promisify} from 'node:util';
import {config, createStory, renderStory} from './pipeline.mjs';
import {durations} from '../src/scene-design.mjs';
import {reviseCreatorScene, validateCreatorStory} from './storyboard.mjs';
import {instagramHandle, instagramPublications} from './instagram-publication.mjs';
import {availableTopics, educationalVoice} from './educational-topics.mjs';

const hashPassword = promisify(scrypt);
const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = resolve(process.env.STUDIO_DATA_DIR ?? join(root, '.studio'));
const renders = join(dataDir, 'renders');
mkdirSync(renders, {recursive: true, mode: 0o700});
const hosted = process.env.STUDIO_MODE === 'hosted';
const role = process.env.STUDIO_ROLE ?? 'web';
const projectScope = process.env.STUDIO_WORKER_PROJECT_ID;
const topicWorker = process.env.STUDIO_TOPIC_WORKER === '1';
const settings = hosted ? hostedSettings(role) : null;
const {get, run, all, transaction, postgres, close} = hosted
  ? postgresDatabase(settings)
  : sqliteDatabase(join(dataDir, 'studio.sqlite'));
const lockRow = postgres ? ' FOR UPDATE' : '';
const instagramEmail = process.env.STUDIO_INSTAGRAM_PUBLISHER_EMAIL?.trim().toLowerCase();
const instagramToken = process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
const instagram = hosted && role === 'web' && instagramToken && settings.allowed.has(instagramEmail)
  ? instagramPublications({accessToken: instagramToken, videos: settings.videos, get, run}) : null;
const canPublish = (account) => Boolean(instagram && account.email === instagramEmail);

const now = () => new Date().toISOString();
const sha256 = (token) => createHash('sha256').update(token).digest('hex');
const sessionToken = (req) => /(?:^|;\s*)studio_session=([a-f0-9]{64})(?:;|$)/u.exec(req.headers.cookie ?? '')?.[1];
const cookie = (value, seconds) => `studio_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${hosted ? '; Secure' : ''}`;
const problem = (status, message) => Object.assign(new Error(message), {status});

function send(res, status, value) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw problem(415, 'Send application/json.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 20_000) throw problem(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks));
    if (result && typeof result === 'object' && !Array.isArray(result)) return result;
  } catch {}
  throw problem(400, 'Invalid JSON body.');
}

const rate = new Map();
async function authenticate(req, res, mode) {
  const address = req.socket.remoteAddress;
  const window = rate.get(address) ?? {until: 0, count: 0};
  if (window.until < Date.now()) Object.assign(window, {until: Date.now() + 60_000, count: 0});
  rate.set(address, window);
  if (++window.count > 12) throw problem(429, 'Too many attempts. Try again in a minute.');
  const data = await body(req);
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  const {password} = data;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) ||
      typeof password !== 'string' || password.length < 8 || password.length > 200) {
    throw problem(400, 'Enter a valid email and a password of 8–200 characters.');
  }
  let maxAge = 7 * 24 * 3600;
  let account;
  if (hosted) {
    const identity = await authenticateHosted(settings, mode, email, password);
    if (mode === 'register') return send(res, 201, {confirmEmail: true});
    maxAge = identity.expiresIn;
    await run("INSERT INTO accounts (id,email,salt,password_hash) VALUES (?,?,'','') ON CONFLICT(id) DO UPDATE SET email=excluded.email", identity.id, identity.email);
    account = identity;
  } else {
    account = await get('SELECT * FROM accounts WHERE email=?', email);
    if (mode === 'register') {
      if (account) throw problem(409, 'An account already exists for this email.');
      const id = randomUUID();
      const salt = randomBytes(16).toString('hex');
      const passwordHash = (await hashPassword(password, salt, 64)).toString('hex');
      const inserted = await run('INSERT INTO accounts VALUES (?,?,?,?) ON CONFLICT(email) DO NOTHING', id, email, salt, passwordHash);
      if (!inserted.changes) throw problem(409, 'An account already exists for this email.');
      account = {id, email};
    } else {
      const salted = await hashPassword(password, account?.salt ?? 'studio invalid account', 64);
      if (!account || !timingSafeEqual(salted, Buffer.from(account.password_hash, 'hex'))) {
        throw problem(401, 'Email or password is incorrect.');
      }
    }
  }
  const token = randomBytes(32).toString('hex');
  await run('DELETE FROM sessions WHERE expires<=?', Date.now());
  await run('INSERT INTO sessions VALUES (?,?,?)', sha256(token), account.id, Date.now() + maxAge * 1000);
  res.setHeader('Set-Cookie', cookie(token, maxAge));
  send(res, mode === 'register' ? 201 : 200, accountView(account));
}

const queueOrder = postgres ? 'queue_order' : 'rowid';
const accountView = (account) => ({
  email: account.email, ...(canPublish(account) && {instagramHandle}),
});

async function projectView(project, account, {summary = false} = {}) {
  const revision = project.revision_id && await get('SELECT * FROM revisions WHERE id=?', project.revision_id);
  const job = await get(`SELECT id,kind,state,stage,error,revision_id FROM jobs WHERE project_id=? ORDER BY ${queueOrder} DESC LIMIT 1`, project.id);
  const ready = project.ready_job_id && await get('SELECT id,revision_id FROM jobs WHERE id=?', project.ready_job_id);
  let instagramState;
  if (account && canPublish(account) && ready && ready.revision_id === revision?.id) {
    const schedule = await get('SELECT state,publish_at,next_attempt_at,attempts,detail FROM instagram_schedule WHERE job_id=?', ready.id);
    instagramState = {
      jobId: ready.id, ...await instagram.status(ready.id, {resolvePermalink: !summary}),
      schedule: schedule ? {...schedule, delayed: schedule.state === 'scheduled' &&
        Date.now() - Number(schedule.next_attempt_at) >= 15 * 60_000} : null,
    };
  }
  const topic = !summary && account && canPublish(account) &&
    await get('SELECT source_url FROM educational_topic_picks WHERE project_id=?', project.id);
  return {
    id: project.id, title: project.title, brief: project.brief, version: project.version,
    updatedAt: project.updated_at, sample: Boolean(project.sample), targetSeconds: project.target_seconds,
    revision: revision ? {id: revision.id, ...JSON.parse(revision.storyboard)} : null,
    job: job ?? null,
    preview: ready ? {jobId: ready.id, revisionId: ready.revision_id, url: `/api/projects/${project.id}/video/${ready.id}`} : null,
    ...(instagramState && {instagram: instagramState}),
    ...(topic && {educationalSource: topic.source_url}),
  };
}

async function requireVersion(project, data) {
  const current = await get('SELECT * FROM projects WHERE id=?' + lockRow, project.id);
  if (current.version !== data.version) throw problem(409, 'This project changed in another tab. Reload it before continuing.');
  return current;
}

async function requireIdle(project) {
  if (await get("SELECT id FROM jobs WHERE project_id=? AND state IN ('queued','running')", project.id)) {
    throw problem(409, 'This project already has work in progress.');
  }
}

function validatedStory(data, target) {
  try {
    return validateCreatorStory(data, target);
  } catch (error) {
    throw problem(422, error.message);
  }
}

async function storeStory(project, story) {
  const revision = randomUUID();
  await run('INSERT INTO revisions VALUES (?,?,?,?)', revision, project.id, JSON.stringify(story), now());
  await run('UPDATE projects SET revision_id=?, title=?, version=version+1, updated_at=? WHERE id=?',
    revision, story.title, now(), project.id);
  return revision;
}

function renderRecipe(project, savedRecipe) {
  if (project.sample) return null;
  const {elevenKey, voice, voiceModel} = config();
  const saved = savedRecipe && JSON.parse(savedRecipe);
  const hasSavedVoice = Boolean(saved?.voice?.trim());
  if ((!hosted && !elevenKey?.trim()) || (!hasSavedVoice && !voice?.trim())) {
    throw problem(422, hosted ? 'The pilot narration voice is not configured.' :
      'Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID in .env.local, then restart the studio.');
  }
  return hasSavedVoice ? savedRecipe : JSON.stringify({voice, voiceModel});
}

async function makeJob(project, kind, payload, revision = null, savedRecipe) {
  const id = randomUUID();
  const recipe = kind === 'render' ? renderRecipe(project, savedRecipe) : null;
  await run(`INSERT INTO jobs
       (id,project_id,kind,state,stage,project_version,payload,revision_id,recipe,sample,created_at)
       VALUES (?,?,?,'queued','Queued',?,?,?,?,?,?)`,
  id, project.id, kind, project.version, JSON.stringify(payload), revision, recipe, project.sample, now());
}

const leaseLength = 90_000;
let working = false;
async function claimJob() {
  if (!hosted) return transaction(async () => {
    const job = await get("SELECT * FROM jobs WHERE state='queued' ORDER BY rowid LIMIT 1");
    if (job) await run("UPDATE jobs SET state='running',stage='Starting' WHERE id=?", job.id);
    return job;
  });
  return transaction(async () => {
    const time = Date.now();
    const scopeClause = (projectScope ? ' AND project_id=?' : '') + (topicWorker
      ? " AND kind='render' AND EXISTS (SELECT 1 FROM educational_topic_picks t WHERE t.project_id=jobs.project_id)" : '');
    const args = projectScope ? [time, projectScope] : [time];
    await run(`UPDATE jobs SET state='failed',stage='Needs attention',error='Worker stopped repeatedly. Retry this job.'
      WHERE state='running' AND lease_until<=? AND attempts>=3${scopeClause}`, ...args);
    const job = await get(`SELECT * FROM jobs WHERE (state='queued' OR
      (state='running' AND lease_until<=? AND attempts<3))${scopeClause}
      ORDER BY queue_order LIMIT 1 FOR UPDATE SKIP LOCKED`, ...args);
    if (!job) return null;
    const lease = randomUUID();
    await run(`UPDATE jobs SET state='running',stage='Starting',lease_id=?,lease_until=?,attempts=attempts+1
      WHERE id=?`, lease, time + leaseLength, job.id);
    return {...job, lease_id: lease};
  });
}

async function requireLease(job) {
  if (!hosted) return;
  const active = await get("SELECT id FROM jobs WHERE id=? AND state='running' AND lease_id=? AND lease_until>? FOR UPDATE",
    job.id, job.lease_id, Date.now());
  if (!active) throw new Error('Job lease expired.');
}

async function work() {
  if (working) return;
  working = true;
  try {
    while (true) {
      const job = await claimJob();
      if (!job) break;
      const heartbeat = hosted && setInterval(() => {
        const time = Date.now();
        void run("UPDATE jobs SET lease_until=? WHERE id=? AND lease_id=? AND state='running' AND lease_until>?",
          time + leaseLength, job.id, job.lease_id, time).catch(() => console.error('Worker lease renewal failed.'));
      }, 20_000);
      const stage = async (message) => {
        if (!hosted) return run('UPDATE jobs SET stage=? WHERE id=?', message, job.id);
        const result = await run("UPDATE jobs SET stage=? WHERE id=? AND lease_id=? AND state='running' AND lease_until>?",
          message, job.id, job.lease_id, Date.now());
        if (!result.changes) throw new Error('Job lease expired.');
      };
      try {
        const project = await get('SELECT * FROM projects WHERE id=?', job.project_id);
        if (job.kind === 'storyboard' || job.kind === 'scene-revision') {
          const {brief, targetSeconds, instruction, sceneId} = JSON.parse(job.payload);
          const isEdit = job.kind === 'scene-revision';
          await stage(isEdit ? 'Revising the selected scene' : 'Writing storyboard');
          const previous = isEdit && await get('SELECT storyboard FROM revisions WHERE id=? AND project_id=?',
            job.revision_id, job.project_id);
          const story = validatedStory(isEdit
            ? await reviseCreatorScene(config(), JSON.parse(previous.storyboard), sceneId, instruction)
            : await createStory(brief, job.sample, targetSeconds));
          await transaction(async () => {
            const current = await get('SELECT version FROM projects WHERE id=?' + lockRow, job.project_id);
            await requireLease(job);
            if (current.version !== job.project_version) throw new Error('Draft changed during generation. Generate a new storyboard from the saved brief.');
            const revision = await storeStory(project, story);
            await run("UPDATE jobs SET state='succeeded',stage='Storyboard ready',revision_id=? WHERE id=?", revision, job.id);
          });
        } else {
          const revision = await get('SELECT storyboard FROM revisions WHERE id=? AND project_id=?', job.revision_id, job.project_id);
          const outputDir = hosted ? join(renders, job.lease_id) : renders;
          let artifact;
          try {
            await renderStory(job, JSON.parse(revision.storyboard), outputDir, stage);
            if (hosted) {
              await stage('Storing video');
              artifact = `${job.project_id}/${job.id}/${job.lease_id}.mp4`;
              await uploadVideo(settings, artifact, join(outputDir, job.id + '.mp4'));
            }
            await transaction(async () => {
              await get('SELECT id FROM projects WHERE id=?' + lockRow, job.project_id);
              await requireLease(job);
              if (hosted) {
                await run("UPDATE jobs SET state='succeeded',stage='Video ready',artifact=? WHERE id=?", artifact, job.id);
              } else {
                await run("UPDATE jobs SET state='succeeded',stage='Video ready' WHERE id=?", job.id);
              }
              await run('UPDATE projects SET ready_job_id=?,updated_at=? WHERE id=?', job.id, now(), job.project_id);
            });
          } finally {
            if (hosted) await rm(outputDir, {recursive: true, force: true}).catch(() => {});
          }
        }
      } catch (error) {
        const message = !hosted || (!error.code && !/^(fetch failed|connect |timeout)/iu.test(error.message))
          ? error.message : 'Worker could not complete this job. Retry it from the studio.';
        if (hosted) {
          await run("UPDATE jobs SET state='failed',stage='Needs attention',error=? WHERE id=? AND lease_id=? AND lease_until>?",
            message, job.id, job.lease_id, Date.now());
        } else {
          await run("UPDATE jobs SET state='failed',stage='Needs attention',error=? WHERE id=?", message, job.id);
        }
      } finally {
        if (heartbeat) clearInterval(heartbeat);
      }
    }
  } finally {
    working = false;
  }
}


function streamMedia(req, res, id) {
  const file = join(renders, id + '.mp4');
  const {size} = statSync(file);
  let start = 0;
  let end = size - 1;
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/u.exec(req.headers.range);
    if (match?.[1] || match?.[2]) {
      if (match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else {
        start = Math.max(0, size - Number(match[2]));
      }
    } else {
      start = size;
    }
    if (start > end || start >= size) {
      res.writeHead(416, {'Content-Range': `bytes */${size}`});
      return res.end();
    }
  }
  const headers = {'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1};
  if (req.headers.range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(req.headers.range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(file, {start, end});
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const pages = new Map([
  ['/', ['index.html', 'text/html']],
  ['/studio.css', ['studio.css', 'text/css']],
  ['/studio.js', ['studio.js', 'text/javascript']],
  ['/scene-design.mjs', ['../src/scene-design.mjs', 'text/javascript']],
  ['/moon-preset.mjs', ['../src/moon-preset.mjs', 'text/javascript']],
  ...['phase', 'orbit', 'light', 'cycle'].map((name) =>
    [`/assets/moon-${name}.jpg`, [`assets/moon-${name}.jpg`, 'image/jpeg']]),
  ['/assets/milkweed.jpg', ['assets/milkweed.jpg', 'image/jpeg']],
  ['/assets/gelasio-600.woff2', ['../node_modules/@fontsource/gelasio/files/gelasio-latin-600-normal.woff2', 'font/woff2']],
  ['/assets/pt-sans-400.woff2', ['../node_modules/@fontsource/pt-sans/files/pt-sans-latin-400-normal.woff2', 'font/woff2']],
  ['/assets/pt-sans-700.woff2', ['../node_modules/@fontsource/pt-sans/files/pt-sans-latin-700-normal.woff2', 'font/woff2']],
]);
const port = Number(process.env.PORT ?? process.env.STUDIO_PORT ?? 4173);
const host = hosted ? '0.0.0.0' : '127.0.0.1';
const localOrigin = (req) => 'http://' + req.headers.host;

export const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  try {
    if (!hosted && ![host + ':' + port, 'localhost:' + port].includes(req.headers.host)) throw problem(400, 'Invalid host.');
    const pathname = new URL(req.url, `http://${host}`).pathname;
    const method = req.method;
    if (method === 'GET' && pathname === '/health') {
      await get('SELECT 1 AS ok');
      return send(res, 200, {ok: true});
    }
    if (method === 'GET' && pages.has(pathname)) {
      const [name, type] = pages.get(pathname);
      const asset = readFileSync(new URL(name, import.meta.url));
      res.writeHead(200, {'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type});
      return res.end(asset);
    }
    if (!['GET', 'HEAD'].includes(method) &&
        (req.headers['sec-fetch-site'] === 'cross-site' ||
         (req.headers.origin && req.headers.origin !== (settings?.origin ?? localOrigin(req))))) {
      throw problem(403, 'Cross-origin request rejected.');
    }

    if (method === 'POST' && pathname === '/api/register') return await authenticate(req, res, 'register');
    if (method === 'POST' && pathname === '/api/login') return await authenticate(req, res, 'login');
    const token = sessionToken(req);
    const account = token && await get(`SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id
      WHERE s.token_hash=? AND s.expires>?`, sha256(token), Date.now());
    if (!account || (hosted && !settings.allowed.has(account.email))) throw problem(401, 'Sign in to continue.');
    if (method === 'POST' && pathname === '/api/logout') {
      await run('DELETE FROM sessions WHERE token_hash=?', sha256(token));
      res.setHeader('Set-Cookie', cookie('', 0));
      return send(res, 200, {});
    }
    if (method === 'GET' && pathname === '/api/me') return send(res, 200, accountView(account));
    if (method === 'POST' && pathname === '/api/educational-topics/pick') {
      if (!canPublish(account)) throw problem(404, 'The educational topic queue is unavailable.');
      await body(req);
      const id = await transaction(async () => {
        await get('SELECT id FROM accounts WHERE id=? FOR UPDATE', account.id);
        const picks = await all('SELECT topic_id FROM educational_topic_picks WHERE owner_id=?', account.id);
        const projects = await all('SELECT title FROM projects WHERE owner_id=?', account.id);
        const fresh = availableTopics(picks.map(row => row.topic_id), projects.map(row => row.title));
        if (!fresh.length) throw problem(409, 'All curated topics have been used.');
        const {id: topicId, story, source} = fresh[randomInt(fresh.length)];
        const id = randomUUID(), revision = randomUUID(), timestamp = now();
        await run(`INSERT INTO projects (id,owner_id,title,brief,updated_at,target_seconds)
          VALUES (?,?,?,?,?,30)`, id, account.id, story.title, story.title, timestamp);
        await run('INSERT INTO revisions VALUES (?,?,?,?)', revision, id, JSON.stringify(story), timestamp);
        await run('UPDATE projects SET revision_id=? WHERE id=?', revision, id);
        await run('INSERT INTO educational_topic_picks VALUES (?,?,?,?)', account.id, topicId, id, source);
        await makeJob({id, version: 1, sample: 0}, 'render', {}, revision,
          JSON.stringify({voice: educationalVoice, voiceModel: 'google-neural2'}));
        return id;
      });
      return send(res, 202, {id});
    }
    if (pathname === '/api/projects') {
      if (method === 'GET') {
        const projects = await all('SELECT * FROM projects WHERE owner_id=? ORDER BY updated_at DESC', account.id);
        return send(res, 200, await Promise.all(projects.map(project => projectView(project, account, {summary: true}))));
      }
      if (method === 'POST') {
        const data = await body(req);
        const sample = data.sample === true;
        const id = randomUUID();
        await run('INSERT INTO projects (id,owner_id,title,brief,sample,updated_at,target_seconds) VALUES (?,?,?,?,?,?,?)',
          id, account.id, sample ? 'Butterfly life cycle' : 'Untitled project',
          sample ? 'Explain the butterfly life cycle to beginners.' : '', Number(sample), now(), sample ? 30 : 60);
        return send(res, 201, await projectView(await get('SELECT * FROM projects WHERE id=?', id)));
      }
    }
    const match = /^\/api\/projects\/([\da-f-]{36})(?:\/(.+))?$/u.exec(pathname);
    const project = match && await get('SELECT * FROM projects WHERE id=? AND owner_id=?', match[1], account.id);
    if (!project) throw problem(404, 'Project not found.');
    const action = match[2];
    if (method === 'GET' && !action) return send(res, 200, await projectView(project, account));
    if (['instagram', 'instagram-schedule', 'instagram-reconcile', 'instagram-reel-link'].includes(action) &&
        (method === 'POST' || (action === 'instagram-schedule' && method === 'GET'))) {
      if (!canPublish(account)) throw problem(404, 'Instagram publishing is unavailable.');
      const video = await get(`SELECT j.id,j.artifact,p.title FROM projects p JOIN jobs j
        ON j.id=p.ready_job_id AND j.project_id=p.id AND j.revision_id=p.revision_id
        WHERE p.id=? AND p.owner_id=? AND j.kind='render' AND j.state='succeeded'`, project.id, account.id);
      if (!video?.artifact) throw problem(409, 'Render the current storyboard before publishing.');
      if (action === 'instagram-schedule' && method === 'GET') {
        const entry = await get('SELECT state,publish_at,detail FROM instagram_schedule WHERE job_id=?', video.id);
        return send(res, 200, {jobId: video.id, schedule: entry ?? null});
      }
      const data = await body(req);
      if (data.jobId !== video.id) throw problem(409, 'The preview changed. Reopen it before publishing.');
      if (action === 'instagram-reconcile') {
        return send(res, 200, {jobId: video.id, ...await instagram.reconcile(video.id)});
      }
      if (action === 'instagram-reel-link') {
        return send(res, 200, {jobId: video.id, ...await instagram.attachReel(video.id, data.url)});
      }
      if (action === 'instagram-schedule') {
        if (data.operation === 'retry') {
          const restarted = await run(`UPDATE instagram_schedule
            SET state='scheduled',attempts=0,next_attempt_at=?,detail=NULL,lease_id=NULL,lease_until=NULL
            WHERE job_id=? AND approved_by=? AND state='needs_review' AND NOT EXISTS (
              SELECT 1 FROM instagram_publications p WHERE p.job_id=instagram_schedule.job_id
              AND p.state IN ('preparing','publishing','published')
            )`, Date.now(), video.id, account.id);
          if (!restarted.changes) throw problem(409, 'Check Instagram for an existing post before retrying this schedule.');
          return send(res, 202, {jobId: video.id, state: 'scheduled'});
        }
        if (data.operation === 'cancel') {
          const cancelled = await run(`UPDATE instagram_schedule SET state='cancelled'
            WHERE job_id=? AND approved_by=? AND state='scheduled' AND attempts=0`, video.id, account.id);
          if (!cancelled.changes) throw problem(409, 'This schedule is no longer available to cancel.');
          return send(res, 200, {jobId: video.id, state: 'cancelled'});
        }
        const publishAt = data.publishAt;
        if (data.operation !== 'schedule' || !Number.isSafeInteger(publishAt) || publishAt <= Date.now() ||
            publishAt > Date.now() + 30 * 24 * 60 * 60_000) {
          throw problem(422, 'Choose a publishing time within the next 30 days.');
        }
        if ((await instagram.status(video.id)).state !== 'ready') throw problem(409, 'Instagram submission has already started.');
        const scheduled = await run(`INSERT INTO instagram_schedule (job_id,approved_by,publish_at,next_attempt_at)
          VALUES (?,?,?,?) ON CONFLICT (job_id) DO UPDATE SET
            publish_at=EXCLUDED.publish_at,next_attempt_at=EXCLUDED.next_attempt_at,state='scheduled',detail=NULL
          WHERE instagram_schedule.state IN ('scheduled','cancelled') AND instagram_schedule.attempts=0`,
        video.id, account.id, publishAt, publishAt);
        if (!scheduled.changes) throw problem(409, 'This video already has a publishing attempt.');
        return send(res, 202, {jobId: video.id, publishAt, state: 'scheduled'});
      }
      try {
        return send(res, 200, {jobId: video.id, ...await instagram.publish(video)});
      } catch (error) {
        await run(`INSERT INTO operational_alerts (event_key,category,project_id,created_at)
          VALUES (?,'instagram_error',?,?) ON CONFLICT DO NOTHING`,
        `manual-instagram:${video.id}:${Math.floor(Date.now() / 900_000)}`, project.id, Date.now())
          .catch(() => console.error('Could not record the Instagram alert.'));
        throw error;
      }
    }
    if (['GET', 'HEAD'].includes(method) && action?.startsWith('video/')) {
      const ready = await get(`${postgres ? 'SELECT id,artifact' : 'SELECT id'} FROM jobs WHERE id=? AND project_id=? AND kind='render' AND state='succeeded'`, action.slice(6), project.id);
      if (!ready) throw problem(404, 'Video not found.');
      if (hosted) return await streamHostedVideo(settings, req, res, ready.artifact);
      return streamMedia(req, res, ready.id);
    }
    if (!['POST', 'PATCH'].includes(method)) throw problem(404, 'Route not found.');
    const data = await body(req);
    await transaction(async () => {
      const current = await requireVersion(project, data);
      if (method === 'PATCH' && !action) {
        if (current.sample) throw problem(422, 'The sample brief is fixed. Create a project to write your own.');
        if (typeof data.brief !== 'string' || data.brief.length > 3000) throw problem(422, 'The brief can be up to 3,000 characters.');
        const target = data.targetSeconds ?? current.target_seconds;
        if (!durations.includes(target)) throw problem(422, 'Choose 30, 60, or 90 seconds.');
        if (data.brief !== current.brief || target !== current.target_seconds) {
          await run('UPDATE projects SET brief=?,target_seconds=?,revision_id=NULL,version=version+1,updated_at=? WHERE id=?',
            data.brief, target, now(), current.id);
        }
      } else if (method === 'POST' && action === 'storyboard') {
        await requireIdle(current);
        if (!current.brief.trim()) throw problem(422, 'Describe what you want to explain first.');
        await makeJob(current, 'storyboard', {brief: current.brief, targetSeconds: current.target_seconds});
      } else if (method === 'POST' && action === 'revision') {
        await requireIdle(current);
        if (current.sample) throw problem(422, 'The sample storyboard is fixed.');
        if (!current.revision_id || data.revisionId !== current.revision_id) throw problem(409, 'Reload the latest storyboard.');
        const story = validatedStory(data.storyboard, current.target_seconds);
        const source = JSON.parse((await get('SELECT storyboard FROM revisions WHERE id=?', current.revision_id)).storyboard);
        const previous = validateCreatorStory(source);
        for (const [index, scene] of story.scenes.entries()) {
          if (!scene.visual && previous.scenes[index].moonPreset) scene.moonPreset = true;
        }
        await storeStory(current, story);
      } else if (method === 'POST' && action === 'scene-revision') {
        await requireIdle(current);
        if (current.sample) throw problem(422, 'Create a project to try scene edits.');
        if (!current.revision_id || data.revisionId !== current.revision_id) throw problem(409, 'Reload the latest storyboard.');
        const source = JSON.parse((await get('SELECT storyboard FROM revisions WHERE id=?', current.revision_id)).storyboard);
        if (!source.scenes.some(({id}) => id === data.sceneId) || typeof data.instruction !== 'string' ||
            !data.instruction.trim() || data.instruction.length > 1000) {
          throw problem(422, 'Choose a scene and describe the change in 1–1,000 characters.');
        }
        await makeJob(current, 'scene-revision', {sceneId: data.sceneId, instruction: data.instruction.trim()}, current.revision_id);
      } else if (method === 'POST' && action === 'approve') {
        if (!current.revision_id || data.revisionId !== current.revision_id) throw problem(409, 'Approve the current storyboard first.');
        const existing = await get("SELECT * FROM jobs WHERE revision_id=? AND kind='render'", current.revision_id);
        if (existing?.state === 'failed') {
          await requireIdle(current);
          await run(`UPDATE jobs SET ${postgres ? 'queue_order=DEFAULT' : 'rowid=(SELECT MAX(rowid)+1 FROM jobs)'},
            ${postgres ? 'attempts=0,' : ''}
            state='queued',stage='Queued',error=NULL,recipe=? WHERE id=?`,
          renderRecipe(current, existing.recipe), existing.id);
        } else if (!existing) {
          await requireIdle(current);
          await makeJob(current, 'render', {}, current.revision_id);
        }
      } else {
        throw problem(404, 'Route not found.');
      }
    });
    send(res, method === 'PATCH' || action === 'revision' ? 200 : 202,
      await projectView(await get('SELECT * FROM projects WHERE id=?', project.id)));
    if (!hosted && server.listening) void work().catch(console.error);
  } catch (error) {
    if (res.headersSent) return res.destroy();
    if (!error.status) console.error(hosted ? 'Hosted request failed.' : error);
    send(res, error.status ?? 500, {error: error.status ? error.message : 'The studio could not complete that request.'});
  }
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (hosted && role === 'worker') {
    if (process.env.STUDIO_WORKER_ONCE === '1') {
      try {
        await work();
        console.log('Studio worker finished processing available jobs.');
      } finally {
        await close();
      }
    } else {
      await get('SELECT 1 FROM jobs LIMIT 1');
      setInterval(() => void work().catch(() => console.error('Worker database operation failed.')), 2000);
      void work().catch(() => console.error('Worker database operation failed.'));
    }
  } else {
    if (hosted) await get('SELECT 1 FROM jobs LIMIT 1');
    server.listen(port, host, async () => {
      if (!hosted) {
        await run("UPDATE jobs SET state='queued',stage='Resuming' WHERE state='running'");
        void work().catch(console.error);
      }
      console.log(`AI Explainer Studio is running on port ${port}`);
    });
  }
}
