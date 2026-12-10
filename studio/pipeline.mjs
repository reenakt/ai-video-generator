import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {synthesize} from '../scripts/live-butterfly.mjs';
import {synthesizeOffline} from './offline-narration.mjs';
import {neuralNarrator} from './neural-narration.mjs';
import {sceneIdsFor} from '../src/scene-design.mjs';
import {fitDuration, planCreatorStory, validateCreatorStory} from './storyboard.mjs';

const exec = promisify(execFile);
const sceneIds = sceneIdsFor(30);
const root = new URL('../', import.meta.url);
const localChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const options = {cwd: root, timeout: 8 * 60_000, maxBuffer: 4 * 1024 * 1024};

export function config() {
  return {
    geminiKey: process.env.GEMINI_API_KEY,
    geminiModel: process.env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite',
    elevenKey: process.env.ELEVENLABS_API_KEY,
    voice: process.env.ELEVENLABS_VOICE_ID,
    voiceModel: process.env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2',
  };
}

export async function createStory(brief, sample, seconds = 30) {
  if (sample) {
    const timing = JSON.parse(await readFile(new URL('../scripts/narration.json', import.meta.url)));
    const names = ['butterflyEgg', 'butterflyLarva', 'butterflyPupa', 'butterflyAdult'];
    const details = ['Egg on a leaf', 'Caterpillar hatches', 'Chrysalis forms', 'Butterfly emerges'];
    return {title: 'Butterfly life cycle', targetSeconds: 30, scenes: sceneIds.map((id, i) => ({
      id, detail: details[i], lines: timing[names[i]].map(({caption}) => caption),
    }))};
  }
  return planCreatorStory(config(), brief, seconds);
}

export async function renderStory(job, story, dataDir, stage) {
  story = validateCreatorStory(story);
  await mkdir(dataDir, {recursive: true});
  const output = join(dataDir, job.id + '.mp4');
  const attempt = job.id + '-' + randomUUID();
  const pending = join(dataDir, attempt + '.pending.mp4');
  const propsFile = join(dataDir, attempt + '.json');
  const chrome = process.env.STUDIO_CHROME ?? (existsSync(localChrome) ? localChrome : undefined);
  let composition = 'Butterfly';
  const extra = [];
  if (!job.sample) {
    const topic = 'creator/' + job.project_id;
    const assets = new URL('../public/live/' + topic, import.meta.url);
    await mkdir(assets, {recursive: true});
    let tracks;
    const recipe = JSON.parse(job.recipe ?? 'null');
    const configuredVoice = process.env.STUDIO_NEURAL2_VOICE?.trim();
    if (recipe?.voiceModel === 'google-neural2' && recipe.voice !== configuredVoice) {
      throw new Error('The approved Neural2 voice is unavailable on this worker.');
    }
    const neuralVoice = configuredVoice;
    if (neuralVoice) {
      tracks = await synthesizeOffline(story, fileURLToPath(assets), topic, stage, neuralNarrator(neuralVoice));
    } else if (job.project_id === process.env.STUDIO_OFFLINE_PROJECT_ID) {
      tracks = await synthesizeOffline(story, fileURLToPath(assets), topic, stage);
    } else {
      const voice = recipe;
      if (!process.env.ELEVENLABS_API_KEY || !voice.voice) {
        throw new Error('Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID in .env.local.');
      }
      tracks = {};
      for (const [index, scene] of story.scenes.entries()) {
        await stage(`Narrating scene ${index + 1} of ${story.scenes.length}`);
        tracks[scene.id] = await synthesize(scene, {...voice, elevenKey: process.env.ELEVENLABS_API_KEY},
          fileURLToPath(assets), topic);
      }
    }
    const fitted = fitDuration(tracks, story.scenes, story.targetSeconds);
    const {title, scenes} = story;
    await writeFile(propsFile, JSON.stringify({title, scenes, tracks: fitted}));
    composition = 'CreatorVideo';
    extra.push('--props=' + propsFile);
  }
  await stage('Rendering video');
  try {
    await exec('node', ['node_modules/@remotion/cli/remotion-cli.js', 'render', 'src/video.jsx',
      composition, pending, '--codec=h264', '--audio-codec=aac', '--concurrency=1',
      '--image-format=png', '--disallow-parallel-encoding', '--overwrite',
      ...extra, ...(chrome ? ['--browser-executable=' + chrome] : [])], options);
  } catch (error) {
    console.error(error.stderr || error.message);
    throw new Error('Video rendering failed. Check the studio server log and retry.');
  }
  await stage('Validating video');
  const platform = {darwin: 'darwin', linux: 'linux', win32: 'win32'}[process.platform];
  const bundled = new URL(`../node_modules/@remotion/compositor-${platform}-${process.arch}/`, import.meta.url);
  const probeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  const probe = process.env.STUDIO_FFPROBE ?? (existsSync(new URL(probeName, bundled))
    ? fileURLToPath(new URL(probeName, bundled)) : 'ffprobe');
  const {stdout} = await exec(probe, ['-v', 'error', '-show_streams', '-of', 'json', pending],
    {...options, cwd: probe.startsWith(fileURLToPath(bundled)) ? bundled : root});
  const streams = JSON.parse(stdout).streams;
  const video = streams.find((stream) => stream.codec_type === 'video');
  const duration = Number(video?.duration);
  if (video?.width !== 1080 || video.height !== 1920 || video.codec_name !== 'h264' ||
      video.avg_frame_rate !== '30/1' || !Number.isFinite(duration) || duration < 30 || duration > 90 ||
      !streams.some((stream) => stream.codec_name === 'aac')) {
    throw new Error('The rendered file did not pass the portrait video checks.');
  }
  await rename(pending, output);
}
