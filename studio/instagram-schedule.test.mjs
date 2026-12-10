import assert from 'node:assert/strict';
import {test} from 'node:test';
import {instagramSchedule} from './instagram-schedule.mjs';

function setup({video, outcome, jobId, row = {job_id: 'render', approved_by: 'owner', attempts: 0}}) {
  const writes = [];
  const approvals = [];
  const db = {
    transaction: async (work) => work(),
    async get(query, ...args) {
      if (query.includes('SKIP LOCKED')) {
        if (jobId) assert.match(query, /AND job_id=\?/);
        assert.deepEqual(args, jobId ? [1000, 1000, jobId] : [1000, 1000]);
        return row;
      }
      assert.deepEqual(args, ['render', 'owner', 'pilot@example.com']);
      return video;
    },
    async run(sql, ...args) {
      writes.push({sql, args});
    },
  };
  const publication = {async publish(current) {
    approvals.push(current);
    return {state: outcome};
  }};
  return {writes, approvals, worker: instagramSchedule({
    db, publication, publisherEmail: 'pilot@example.com', jobId, clock: () => 1000,
  })};
}

test('scheduled posting skips an obsolete approval', async () => {
  const {approvals, worker} = setup({});
  assert.equal((await worker.dispatchOne()).state, 'needs_review');
  assert.deepEqual(approvals, []);
});

test('a scoped dispatch can only claim the requested render', async () => {
  const video = {id: 'render', artifact: 'private/render.mp4'};
  const {approvals, worker} = setup({video, outcome: 'published', jobId: 'render'});
  assert.equal((await worker.dispatchOne()).state, 'published');
  assert.deepEqual(approvals, [video]);
});

test('a processing Reel is resumed on a later run with the same approval', async () => {
  const video = {id: 'render', artifact: 'private/render.mp4'};
  const {approvals, writes, worker} = setup({video, outcome: 'processing'});
  assert.equal((await worker.dispatchOne()).state, 'scheduled');
  assert.deepEqual(approvals, [video]);
  assert.deepEqual(writes[1].args.slice(0, 4), ['scheduled', 'Instagram is processing the video.', 61_000, 'render']);
  assert.equal(writes[0].args[0], writes[1].args[4]);
});

test('an uncertain publish attempt requires review and an empty queue sends nothing', async () => {
  const video = {id: 'render', artifact: 'private/render.mp4'};
  const uncertain = setup({video, outcome: 'publishing'});
  assert.equal((await uncertain.worker.dispatchOne()).state, 'needs_review');
  const empty = setup({row: null});
  assert.equal(await empty.worker.dispatchOne(), null);
  assert.deepEqual(empty.approvals, []);
});
