export const durations = [30, 60, 90];
export const templates = ['diagram', 'sequence', 'comparison'];

export function sceneIdsFor(seconds) {
  const opening = ['creatorIntro', 'creatorExplain', 'creatorExample'];
  const extra = Array.from({length: seconds / 30 * 4 - 4}, (_, index) => 'creatorDetail' + (index + 1));
  return [...opening, ...extra, 'creatorTakeaway'];
}

export function visualFor(scene) {
  return scene.visual ?? {type: 'sequence', labels: [scene.detail]};
}
