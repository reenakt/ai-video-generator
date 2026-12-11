import assert from 'node:assert/strict';
import {test} from 'node:test';
import {availableTopics} from './educational-topics.mjs';
import {dispatchTopicRender} from './topic-render-dispatch.mjs';

test('the curated picker excludes already picked topics and matching manual projects', () => {
  const choices = availableTopics(['blue-sky'], [' WHAT causes the seasons?! ']);
  assert.deepEqual(choices.map(choice => choice.id), ['floating-ice', 'compass', 'day-and-night']);
  assert.equal(choices[0].story.targetSeconds, 30);
});

test('the dispatcher starts one educational render only when work is due', async () => {
  const url = 'https://run.googleapis.com/v2/projects/test/locations/us-east4/jobs/explainer-topic-render:run';
  const requests = [];
  const fetcher = async (...args) => {
    requests.push(args);
    return Response.json(requests.length === 1 ? {access_token: 'fixture'} : {});
  };
  assert.equal(await dispatchTopicRender({get: async () => null}, url, fetcher), false);
  assert.equal(requests.length, 0);
  assert.equal(await dispatchTopicRender({get: async () => ({id: 'queued'})}, url, fetcher), true);
  assert.equal(requests.length, 2);
  assert.equal(requests[1][0].href, url);
  assert.equal(requests[1][1].method, 'POST');
});
