import assert from 'node:assert/strict';
import {test} from 'node:test';
import {moonVisuals} from '../src/moon-preset.mjs';
import {sceneIdsFor} from '../src/scene-design.mjs';
import {fitDuration, reviseCreatorScene, validateCreatorStory} from './storyboard.mjs';

function storyFor(targetSeconds) {
  return {
    title: 'Four steps',
    targetSeconds,
    scenes: sceneIdsFor(targetSeconds).map((id) => ({
      id, detail: 'How it works', lines: ['Here is the input.', 'This is the output.'],
      visual: {type: 'diagram', labels: ['Input', 'Output']},
    })),
  };
}

test('validates the scene count and comparison inputs for every duration', () => {
  for (const target of [30, 60, 90]) {
    const story = storyFor(target);
    assert.equal(validateCreatorStory(story).scenes.length, target / 30 * 4);
  }
  const invalid = storyFor(30);
  invalid.scenes[0].visual = {type: 'comparison', labels: ['A', 'B'], values: [2, -1]};
  assert.throws(() => validateCreatorStory(invalid), /nonnegative/u);
});

test('takes a prompt for one scene and preserves the other scenes and target', async (context) => {
  const source = storyFor(60);
  const scene = source.scenes[1];
  const changed = {
    ...scene, lines: ['This is our first step.', 'Try the second and third steps.'],
    visual: {type: 'sequence', labels: ['One', 'Two', 'Three']},
  };
  context.mock.method(globalThis, 'fetch', async (_url, request) => {
    const body = JSON.parse(request.body);
    assert.equal(body.generationConfig.responseJsonSchema.properties.scenes.maxItems, 1);
    assert.match(body.contents[0].parts[0].text, /make this a numbered sequence/u);
    return Response.json({candidates: [{content: {parts: [{text: JSON.stringify({title: source.title, scenes: [changed]})}]}}]});
  });
  const edited = await reviseCreatorScene({geminiKey: 'fixture'}, source, scene.id, 'make this a numbered sequence');
  assert.equal(edited.targetSeconds, 60);
  assert.deepEqual(edited.scenes[1], changed);
  assert.deepEqual(edited.scenes.filter(({id}) => id !== scene.id), source.scenes.filter(({id}) => id !== scene.id));
});

test('pads a short 30-second cut without shifting existing cue frames', () => {
  const {scenes} = storyFor(30);
  const tracks = Object.fromEntries(scenes.map(({id}) => [id, {durationInFrames: 200, beats: [{startFrame: 24}]}]));
  const fitted = fitDuration(tracks, scenes, 30);
  assert.equal(fitted[scenes.at(-1).id].durationInFrames, 300);
  assert.deepEqual(fitted[scenes.at(-1).id].beats, [{startFrame: 24}]);
  assert.equal(tracks[scenes.at(-1).id].durationInFrames, 200);
});

test('a legacy Moon scene edit preserves the other scenes’ preset diagrams', async (context) => {
  const source = {
    title: 'Phases of the Moon',
    scenes: sceneIdsFor(30).map((id, index) => ({
      id,
      detail: ['Moon phases', 'Sun and Earth', 'Flashlight example', 'Repeating cycle'][index],
      lines: ['Here is the first line.', 'Here is the second line.'],
    })),
  };
  const before = moonVisuals(source.title, source.scenes);
  assert.deepEqual(before.map(({image}) => image), ['phase', 'orbit', 'light', 'cycle']);
  const changed = {
    ...source.scenes[1],
    detail: 'How the light falls',
    visual: {type: 'diagram', labels: ['Light source', 'Orbit']},
  };
  context.mock.method(globalThis, 'fetch', async () =>
    Response.json({candidates: [{content: {parts: [{
      text: JSON.stringify({title: source.title, scenes: [changed]}),
    }]}}]}));

  const edited = await reviseCreatorScene({geminiKey: 'fixture'}, source, changed.id, 'Explain the light');
  const stored = validateCreatorStory(JSON.parse(JSON.stringify(edited)));
  assert.deepEqual(stored.scenes[1], changed);
  assert.deepEqual(moonVisuals(stored.title, stored.scenes), [before[0], undefined, before[2], before[3]]);
});
