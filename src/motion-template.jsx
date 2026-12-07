import React from 'react';
import {interpolate} from 'remotion';

export function MotionTemplate({visual, track, frame}) {
  const {type, labels, values} = visual;
  const maximum = Math.max(1, ...(values ?? []));
  const isDiagram = type === 'diagram';
  const isComparison = type === 'comparison';
  return <div style={{
    minHeight: 710, display: 'grid', alignContent: 'center', gap: 25, padding: 42, borderRadius: 38,
    background: '#172137', color: '#eff7ff', fontFamily: 'Arial, sans-serif',
  }}>
    <div style={{display: isDiagram ? 'flex' : 'grid', alignItems: 'center', gap: 15}}>
      {labels.map((label, i) => {
        const start = i === 0 ? track.beats[0].startFrame : track.beats[1].startFrame + (i - 1) * 4;
        const progress = interpolate(frame, [start, start + 12], [0, 1], {
          extrapolateLeft: 'clamp', extrapolateRight: 'clamp',
        });
        return <div key={i} style={{
          display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1,
          visibility: frame >= start ? 'visible' : 'hidden',
          transform: `translateY(${20 * (1 - progress)}px)`,
        }}>
          {isDiagram && i > 0 && <span style={{fontSize: 40, color: '#a8e4d9'}}>→</span>}
          <div style={{
            flex: 1, minWidth: 0, overflowWrap: 'anywhere', padding: 20, borderRadius: 18,
            background: '#233958', border: '2px solid #52718d', fontSize: isDiagram ? 31 : 39,
          }}>
            {type === 'sequence' && <b style={{marginRight: 18, color: '#a8e4d9'}}>{i + 1}</b>}
            <span>{label}</span>
            {isComparison && <><strong style={{float: 'right'}}>{values[i]}</strong>
              <div style={{height: 18, background: '#a8e4d9', borderRadius: 9, marginTop: 12,
                width: `${progress * values[i] / maximum * 100}%`}} /></>}
          </div>
        </div>;
      })}
    </div>
  </div>;
}
