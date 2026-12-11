import {moonVisuals} from '/moon-preset.mjs';
import {durations, visualFor} from '/scene-design.mjs';

const root = document.querySelector('#studio');
if (/(?:^#|&)(?:access_token|error_code)=/u.test(globalThis.location?.hash ?? '')) {
  history.replaceState(null, '', location.pathname + location.search);
}
const state = {account: null, projects: [], project: null, step: 'idea', register: false, editing: false, promptedScene: null, notice: '', busy: false};
let saveTimer;
let pendingSave = Promise.resolve();
let polling = false;
const esc = (value = '') => String(value).replace(/[&<>"']/gu, (character) =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[character]);
const brand = '<span class="brand"><span class="mark" aria-hidden="true">▷</span>AI Explainer Studio</span>';
const inProgress = (p) => ['queued', 'running'].includes(p?.job?.state);

async function api(path, method = 'GET', data) {
  const response = await fetch('/api' + path, {
    method,
    headers: data === undefined ? {} : {'Content-Type': 'application/json'},
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const value = await response.json();
  if (!response.ok) throw Object.assign(new Error(value.error), {status: response.status});
  return value;
}

function projectStatus(project) {
  if (inProgress(project)) return project.job.kind === 'render' ? 'Rendering' : 'Writing storyboard';
  if (project.job?.state === 'failed' &&
      (project.job.kind !== 'render' || project.job.revision_id === project.revision?.id)) {
    return 'Needs attention';
  }
  const {state: publication, schedule} = project.instagram ?? {};
  if (publication === 'published') return 'Published';
  if (schedule?.state === 'needs_review') return 'Publish needs review';
  if (schedule?.delayed) return 'Publishing delayed';
  if (['preparing', 'publishing'].includes(publication) && schedule?.state !== 'running') return 'Check Instagram';
  if (schedule?.state === 'running' || publication === 'processing') return 'Publishing';
  if (schedule?.state === 'scheduled') return 'Scheduled';
  if (project.preview && project.preview.revisionId === project.revision?.id) return 'Video ready';
  return project.revision ? 'Storyboard ready' : 'Draft';
}

const awaitingInstagram = (project) =>
  ['scheduled', 'running'].includes(project.instagram?.schedule?.state);

function projectIssue(project, status) {
  if (status === 'Needs attention') return project.job.error || 'Open the project to retry.';
  if (status === 'Publish needs review') return project.instagram.schedule.detail || 'Open Preview to review the schedule.';
  if (status === 'Check Instagram') return 'Open Preview to check the submission.';
  if (status === 'Publishing delayed') return 'This Reel is past its scheduled time. Open Preview to check progress.';
  return '';
}

const dateFormat = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
const dateLabel = (timestamp) => dateFormat.format(new Date(timestamp));

function authView() {
  const heading = state.register ? 'Create your account' : 'Sign in';
  return `<div class="auth">
    <header class="auth-brand">${brand}</header>
    <section class="auth-intro" aria-label="About the studio">
      <img src="/assets/moon-cycle.jpg" alt="" width="540" height="336">
      <div><h2>Turn an idea into a video.</h2>
      <p>Draft narration, review visual storyboards, and render vertical lessons in one workspace.</p></div>
    </section>
    <main class="auth-right"><section class="auth-form panel"><h1>${heading}</h1>
    <p role="status">${esc(state.authMessage || (state.register ? 'Save your first project and pick up where you leave off.' : 'Pick up where you left off.'))}</p>
    <form id="auth"><label>Email<input name="email" type="email" autocomplete="username" required></label>
    <label>Password<input name="password" type="password" minlength="8" maxlength="200"
    autocomplete="${state.register ? 'new-password' : 'current-password'}" required></label>
    <button class="primary">${heading}</button></form>
    <p class="notice" role="alert">${esc(state.notice)}</p>
    <p>${state.register ? 'Already have an account?' : 'New to the studio?'}
    <button class="switch" data-action="switch">${state.register ? 'Sign in' : 'Create an account'}</button></p>
    </section></main></div>`;
}

function jobNotice(p) {
  if (!inProgress(p) && p.job?.state !== 'failed') return '';
  const message = /ElevenLabs request failed .*quota_exceeded/u.test(p.job.error ?? '')
    ? 'ElevenLabs has insufficient credits for this narration. Check your workspace balance and API key credit limit. Once credits are available, return to Storyboard and choose Retry render. Your storyboard is saved.'
    : p.job.error;
  return `<section class="job-notice ${p.job.error ? 'job-error' : ''}" aria-live="polite">
    <strong>${esc(p.job.stage)}</strong>${message ? `<p>${esc(message)}</p>` : ''}
  </section>`;
}

function storyboard(p) {
  if (!p.revision) return '';
  const busy = inProgress(p);
  const ready = p.preview?.revisionId === p.revision.id;
  const failed = p.job?.kind === 'render' && p.job?.state === 'failed' && p.job.revision_id === p.revision.id;
  const visuals = moonVisuals(p.revision.title, p.revision.scenes);
  const actions = ready ? `<button class="primary" data-action="preview">Watch preview</button>`
    : `<button class="primary" data-action="approve" ${busy ? 'disabled' : ''}>${failed ? 'Retry render' : 'Approve and render'}</button>`;
  const cards = p.revision.scenes.map((scene, i) => {
    const visual = visualFor(scene);
    const moon = visuals[i];
    return `<section id="scene-${i}" class="scene" tabindex="-1" aria-labelledby="scene-title-${i}">
    ${moon ? `<img class="scene-media" src="/assets/moon-${moon.image}.jpg" alt="" width="540" height="336">`
      : `<div class="scene-media scene-placeholder" data-template="${visual.type}">
        <span class="template-kind">${visual.type}</span>
        <div class="template-labels">${visual.labels.map((label, index) =>
          `<span>${esc(label)}${visual.values ? ` <b>${visual.values[index]}</b>` : ''}</span>`).join('')}</div>
      </div>`}
    <div class="scene-content">
      <div class="scene-heading"><span class="scene-number">${String(i + 1).padStart(2, '0')}</span>
        <h3 id="scene-title-${i}">${esc(scene.detail)}</h3></div>
      <div class="scene-copy"><h4>Narration</h4>
        ${state.editing
          ? scene.lines.map((line, j) => `<label class="sr-only" for="line-${i}-${j}">Scene ${i + 1} narration line ${j + 1}</label>
            <textarea id="line-${i}-${j}" name="line-${i}-${j}" rows="2" required maxlength="88">${esc(line)}</textarea>`).join('')
          : `<p>${esc(scene.lines.join(' '))}</p>`}</div>
      ${state.editing ? `<div class="scene-copy"><label for="detail-${i}">On-screen detail</label>
          <input id="detail-${i}" name="detail-${i}" required maxlength="35" value="${esc(scene.detail)}"></div>`
        : `<div class="scene-cue"><h4>Motion cue</h4><p>${moon ? esc(moon.motion) :
          'The first visual appears with the first line. The remaining visuals enter with the second line.'}</p></div>`}
      ${!state.editing && !p.sample ? state.promptedScene === scene.id
        ? `<form id="scene-prompt" data-scene-id="${scene.id}">
            <label>Describe the scene change<textarea name="instruction" maxlength="1000" rows="3" required
              placeholder="Make the comparison clearer and shorten the narration."></textarea></label>
            <div class="row actions"><button class="primary">Apply scene edit</button>
            <button type="button" data-action="cancel-prompt">Cancel</button></div></form>`
        : `<button class="prompt-scene" data-action="open-prompt" data-scene-id="${scene.id}" ${busy ? 'disabled' : ''}>Revise scene with AI</button>`
        : ''}
    </div></section>`;
  }).join('');
  const navigation = `<nav class="scene-navigation panel" aria-label="Jump to scene"><h3>Scenes</h3>
    ${p.revision.scenes.map((scene, index) => `<button type="button" data-scene="${index}">
      <span class="scene-number">${String(index + 1).padStart(2, '0')}</span><span>${esc(scene.detail)}</span></button>`).join('')}
    <p class="small">${p.targetSeconds}-second target</p>
  </nav>`;
  const cardGrid = `<div class="storyboard-layout">${navigation}<div class="scene-grid">${cards}</div></div>`;
  if (state.editing) return `<form class="stack" id="revision"><div class="section-heading">
    <h2>Edit storyboard</h2><div class="row"><button type="button" data-action="cancel-edit">Cancel</button>
    <button class="primary">Save revision</button></div></div>
    <label>Title<input name="title" maxlength="45" required value="${esc(p.revision.title)}"></label>${cardGrid}</form>`;
  return `<section class="stack"><div class="section-heading storyboard-heading">
    <div><h2>Storyboard review</h2><p class="small">${p.revision.scenes.length} scenes · ${esc(projectStatus(p))}</p></div>
    <div class="row">${p.sample ? '' : `<button data-action="edit" ${busy ? 'disabled' : ''}>Edit storyboard</button>`}
    ${actions}</div></div>${cardGrid}</section>`;
}

function canShare(p) {
  return Boolean(p.preview && p.preview.revisionId === p.revision?.id);
}

function download(p) {
  return `<a class="button primary" href="${esc(p.preview.url)}" download="explainer.mp4">Download MP4</a>`;
}

function scheduleControls(schedule) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (schedule && !['cancelled', 'published'].includes(schedule.state)) {
    const time = new Date(Number(schedule.publish_at)).toLocaleString(undefined, {
      dateStyle: 'medium', timeStyle: 'short',
    });
    return `<p class="small" role="status">${schedule.state === 'needs_review' ? 'Schedule needs review' : 'Scheduled'} · ${esc(time)} (${esc(timezone)})</p>
      ${schedule.delayed ? '<p class="small">Publishing is past the scheduled time.</p>' : ''}
      ${schedule.detail ? `<p class="small">${esc(schedule.detail)}</p>` : ''}
      ${schedule.state === 'needs_review' ? '<button data-action="retry-instagram-schedule">Retry scheduled post</button>' : ''}
      ${schedule.state === 'scheduled' && schedule.attempts === 0
        ? '<button data-action="cancel-instagram-schedule">Cancel schedule</button>' : ''}`;
  }
  return `<form id="instagram-schedule" class="instagram-schedule">
    <label for="instagram-publish-at">Publish date and time</label>
    <input id="instagram-publish-at" name="publishAt" type="datetime-local" required>
    <p class="small">Time zone: ${esc(timezone)}</p>
    <button type="submit">Schedule Reel</button>
  </form>`;
}

function instagramAction(p) {
  const handle = state.account.instagramHandle;
  if (!handle || !canShare(p)) return '';
  const entry = p.instagram?.jobId === p.preview.jobId ? p.instagram : null;
  if (entry?.state === 'published') return entry.permalink
    ? `<a class="button" href="${esc(entry.permalink)}" target="_blank" rel="noopener">View Reel on Instagram</a>`
    : `<p class="small" role="status">Instagram confirmed the Reel was published.</p>
      <a class="button" href="https://www.instagram.com/${encodeURIComponent(handle)}/reels/" target="_blank" rel="noopener">Open Instagram Reels</a>
      <form id="instagram-reel-link" class="instagram-schedule">
        <label for="reel-url">Link to this video’s Reel</label>
        <input id="reel-url" name="url" type="url" maxlength="2000" placeholder="https://www.instagram.com/reel/…" required>
        <button type="submit">Verify and attach Reel link</button>
      </form>`;
  if (['preparing', 'publishing'].includes(entry?.state)) {
    return `<p class="small" role="status">${entry.schedule?.detail
      ? esc(entry.schedule.detail) : 'Instagram submission pending.'}</p>
      <button data-action="check-instagram-status">Check with Instagram</button>
      <a class="button" href="https://www.instagram.com/${encodeURIComponent(handle)}/reels/" target="_blank" rel="noopener">Check Instagram Reels</a>`;
  }
  if (entry?.schedule && !['cancelled', 'published'].includes(entry.schedule.state)) {
    return scheduleControls(entry.schedule);
  }
  return `<button data-action="instagram">${entry?.state === 'processing'
    ? 'Continue Instagram publish' : 'Publish to Instagram'}</button>
    <p class="small" role="status">@${esc(handle)} · ${entry?.state === 'processing' ? 'Video processing' : 'Public Reel'}</p>
    ${(!entry || entry.state === 'ready') ? scheduleControls(entry?.schedule) : ''}`;
}

function preview(p, focused) {
  const outdated = p.preview && p.preview.revisionId !== p.revision?.id;
  const rendering = inProgress(p) && p.job.kind === 'render';
  const failed = p.job?.kind === 'render' && p.job.state === 'failed';
  const player = p.preview
    ? `<div class="preview"><video controls playsinline preload="metadata" aria-label="Rendered explainer"
        src="${esc(p.preview.url)}"></video></div>`
    : `<div class="preview preview-empty"><div><span class="preview-icon" aria-hidden="true">▷</span>
        <h3>${rendering ? 'Rendering your video' : failed ? 'Video needs attention' : 'Ready to render'}</h3>
        <p class="small">${rendering ? 'You can return when the video is ready.'
          : failed ? 'Return to the storyboard to retry or edit the narration.'
          : 'Approve the storyboard to generate your video.'}</p></div></div>`;
  if (!focused) return `<section class="preview-panel panel preview-rail" aria-label="Video preview">
    <div class="section-heading"><h2>Preview</h2><span class="small">9:16</span></div>${player}
    ${p.preview ? '<button class="preview-open" data-action="preview">Open video preview</button>' : ''}</section>`;
  return `<section class="preview-panel preview-full" aria-label="Video preview">
    ${outdated ? '<p class="previous-version">Showing a video from an earlier storyboard revision.</p>' : ''}
    <div class="video-stage">${player}${p.preview ? `<div class="preview-meta">
      <span>9:16 portrait</span><span>Captions included</span><span id="duration" hidden></span>
      ${p.educationalSource ? `<a href="${esc(p.educationalSource)}" target="_blank" rel="noopener">Lesson source</a>` : ''}
    </div>` : ''}</div>
    ${p.preview || failed ? `<aside class="panel preview-tools" aria-label="Video actions">
      <h2>${outdated ? 'Earlier video' : p.preview ? 'Video ready' : 'Render failed'}</h2>
      ${p.preview ? download(p) : ''}
      ${instagramAction(p)}
      ${canShare(p) ? '<button data-action="share">Continue to Share</button>' : ''}
      ${p.revision && !p.sample ? `<button data-action="edit" ${inProgress(p) ? 'disabled' : ''}>Edit storyboard</button>
        <button data-action="review" ${inProgress(p) ? 'disabled' : ''}>Revise a scene with AI</button>` : ''}
      ${failed ? '<button data-action="review">Return to storyboard</button>' : ''}
    </aside>` : ''}</section>`;
}

function sharePanel(p) {
  return `<section class="panel share-panel"><h2>Share your video</h2>
    <p>Download this approved portrait MP4 with narration and captions.</p>
    <div class="row actions">${download(p)}<button data-action="preview">Back to preview</button></div>
  </section>`;
}

function briefPanel(p) {
  return `<section class="panel"><h2>Video brief</h2>
    ${p.sample ? `<p>${esc(p.brief)}</p>` : `<textarea id="brief" aria-label="Video brief" maxlength="3000" rows="5"
      placeholder="Explain why leaves change color, for a beginner audience…">${esc(p.brief)}</textarea>`}
    ${p.sample ? '<p class="small actions">30-second sample</p>' : `<label class="duration-control">Target duration
      <select id="target-duration">${durations.map((duration) =>
        `<option value="${duration}" ${duration === p.targetSeconds ? 'selected' : ''}>${duration} seconds</option>`).join('')}</select></label>`}
    <div class="row actions"><button class="primary" data-action="storyboard" ${inProgress(p) ? 'disabled' : ''}>
      ${p.revision ? 'Regenerate storyboard' : 'Generate storyboard'}</button>
    ${p.sample ? '' : '<button data-action="save">Save draft</button><span class="small" id="saved" role="status">Draft saved</span>'}</div>
  </section>`;
}

function dashboard() {
  const alerts = state.projects.flatMap(project => {
    const issue = projectIssue(project, projectStatus(project));
    return issue ? [{project, issue}] : [];
  });
  return `<div class="section-heading dashboard-heading"><h1>My videos</h1>
    <div class="row">${state.account.instagramHandle ? '<button data-action="educational-topic">Pick an educational topic</button>' : ''}
    <button class="primary" data-action="new">New video</button></div></div>
    <div class="notice" role="alert">${esc(state.notice)}</div>
    ${alerts.length ? `<section class="panel project-alerts" aria-label="Needs attention">
      <h2>Needs attention</h2><ul>${alerts.map(({project, issue}) => `<li>
        <button data-project="${esc(project.id)}">${esc(project.title)}</button>
        <p class="small">${esc(issue)}</p></li>`).join('')}</ul>
    </section>` : ''}
    ${state.projects.length ? `<div class="project-grid">${state.projects.map((item) => {
      const status = projectStatus(item);
      const issue = projectIssue(item, status);
      return `
      <button class="project-card" data-project="${item.id}">
        <span class="project-card-icon" aria-hidden="true">▷</span>
        <span class="project-card-title">${esc(item.title)}</span>
        <span class="project-card-meta"><span class="pill" data-status="${status}">${status}</span>
        <time datetime="${esc(item.updatedAt)}">${dateLabel(item.updatedAt)}</time></span>
        ${issue ? `<span class="small project-card-issue">${esc(issue)}</span>` : ''}
      </button>`;
    }).join('')}</div>`
      : `<section class="panel empty"><h2>Start with an idea</h2>
        <p>Create a video from your own brief or try the butterfly sample.</p>
        <button class="actions" data-action="sample">Try butterfly sample</button></section>`}`;
}

function workspace() {
  const p = state.project;
  const step = state.step;
  const canPreview = p && (p.preview || p.job?.kind === 'render');
  return `<div class="workbench"><aside class="sidebar">
    ${brand}<button class="sidebar-home" data-action="dashboard" ${p ? '' : 'aria-current="page"'}>My videos</button>
    <nav aria-label="Saved projects">${state.projects.length ? '<h2>Projects</h2>' : ''}${state.projects.map((item) =>
      `<button class="project-link" data-project="${item.id}" ${p?.id === item.id ? 'aria-current="page"' : ''}>${esc(item.title)}</button>`
    ).join('')}</nav>
    ${state.projects.length ? '<button class="sample-link" data-action="sample">Try butterfly sample</button>' : ''}</aside>
    <main class="main"><div class="topbar"><span class="small">${esc(state.account.email)}</span><button data-action="logout">Sign out</button></div>
    ${p ? `<header class="project-header"><div><p class="small">${p.sample ? 'Sample project' : 'My videos'}</p><h1>${esc(p.title)}</h1></div>
      <nav class="steps" aria-label="Video creation steps">
        <button data-action="idea" ${step === 'idea' ? 'aria-current="step"' : ''}>Idea</button>
        <button data-action="review" ${step === 'storyboard' ? 'aria-current="step"' : ''} ${p.revision ? '' : 'disabled'}>Storyboard</button>
        <button data-action="preview" ${step === 'preview' ? 'aria-current="step"' : ''} ${canPreview ? '' : 'disabled'}>Preview</button>
        <button data-action="share" ${step === 'share' ? 'aria-current="step"' : ''} ${canShare(p) ? '' : 'disabled'}>Share</button>
      </nav></header>
      <div class="notice" role="alert">${esc(state.notice)}</div>
      ${step === 'preview' ? `<div class="preview-page">${jobNotice(p)}${preview(p, true)}</div>`
        : step === 'share' ? sharePanel(p)
        : step === 'storyboard' ? `<div class="storyboard-page stack">${jobNotice(p)}${storyboard(p)}</div>`
        : `<div class="studio-grid"><div class="stack">${jobNotice(p)}${briefPanel(p)}</div>${preview(p, false)}</div>`}
      ` : dashboard()}
    </main></div>`;
}

function draw() {
  const oldVideo = root.querySelector('video');
  root.innerHTML = state.account ? workspace() : authView();
  const newVideo = root.querySelector('video');
  if (oldVideo && newVideo && oldVideo.src === newVideo.src) newVideo.replaceWith(oldVideo);
  const video = root.querySelector('video');
  if (video && state.step === 'preview') {
    if (video.readyState >= 1) showDuration(video);
    else video.onloadedmetadata = () => showDuration(video);
  }
}

function setNotice(message) {
  state.notice = message;
  const notice = root.querySelector('[role="alert"]');
  if (notice) notice.textContent = message;
}

function remember(project) {
  state.project = project;
  state.projects = [project, ...state.projects.filter((item) => item.id !== project.id)];
}

function showDuration(video) {
  const display = root.querySelector('#duration');
  if (!display || !Number.isFinite(video.duration)) return;
  display.textContent = `${video.duration.toFixed(1)} seconds`;
  display.hidden = false;
}

function hasStep(p, step) {
  if (step === 'preview') return Boolean(p.preview || p.job?.kind === 'render');
  if (step === 'share') return canShare(p);
  return step === 'idea' || (step === 'storyboard' && Boolean(p.revision));
}

function setStep(step) {
  state.step = step;
  history.replaceState(null, '', '#' + state.project.id + '/' + step);
}

async function openProject(id, step) {
  const project = await api('/projects/' + id);
  remember(project);
  state.editing = false;
  state.promptedScene = null;
  const defaultStep = (project.preview && project.preview.revisionId === project.revision?.id) ||
    (inProgress(project) && project.job.kind === 'render') ? 'preview' : project.revision ? 'storyboard' : 'idea';
  setStep(hasStep(project, step) ? step : defaultStep);
  draw();
}

async function restoreProject() {
  const [saved, step] = location.hash.slice(1).split('/');
  if (state.projects.some((item) => item.id === saved)) await openProject(saved, step);
  else draw();
}

function saveDraft() {
  clearTimeout(saveTimer);
  const field = root.querySelector('#brief');
  const project = state.project;
  if (!field || !project) return pendingSave;
  const draft = field.value;
  const targetSeconds = Number(root.querySelector('#target-duration').value);
  pendingSave = pendingSave.catch(() => {}).then(async () => {
    if (state.project?.id !== project.id) return;
    if (state.project.brief !== draft || state.project.targetSeconds !== targetSeconds) {
      const next = await api('/projects/' + project.id, 'PATCH', {version: state.project.version, brief: draft, targetSeconds});
      if (state.project?.id !== next.id) return;
      const revisionChanged = state.project.revision?.id !== next.revision?.id;
      remember(next);
      if (revisionChanged) drawWithDraft();
    }
    const label = root.querySelector('#saved');
    if (label) label.textContent = hasUnsavedDraft() ? 'Saving draft…' : 'Draft saved';
  }).catch((error) => {
    const label = root.querySelector('#saved');
    if (label) label.textContent = 'Draft not saved';
    setNotice(error.message);
    throw error;
  });
  return pendingSave;
}

function hasUnsavedDraft() {
  const brief = root.querySelector('#brief');
  return Boolean(brief && (brief.value !== state.project.brief ||
    Number(root.querySelector('#target-duration').value) !== state.project.targetSeconds));
}

function drawWithDraft() {
  const brief = root.querySelector('#brief');
  const duration = root.querySelector('#target-duration');
  const active = document.activeElement;
  const draft = brief?.value;
  const target = duration?.value;
  const selection = brief && [brief.selectionStart, brief.selectionEnd, brief.selectionDirection];
  draw();
  if (!brief || !duration) return;
  const nextBrief = root.querySelector('#brief');
  const nextDuration = root.querySelector('#target-duration');
  nextBrief.value = draft;
  nextDuration.value = target;
  if (active === brief) {
    nextBrief.focus();
    nextBrief.setSelectionRange(...selection);
  } else if (active === duration) {
    nextDuration.focus();
  }
}

root.addEventListener('input', (event) => {
  if (event.target.id !== 'brief') return;
  root.querySelector('#saved').textContent = 'Saving draft…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveDraft().catch(() => {}), 450);
});

root.addEventListener('change', (event) => {
  if (event.target.id === 'target-duration') void saveDraft().catch(() => {});
});

root.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;
  const data = new FormData(event.target);
  state.busy = true;
  setNotice('');
  try {
    if (event.target.id === 'auth') {
      const result = await api(state.register ? '/register' : '/login', 'POST', Object.fromEntries(data));
      if (result.confirmEmail) {
        state.register = false;
        state.authMessage = 'If registration is available for your email, check your inbox for a confirmation link, then sign in.';
        draw();
        return;
      }
      state.account = result;
      state.authMessage = '';
      state.projects = await api('/projects');
      await restoreProject();
    }
    if (event.target.id === 'scene-prompt') {
      const p = state.project;
      remember(await api(`/projects/${p.id}/scene-revision`, 'POST', {
        version: p.version, revisionId: p.revision.id,
        sceneId: event.target.dataset.sceneId, instruction: data.get('instruction').trim(),
      }));
      state.promptedScene = null;
      draw();
    }
    if (event.target.id === 'instagram-reel-link') {
      const p = state.project;
      const result = await api(`/projects/${p.id}/instagram-reel-link`, 'POST', {
        jobId: p.preview.jobId, url: data.get('url').trim(),
      });
      remember({...p, instagram: {...p.instagram, ...result}});
      draw();
    }
    if (event.target.id === 'instagram-schedule') {
      const p = state.project;
      const path = `/projects/${p.id}`;
      const input = data.get('publishAt');
      const selected = new Date(input);
      const publishAt = selected.getTime();
      const local = new Date(publishAt - selected.getTimezoneOffset() * 60_000);
      if (!Number.isFinite(publishAt) || local.toISOString().slice(0, 16) !== input || publishAt <= Date.now()) {
        throw new Error('Choose a valid future publishing time in your time zone.');
      }
      await api(path + '/instagram-schedule', 'POST', {jobId: p.preview.jobId, operation: 'schedule', publishAt});
      remember(await api(path));
      draw();
    }
    if (event.target.id === 'revision') {
      const p = state.project;
      const scenes = p.revision.scenes.map((scene, i) => ({
        ...scene, detail: data.get('detail-' + i).trim(),
        lines: [data.get(`line-${i}-0`).trim(), data.get(`line-${i}-1`).trim()],
      }));
      remember(await api(`/projects/${p.id}/revision`, 'POST', {
        version: p.version, revisionId: p.revision.id, storyboard: {title: data.get('title').trim(), scenes},
      }));
      state.editing = false;
      draw();
    }
  } catch (error) {
    setNotice(error.message);
  } finally {
    state.busy = false;
  }
});

root.addEventListener('click', async (event) => {
  const scene = event.target.closest('button[data-scene]');
  if (scene) {
    document.querySelector('#scene-' + scene.dataset.scene)?.focus();
    return;
  }
  const button = event.target.closest('button[data-action],button[data-project]');
  if (!button || state.busy) return;
  const {action, project} = button.dataset;
  state.busy = true;
  setNotice('');
  try {
    if (action === 'switch') {
      state.register = !state.register;
      state.authMessage = '';
      state.busy = false;
      return draw();
    }
    if (['logout', 'save', 'storyboard', 'approve', 'new', 'sample', 'edit', 'dashboard', 'review', 'preview', 'share'].includes(action) || project) {
      await saveDraft();
    }
    if (project) return await openProject(project);
    if (action === 'logout') {
      await api('/logout', 'POST', {});
      Object.assign(state, {account: null, projects: [], project: null, register: false});
    } else if (action === 'dashboard') {
      state.projects = await api('/projects');
      state.project = null;
      state.editing = false;
      history.replaceState(null, '', location.pathname);
    } else if (action === 'educational-topic') {
      const result = await api('/educational-topics/pick', 'POST', {});
      await openProject(result.id, 'preview');
    } else if (action === 'new' || action === 'sample') {
      const result = await api('/projects', 'POST', {sample: action === 'sample'});
      await openProject(result.id);
    } else if (['cancel-instagram-schedule', 'retry-instagram-schedule', 'check-instagram-status'].includes(action)) {
      const p = state.project;
      const path = `/projects/${p.id}`;
      if (action !== 'check-instagram-status') {
        const operation = action === 'retry-instagram-schedule' ? 'retry' : 'cancel';
        await api(path + '/instagram-schedule', 'POST', {jobId: p.preview.jobId, operation});
      } else {
        await api(path + '/instagram-reconcile', 'POST', {jobId: p.preview.jobId});
      }
      remember(await api(path));
    } else if (action === 'instagram') {
      const p = state.project;
      const path = `/projects/${p.id}`;
      button.disabled = true;
      setNotice('Sending your video to Instagram…');
      try {
        for (let check = 0; check < 10; check++) {
          const result = await api(path + '/instagram', 'POST', {jobId: p.preview.jobId});
          remember({...state.project, instagram: result});
          if (result.state !== 'processing') break;
          setNotice('Instagram is processing your video…');
          if (check < 9) await new Promise(resolve => setTimeout(resolve, 5000));
        }
        setNotice('');
      } catch (error) {
        const updated = await api(path).catch(() => null);
        if (updated) remember(updated);
        state.busy = false;
        draw();
        throw error;
      }
    } else if (action === 'storyboard' || action === 'approve') {
      const p = state.project;
      remember(await api(`/projects/${p.id}/${action}`, 'POST', {version: p.version, revisionId: p.revision?.id}));
      if (action === 'approve') setStep('preview');
    } else if (['idea', 'review', 'preview', 'share'].includes(action)) {
      const step = action === 'review' ? 'storyboard' : action;
      if (hasStep(state.project, step)) {
        state.editing = false;
        state.promptedScene = null;
        setStep(step);
      }
    } else if (action === 'edit' && state.project.revision) {
      state.editing = true;
      state.promptedScene = null;
      setStep('storyboard');
    } else if (action === 'open-prompt') {
      state.promptedScene = button.dataset.sceneId;
      draw();
      root.querySelector('#scene-prompt textarea')?.focus();
      return;
    } else if (action === 'cancel-prompt') {
      state.promptedScene = null;
    } else if (action === 'cancel-edit') {
      state.editing = false;
    }
    state.busy = false;
    draw();
  } catch (error) {
    setNotice(error.message);
  } finally {
    state.busy = false;
  }
});

let lastInstagramCheck = 0;
setInterval(async () => {
  const now = Date.now();
  const showInstagram = state.project ? awaitingInstagram(state.project) : state.projects.some(awaitingInstagram);
  const checkInstagram = showInstagram && now - lastInstagramCheck >= 10_000;
  if (state.account && !state.project && !polling && !state.busy && (state.projects.some(inProgress) || checkInstagram)) {
    polling = true;
    if (checkInstagram) lastInstagramCheck = now;
    try {
      const projects = await api('/projects');
      if (state.account && !state.project && !state.busy && JSON.stringify(projects) !== JSON.stringify(state.projects)) {
        state.projects = projects;
        draw();
      }
    } catch (error) {
      setNotice(error.message);
    } finally {
      polling = false;
    }
    return;
  }
  const p = state.project;
  if (!p || polling || state.busy || (!inProgress(p) && !checkInstagram) ||
      state.editing || hasUnsavedDraft() || document.activeElement?.id === 'brief') return;
  polling = true;
  if (checkInstagram) lastInstagramCheck = now;
  try {
    const updated = await api('/projects/' + p.id);
    if (state.project === p && !state.busy && !state.editing && !hasUnsavedDraft() && document.activeElement?.id !== 'brief' &&
      (updated.version !== p.version || JSON.stringify(updated.job) !== JSON.stringify(p.job) ||
        JSON.stringify(updated.instagram) !== JSON.stringify(p.instagram))) {
      remember(updated);
      if (state.step === 'idea' && updated.job?.kind === 'storyboard' &&
          updated.job.state === 'succeeded' && updated.revision) setStep('storyboard');
      if (!hasStep(updated, state.step)) setStep('idea');
      draw();
    }
  } catch (error) {
    if (error.status === 401) {
      Object.assign(state, {account: null, project: null, projects: [], notice: 'Session expired. Sign in again to reopen your project.'});
      draw();
    } else {
      setNotice(error.message);
    }
  } finally {
    polling = false;
  }
}, 1500);

try {
  state.account = await api('/me');
  state.projects = await api('/projects');
  await restoreProject();
} catch (error) {
  if (error.status !== 401) state.notice = error.message;
  draw();
}
