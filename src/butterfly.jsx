import React from 'react';
import {AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame} from 'remotion';
import timing from './timing.json';
import {MoonDiagram} from './moon.jsx';
import {MotionTemplate} from './motion-template.jsx';
import {visualFor} from './scene-design.mjs';
import {moonVisuals} from './moon-preset.mjs';
import {WaterCycleDiagram, waterCycleScenes} from './water-cycle.jsx';
import {RainbowDiagram, rainbowScenes} from './rainbow-diagram.jsx';
import {EducationDiagram, educationDiagram} from './education-diagrams.jsx';

const butterflyStages = [
  {id: 'butterflyEgg', title: 'Egg', color: '#e2eeb0', symbol: '🍃', detail: 'An egg on a leaf'},
  {id: 'butterflyLarva', title: 'Caterpillar', color: '#f7dda5', symbol: '🐛', detail: 'Eat and grow'},
  {id: 'butterflyPupa', title: 'Chrysalis', color: '#dcd7f8', symbol: '', detail: 'Metamorphosis'},
  {id: 'butterflyAdult', title: 'Butterfly', color: '#ffccab', symbol: '🦋', detail: 'The cycle begins again'},
];
const waterStages = [
  {id: 'waterEvaporation', title: 'Evaporation', color: '#ffedbf', symbol: '☀️', detail: 'Water becomes vapor'},
  {id: 'waterCondensation', title: 'Condensation', color: '#dceafb', symbol: '☁️', detail: 'Clouds form'},
  {id: 'waterPrecipitation', title: 'Precipitation', color: '#d2e5fb', symbol: '🌧️', detail: 'Water falls'},
  {id: 'waterCollection', title: 'Collection', color: '#c8eee8', symbol: '🌊', detail: 'Water gathers again'},
];
const queryStages = [
  {id: 'queryFetch', title: 'Fetch data', color: '#dedcfb', tag: 'REACT COMPONENT',
    code: ["useQuery({", "  queryKey: ['todos'],", "  queryFn: fetchTodos,", "})"]},
  {id: 'queryKey', title: 'Name the query', color: '#e9e0fb', tag: 'QUERY KEY',
    code: ["queryKey: ['todos']"]},
  {id: 'queryCache', title: 'Reuse the cache', color: '#d1eee9', tag: 'QUERY CACHE',
    code: ["['todos']", '  ✓  Read the docs', '  ○  Build a demo']},
  {id: 'queryRefresh', title: 'Refresh after edits', color: '#ffe6c5', tag: 'AFTER ADDING A TODO',
    code: ['queryClient.invalidateQueries({', "  queryKey: ['todos'],", '})']},
];
const msftStages = [
  {id: 'msftPrice', title: 'Valuation', color: '#dcecf8', tag: 'DEC. 3, 2026 CLOSE',
    code: ['$467.11 per share', '24.4× trailing GAAP P/E'], detail: 'Trailing diluted EPS $19.15'},
  {id: 'msftEarnings', title: 'Cloud growth', color: '#d8efe5', tag: 'MICROSOFT IR / FY27 Q1',
    code: ['Revenue   $92.3B  +19%', 'Azure revenue     +48%'], detail: 'Year-over-year growth'},
  {id: 'msftSpending', title: 'Capital spending', color: '#ffebd3', tag: 'MICROSOFT EARNINGS CALL',
    code: ['Capital spending   $45.2B', 'Free cash flow     $18.6B'], detail: 'Quarter ended Sept. 30, 2026'},
  {id: 'msftWatch', title: 'What to watch', color: '#e4e0fa', tag: 'ANALYSIS',
    code: ['Azure growth', 'Free cash flow'], detail: 'Does growth turn into cash?'},
];
const ink = '#183428';

function Specimen({stage}) {
  if (stage.code) {
    return <div style={{
      width: '100%', minHeight: 710, margin: 'auto', display: 'grid', alignContent: 'center',
      background: '#172137', color: '#f3f6ff', borderRadius: 38, padding: '65px 50px',
      boxSizing: 'border-box', boxShadow: '0 22px 48px #17213725',
    }}>
      <div style={{color: '#a7d8fe', font: '700 25px Arial, sans-serif', letterSpacing: 2, marginBottom: 36}}>
        {stage.tag}
      </div>
      <pre style={{margin: 0, font: '600 36px/1.65 Menlo, monospace', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{stage.code.join('\n')}</pre>
    </div>;
  }
  return <div style={{
    position: 'relative', width: 710, height: 710, margin: 'auto',
    display: 'grid', placeItems: 'center', borderRadius: '50%',
    background: '#fff8e7', border: `3px solid ${ink}`, fontSize: 340,
  }}>
    {stage.symbol && <span aria-hidden="true" style={{
      transform: stage.id === 'waterEvaporation' ? 'translate(95px, -100px) scale(0.7)' : undefined,
    }}>{stage.symbol}</span>}
    {stage.id === 'waterEvaporation' && <>
      <span style={{position: 'absolute', bottom: 78, left: 115, fontSize: 245}}>🌊</span>
      <div style={{
        position: 'absolute', left: 150, top: 195, display: 'flex', gap: 21,
        color: '#3c739f', font: '700 100px/1 Arial, sans-serif',
      }}><span>↑</span><span>↑</span><span>↑</span></div>
    </>}
    {stage.id === 'butterflyEgg' && [0, 1, 2].map((egg) => <div key={egg} style={{
      position: 'absolute', left: 320 + egg * 45, top: 365 - egg * 33,
      width: 40, height: 57, background: '#fffde9', border: '3px solid #608043',
      borderRadius: '48%', transform: 'rotate(30deg)', boxShadow: '3px 5px 0 #426539',
    }} />)}
    {stage.id === 'butterflyPupa' && <>
      <div style={{
        position: 'absolute', left: 95, top: 177, width: 510, height: 28,
        background: '#785639', borderRadius: 18, transform: 'rotate(-12deg)',
      }} />
      <div style={{
        position: 'absolute', top: 173, left: 342, width: 17, height: 90,
        background: ink, borderRadius: 8,
      }} />
      <div style={{
        position: 'absolute', top: 237, left: 246, width: 210, height: 292,
        border: '5px solid #3f683a', borderRadius: '48% 50% 63% 37% / 28% 35% 65% 72%',
        background: 'repeating-linear-gradient(155deg,#a5bf58 0 32px,#719646 33px 39px)',
        boxShadow: 'inset -26px -12px #57794155', transform: 'rotate(-8deg)',
      }} />
    </>}
  </div>;
}

function Stage({stage, index, track, title, stages}) {
  const frame = useCurrentFrame();
  const {audio, beats} = track;
  const caption = beats.find(({startFrame, endFrame}) => frame >= startFrame && frame < endFrame);
  const reveal = interpolate(frame, [beats[0].startFrame, beats[0].startFrame + 14], [0, 1], {
    extrapolateLeft: 'clamp', extrapolateRight: 'clamp',
  });

  return <AbsoluteFill style={{backgroundColor: stage.color, color: ink, padding: '125px 82px', fontFamily: 'Georgia, serif'}}>
    <Audio src={staticFile(audio)} />
    <div style={{fontFamily: 'Arial, sans-serif', fontSize: 32, fontWeight: 700}}>{title}</div>
    <div style={{display: 'flex', gap: 12, marginTop: 28}}>
      {stages.map(({id}, position) => <div key={id} style={{
        height: 8, flex: 1, borderRadius: 4, background: position <= index ? ink : '#18342833',
      }} />)}
    </div>
    <h1 style={{fontSize: stage.visual ? 84 : stage.code || stage.id.startsWith('water') ? 112 : 132, margin: '44px 0 55px', lineHeight: 1, letterSpacing: -5}}>{stage.title}</h1>
    <div style={{opacity: stage.education ? 1 : reveal, transform: `translateY(${stage.education ? 0 : 20 * (1 - reveal)}px)`}}>
      {stage.education ? <EducationDiagram topic={stage.education} index={index} frame={frame} track={track} />
        : stage.rainbow ? <RainbowDiagram index={index} frame={frame} track={track} />
        : stage.water ? <WaterCycleDiagram index={index} frame={frame} track={track} />
        : stage.moon ? <MoonDiagram index={index} frame={frame} track={track} />
        : stage.visual ? <MotionTemplate visual={stage.visual} frame={frame} track={track} />
        : <Specimen stage={stage} />}
    </div>
    {!stage.id.startsWith('creator') && frame >= beats[1].startFrame && <div style={{
      textAlign: 'center', fontWeight: 700, marginTop: 50, fontSize: 57,
    }}>{stage.detail}</div>}
    {caption && <div style={{
      position: 'absolute', left: 82, right: stage.education ? 125 : 82, bottom: stage.education ? 265 : 185, padding: '32px 48px',
      minHeight: 150, borderRadius: 26, display: 'grid', placeItems: 'center',
      background: ink, color: '#fff8e7', textAlign: 'center',
      font: '700 49px/1.2 Arial, sans-serif',
    }}>{caption.caption}</div>}
  </AbsoluteFill>;
}

export const butterflyDuration = butterflyStages.reduce((total, {id}) => total + timing[id].durationInFrames, 0);

export function Butterfly(props) {
  return <Cycle tracks={timing} title="Butterfly life cycle" {...props} stages={butterflyStages} />;
}

export function WaterCycle({tracks, ...props}) {
  if (!tracks) return null;
  return <Cycle title="The water cycle" {...props} tracks={tracks} stages={waterStages.map(stage => ({...stage, water: true}))} />;
}

export function TanStackQuery({tracks, ...props}) {
  if (!tracks) return null;
  return <Cycle title="TanStack Query for React" {...props} tracks={tracks} stages={queryStages} />;
}

export const msftDuration = msftStages.reduce((total, {id}) => total + (timing[id]?.durationInFrames ?? 0), 0);

export function MsftAnalysis() {
  return <Cycle title="Microsoft stock analysis · MSFT" tracks={timing} stages={msftStages} />;
}

export function CreatorVideo({tracks, title, scenes}) {
  if (!tracks || !scenes) return null;
  const colors = ['#dedcfb', '#d1eee9', '#ffe6c5', '#dceafb'];
  const moon = moonVisuals(title, scenes);
  const water = waterCycleScenes(title, scenes);
  const education = educationDiagram(title, scenes);
  const rainbow = title === 'How Do Rainbows Form?' && scenes.length === rainbowScenes.length &&
    scenes.every((scene, index) => scene.detail === rainbowScenes[index]);
  const stages = scenes.map((scene, index) => ({
    id: scene.id, title: scene.detail, color: colors[index % colors.length],
    detail: scene.detail, moon: moon[index], water, rainbow, education, visual: visualFor(scene),
  }));
  return <Cycle title={title} tracks={tracks} stages={stages} />;
}

function Cycle({tracks, title, details = {}, stages}) {
  let from = 0;
  return <AbsoluteFill>{stages.map((stage, index) => {
    const track = tracks[stage.id];
    const durationInFrames = track.durationInFrames;
    const scene = <Sequence key={stage.id} from={from} durationInFrames={durationInFrames}>
      <Stage stage={{...stage, detail: details[stage.id] ?? stage.detail}} index={index} track={track} title={title} stages={stages} />
    </Sequence>;
    from += durationInFrames;
    return scene;
  })}</AbsoluteFill>;
}
