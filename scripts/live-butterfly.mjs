import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const topics = {
  butterfly: {
    stages: ['butterflyEgg', 'butterflyLarva', 'butterflyPupa', 'butterflyAdult'],
    brief: 'Explain the butterfly life cycle to beginners. Use four scenes in this order: egg, caterpillar, chrysalis, adult butterfly.',
  },
  water: {
    stages: ['waterEvaporation', 'waterCondensation', 'waterPrecipitation', 'waterCollection'],
    brief: 'Explain the water cycle to beginners. Use four scenes in this order: evaporation, condensation, precipitation, collection. Explain how sunlight warms water, vapor cools into droplets, precipitation falls, and water gathers or flows back into rivers, lakes and oceans. End with the cycle repeating.',
  },
  'tanstack-query': {
    stages: ['queryFetch', 'queryKey', 'queryCache', 'queryRefresh'],
    brief: 'Explain TanStack Query for React beginners with one example: a list of todos from an API. Use four scenes in order: fetching with useQuery and a query function, identifying results with a query key, reusing cached data, and invalidating the list after adding a todo so active queries refetch. In narration spell useQuery as “use query” for pronunciation. Keep each line at most 85 characters.',
  },
};
const fps = 30;
const sampleRate = 24000;
const schemaFor = (stages, visualSchema) => ({
  type: 'object',
  properties: {
    title: {type: 'string'},
    scenes: {
      type: 'array', minItems: stages.length, maxItems: stages.length,
      items: {
        type: 'object',
        properties: {
          id: {type: 'string', enum: stages},
          detail: {type: 'string'},
          ...(visualSchema ? {visual: visualSchema} : {}),
          lines: {type: 'array', minItems: 2, maxItems: 2, items: {type: 'string'}},
        },
        required: ['id', 'detail', 'lines', ...(visualSchema ? ['visual'] : [])],
      },
    },
  },
  required: ['title', 'scenes'],
});

const narrationInstructions = ' Target roughly 30 seconds total. Write two short spoken sentences per scene, about 80–90 words total. The first sentence introduces the stage. The second explains what happens and cues a short on-screen detail. Set detail to two to five words. Use plain English, spell out numbers, and do not include stage directions or non-spoken markup.';

function shortLine(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[\r\n]/u.test(value);
}

export function validateStoryboard(story, stages = topics.butterfly.stages) {
  if (!shortLine(story?.title, 45) || !Array.isArray(story.scenes) ||
      story.scenes.length !== stages.length) {
    throw new Error(`Expected a title and ${stages.length} scenes.`);
  }
  story.scenes.forEach((scene, index) => {
    if (scene?.id !== stages[index] || !shortLine(scene.detail, 35) ||
        !Array.isArray(scene.lines) || scene.lines.length !== 2 ||
        scene.lines.some((line) => !shortLine(line, 88))) {
      throw new Error(`Invalid scene ${index + 1}: expected ${stages[index]}, a short detail, and two caption-sized sentences.`);
    }
  });
  return story;
}

async function post(url, headers, body, provider) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {...headers, 'content-type': 'application/json'},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => undefined);
    const code = payload?.detail?.code ?? payload?.detail?.status ?? payload?.error?.status;
    const reason = typeof code === 'string' && /^[a-z_]{3,60}$/iu.test(code) ? `, ${code}` : '';
    throw new Error(`${provider} request failed (HTTP ${response.status}${reason}).`);
  }
  return response.json();
}

export async function plan({geminiKey, geminiModel}, {brief, stages, instructions = narrationInstructions, visualSchema, validate = validateStoryboard}) {
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
      {'x-goog-api-key': geminiKey},
      {
        contents: [{parts: [{text: brief + instructions + feedback}]}],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: schemaFor(stages, visualSchema),
        },
      },
      'Gemini',
    );
    const json = response.candidates?.[0]?.content?.parts
      ?.filter((part) => !part.thought).map((part) => part.text ?? '').join('');
    try {
      return validate(JSON.parse(json), stages);
    } catch (error) {
      const reason = error instanceof SyntaxError ? 'The response was not valid JSON.' : error.message;
      if (attempt === 1) throw new Error('Gemini returned an invalid storyboard after one repair attempt. ' + reason);
      feedback = ` Correct the previous response. Validation error: ${reason}`;
    }
  }
}

export function alignScene(scene, response, sampleCount) {
  const {characters, character_start_times_seconds: starts, character_end_times_seconds: ends} =
    response.alignment ?? {};
  const text = scene.lines.join(' ');
  const duration = sampleCount / sampleRate;
  if (!Array.isArray(characters) || characters.join('') !== text ||
      !Array.isArray(starts) || !Array.isArray(ends) ||
      starts.length !== characters.length || ends.length !== characters.length ||
      characters.some((_, i) => !Number.isFinite(starts[i]) || !Number.isFinite(ends[i]) ||
        starts[i] < 0 || starts[i] > ends[i] || ends[i] > duration + 1 / fps ||
        (i > 0 && starts[i] < starts[i - 1]))) {
    throw new Error(`ElevenLabs returned unusable timing for ${scene.id}.`);
  }

  const durationInFrames = Math.ceil(duration * fps);
  let startCharacter = 0;
  const beats = scene.lines.map((caption, index) => {
    const endCharacter = startCharacter + Array.from(caption).length - 1;
    const startFrame = Math.floor(starts[startCharacter] * fps);
    const endFrame = Math.min(Math.ceil(ends[endCharacter] * fps), durationInFrames);
    startCharacter = endCharacter + 2;
    if (startFrame >= endFrame) throw new Error(`Empty caption interval for ${scene.id}.`);
    return {cue: index === 0 ? 'stage' : 'detail', caption, startFrame, endFrame};
  });
  beats[0].endFrame = Math.min(beats[0].endFrame, beats[1].startFrame);
  if (beats[0].startFrame >= beats[0].endFrame) {
    throw new Error(`Overlapping caption intervals for ${scene.id}.`);
  }
  return {durationInFrames, beats};
}

export function asWav(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function save(path, contents) {
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, contents);
  await rename(temp, path);
}

async function saveJson(path, value) {
  await save(path, JSON.stringify(value, null, 2) + '\n');
}

export async function synthesize(scene, config, assets, topic) {
  const text = scene.lines.join(' ');
  const body = {text, model_id: config.voiceModel};
  const format = 'pcm_24000';
  const hash = createHash('sha256').update(JSON.stringify([config.voice, format, body])).digest('hex');
  const name = hash + '.wav';
  const checkpoint = join(assets, hash + '.json');
  const cached = await readFile(checkpoint, 'utf8').then(JSON.parse).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  const response = cached ?? await post(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(config.voice)}/with-timestamps?output_format=${format}`,
    {'xi-api-key': config.elevenKey}, body, 'ElevenLabs',
  );
  const pcm = Buffer.from(response.audio_base64 ?? '', 'base64');
  if (!pcm.length || pcm.length % 2 !== 0) throw new Error(`Invalid PCM for ${scene.id}.`);
  const track = alignScene(scene, response, pcm.length / 2);
  if (!cached) await saveJson(checkpoint, response);
  await save(join(assets, name), asWav(pcm));
  return {audio: `live/${topic}/${name}`, ...track};
}

export async function generate({geminiKey, geminiModel, elevenKey, voice, voiceModel, root, replan, topic = 'butterfly'}) {
  const profile = Object.hasOwn(topics, topic) ? topics[topic] : undefined;
  if (!profile) throw new Error('Unknown live test topic.');
  const config = {geminiKey, geminiModel, elevenKey, voice, voiceModel};
  const out = join(root, 'out', `live-${topic}`);
  const assets = join(root, 'public', 'live', topic);
  const storyboardPath = join(out, 'storyboard.json');
  const existingStory = replan ? undefined : await readFile(storyboardPath, 'utf8')
    .then((value) => validateStoryboard(JSON.parse(value), profile.stages)).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  const missing = [
    !existingStory && !geminiKey && 'GEMINI_API_KEY',
    !elevenKey && 'ELEVENLABS_API_KEY',
    !voice && 'ELEVENLABS_VOICE_ID',
  ].filter(Boolean);
  if (missing.length) throw new Error('Missing local configuration: ' + missing.join(', '));

  await mkdir(out, {recursive: true});
  await mkdir(assets, {recursive: true});
  const story = existingStory ?? await plan(config, profile);
  if (!existingStory) await saveJson(storyboardPath, story);
  const tracks = {};
  const details = {};
  for (const scene of story.scenes) {
    tracks[scene.id] = await synthesize(scene, config, assets, topic);
    details[scene.id] = scene.detail;
  }
  const duration = Object.values(tracks).reduce((total, track) => total + track.durationInFrames, 0) / fps;
  if (duration < 30 || duration > 33) {
    throw new Error(`The measured narration is ${duration.toFixed(1)}s. Expected 30–33s. Adjust the saved storyboard and rerun.`);
  }
  const props = {title: story.title, tracks, details};
  await saveJson(join(out, 'render-props.json'), props);
  return props;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const topic = process.argv.includes('--tanstack-query') ? 'tanstack-query' :
      process.argv.includes('--water') ? 'water' : 'butterfly';
    await generate({
      topic,
      root: fileURLToPath(new URL('../', import.meta.url)),
      replan: process.argv.includes('--replan'),
      geminiKey: process.env.GEMINI_API_KEY,
      geminiModel: process.env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite',
      elevenKey: process.env.ELEVENLABS_API_KEY,
      voice: process.env.ELEVENLABS_VOICE_ID,
      voiceModel: process.env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2',
    });
    console.log(`Storyboard and Remotion props saved in out/live-${topic}/.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
