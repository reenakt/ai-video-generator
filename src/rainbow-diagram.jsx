import React from 'react';
import {interpolate} from 'remotion';

const colors = ['#ff625e', '#ffac54', '#ffe87d', '#7fe0a3', '#72bbff', '#b99cff'];
export const rainbowScenes = ['Sunlight meets rain', 'Inside one drop', 'Light splits into color', 'Where to look'];

function Arc({progress}) {
  return colors.map((color, i) => {
    const radius = 325 - i * 16;
    return <path key={color} d={`M${460 - radius} 633a${radius} ${radius} 0 0 1 ${radius * 2} 0`}
      pathLength="1" strokeDasharray="1" strokeDashoffset={1 - progress}
      stroke={color} strokeWidth="16" fill="none" />;
  });
}

export function RainbowDiagram({index, frame, track}) {
  const cue = track.beats[1].startFrame;
  const reveal = interpolate(frame, [cue, cue + 30], [0, 1], {
    extrapolateLeft: 'clamp', extrapolateRight: 'clamp',
  });
  const early = Math.min(frame / 40, 1);
  const landscape = index === 0 || index === 3;
  return <svg viewBox="0 0 920 805" role="img" aria-label={rainbowScenes[index]}
    style={{display: 'block', width: '100%', borderRadius: 42, background: '#132840'}}>
    <defs>
      <linearGradient id="rainbow-sky" x2="0%" y2="100%">
        <stop stopColor="#142644" /><stop offset="1" stopColor="#568591" />
      </linearGradient>
      <radialGradient id="rainbow-drop">
        <stop stopColor="#284d76" /><stop offset="1" stopColor="#467dab" />
      </radialGradient>
    </defs>
    <rect width="920" height="805" fill="url(#rainbow-sky)" />
    {landscape ? <>
      <path d="M0 650L161 499l122 104 162-154 215 170 91-65 169 112v139H0z" fill="#26455d" />
      <path d="M0 715Q180 631 344 708T677 708Q782 659 920 700v105H0z" fill="#1c4645" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map(i => {
        const fall = (frame * 3 + i * 47) % 260;
        return <path key={i} d={`M${150 + i * 83} ${278 + fall}l-10 28`}
          stroke="#bde7f9" strokeWidth="6" strokeLinecap="round" opacity=".43" />;
      })}
      <Arc progress={index === 0 ? Math.max(early * 0.32, reveal) : reveal} />
      {index === 3 && <>
        <circle cx="460" cy="704" r="18" fill="#f6f3df" />
        <path d="M429 769q31-84 62 0" fill="#f6f3df" />
        <text x="460" y="225" textAnchor="middle" fill="#fff0bb" fontSize="40" fontFamily="Arial">Rain in front of you</text>
        <text x="460" y="295" textAnchor="middle" fill="#fff0bb" fontSize="34" fontFamily="Arial"
          opacity={early}>Sun behind you</text>
      </>}
    </> : <>
      <circle cx="470" cy="420" r="237" fill="url(#rainbow-drop)" stroke="#9ee1fd" strokeWidth="6" />
      <path d="M95 285H275L687 332" fill="none" stroke="#fff4c4" strokeWidth="12"
        strokeLinejoin="round" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - early} />
      {index === 1 ? <path d="M687 332L347 622" fill="none" stroke="#fff4c4" strokeWidth="12" strokeLinecap="round"
        pathLength="1" strokeDasharray="1" strokeDashoffset={1 - reveal} />
        : <>
          <path d="M687 332L347 622" fill="none" stroke="#fff4c4" strokeWidth="12" strokeLinecap="round" />
          {colors.map((color, i) => <path key={color} d={`M347 622L${70 + i * 16} ${690 + i * 10}`} fill="none"
            stroke={color} strokeWidth="8" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - reveal} />)}
        </>}
      <circle cx="687" cy="332" r={11 + reveal * 5} fill="#fff4c4" />
      <text x="460" y="112" textAnchor="middle" fill="#e8f5ff" fontSize="36" fontFamily="Arial">A ray of light, magnified</text>
    </>}
  </svg>;
}
