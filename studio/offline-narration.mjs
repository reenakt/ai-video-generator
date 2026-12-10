import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {asWav} from '../scripts/live-butterfly.mjs';

const exec = promisify(execFile);
const samplesPerFrame = 800; // 24 kHz at 30 fps
const pauseFrames = 4;
const voice = 'Samantha';
const speechScript = fileURLToPath(new URL('../scripts/speak.cjs', import.meta.url));

async function convertSpeech(input, output, tempo) {
  const bundled = fileURLToPath(new URL(`../node_modules/@remotion/compositor-${process.platform}-${process.arch}/`, import.meta.url));
  const ffmpeg = process.env.STUDIO_FFMPEG ?? (process.platform === 'darwin' ? join(bundled, 'ffmpeg') : 'ffmpeg');
  await exec(ffmpeg, ['-y', '-v', 'error', '-i', input, '-af', `atempo=${tempo.toFixed(5)}`,
    '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', output], {
    cwd: ffmpeg.startsWith(bundled) ? bundled : undefined, timeout: 20_000,
  });
  return readSpeech(await readFile(output));
}

function readSpeech(wav) {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Narration returned an invalid WAV.');
  }
  let format, pcm;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const type = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const chunk = wav.subarray(offset + 8, offset + 8 + size);
    if (chunk.length !== size) throw new Error('Narration returned a truncated WAV.');
    if (type === 'fmt ') format = chunk;
    if (type === 'data') pcm = chunk;
    offset += 8 + size + (size % 2);
  }
  if (!format || format.length < 16 || format.readUInt16LE(0) !== 1 ||
      format.readUInt16LE(2) !== 1 || format.readUInt32LE(4) !== 24000 ||
      format.readUInt16LE(14) !== 16 || !pcm?.length || pcm.length % 2) {
    throw new Error('Narration returned an unsupported WAV format.');
  }
  // Preserve quiet speech near both edges while removing the voice engine's padding.
  let start = 0, end = pcm.length - 2;
  while (start <= end && Math.abs(pcm.readInt16LE(start)) < 50) start += 2;
  while (end > start && Math.abs(pcm.readInt16LE(end)) < 50) end -= 2;
  if (start > end) throw new Error('Narration returned silent audio.');
  return pcm.subarray(Math.max(0, start - 480), end + 482);
}

async function speakLine(caption, work, index, line) {
  if (process.platform !== 'darwin' || process.env.STUDIO_OFFLINE_VOICE === 'mespeak') {
    const {stdout} = await exec(process.execPath, [speechScript, caption, '165'], {
      encoding: 'buffer', timeout: 30_000,
    });
    const input = join(work, 'speech-input.wav');
    await writeFile(input, stdout);
    return convertSpeech(input, join(work, 'speech-normalized.wav'), 1);
  }
  const textFile = join(work, 'caption.txt');
  await writeFile(textFile, caption);
  for (let attempt = 0; attempt < 3; attempt++) {
    const wavFile = join(work, `speech-${index}-${line}-${attempt}.wav`);
    try {
      await exec('/usr/bin/say', ['-v', voice, '-r', '165', '-f', textFile,
        '-o', wavFile, '--file-format=WAVE', '--data-format=LEI16@24000'], {timeout: 30_000});
      return readSpeech(await readFile(wavFile));
    } catch (error) {
      if (attempt === 2) {
        console.error('Offline voice failed:', error.code ?? error.signal ?? error.message);
        throw new Error(`The Mac voice could not narrate scene ${index + 1}, line ${line + 1}.`);
      }
    }
  }
}

async function changeTempo(pcm, tempo, work) {
  if (Math.abs(tempo - 1) < 0.005) return pcm;
  const input = join(work, 'tempo-input.wav');
  await writeFile(input, asWav(pcm));
  return convertSpeech(input, join(work, 'tempo-output.wav'), tempo);
}

export async function synthesizeOffline(story, assets, topic, stage, narrate) {
  const work = await mkdtemp(join(tmpdir(), 'studio-voice-'));
  const spoken = [];
  try {
    for (const [index, scene] of story.scenes.entries()) {
      await stage(`Narrating scene ${index + 1} of ${story.scenes.length} (${narrate ? 'Neural2' : 'offline'})`);
      const lines = [];
      for (const [line, caption] of scene.lines.entries()) {
        lines.push(narrate ? readSpeech(await narrate(caption)) : await speakLine(caption, work, index, line));
      }
      spoken.push(lines);
    }

    const clips = spoken.flat();
    const samples = clips.reduce((sum, pcm) => sum + pcm.length / 2, 0);
    const targetFrames = Math.round((story.targetSeconds - 0.65) * 30) - clips.length * (pauseFrames + 1);
    const tempo = samples / (targetFrames * samplesPerFrame);
    if (tempo < 0.7 || tempo > 1.4) {
      throw new Error('Narration does not fit the target at a clear speaking pace.');
    }

    await stage('Aligning narration');
    const tracks = {};
    for (const [index, scene] of story.scenes.entries()) {
      const beats = [];
      const audio = [];
      let frame = 0;
      for (const [line, caption] of scene.lines.entries()) {
        const pcm = await changeTempo(spoken[index][line], tempo, work);
        const speechFrames = Math.ceil(pcm.length / (samplesPerFrame * 2));
        beats.push({caption, startFrame: frame, endFrame: frame + speechFrames});
        const clip = Buffer.alloc((speechFrames + pauseFrames) * samplesPerFrame * 2);
        pcm.copy(clip);
        audio.push(clip);
        frame += speechFrames + pauseFrames;
      }
      const wav = asWav(Buffer.concat(audio));
      const name = 'offline-' + createHash('sha256').update(wav).digest('hex') + '.wav';
      const path = join(assets, name);
      const pending = path + '.' + process.pid + '.tmp';
      await writeFile(pending, wav);
      await rename(pending, path);
      tracks[scene.id] = {audio: `live/${topic}/${name}`, durationInFrames: frame, beats};
    }
    return tracks;
  } finally {
    await rm(work, {recursive: true, force: true});
  }
}
