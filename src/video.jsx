import React from 'react';
import {
  AbsoluteFill, Audio, Composition, Sequence, interpolate, registerRoot,
  staticFile, useCurrentFrame,
} from 'remotion';
import timing from './timing.json';
import {Butterfly, CreatorVideo, MsftAnalysis, msftDuration, TanStackQuery, WaterCycle, butterflyDuration} from './butterfly.jsx';

const fps = 30;
const mint = '#b6f875';
const ink = '#101d18';
const cream = '#f7f4e8';
const muted = '#a6bcaf';

const graphics = {
  intro: [
    ['principal', 'Starting balance', '$100'],
    ['interest', 'Year one interest', '+$10'],
    ['balance', 'End of year one', '$110'],
  ],
  growth: [
    ['base', 'New starting balance', '$110'],
    ['rate', 'Interest earned in year two', '+$11'],
    ['total', 'End of year two', '$121'],
  ],
  growthRevised: [
    ['base', 'New starting balance', '$110'],
    ['rate', 'Interest on the original $100', '+$10'],
    ['extra', 'Interest on last year’s $10', '+$1'],
    ['total', 'End of year two', '$121'],
  ],
  comparison: [
    ['simple', 'Simple interest', '$120'],
    ['compound', 'Compound interest', '$121'],
    ['difference', 'Interest on interest', '+$1'],
  ],
};

const titles = ['Start with $100', 'Grow the new balance', 'Compare the totals'];
const versions = {
  Explainer: ['intro', 'growth', 'comparison'],
  Revision: ['intro', 'growthRevised', 'comparison'],
};

function CueGraphic({type, index, label, value, age, active}) {
  const progress = interpolate(age, [0, 12], [0, 1], {extrapolateRight: 'clamp'});
  const accent = active ? mint : cream;
  return (
    <div style={{
      background: active ? '#263b2a' : '#192a22',
      border: `2px solid ${active ? mint : '#354a3f'}`,
      borderRadius: 26, padding: '23px 30px', minHeight: 110,
      display: 'flex', alignItems: 'center', gap: 22,
      transform: `translateY(${(1 - progress) * 12}px)`,
    }}>
      {type.startsWith('growth') && <span style={{
        color: ink, background: accent, borderRadius: '50%', width: 54, height: 54,
        display: 'grid', placeItems: 'center', fontSize: 27,
      }}>{index + 1}</span>}
      <div style={{flex: 1}}>
        <div style={{fontSize: 32, color: accent}}>{label}</div>
        {type === 'comparison' && index < 2 && <div style={{
          marginTop: 14, height: 12, borderRadius: 6, background: accent,
          width: `${progress * (index === 0 ? 96 : 100)}%`,
        }} />}
      </div>
      <strong style={{fontSize: 58, color: accent}}>{value}</strong>
    </div>
  );
}

function Scene({id, index}) {
  const frame = useCurrentFrame();
  const {audio, beats} = timing[id];
  const caption = beats.find((beat) => frame >= beat.startFrame && frame < beat.endFrame);
  const cued = beats.filter((beat) => frame >= beat.startFrame);
  const current = cued.at(-1)?.cue;

  return (
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 85% 8%, #2a482c 0%, #101d18 52%)',
      color: cream, fontFamily: 'Arial, sans-serif', padding: '148px 94px',
    }}>
      <Audio src={staticFile(audio)} />
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
        <div style={{fontSize: 32, color: mint, fontWeight: 700}}>Compound interest</div>
        <div style={{display: 'flex', gap: 9}}>
          {titles.map((title, position) => <div key={title} style={{
            width: 32, height: 8, borderRadius: 8, background: index === position ? mint : '#587163',
          }} />)}
        </div>
      </div>
      <h1 style={{fontSize: 110, lineHeight: 0.99, letterSpacing: -6, margin: '62px 0 72px'}}>
        {titles[index]}
      </h1>
      <div style={{display: 'grid', gap: 18}}>
        {graphics[id].map(([cue, label, value], position) => {
          const beat = cued.find((entry) => entry.cue === cue);
          if (!beat) return null;
          return <CueGraphic key={cue} type={id} index={position} label={label}
            value={value} age={frame - beat.startFrame} active={cue === current} />;
        })}
      </div>
      {caption && <div style={{
        position: 'absolute', left: 94, right: 94, bottom: 208, minHeight: 140,
        display: 'grid', placeItems: 'center', textAlign: 'center',
        padding: '20px 36px', background: '#0b1410', borderRadius: 24,
        border: '2px solid #34483b', color: cream, fontSize: 50, lineHeight: 1.2, fontWeight: 700,
      }}>{caption.caption}</div>}
      <div style={{position: 'absolute', left: 94, bottom: 125, color: muted, fontSize: 26}}>
        {index + 1} / {titles.length}
      </div>
    </AbsoluteFill>
  );
}

function Explainer({scenes}) {
  return <AbsoluteFill>
    {scenes.map((id, index) => {
      const from = scenes.slice(0, index).reduce((total, scene) => total + timing[scene].durationInFrames, 0);
      return <Sequence key={id} from={from} durationInFrames={timing[id].durationInFrames}>
        <Scene id={id} index={index} />
      </Sequence>;
    })}
  </AbsoluteFill>;
}

const measureLiveDuration = ({props}) => ({
  durationInFrames: props.tracks
    ? Object.values(props.tracks).reduce((total, track) => total + track.durationInFrames, 0)
    : butterflyDuration,
});

function Root() {
  return <>
    <Composition id="Butterfly" component={Butterfly} durationInFrames={butterflyDuration}
      fps={fps} width={1080} height={1920} />
    <Composition id="ButterflyLive" component={Butterfly} durationInFrames={butterflyDuration}
      fps={fps} width={1080} height={1920} calculateMetadata={measureLiveDuration} />
    <Composition id="WaterCycleLive" component={WaterCycle} durationInFrames={butterflyDuration}
      fps={fps} width={1080} height={1920} calculateMetadata={measureLiveDuration} />
    <Composition id="TanStackQueryLive" component={TanStackQuery} durationInFrames={butterflyDuration}
      fps={fps} width={1080} height={1920} calculateMetadata={measureLiveDuration} />
    {msftDuration > 0 && <Composition id="MsftAnalysis" component={MsftAnalysis}
      durationInFrames={msftDuration} fps={fps} width={1080} height={1920} />}
    <Composition id="CreatorVideo" component={CreatorVideo} durationInFrames={butterflyDuration}
      fps={fps} width={1080} height={1920} calculateMetadata={measureLiveDuration} />
    {Object.entries(versions).map(([id, scenes]) => <Composition
      key={id} id={id} component={Explainer} defaultProps={{scenes}}
      fps={fps} width={1080} height={1920}
      durationInFrames={scenes.reduce((total, scene) => total + timing[scene].durationInFrames, 0)}
    />)}
  </>;
}

registerRoot(Root);
