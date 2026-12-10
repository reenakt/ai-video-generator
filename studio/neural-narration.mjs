const metadataToken = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
const speechApi = 'https://texttospeech.googleapis.com/v1/text:synthesize';

export function neuralNarrator(name, fetcher = fetch) {
  const match = /^([a-z]{2,3}-[A-Z]{2})-Neural2-[A-Z]$/u.exec(name);
  if (!match) throw new Error('Set STUDIO_NEURAL2_VOICE to a Google Neural2 voice name.');
  let accessToken;
  let expiresAt = 0;

  return async (text) => {
    if (Date.now() >= expiresAt) {
      const response = await fetcher(metadataToken, {
        headers: {'Metadata-Flavor': 'Google'}, redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('The Cloud Run worker could not authenticate for Neural2 narration.');
      const token = await response.json();
      if (!token.access_token || !(token.expires_in > 60)) {
        throw new Error('The Cloud Run worker did not receive a usable narration credential.');
      }
      accessToken = token.access_token;
      expiresAt = Date.now() + (token.expires_in - 60) * 1000;
    }
    const response = await fetcher(speechApi, {
      method: 'POST',
      headers: {Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        input: {text}, voice: {name, languageCode: match[1]},
        audioConfig: {audioEncoding: 'LINEAR16', sampleRateHertz: 24000, speakingRate: 0.98},
      }),
      redirect: 'error', signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Google Neural2 narration failed (HTTP ${response.status}).`);
    const {audioContent} = await response.json();
    if (typeof audioContent !== 'string' || !audioContent) throw new Error('Google returned no narration audio.');
    return Buffer.from(audioContent, 'base64');
  };
}
