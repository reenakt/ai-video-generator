import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {alignScene, generate} from './live-butterfly.mjs';

const ids = ['butterflyEgg', 'butterflyLarva', 'butterflyPupa', 'butterflyAdult'];
const stories = {
  title: 'Butterfly life cycle',
  scenes: ids.map((id) => ({
    id, detail: 'A short detail',
    lines: ['This sentence introduces the stage.', 'This sentence explains what happens next.'],
  })),
};

function speech(text, seconds = 7.5) {
  const characters = Array.from(text);
  const step = (seconds - 0.25) / characters.length;
  return {
    audio_base64: Buffer.alloc(seconds * 24000 * 2, 8).toString('base64'),
    alignment: {
      characters,
      character_start_times_seconds: characters.map((_, index) => index * step),
      character_end_times_seconds: characters.map((_, index) => (index + 1) * step),
    },
  };
}

test('repairs an invalid storyboard, writes timed audio, and resumes without provider calls', async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'live-butterfly-test-'));
  context.after(() => rm(root, {recursive: true}));
  let plans = 0;
  let clips = 0;
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.includes('googleapis.com')) {
      plans++;
      assert.equal(body.generationConfig.responseMimeType, 'application/json');
      const story = plans === 1 ? {} : stories;
      return Response.json({candidates: [{content: {parts: [{text: JSON.stringify(story)}]}}]});
    }
    clips++;
    assert.match(url, /with-timestamps\?output_format=pcm_24000$/u);
    return Response.json(speech(body.text));
  });
  const config = {root, geminiKey: 'fixture', geminiModel: 'fixture-model',
    elevenKey: 'fixture', voice: 'fixture-voice', voiceModel: 'fixture-model'};
  const first = await generate(config);
  assert.equal(plans, 2);
  assert.equal(clips, 1, 'identical narration and voice settings reuse audio');
  assert.equal(Object.values(first.tracks).reduce((sum, track) => sum + track.durationInFrames, 0), 900);
  const wav = await readFile(join(root, 'public', first.tracks[ids[0]].audio));
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.deepEqual(JSON.parse(await readFile(join(root, 'out/live-butterfly/render-props.json'))), first);
  assert.deepEqual(await generate({...config, geminiKey: undefined}), first);
  assert.equal(plans, 2);
  assert.equal(clips, 1);
});

test('uses character positions to time a repeated sentence and rejects a mismatch', () => {
  const scene = {...stories.scenes[0], lines: ['It grows.', 'It grows.']};
  const response = speech('It grows. It grows.');
  const track = alignScene(scene, response, 180000);
  assert.equal(track.beats[0].startFrame, 0);
  assert.ok(track.beats[1].startFrame > 100);
  assert.throws(() => alignScene(scene, speech('Different script.'), 180000), /unusable timing/u);
});
