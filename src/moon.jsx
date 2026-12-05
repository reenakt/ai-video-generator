import React from 'react';
import {interpolate} from 'remotion';

const dark = '#263c61';
const light = '#fff0b1';

function MoonDisk({diameter, angle}) {
  const litWidth = Math.cos(angle);
  return <div style={{
    position: 'relative', width: diameter, height: diameter, flexShrink: 0,
    borderRadius: '50%', overflow: 'hidden', background: dark,
    border: '2px solid #c8d9ef', boxShadow: '0 0 36px #94b8f541',
    transform: `scaleX(${Math.sin(angle) < 0 ? -1 : 1})`,
  }}>
    <div style={{position: 'absolute', inset: '0 0 0 50%', background: light}} />
    <div style={{
      position: 'absolute', inset: 0, borderRadius: '50%', transform: `scaleX(${Math.abs(litWidth)})`,
      background: litWidth > 0 ? dark : light,
    }} />
    <div style={{position: 'absolute', inset: 0, background: 'radial-gradient(circle at 20% 31%, #5e718c4d 0 6%, transparent 7%), radial-gradient(circle at 65% 66%, #5e718c54 0 9%, transparent 10%), radial-gradient(circle at 49% 25%, #5e718c3d 0 4%, transparent 5%)'}} />
  </div>;
}

function Body({left, top, color, label, round = true}) {
  return <div style={{
    position: 'absolute', left, top, width: 150, transform: 'translate(-50%, -50%)',
    display: 'grid', justifyItems: 'center', alignContent: 'center', gap: 10,
  }}>
    <div style={{width: 82, height: 82, background: color, borderRadius: round ? '50%' : 12}} />
    <span style={{fontSize: 29}}>{label}</span>
  </div>;
}

export function MoonDiagram({index, frame, track}) {
  const lastFrame = track.beats.at(-1).endFrame;
  const secondCue = track.beats[1].startFrame;
  const movement = interpolate(frame, [0, lastFrame], [0, 1], {extrapolateRight: 'clamp'});
  const angle = 0.55 + movement * Math.PI * 1.8;
  const later = frame >= secondCue;
  return <div style={{
    width: '100%', height: 710, position: 'relative', overflow: 'hidden', borderRadius: 38,
    color: '#e5edfa', background: 'radial-gradient(ellipse at 50% 27%, #223c65, #0d1930 72%)',
    fontFamily: 'Arial, sans-serif',
  }}>
    {index === 0 && <>
      <div style={{position: 'absolute', top: 93, left: 0, width: '100%', display: 'grid', justifyItems: 'center'}}>
        <MoonDisk diameter={395} angle={angle} />
      </div>
      <p style={{position: 'absolute', bottom: 62, width: '100%', textAlign: 'center', fontSize: 42, margin: 0}}>
        {later ? 'Sunlight changes what we see' : 'The Moon we see from Earth'}
      </p>
    </>}
    {index === 1 && <>
      <div style={{position: 'absolute', left: 118, top: 100, width: 480, height: 440, border: '3px dashed #7793bc', borderRadius: '50%'}} />
      <Body left={358} top={345} label="Earth" color="radial-gradient(circle at 67% 33%, #82cea6 0 22%, #3977ba 24% 65%, #214979 85%)" />
      <Body left={775} top={345} label="Sun" color="radial-gradient(circle at 35% 30%, #fff6bb, #f2b539)" />
      <div style={{position: 'absolute', top: 225, right: 132, color: light, fontSize: 37}}>← Sunlight</div>
      <div style={{position: 'absolute', left: 358 + 240 * Math.cos(angle), top: 320 + 220 * Math.sin(angle), transform: 'translate(-50%, -50%)'}}>
        <MoonDisk diameter={98} angle={Math.PI / 2} />
        <div style={{textAlign: 'center', marginTop: 5, fontSize: 24}}>Moon</div>
      </div>
      <p style={{position: 'absolute', bottom: 53, width: '100%', textAlign: 'center', fontSize: 35, margin: 0}}>
        {later ? 'We see different amounts of the lit side' : 'View from above · not to scale'}
      </p>
    </>}
    {index === 2 && <>
      <div style={{
        position: 'absolute', inset: '80px 166px 156px 83px', clipPath: 'polygon(0 0, 100% 46%, 100% 58%, 0 100%)',
        background: 'linear-gradient(90deg, #f7d77f0a, #ffe79e66)', opacity: 0.9,
      }} />
      <Body left={747} top={355} label="Flashlight" round={false} color="linear-gradient(90deg, #fff1b0 0 19%, #6c91a9 20% 100%)" />
      <div style={{position: 'absolute', left: 244 + movement * 84, top: 172 + movement * 142}}>
        <MoonDisk diameter={192} angle={later ? angle : Math.PI / 2} />
      </div>
      <p style={{position: 'absolute', bottom: 57, width: '100%', textAlign: 'center', fontSize: 38, margin: 0}}>
        {later ? 'Move the ball to change your view' : 'Try it with a light and a ball'}
      </p>
    </>}
    {index === 3 && <>
      <div style={{position: 'absolute', top: 209, left: 34, right: 34, display: 'flex', justifyContent: 'space-around'}}>
        {[0.4, 1.3, 2.1, Math.PI].map((phase, i) => <div key={phase} style={{
          opacity: interpolate(movement * 5, [i, i + 0.7], [0.15, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
        }}><MoonDisk diameter={145} angle={phase} /></div>)}
      </div>
      <div style={{position: 'absolute', top: 405, left: 105, right: 105, height: 5, background: '#445d85', borderRadius: 5}}>
        <div style={{height: '100%', width: `${movement * 100}%`, background: light, borderRadius: 5}} />
      </div>
      <p style={{position: 'absolute', bottom: 79, width: '100%', textAlign: 'center', fontSize: 40, margin: 0}}>
        {later ? 'The pattern repeats as it orbits' : 'A round Moon in every phase'}
      </p>
    </>}
  </div>;
}
