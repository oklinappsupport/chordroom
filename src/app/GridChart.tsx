import { useEffect, useRef } from 'react';
import { formatChord, type GridSection } from '../engine';
import type { GridCursor } from './ChordKeypad';

const PER_ROW = 4;

/**
 * A section written as bars: four to a row, one slot per beat, with repeat signs and 1st/2nd endings.
 * Read-only unless `onCursor` is given (the editor), in which case tapping a slot moves the cursor.
 */
export function GridChart({ grid, cursor, onCursor, onOpen, playing }: {
  grid: GridSection;
  /** The beat being played right now (highlighted). */
  playing?: GridCursor | null;
  cursor?: GridCursor;
  onCursor?: (c: GridCursor) => void;
  /** Read-only chart that leaders can tap to open in the editor. */
  onOpen?: () => void;
}) {
  const editing = !!onCursor;
  const curRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { curRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [cursor?.bar, cursor?.slot]);

  const rows: number[][] = [];
  for (let i = 0; i < grid.bars.length; i += PER_ROW) rows.push(grid.bars.slice(i, i + PER_ROW).map((_, j) => i + j));

  return (
    <div className={'grid-chart' + (grid.width ? ` w-${grid.width}` : '') + (onOpen ? ' openable' : '')} data-time={grid.time}
      onClick={onOpen} role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined}
      onKeyDown={onOpen ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } } : undefined}
      aria-label={onOpen ? `Edit ${grid.label} bars` : undefined}>
      <div className="gc-label">{grid.label}<span className="gc-time">{grid.time}</span>{onOpen && <span className="gc-edit">✎ edit bars</span>}</div>
      {rows.map((row, ri) => (
        <div className="gc-row" key={ri}>
          {row.map(bi => {
            const b = grid.bars[bi];
            return (
              <div key={bi} className={'gc-bar' + (b.repeatStart ? ' rs' : '') + (b.repeatEnd ? ' re' : '') + (b.ending ? ' has-end' : '')}>
                {b.ending && <span className="gc-ending">{b.ending}.</span>}
                {b.label && <span className="gc-blabel">{b.label}</span>}
                {b.repeatEnd && b.repeatEnd > 2 ? <span className="gc-times">×{b.repeatEnd}</span> : null}
                <div className="gc-slots">
                  {b.slots.map((s, si) => {
                    const on = !!cursor && cursor.bar === bi && cursor.slot === si;
                    const text = s ? formatChord(s) : '';
                    const cls = 'gc-slot' + (on ? ' cur' : '') + (playing && playing.bar === bi && playing.slot === si ? ' now' : '') + (s ? ' has' : '') + (s?.root === 'N.C.' ? ' nc' : '');
                    return editing ? (
                      <button key={si} type="button" ref={on ? curRef : undefined} className={cls}
                        aria-label={`Bar ${bi + 1} beat ${si + 1}${text ? ': ' + text : ''}`} aria-current={on ? 'true' : undefined}
                        onMouseDown={e => e.preventDefault()} onClick={() => onCursor!({ bar: bi, slot: si })}>
                        {text || <i>·</i>}
                      </button>
                    ) : (
                      <span key={si} className={cls}>{text}</span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
