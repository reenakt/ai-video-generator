import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {plan, synthesize, validateStoryboard} from '../scripts/live-butterfly.mjs';

const exec = promisify(execFile);
export const sceneIds = ['creatorIntro', 'creatorExplain', 'creatorExample', 'creatorTakeaway'];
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

export async function createStory(brief, sample) {
  if (sample) {
    const timing = JSON.parse(await readFile(new URL('../scripts/narration.json', import.meta.url)));
    const names = ['butterflyEgg', 'butterflyLarva', 'butterflyPupa', 'butterflyAdult'];
    const details = ['Egg on a leaf', 'Caterpillar hatches', 'Chrysalis forms', 'Butterfly emerges'];
    return {title: 'Butterfly life cycle', scenes: sceneIds.map((id, i) => ({
      id, detail: details[i], lines: timing[names[i]].map(({caption}) => caption),
    }))};
  }
  const settings = config();
  if (!settings.geminiKey) throw new Error('Set GEMINI_API_KEY in .env.local, or try the sample project.');
  return plan(settings, {
    brief: 'Write a beginner-friendly educational video about this brief: ' + JSON.stringify(brief),
    stages: sceneIds,
    instructions: ' Use exactly four scenes in this order: introduction, explanation, example, takeaway. Target 30 seconds and 80–90 words. Write two short narration sentences per scene, at most 88 characters per sentence. Add a short, informative on-screen detail up to 35 characters. Spell out numbers for speech. Return scenes in the schema’s given order.',
  });
}

export async function renderStory(job, story, dataDir, stage) {
  validateStoryboard(story, sceneIds);
  await mkdir(dataDir, {recursive: true});
  const output = join(dataDir, job.id + '.mp4');
  const attempt = job.id + '-' + randomUUID();
  const pending = join(dataDir, attempt + '.pending.mp4');
  const propsFile = join(dataDir, attempt + '.json');
  const chrome = process.env.STUDIO_CHROME ?? (existsSync(localChrome) ? localChrome : undefined);
  let composition = 'Butterfly';
  const extra = [];
  if (!job.sample) {
    const voice = JSON.parse(job.recipe);
    if (!process.env.ELEVENLABS_API_KEY || !voice.voice) {
      throw new Error('Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID in .env.local.');
    }
    const topic = 'creator/' + job.project_id;
    const assets = new URL('../public/live/' + topic, import.meta.url);
    await mkdir(assets, {recursive: true});
    const tracks = {};
    for (const [index, scene] of story.scenes.entries()) {
      stage(`Narrating scene ${index + 1} of ${story.scenes.length}`);
      tracks[scene.id] = await synthesize(scene, {...voice, elevenKey: process.env.ELEVENLABS_API_KEY},
        fileURLToPath(assets), topic);
    }
    const frames = Object.values(tracks).reduce((sum, track) => sum + track.durationInFrames, 0);
    if (frames < 26 * 30 || frames > 33 * 30) {
      const adjustment = frames < 26 * 30 ? 'Add a little narration' : 'Shorten the narration';
      throw new Error(`Narration is ${(frames / 30).toFixed(1)} seconds. ${adjustment} and approve the new revision.`);
    }
    if (frames < 30 * 30) {
      const closingScene = story.scenes.at(-1);
      tracks[closingScene.id].durationInFrames += 30 * 30 - frames;
    }
    const {title, scenes} = story;
    await writeFile(propsFile, JSON.stringify({title, scenes, tracks}));
    composition = 'CreatorVideo';
    extra.push('--props=' + propsFile);
  }
  stage('Rendering video');
  try {
    await exec('node', ['node_modules/@remotion/cli/remotion-cli.js', 'render', 'src/video.jsx',
      composition, pending, '--codec=h264', '--audio-codec=aac', '--concurrency=1',
      '--image-format=png', '--disallow-parallel-encoding', '--overwrite',
      ...extra, ...(chrome ? ['--browser-executable=' + chrome] : [])], options);
  } catch (error) {
    console.error(error.stderr || error.message);
    throw new Error('Video rendering failed. Check the studio server log and retry.');
  }
  stage('Validating video');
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
      video.avg_frame_rate !== '30/1' || !Number.isFinite(duration) || duration < 30 || duration > 33 ||
      !streams.some((stream) => stream.codec_name === 'aac')) {
    throw new Error('The rendered file did not pass the portrait video checks.');
  }
  await rename(pending, output);
}
