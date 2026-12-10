import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createClient} from '@supabase/supabase-js';

const problem = (status, message) => Object.assign(new Error(message), {status});
const clientOptions = {auth: {autoRefreshToken: false, persistSession: false, detectSessionInUrl: false}};

export function hostedSettings(role) {
  if (!['web', 'worker'].includes(role)) throw new Error('STUDIO_ROLE must be web or worker.');
  const common = ['STUDIO_DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'STUDIO_VIDEO_BUCKET'];
  const offlineOnly = process.env.STUDIO_WORKER_PROJECT_ID &&
    process.env.STUDIO_WORKER_PROJECT_ID === process.env.STUDIO_OFFLINE_PROJECT_ID;
  const neuralVoice = process.env.STUDIO_NEURAL2_VOICE?.trim();
  const extra = role === 'web' ? [ 'SUPABASE_PUBLISHABLE_KEY', 'STUDIO_PILOT_EMAILS', 'ELEVENLABS_VOICE_ID'] :
    offlineOnly || process.env.STUDIO_TOPIC_WORKER === '1' ? []
      : neuralVoice ? ['GEMINI_API_KEY'] : ['GEMINI_API_KEY', 'ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID'];
  const missing = [...common, ...extra].filter((name) => !process.env[name]?.trim());
  if (missing.length) throw new Error('Missing hosted settings: ' + missing.join(', '));
  const webUrl = process.env.STUDIO_ORIGIN || process.env.RENDER_EXTERNAL_URL;
  if (role === 'web' && !webUrl) throw new Error('Set STUDIO_ORIGIN for the hosted web service.');
  const origin = webUrl && new URL(webUrl).origin;
  if ((origin && !origin.startsWith('https://')) || new URL(process.env.SUPABASE_URL).protocol !== 'https:') {
    throw new Error('Hosted studio and Supabase URLs must use HTTPS.');
  }
  const allowed = new Set((process.env.STUDIO_PILOT_EMAILS ?? '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean));
  if (role === 'web' && !allowed.size) throw new Error('Enter at least one pilot email.');
  return {
    origin, allowed,
    databaseUrl: process.env.STUDIO_DATABASE_URL,
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_PUBLISHABLE_KEY,
    videos: createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, clientOptions)
      .storage.from(process.env.STUDIO_VIDEO_BUCKET),
  };
}

export async function authenticateHosted(settings, mode, email, password) {
  if (!settings.allowed.has(email)) throw problem(403, 'This email is outside the pilot invitation list.');
  const {auth} = createClient(settings.url, settings.key, clientOptions);
  if (mode === 'register') {
    const {error} = await auth.signUp({email, password, options: {emailRedirectTo: settings.origin}});
    if (error) {
      if (error.status === 429) throw problem(429, 'Too many requests. Wait before registering again.');
      if ((error.status ?? 500) >= 500) throw problem(503, 'Registration is temporarily unavailable.');
      throw problem(400, 'Registration could not be completed. Check your password and try again.');
    }
    return;
  }
  const {data, error} = await auth.signInWithPassword({email, password});
  if (error?.code === 'email_not_confirmed') throw problem(401, 'Confirm your email using the link in your inbox before signing in.');
  if (error?.status === 429) throw problem(429, 'Too many requests. Wait before signing in again.');
  if (error && (error.status ?? 500) >= 500) throw problem(503, 'Sign-in is temporarily unavailable.');
  if (error || !data.user?.id || !data.user.email_confirmed_at || !(data.session?.expires_in > 0)) {
    throw problem(401, 'Email or password is incorrect.');
  }
  return {id: data.user.id, email: data.user.email.toLowerCase(), expiresIn: Math.min(3600, data.session.expires_in)};
}

export async function uploadVideo(settings, key, file) {
  const {error} = await settings.videos.upload(key, await readFile(file), {
    contentType: 'video/mp4', upsert: false,
  });
  if (error) throw new Error('Could not store the rendered video.');
}

export async function streamHostedVideo(settings, req, res, key) {
  if (!key) throw problem(404, 'Video not found.');
  const {data, error} = await settings.videos.createSignedUrl(key, 120);
  if (error) throw problem(502, 'Video storage is temporarily unavailable.');
  const response = await fetch(data.signedUrl, {
    method: req.method,
    headers: req.headers.range ? {Range: req.headers.range} : {},
    signal: AbortSignal.timeout(120_000),
  });
  if (![200, 206, 416].includes(response.status)) throw problem(502, 'Video storage is temporarily unavailable.');
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = response.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  res.writeHead(response.status, {'Content-Type': 'video/mp4'});
  if (!response.body) return res.end();
  await pipeline(Readable.fromWeb(response.body), res);
}
