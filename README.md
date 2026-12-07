# AI Explainer Studio

[Current milestone status](docs/project-status.md)

This offline Remotion demo explains compound interest in three scenes. The original is 30 seconds. The revision adds a line to the middle scene and runs 32 seconds. Both reuse the same opening and closing narration files.

## Render

```sh
npm ci
npm run render
npm run render:revision
npm run render:butterfly
```

The MP4s appear under `out/`. Dependency and browser setup may require a download. Rendering from the included WAV fixtures requires no API keys. If Chrome is already installed, pass its executable to either render command with `-- --browser-executable=/path/to/chrome`.

## Revise the narration and verify sync

Edit the phrases and captions in `scripts/narration.json`. To update the compound-interest fixtures with the local eSpeak voice, run `python3 scripts/make-fixtures.py intro growth growthRevised comparison`. The butterfly fixtures use the macOS Samantha voice at 160 words per minute. On a Mac with that voice installed, regenerate them with `python3 scripts/make-fixtures.py --voice Samantha butterflyEgg butterflyLarva butterflyPupa butterflyAdult`. Each spoken phrase has a measured start and end frame. The video uses the start frame for both the graphic cue and caption, and derives later scene offsets from the durations of the preceding audio files.

After rendering both versions, run the verification script with paths to `ffmpeg` and `ffprobe`. Remotion's installed platform compositor includes both binaries. On Apple Silicon the command is:

```sh
python3 scripts/verify-renders.py \
  node_modules/@remotion/compositor-darwin-arm64/ffmpeg \
  node_modules/@remotion/compositor-darwin-arm64/ffprobe
```

The script verifies the output format, checks rendered caption and graphic transitions against narration onsets, and confirms that the final scene starts two seconds later in the supplied revision.

## Live butterfly test

Use Node 24 and set these values in an untracked `.env.local` file in the project root:

```dotenv
GEMINI_API_KEY=
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=
```

Use an ElevenLabs voice ID available to your account. The test defaults to Gemini 3.1 Flash-Lite and ElevenLabs Multilingual v2. Set `GEMINI_MODEL` or `ELEVENLABS_MODEL` to override those defaults.

```sh
npm run generate:butterfly:live
npm run render:butterfly:live
```

Generation saves the four-scene storyboard and render props in `out/live-butterfly/`. It reuses the saved storyboard and any matching narration checkpoints on repeat runs. Pass `-- --replan` to request a fresh storyboard, or edit the two lines in one saved scene and regenerate to exercise selective narration reuse. The render uses the same four illustrations as the offline butterfly demo and takes its duration and caption timing from the generated narration. The timing test accepts 30–33 seconds for the 30-second brief.

`npm test` exercises the provider contracts with mocks and runs without credentials.

For the water cycle test, reuse the same credentials with `npm run generate:water:live` and `npm run render:water:live`. Its storyboard, render props, and MP4 are in `out/live-water/`.

## Technical pilot design

- [System architecture](docs/architecture.md)
- [API design](docs/api-design.md)
- [Database design](docs/database-design.md)

## Local creator studio

With Node 24, run `npm ci` and `npm run studio`, then open <http://127.0.0.1:4173>. Create a local account. Use **New project** to write a brief, generate a storyboard, edit it if needed, and approve it for rendering. The existing provider credentials in `.env.local` power live projects. Use **Try butterfly sample** to exercise the same approval, rendering, and preview workflow without provider calls.

The local studio targets 30-second portrait videos and uses scene cards as the visual template for new briefs. It saves accounts, drafts, revisions, and job state in ignored `.studio/` files and resumes unfinished jobs on restart. Run one server per data directory. The server binds to loopback. The hosted Next.js, managed sign-in, PostgreSQL, and Instagram pieces are described in the technical design docs.

Set `STUDIO_CHROME` if the render needs a specific browser executable. On macOS the studio can use an installed Google Chrome. It uses the Remotion-bundled `ffprobe` when available, or the binary set in `STUDIO_FFPROBE`.

## Hosted pilot

See the [Supabase and Render pilot setup](docs/hosted-pilot.md) for the PostgreSQL migration, Render Blueprint, environment settings, and 90-second acceptance test.
