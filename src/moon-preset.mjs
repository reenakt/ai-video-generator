const moonScenes = [
  {match: /moon|phase/i, image: 'phase', motion: 'Sweep sunlight across the Moon to reveal its changing phases.'},
  {match: /sun.*earth|earth.*sun/i, image: 'orbit', motion: 'Move the Moon around Earth while sunlight comes from one direction.'},
  {match: /flashlight/i, image: 'light', motion: 'Move the ball through the light to show the changing visible shape.'},
  {match: /cycle/i, image: 'cycle', motion: 'Reveal the phases in order to show the repeating pattern.'},
];

export function moonVisuals(title, scenes) {
  const legacy = /\bmoon\b/i.test(title) && scenes.length === moonScenes.length &&
    moonScenes.every(({match}, index) => match.test(scenes[index]?.detail ?? ''));
  return scenes.map((scene, index) =>
    !scene.visual && (scene.moonPreset === true || legacy) ? moonScenes[index] : undefined);
}
