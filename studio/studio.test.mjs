import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {moonVisuals} from '../src/moon-preset.mjs';
import {durations, visualFor} from '../src/scene-design.mjs';

test('Preview offers schedule retry only when the earlier submission is known safe', async () => {
  const source = await readFile(new URL('./studio.js', import.meta.url), 'utf8');
  const app = await runInNewContext(`(async () => {
    ${source.replace(/^import .*;$/gm, '')}
    return {state, projectStatus, instagramAction};
  })()`, {
    document: {querySelector: () => ({addEventListener() {}, querySelector() {}})}, setInterval() {},
    fetch: async () => Response.json({error: 'Sign in'}, {status: 401}),
  });
  app.state.account = {instagramHandle: 'learncreatestudio'};
  const project = {preview: {revisionId: 'rev', jobId: 'video'}, revision: {id: 'rev'}, instagram: {
    jobId: 'video', state: 'ready', schedule: {state: 'needs_review', publish_at: Date.now(),
      detail: 'Instagram request failed repeatedly.'},
  }};
  assert.equal(app.projectStatus(project), 'Publish needs review');
  assert.match(app.instagramAction(project), /Retry scheduled post/);
  project.instagram.state = 'publishing';
  assert.doesNotMatch(app.instagramAction(project), /Retry scheduled post/);
  assert.match(app.instagramAction(project), /Check Instagram Reels/);
  project.instagram.state = 'published';
  assert.equal(app.projectStatus(project), 'Published');
});

test('a draft save that clears the storyboard preserves newer inputs across the redraw', async () => {
  const source = await readFile(new URL('./studio.js', import.meta.url), 'utf8');
  const project = {id: 'project', title: 'Draft', brief: 'Original', version: 1, targetSeconds: 30,
    updatedAt: '2026-12-04', revision: {id: 'revision'}};
  const requests = [];
  const document = {querySelector: () => root};
  function field(id, value) {
    return {id, value, focus() { document.activeElement = this; }};
  }
  let fields;
  const root = {
    addEventListener() {},
    querySelector(selector) { return fields?.[selector]; },
    set innerHTML(html) {
      if (!html.includes('id="brief"')) return;
      fields = {
        '#brief': field('brief', html.match(/id="brief"[^>]*>([^<]*)/)[1]),
        '#target-duration': field('target-duration', html.match(/value="(\d+)" selected/)[1]),
        '#saved': {},
      };
    },
  };
  const app = await runInNewContext(`(async () => {
    ${source.replace(/^import .*;$/gm, '')}
    return {state, draw, saveDraft};
  })()`, {
    document, setInterval() {}, clearTimeout() {}, moonVisuals, durations, visualFor,
    fetch(url, options) {
      if (url === '/api/me') return Promise.resolve(Response.json({error: 'Sign in'}, {status: 401}));
      return new Promise((resolve) => requests.push({data: JSON.parse(options.body), resolve}));
    },
  });
  Object.assign(app.state, {account: {email: 'test@example.com'}, project});
  app.draw();

  fields['#brief'].value = 'First edit';
  fields['#target-duration'].value = '60';
  const firstSave = app.saveDraft();
  await new Promise(setImmediate);
  fields['#brief'].value = 'Latest edit';
  fields['#target-duration'].value = '90';
  fields['#target-duration'].focus();
  requests[0].resolve(Response.json({...project, brief: 'First edit', targetSeconds: 60, version: 2, revision: null}));
  await firstSave;
  assert.equal(fields['#brief'].value, 'Latest edit');
  assert.equal(fields['#target-duration'].value, '90');
  assert.equal(document.activeElement, fields['#target-duration']);
  assert.equal(fields['#saved'].textContent, 'Saving draft…');

  const secondSave = app.saveDraft();
  await new Promise(setImmediate);
  assert.deepEqual(requests[1].data, {version: 2, brief: 'Latest edit', targetSeconds: 90});
  requests[1].resolve(Response.json({...project, brief: 'Latest edit', targetSeconds: 90, version: 3, revision: null}));
  await secondSave;
  assert.equal(fields['#saved'].textContent, 'Draft saved');
});
