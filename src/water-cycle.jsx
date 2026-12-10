import React from 'react';
import {interpolate} from 'remotion';

const scenes = ['evaporation', 'condensation', 'precipitation', 'collection'];
const offsets = [0, 1, 2, 3, 4, 5, 6];
const ease = (frame, start, duration) => interpolate(frame, [start, start + duration], [0, 1], {
  extrapolateLeft: 'clamp', extrapolateRight: 'clamp',
});

export function waterCycleScenes(title, storyboard) {
  return /\b(water cycle|where does rain go)\b/iu.test(title) && storyboard.length === scenes.length &&
    scenes.every((scene, index) => storyboard[index].detail.trim().toLowerCase() === scene);
}

export function WaterCycleDiagram({index, frame, track}) {
  const secondCue = track.beats[1].startFrame;
  const action = ease(frame, secondCue, 24);
  const moving = Math.max(0, frame - secondCue);
  const isVapor = index === 0;
  const isCloud = index === 1;
  const isRain = index === 2;
  const isRunoff = index === 3;
  const sun = isVapor || isRunoff;
  const cloud = isCloud || isRain;
  const cloudGrowth = isCloud ? 0.48 + action * 0.52 : 1;
  const surface = isVapor ? 608 + action * 32 : 608;

  return <svg viewBox="0 0 920 870" role="img" aria-label={scenes[index]} style={{
    display: 'block', width: '100%', height: 'auto', borderRadius: 42, background: '#173753',
  }}>
    <defs>
      <linearGradient id="water-sky" x2="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor={isRain ? '#152941' : '#18446b'} />
        <stop offset="1" stopColor={sun ? '#e3b687' : '#70aab9'} />
      </linearGradient>
      <linearGradient id="water-lake" x2="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor="#7ddce9" /><stop offset="1" stopColor="#186795" />
      </linearGradient>
      <radialGradient id="water-sun">
        <stop stopColor="#fff6ca" /><stop offset="1" stopColor="#ffc469" />
      </radialGradient>
    </defs>
    <rect width="920" height="870" fill="url(#water-sky)" />
    {sun && <g opacity={isRunoff ? 0.45 + 0.55 * action : 1}>
      <circle cx="721" cy="175" r={122 + Math.sin(frame / 24) * 8} fill="#ffdb8b" opacity=".18" />
      <circle cx="721" cy="175" r="82" fill="url(#water-sun)" />
    </g>}
    <path d="M0 533L152 333 239 441 362 275 578 537 669 405 920 596V870H0Z" fill="#52738b" />
    <path d="M252 411l110-136 120 145-96-42-35 19-34-29z" fill="#c7e1df" />
    <path d="M0 579Q154 489 301 571T565 566Q743 488 920 594V870H0Z" fill="#507e73" />
    <path d="M0 628Q167 537 329 627Q471 681 588 612Q745 527 920 622V870H0Z" fill="#285552" />
    <path d={`M0 ${surface + 85}Q181 ${surface - 49} 359 ${surface + 42}T699 ${surface + 75}Q822 ${surface + 50} 920 ${surface + 106}V870H0Z`} fill="url(#water-lake)" />
    {offsets.map(i => <path key={i} d={`M${37 + i * 132} ${746 + i % 3 * 28}q48 ${-9 + Math.sin(frame / 17 + i) * 5} 96 0`}
      fill="none" stroke="#e2fbff" strokeWidth="4" opacity=".38" strokeLinecap="round" />)}
    {isVapor && offsets.map(i => {
      const progress = ((moving + i * 18) % 115) / 115;
      return <circle key={i} cx={280 + i * 41 + Math.sin(progress * 6 + i) * 15} cy={630 - progress * 362}
        r={9 + progress * 13} fill="#ecfbff" opacity={Math.sin(Math.PI * progress) * action * 0.78} />;
    })}
    {cloud && <g transform={`translate(${Math.sin(frame / 33) * 12} 0)`}>
      {[[-178, 33, 68], [-84, -9, 99], [28, -39, 116], [145, 13, 88], [229, 53, 55]].map(([x, y, r]) =>
        <circle key={x} cx={454 + x * cloudGrowth} cy={226 + y} r={r * cloudGrowth}
          fill={isRain ? '#a9c5d6' : '#e8f7f6'} />)}
      {isCloud && offsets.map(i => <circle key={i}
        cx={180 + i * 83} cy={485 - ease(frame, secondCue + i * 3, 56) * 256} r="12"
        fill="#c6f6ff" opacity={0.8 * (1 - ease(frame, secondCue + 44 + i * 3, 18))} />)}
    </g>}
    {isRain && offsets.map(i => {
      const fall = (moving * 7 + i * 71) % 430;
      const x = 244 + i * 69 - fall * 0.13;
      return <path key={i} d={`M${x} ${282 + fall}l-12 36`} stroke="#caf8ff"
        strokeWidth={6 + i % 3 * 2} strokeLinecap="round" opacity={action * 0.83} />;
    })}
    {isRunoff && <>
      <path d="M688 498C620 518 683 561 566 583S469 642 438 707" fill="none" stroke="#123f51" strokeWidth="33" opacity=".5" />
      <path d="M688 498C620 518 683 561 566 583S469 642 438 707" fill="none" stroke="#80deea" strokeWidth="21"
        strokeDasharray="25 12" strokeDashoffset={-frame * 1.5} strokeLinecap="round" />
      <path d="M486 578C486 481 525 399 588 351m-44 6 44-6-9 43" fill="none" stroke="#ffdfa0"
        strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" opacity={action} />
    </>}
  </svg>;
}
