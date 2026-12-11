import {sceneIdsFor} from '../src/scene-design.mjs';
import {validateCreatorStory} from './storyboard.mjs';

export const educationalVoice = 'en-US-Neural2-F';

function topic(id, title, source, scenes) {
  const story = validateCreatorStory({title, targetSeconds: 30, scenes: scenes.map(([detail, lines, labels], i) => ({
    id: sceneIdsFor(30)[i], detail, lines, visual: {type: 'diagram', labels},
  }))});
  return {id, source, story};
}

const catalog = [
  topic('blue-sky', 'Why Is the Sky Blue?', 'https://spaceplace.nasa.gov/blue-sky/en/', [
    ['A mix of colors', ['Sunlight looks white, but it carries a mix of colors.', 'Those colors travel as waves of different lengths.'], ['White sunlight', 'Different wavelengths']],
    ['Light meets air', ['When sunlight reaches Earth, molecules in the air scatter it.', 'Shorter waves, like blue, scatter more than longer red waves.'], ['Air molecules', 'Blue scatters more']],
    ['Blue from all directions', ['Scattered blue light reaches your eyes from across the sky.', 'That is why the daytime sky usually looks blue.'], ['Scattered light', 'Your eyes']],
    ['A red sunset', ['At sunset, light travels through more air.', 'More blue scatters away, so reds and oranges stand out.'], ['Longer path through air', 'Red and orange']],
  ]),
  topic('seasons', 'What Causes the Seasons?', 'https://spaceplace.nasa.gov/seasons/en/', [
    ['Earth has a tilt', ['Why does the same place get warm and cold each year?', 'Earth spins on an axis that is tilted as it orbits the Sun.'], ['Tilted axis', 'Orbit around the Sun']],
    ['Tilt toward the Sun', ['When your hemisphere tilts toward the Sun, its days get longer.', 'Sunlight also hits it more directly, helping warm the surface.'], ['Longer days', 'More direct sunlight']],
    ['Tilt away from the Sun', ['Half a year later, your hemisphere tilts away from the Sun.', 'Shorter days and less direct sunlight bring winter.'], ['Shorter days', 'Less direct sunlight']],
    ['Opposite seasons', ['The two hemispheres take turns tilting toward the Sun.', 'That is why northern summer happens during southern winter.'], ['Northern summer', 'Southern winter']],
  ]),
  topic('floating-ice', 'Why Does Ice Float?', 'https://www.usgs.gov/water-science-school/science/water-density', [
    ['A cube in a glass', ['Drop an ice cube into a glass of water and it floats.', 'Ice and liquid water are both made of water molecules.'], ['Ice cube', 'Liquid water']],
    ['Water freezes', ['As water freezes, its molecules settle into an open pattern.', 'The same amount of water takes up more room as ice.'], ['Open crystal pattern', 'More space']],
    ['Density makes it float', ['With the same mass spread over more space, ice is less dense.', 'Ice floats because it is less dense than the water around it.'], ['Lower density', 'Ice floats']],
    ['A frozen lake', ['That is why a lake can freeze at the surface first.', 'There can still be liquid water below the ice.'], ['Ice at the surface', 'Water underneath']],
  ]),
  topic('compass', 'How Does a Compass Find North?', 'https://www.ncei.noaa.gov/products/magnetic-declination', [
    ['A needle that turns', ['Set down a compass and watch its needle swing.', 'The needle is a small magnet that can turn freely.'], ['Free needle', 'Small magnet']],
    ['Earth has a magnetic field', ['Earth has a magnetic field around it.', 'The compass needle lines up with the field where it sits.'], ['Earth’s field', 'Needle aligns']],
    ['Two kinds of north', ['True north points toward the geographic North Pole.', 'The compass points along the local field, toward magnetic north.'], ['True north', 'Magnetic north']],
    ['Finding your bearing', ['The angle between them is called magnetic declination.', 'Use the local declination to turn a compass reading into a map bearing.'], ['Local declination', 'Map bearing']],
  ]),
  topic('day-and-night', 'What Causes Day and Night?', 'https://www.nasa.gov/learning-resources/for-kids-and-students/what-is-earth/', [
    ['Earth is turning', ['The Sun seems to move across our sky each day.', 'Earth is spinning, and we move with it.'], ['Earth spins', 'Sun appears to move']],
    ['One bright half', ['Sunlight reaches the half of Earth facing the Sun.', 'On the side facing away, it is night.'], ['Sunlit side', 'Night side']],
    ['Sunrise to sunset', ['As your part of Earth turns into sunlight, the Sun rises.', 'When it turns away from the light, the Sun sets.'], ['Into the light', 'Away from the light']],
    ['The cycle repeats', ['Earth makes a turn in about one day.', 'As it keeps spinning, daytime and nighttime keep taking turns.'], ['One turn', 'Day and night']],
  ]),
];

const normalize = (title) => title.toLowerCase().replace(/[^a-z0-9]+/gu, ' ').trim();

export function availableTopics(picks, titles) {
  const used = new Set(picks);
  const existing = new Set(titles.map(normalize));
  return catalog.filter(({id, story}) => !used.has(id) && !existing.has(normalize(story.title)));
}
