import {createServer} from 'node:http';
import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {createReadStream, mkdirSync, readFileSync, statSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {promisify} from 'node:util';
import {config, createStory, renderStory, sceneIds} from './pipeline.mjs';
import {validateStoryboard} from '../scripts/live-butterfly.mjs';

const hashPassword = promisify(scrypt);
const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = resolve(process.env.STUDIO_DATA_DIR ?? join(root, '.studio'));
const renders = join(dataDir, 'renders');
mkdirSync(renders, {recursive: true, mode: 0o700});
const db = new DatabaseSync(join(dataDir, 'studio.sqlite'));
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id), title TEXT NOT NULL,
    brief TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0,
    revision_id TEXT, ready_job_id TEXT, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS revisions (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
    storyboard TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL,
    state TEXT NOT NULL, stage TEXT NOT NULL, project_version INTEGER NOT NULL, payload TEXT NOT NULL,
    revision_id TEXT REFERENCES revisions(id), recipe TEXT, sample INTEGER NOT NULL,
    error TEXT, created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS jobs_revision_render
    ON jobs(revision_id) WHERE kind='render';
  CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner_id, updated_at);
  CREATE INDEX IF NOT EXISTS jobs_project ON jobs(project_id, created_at);
`);

function get(sql, ...args) { return db.prepare(sql).get(...args); }
function run(sql, ...args) { return db.prepare(sql).run(...args); }
function all(sql, ...args) { return db.prepare(sql).all(...args); }
function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = work();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const now = () => new Date().toISOString();
const sha256 = (token) => createHash('sha256').update(token).digest('hex');
const sessionToken = (req) => /(?:^|;\s*)studio_session=([a-f0-9]{64})(?:;|$)/u.exec(req.headers.cookie ?? '')?.[1];
const hours = 60 * 60 * 1000;
const cookie = (value, seconds) => `studio_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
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
  let account = get('SELECT * FROM accounts WHERE email=?', email);
  if (mode === 'register') {
    if (account) throw problem(409, 'An account already exists for this email.');
    const id = randomUUID();
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await hashPassword(password, salt, 64)).toString('hex');
    const inserted = run('INSERT OR IGNORE INTO accounts VALUES (?,?,?,?)', id, email, salt, passwordHash);
    if (!inserted.changes) throw problem(409, 'An account already exists for this email.');
    account = {id, email};
  } else {
    const salted = await hashPassword(password, account?.salt ?? 'studio invalid account', 64);
    if (!account || !timingSafeEqual(salted, Buffer.from(account.password_hash, 'hex'))) {
      throw problem(401, 'Email or password is incorrect.');
    }
  }
  const token = randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires<=?', Date.now());
  run('INSERT INTO sessions VALUES (?,?,?)', sha256(token), account.id, Date.now() + 7 * 24 * hours);
  res.setHeader('Set-Cookie', cookie(token, 7 * 24 * 3600));
  send(res, mode === 'register' ? 201 : 200, {email: account.email});
}

function projectView(project) {
  const revision = project.revision_id && get('SELECT * FROM revisions WHERE id=?', project.revision_id);
  const job = get('SELECT id,kind,state,stage,error,revision_id FROM jobs WHERE project_id=? ORDER BY rowid DESC LIMIT 1', project.id);
  const ready = project.ready_job_id && get('SELECT id,revision_id FROM jobs WHERE id=?', project.ready_job_id);
  return {
    id: project.id, title: project.title, brief: project.brief, version: project.version,
    updatedAt: project.updated_at, sample: Boolean(project.sample),
    revision: revision ? {id: revision.id, ...JSON.parse(revision.storyboard)} : null,
    job: job ?? null,
    preview: ready ? {revisionId: ready.revision_id, url: `/api/projects/${project.id}/video/${ready.id}`} : null,
  };
}

function requireVersion(project, data) {
  const current = get('SELECT * FROM projects WHERE id=?', project.id);
  if (current.version !== data.version) throw problem(409, 'This project changed in another tab. Reload it before continuing.');
  return current;
}

function requireIdle(project) {
  if (get("SELECT id FROM jobs WHERE project_id=? AND state IN ('queued','running')", project.id)) {
    throw problem(409, 'This project already has work in progress.');
  }
}

function validatedStory(data) {
  try {
    const {title, scenes} = validateStoryboard(data, sceneIds);
    return {title, scenes: scenes.map(({id, detail, lines}) => ({id, detail, lines}))};
  } catch (error) {
    throw problem(422, error.message);
  }
}

function storeStory(project, story) {
  const revision = randomUUID();
  run('INSERT INTO revisions VALUES (?,?,?,?)', revision, project.id, JSON.stringify(story), now());
  run('UPDATE projects SET revision_id=?, title=?, version=version+1, updated_at=? WHERE id=?',
    revision, story.title, now(), project.id);
  return revision;
}

function makeJob(project, kind, payload, revision = null) {
  const id = randomUUID();
  const {voice, voiceModel} = config();
  const recipe = kind === 'render' ? JSON.stringify({voice, voiceModel}) : null;
  run(`INSERT INTO jobs
       (id,project_id,kind,state,stage,project_version,payload,revision_id,recipe,sample,created_at)
       VALUES (?,?,?,'queued','Queued',?,?,?,?,?,?)`,
  id, project.id, kind, project.version, JSON.stringify(payload), revision, recipe, project.sample, now());
}

let working = false;
async function work() {
  if (working) return;
  working = true;
  try {
    while (true) {
      const job = transaction(() => {
        const next = get("SELECT * FROM jobs WHERE state='queued' ORDER BY rowid LIMIT 1");
        if (next) run("UPDATE jobs SET state='running',stage='Starting' WHERE id=?", next.id);
        return next;
      });
      if (!job) break;
      const stage = (message) => run('UPDATE jobs SET stage=? WHERE id=?', message, job.id);
      try {
        const project = get('SELECT * FROM projects WHERE id=?', job.project_id);
        if (job.kind === 'storyboard') {
          stage('Writing storyboard');
          const {brief} = JSON.parse(job.payload);
          const story = validatedStory(await createStory(brief, job.sample));
          transaction(() => {
            const current = get('SELECT version FROM projects WHERE id=?', job.project_id);
            if (current.version !== job.project_version) throw new Error('Draft changed during generation. Generate a new storyboard from the saved brief.');
            const revision = storeStory(project, story);
            run("UPDATE jobs SET state='succeeded',stage='Storyboard ready',revision_id=? WHERE id=?", revision, job.id);
          });
        } else {
          const revision = get('SELECT storyboard FROM revisions WHERE id=? AND project_id=?', job.revision_id, job.project_id);
          await renderStory(job, JSON.parse(revision.storyboard), renders, stage);
          transaction(() => {
            run("UPDATE jobs SET state='succeeded',stage='Video ready' WHERE id=?", job.id);
            run('UPDATE projects SET ready_job_id=?,updated_at=? WHERE id=?', job.id, now(), job.project_id);
          });
        }
      } catch (error) {
        run("UPDATE jobs SET state='failed',stage='Needs attention',error=? WHERE id=?", error.message, job.id);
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
  ['/moon-preset.mjs', ['../src/moon-preset.mjs', 'text/javascript']],
  ...['phase', 'orbit', 'light', 'cycle'].map((name) =>
    [`/assets/moon-${name}.jpg`, [`assets/moon-${name}.jpg`, 'image/jpeg']]),
  ['/assets/milkweed.jpg', ['assets/milkweed.jpg', 'image/jpeg']],
  ['/assets/gelasio-600.woff2', ['../node_modules/@fontsource/gelasio/files/gelasio-latin-600-normal.woff2', 'font/woff2']],
  ['/assets/pt-sans-400.woff2', ['../node_modules/@fontsource/pt-sans/files/pt-sans-latin-400-normal.woff2', 'font/woff2']],
  ['/assets/pt-sans-700.woff2', ['../node_modules/@fontsource/pt-sans/files/pt-sans-latin-700-normal.woff2', 'font/woff2']],
]);
const port = Number(process.env.STUDIO_PORT ?? 4173);
const host = '127.0.0.1';

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  try {
    if (![host + ':' + port, 'localhost:' + port].includes(req.headers.host)) throw problem(400, 'Invalid host.');
    const pathname = new URL(req.url, `http://${host}`).pathname;
    const method = req.method;
    if (method === 'GET' && pages.has(pathname)) {
      const [name, type] = pages.get(pathname);
      const asset = readFileSync(new URL(name, import.meta.url));
      res.writeHead(200, {'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type});
      return res.end(asset);
    }
    if (!['GET', 'HEAD'].includes(method) &&
        (req.headers['sec-fetch-site'] === 'cross-site' ||
         (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host))) {
      throw problem(403, 'Cross-origin request rejected.');
    }

    if (method === 'POST' && pathname === '/api/register') return await authenticate(req, res, 'register');
    if (method === 'POST' && pathname === '/api/login') return await authenticate(req, res, 'login');
    const token = sessionToken(req);
    const account = token && get(`SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id
      WHERE s.token_hash=? AND s.expires>?`, sha256(token), Date.now());
    if (!account) throw problem(401, 'Sign in to continue.');
    if (method === 'POST' && pathname === '/api/logout') {
      run('DELETE FROM sessions WHERE token_hash=?', sha256(token));
      res.setHeader('Set-Cookie', cookie('', 0));
      return send(res, 200, {});
    }
    if (method === 'GET' && pathname === '/api/me') return send(res, 200, {email: account.email});
    if (pathname === '/api/projects') {
      if (method === 'GET') {
        return send(res, 200, all('SELECT * FROM projects WHERE owner_id=? ORDER BY updated_at DESC', account.id).map(projectView));
      }
      if (method === 'POST') {
        const data = await body(req);
        const sample = data.sample === true;
        const id = randomUUID();
        run('INSERT INTO projects (id,owner_id,title,brief,sample,updated_at) VALUES (?,?,?,?,?,?)',
          id, account.id, sample ? 'Butterfly life cycle' : 'Untitled project',
          sample ? 'Explain the butterfly life cycle to beginners.' : '', Number(sample), now());
        return send(res, 201, projectView(get('SELECT * FROM projects WHERE id=?', id)));
      }
    }
    const match = /^\/api\/projects\/([\da-f-]{36})(?:\/(.+))?$/u.exec(pathname);
    const project = match && get('SELECT * FROM projects WHERE id=? AND owner_id=?', match[1], account.id);
    if (!project) throw problem(404, 'Project not found.');
    const action = match[2];
    if (method === 'GET' && !action) return send(res, 200, projectView(project));
    if (['GET', 'HEAD'].includes(method) && action?.startsWith('video/')) {
      const ready = get("SELECT id FROM jobs WHERE id=? AND project_id=? AND kind='render' AND state='succeeded'", action.slice(6), project.id);
      if (!ready) throw problem(404, 'Video not found.');
      return streamMedia(req, res, ready.id);
    }
    if (!['POST', 'PATCH'].includes(method)) throw problem(404, 'Route not found.');
    const data = await body(req);
    transaction(() => {
      const current = requireVersion(project, data);
      if (method === 'PATCH' && !action) {
        if (current.sample) throw problem(422, 'The sample brief is fixed. Create a project to write your own.');
        if (typeof data.brief !== 'string' || data.brief.length > 3000) throw problem(422, 'The brief can be up to 3,000 characters.');
        if (data.brief !== current.brief) {
          run('UPDATE projects SET brief=?,revision_id=NULL,version=version+1,updated_at=? WHERE id=?',
            data.brief, now(), current.id);
        }
      } else if (method === 'POST' && action === 'storyboard') {
        requireIdle(current);
        if (!current.brief.trim()) throw problem(422, 'Describe what you want to explain first.');
        makeJob(current, 'storyboard', {brief: current.brief});
      } else if (method === 'POST' && action === 'revision') {
        requireIdle(current);
        if (current.sample) throw problem(422, 'The sample storyboard is fixed.');
        if (!current.revision_id || data.revisionId !== current.revision_id) throw problem(409, 'Reload the latest storyboard.');
        storeStory(current, validatedStory(data.storyboard));
      } else if (method === 'POST' && action === 'approve') {
        if (!current.revision_id || data.revisionId !== current.revision_id) throw problem(409, 'Approve the current storyboard first.');
        const existing = get("SELECT * FROM jobs WHERE revision_id=? AND kind='render'", current.revision_id);
        if (existing?.state === 'failed') {
          requireIdle(current);
          run("UPDATE jobs SET state='queued',stage='Queued',error=NULL WHERE id=?", existing.id);
        } else if (!existing) {
          requireIdle(current);
          makeJob(current, 'render', {}, current.revision_id);
        }
      } else {
        throw problem(404, 'Route not found.');
      }
    });
    send(res, method === 'PATCH' || action === 'revision' ? 200 : 202,
      projectView(get('SELECT * FROM projects WHERE id=?', project.id)));
    void work().catch(console.error);
  } catch (error) {
    if (res.headersSent) return res.destroy();
    if (!error.status) console.error(error);
    send(res, error.status ?? 500, {error: error.status ? error.message : 'The studio could not complete that request.'});
  }
});

server.listen(port, host, () => {
  run("UPDATE jobs SET state='queued',stage='Resuming' WHERE state='running'");
  console.log(`AI Explainer Studio is running at http://${host}:${port}`);
  void work().catch(console.error);
});
