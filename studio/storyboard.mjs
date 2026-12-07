import {plan, validateStoryboard} from '../scripts/live-butterfly.mjs';
import {durations, sceneIdsFor, templates} from '../src/scene-design.mjs';
import {moonVisuals} from '../src/moon-preset.mjs';

const visualSchema = {
  type: 'object',
  properties: {
    type: {type: 'string', enum: templates},
    labels: {type: 'array', minItems: 2, maxItems: 3, items: {type: 'string'}},
    values: {type: 'array', minItems: 2, maxItems: 3, items: {type: 'number'}},
  },
  required: ['type', 'labels'],
};

const motionInstructions = ' Pair each scene with a visual. Choose diagram for relationships, sequence for ordered steps, or comparison for accurate nonnegative numbers in a common unit. Supply two or three concise labels of at most 26 characters. Use values only for comparison, with one value per label. The first visual appears with the first narration line. The rest of the visual should be explained by the second line.';

function validateVisual(visual) {
  if (!templates.includes(visual?.type) || !Array.isArray(visual.labels) ||
      visual.labels.length < 2 || visual.labels.length > 3 ||
      visual.labels.some((label) => typeof label !== 'string' || !label.trim() || label.length > 26 || /[\r\n]/u.test(label))) {
    throw new Error('Choose a supported motion template with two or three short labels.');
  }
  const clean = {type: visual.type, labels: visual.labels.map((label) => label.trim())};
  if (visual.type === 'comparison') {
    if (!Array.isArray(visual.values) || visual.values.length !== visual.labels.length ||
        !visual.values.every((value) => Number.isFinite(value) && value >= 0 && value <= 1e9)) {
      throw new Error('Comparison needs one nonnegative value per label.');
    }
    clean.values = visual.values;
  }
  return clean;
}

function storyWithVisuals(story, stages, requireVisual) {
  if (requireVisual && Array.isArray(story?.scenes) && story.scenes.length === stages.length) {
    // Scene identity belongs to the studio. Infer it from position when the model omits or misstates it.
    story = {...story, title: typeof story.title === 'string' ? story.title.trim() : story.title,
      scenes: story.scenes.map((scene, index) => ({
        ...scene, id: stages[index],
        detail: typeof scene?.detail === 'string' ? scene.detail.trim() : scene?.detail,
        lines: Array.isArray(scene?.lines) ? scene.lines.map((line) => typeof line === 'string' ? line.trim() : line) : scene?.lines,
      }))};
  }
  validateStoryboard(story, stages);
  const moon = requireVisual ? [] : moonVisuals(story.title, story.scenes);
  return {
    title: story.title,
    scenes: story.scenes.map(({id, detail, lines, visual}, index) => ({
      id, detail, lines, ...(visual || requireVisual ? {visual: validateVisual(visual)} : {}),
      ...(moon[index] ? {moonPreset: true} : {}),
    })),
  };
}

export function validateCreatorStory(story, seconds = story?.targetSeconds ?? 30) {
  if (!durations.includes(seconds)) throw new Error('Choose 30, 60, or 90 seconds.');
  return {...storyWithVisuals(story, sceneIdsFor(seconds), false), targetSeconds: seconds};
}

async function requestStory(settings, brief, stages, instructions) {
  if (!settings.geminiKey) throw new Error('Set GEMINI_API_KEY in .env.local.');
  return plan(settings, {
    brief, stages, visualSchema,
    instructions: instructions + ` Return these scene IDs in this exact order: ${stages.join(', ')}.` + ' Use exactly two narration lines per scene, each prefer 45–72 characters and never exceed 88, and one on-screen detail of at most 35 characters. Spell numbers out in narration.' + motionInstructions,
    validate: (story, ids) => storyWithVisuals(story, ids, true),
  });
}

export async function planCreatorStory(settings, brief, seconds) {
  const ids = sceneIdsFor(seconds);
  const story = await requestStory(settings, 'Write an educational video about this brief: ' + JSON.stringify(brief), ids,
    ` Use ${ids.length} ordered scenes from introduction to takeaway. Target ${seconds} seconds. Aim for 18–23 spoken words per scene.`);
  return {...story, targetSeconds: seconds};
}

export async function reviseCreatorScene(settings, story, sceneId, instruction) {
  story = validateCreatorStory(story);
  const index = story.scenes.findIndex((scene) => scene.id === sceneId);
  if (index < 0) throw new Error('Select an existing scene.');
  const scene = story.scenes[index];
  const context = {title: story.title, scene, before: story.scenes[index - 1], after: story.scenes[index + 1], instruction};
  const revised = await requestStory(settings, 'Revise only the selected scene using: ' + JSON.stringify(context), [sceneId],
    ' Return one scene. Keep the spoken length near the original unless the requested edit calls for a change. Respond to visual-only requests without rewriting narration where possible.');
  return validateCreatorStory({
    ...story, scenes: story.scenes.map((item) => item.id === sceneId ? revised.scenes[0] : item),
  });
}

export function fitDuration(tracks, scenes, target) {
  if (!durations.includes(target)) throw new Error('Choose 30, 60, or 90 seconds.');
  const frames = scenes.reduce((sum, {id}) => sum + tracks[id].durationInFrames, 0);
  const max = Math.min(90, target * 1.1);
  const min = target === 30 ? 26 : target * 0.9;
  if (frames < Math.round(min * 30) || frames > Math.round(max * 30)) {
    const adjustment = frames < Math.round(min * 30) ? 'Add narration' : 'Shorten the narration';
    throw new Error(`Narration is ${(frames / 30).toFixed(1)} seconds for a ${target}-second video. ${adjustment} and approve the new revision.`);
  }
  if (frames >= 900) return tracks;
  const {id} = scenes.at(-1);
  return {...tracks, [id]: {...tracks[id], durationInFrames: tracks[id].durationInFrames + 900 - frames}};
}
