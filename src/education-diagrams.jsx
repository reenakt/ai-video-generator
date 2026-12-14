import React from 'react';
import {interpolate} from 'remotion';

const blue = '#77d5ff';
const warm = '#ffd387';
const ink = '#ecf7ff';
const spectrum = ['#ff7d75', '#ffbd78', '#ffe799', '#a4dda4', blue, '#b7a4f5'];
const phases = {
  'Why Is the Sky Blue?': ['A mix of colors', 'Light meets air', 'Blue from all directions', 'A red sunset'],
  'What Causes the Seasons?': ['Earth has a tilt', 'Tilt toward the Sun', 'Tilt away from the Sun', 'Opposite seasons'],
  'How Does a Compass Find North?': ['A needle that turns', 'Earth has a magnetic field', 'Two kinds of north', 'Finding your bearing'],
};

export function educationDiagram(title, scenes) {
  const labels = phases[title];
  return labels?.length === scenes.length && labels.every((label, index) => label === scenes[index].detail) ? title : null;
}

function Note({children}) {
  return <text x="460" y="739" fill={ink} textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="35">{children}</text>;
}

function Sun({x, y, r = 64}) {
  return <g><circle cx={x} cy={y} r={r * 1.32} fill={warm} opacity=".16" />
    <circle cx={x} cy={y} r={r} fill="#ffe6a3" /></g>;
}

function Ray({d, color = ink, progress = 1, width = 8}) {
  return <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round"
    pathLength="1" strokeDasharray="1" strokeDashoffset={1 - progress} />;
}

function Sky({index, frame, cue, progress}) {
  if (index === 0) {
    return <><Sun x={140} y={390} r={71} />
      <Ray d="M232 390h190" color="#fff3cb" width={15} />
      <path d="M422 310l112 80-112 80z" fill="#aee4ff" fillOpacity=".3" stroke={blue} strokeWidth="4" />
      {spectrum.map((color, i) => <Ray key={color} d={`M525 390L806 ${268 + i * 49}`} color={color} progress={progress} />)}
      <Note>{frame >= cue ? 'White light contains many colors' : 'Light from the Sun'}</Note></>;
  }
  if (index === 1) {
    return <><Ray d="M105 380H440" color={warm} width={12} />
      <circle cx="455" cy="380" r={30 + 9 * Math.sin(frame / 12)} fill={blue} opacity=".8" />
      <Ray d="M475 380H805" color="#ff9b77" progress={progress} width={11} />
      {[-2.4, -1.6, -.8, .52, 1.46, 2.28].map(angle => <Ray key={angle}
        d={`M455 380L${455 + 201 * Math.cos(angle)} ${380 + 201 * Math.sin(angle)}`} color={blue} progress={progress} />)}
      <Note>{frame >= cue ? 'Shorter blue waves scatter more' : 'Sunlight reaches air molecules'}</Note></>;
  }
  const sunset = index === 3;
  return <><path d="M0 654Q460 304 920 654V805H0Z" fill={sunset ? '#5a493c' : '#22596d'} />
    <path d="M0 565Q460 218 920 565" fill="none" stroke={blue} strokeWidth="75" opacity=".25" />
    {sunset ? <>
      <Sun x={133} y={519} r={50} /><Ray d="M191 518Q383 477 713 586" color="#ff9f6e" width={15} progress={progress} />
      {[0, 1, 2, 3].map(i => <Ray key={i} d={`M${285 + i * 87} 507l${-38 + i * 30} -133`} color={blue} progress={progress} />)}
    </> : [0, 1, 2, 3, 4].map(i => <Ray key={i} d={`M${120 + i * 142} ${468 - Math.sin(i / 4 * Math.PI) * 103}L460 590`}
      color={blue} progress={progress} />)}
    <circle cx={sunset ? 721 : 460} cy="602" r="22" fill={ink} />
    <Note>{sunset ? 'A longer path through the air' : 'Blue light arrives from across the sky'}</Note></>;
}

function Globe({x, y, r, lightFromLeft, progress}) {
  return <g transform={`translate(${x} ${y})`}>
    <circle r={r} fill="#368fba" stroke="#b5eaff" strokeWidth="6" />
    <path d={`M${-r * .71} ${-r * .34}Q${-r * .25} ${-r * .72} 0 ${-r * .4}T${r * .69} ${-r * .42}
      Q${r * .8} ${r * .04} ${r * .2} ${r * .26}T${-r * .42} ${r * .61}Z`} fill="#79c5a1" />
    <path d={`M0 ${-r}A${r} ${r} 0 0 ${lightFromLeft ? 0 : 1} 0 ${r}Z`}
      fill="#ffe389" opacity={.13 + progress * .29} />
    <line x1={-r * .45} y1={r * 1.13} x2={r * .45} y2={-r * 1.13} stroke={ink} strokeWidth="6" strokeDasharray="12 9" />
    <text x={r * .48} y={-r * 1.2} fill={ink} fontFamily="Arial" textAnchor="middle" fontSize="33">N</text>
  </g>;
}

function Seasons({index, progress}) {
  if (index === 0) {
    const angle = 0.4 + progress * 2.6;
    return <><ellipse cx="460" cy="406" rx="286" ry="172" stroke="#79a9cb" strokeWidth="4" fill="none" strokeDasharray="13 11" />
      <Sun x={460} y={406} r={93} />
      <Globe x={460 + 286 * Math.cos(angle)} y={406 + 172 * Math.sin(angle)} r={78}
        lightFromLeft={Math.cos(angle) > 0} progress={progress} />
      <Note>Earth’s axis keeps its tilt as Earth orbits</Note></>;
  }
  if (index === 3) {
    return <>
      <text x="460" y="121" textAnchor="middle" fill={ink} fontFamily="Arial" fontSize="38">Six months apart</text>
      <Sun x={460} y={370} r={76} />
      {[329, 370, 411].map(y => <g key={y}>
        <Ray d={`M355 ${y}H320`} color={warm} progress={progress} />
        <Ray d={`M565 ${y}H600`} color={warm} progress={progress} />
      </g>)}
      <Globe x={222} y={370} r={89} lightFromLeft={false} progress={progress} />
      <Globe x={698} y={370} r={89} lightFromLeft={true} progress={progress} />
      <g fontFamily="Arial" textAnchor="middle" fontSize="32" opacity={.62 + .38 * progress}>
        <text x="222" y="568" fill={warm}>North: summer</text>
        <text x="222" y="620" fill={blue}>South: winter</text>
        <text x="698" y="568" fill={blue}>North: winter</text>
        <text x="698" y="620" fill={warm}>South: summer</text>
      </g>
      <Note>Same tilt, opposite seasons</Note>
    </>;
  }
  const summer = index === 1;
  const sunX = summer ? 775 : 145;
  const x = summer ? 406 : 514;
  return <><Sun x={sunX} y={382} />
    {[0, 1, 2].map(i => <Ray key={i} d={`M${sunX + (summer ? -84 : 84)} ${317 + i * 58}H${x + (summer ? 129 : -129)}`}
      color={warm} progress={progress} />)}
    <Globe x={x} y={382} r={124} lightFromLeft={!summer} progress={progress} />
    <text x="460" y="612" textAnchor="middle" fill={warm} fontFamily="Arial" fontSize="38">
      {summer ? 'Northern summer' : 'Northern winter'}
    </text>
    <Note>{summer ? 'More direct sunlight and longer days' : 'Less direct sunlight and shorter days'}</Note></>;
}

function Compass({index, progress}) {
  const angle = index === 0 ? -96 * (1 - progress) : index === 1 ? 54 - 33 * progress : index === 2 ? 28 * progress : 28;
  return <>
    {[-1, 1].map(side => <path key={side} d={`M460 116C${460 + side * 503} 95 ${460 + side * 503} 676 460 671`}
      fill="none" stroke="#7fc6ca" strokeWidth="5" strokeDasharray="14 15" opacity={index === 1 ? .28 + progress * .5 : .2} />)}
    <circle cx="460" cy="395" r="208" fill="#162c4c" stroke="#a6cbe1" strokeWidth="6" />
    <circle cx="460" cy="395" r="185" fill="none" stroke="#698eae" strokeWidth="4" strokeDasharray="3 15" />
    {['N', 'E', 'S', 'W'].map((letter, i) => <text key={letter} x={460 + 236 * Math.sin(i * Math.PI / 2)}
      y={406 - 236 * Math.cos(i * Math.PI / 2)} textAnchor="middle" fill={ink} fontFamily="Arial" fontSize="38">{letter}</text>)}
    {index >= 2 && <Ray d="M460 398V235" color={warm} width={5} />}
    <g transform={`rotate(${angle} 460 395)`}>
      <path d="M460 249L496 395H424Z" fill="#ff8576" />
      <path d="M460 541L496 395H424Z" fill="#a8e4ef" />
      <circle cx="460" cy="395" r="13" fill={ink} />
    </g>
    {index >= 2 && <path d="M460 315A80 80 0 0 1 498 325" fill="none" stroke={warm} strokeWidth="6" opacity={progress} />}
    {index >= 2 && <g fontFamily="Arial" fontSize="29" textAnchor="middle" opacity={.45 + .55 * progress}>
      <text x="260" y="652" fill={warm}>True north</text>
      <text x="675" y="652" fill="#ff8576">Magnetic north</text>
    </g>}
    <Note>{['A magnet free to turn', 'The needle aligns with the local field', 'Magnetic north and true north', 'Adjust using your local declination'][index]}</Note>
  </>;
}

export function EducationDiagram({topic, index, frame, track}) {
  const cue = track.beats[1].startFrame;
  const progress = interpolate(frame, [cue, cue + 38], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const Art = topic === 'Why Is the Sky Blue?' ? Sky : topic === 'What Causes the Seasons?' ? Seasons : Compass;
  return <svg viewBox="0 0 920 805" role="img" aria-label={phases[topic][index]} style={{
    display: 'block', width: '100%', borderRadius: 42, background: 'radial-gradient(ellipse at 55% 50%, #274661, #111e35)',
  }}>
    <Art index={index} frame={frame} cue={cue} progress={progress} />
  </svg>;
}
