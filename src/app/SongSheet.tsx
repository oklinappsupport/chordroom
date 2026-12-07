import { GridChart } from './GridChart';
import { Fragment } from 'react';
import { chordSegs, lineBeats, type Line, type Segment, type Song } from '../engine';

/** Editor mode: which chord (offset null) or word (offset = where it starts in the piece) is selected. */
export interface EditSel { line: number; seg: number; offset: number | null }
export interface EditCtl {
  /** Beats per bar, and the length given to chords with no explicit length. */
  bpb: number;
  fallback: number;
  sel: EditSel | null;
  onChord: (line: number, seg: number) => void;
  onWord: (line: number, seg: number, offset: number) => void;
  /** Select a whole line (seg -1) to move, edit or delete it. */
  onLine: (line: number) => void;
}

/** Split a chord segment into word boxes so long lines can wrap without detaching chords. */
function boxes(seg: Segment): { chord: string | null; text: string; offset: number }[] {
  const words = seg.text.match(/\S+\s*|\s+/g) ?? [''];
  let offset = 0;
  return words.map((w, i) => {
    const b = { chord: i === 0 ? seg.chord : null, text: w, offset };
    offset += w.length;
    return b;
  });
}

const fmtBeats = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : n.toFixed(1));

function LyricLine({ line, li, nowSeg = -1, edit }: {
  line: Extract<Line, { type: 'lyric' }>;
  li: number;
  nowSeg?: number;
  edit?: EditCtl;
}) {
  const hasChords = line.segments.some(s => s.chord);
  if (!hasChords && !edit) return <div className="ln ln-plain">{line.segments.map(s => s.text).join('') || ' '}</div>;
  const chordOnly = hasChords && line.segments.every(s => !s.text.trim());
  // Instrumental lines like "| A // | Asus A |": bars and repeat marks sit in line with the chords, not under them.
  const inline = hasChords && !chordOnly && line.segments.every(s => /^[\s|/\-–.:()x\d]*$/i.test(s.text));

  // Editor: each chord's length, where every bar ends, and the line's total.
  const cs = chordSegs(line);
  const lb = edit ? lineBeats(line, edit.fallback) : [];
  const info = new Map<number, { beats: number; barEnd: boolean }>();
  let acc = 0;
  if (edit) cs.forEach((si, k) => {
    acc += lb[k];
    const r = acc / edit.bpb;
    info.set(si, { beats: lb[k], barEnd: Math.abs(r - Math.round(r)) < 0.001 });
  });
  const bars = edit ? acc / edit.bpb : 0;
  const whole = Math.abs(bars - Math.round(bars)) < 0.001;

  const els = line.segments.flatMap((seg, i) =>
    boxes(seg).map((b, j, arr) => {
      const chordHere = j === 0 && !!seg.chord;
      const sel = edit?.sel;
      const selChord = !!sel && sel.line === li && sel.seg === i && sel.offset === null && chordHere;
      const selWord = !!sel && sel.line === li && sel.seg === i && sel.offset !== null && sel.offset === b.offset && !chordHere;
      const inf = info.get(i);
      return (
        <span className={'seg' + (edit && inf?.barEnd && j === arr.length - 1 ? ' bar-end' : '')} key={`${i}-${j}`}>
          <span
            className={'ch' + (b.chord?.startsWith('(') ? ' paren' : '') + (i === nowSeg && j === 0 ? ' now' : '') + (selChord ? ' sel' : '') + (edit && chordHere ? ' editable' : '')}
            onClick={edit && chordHere ? () => edit.onChord(li, i) : undefined}
          >
            {b.chord ?? ''}
            {edit && chordHere && inf && <span className="bt">{fmtBeats(inf.beats)}</span>}
          </span>
          <span
            className={'tx' + (selWord ? ' sel-word' : '') + (edit ? ' editable' : '')}
            onClick={edit ? () => (chordHere ? edit.onChord(li, i) : edit.onWord(li, i, b.offset)) : undefined}
          >{b.text || ' '}</span>
        </span>
      );
    }),
  );

  return (
    <div className={'ln' + (chordOnly ? ' ln-chords-only' : '') + (inline ? ' ln-inline' : '') + (edit ? ' ln-edit' : '')}>
      {els}
      {edit && cs.length > 0 && (
        <span className={'line-total' + (whole ? '' : ' warn')} title="Length of this line">
          {whole ? `${bars} bar${bars === 1 ? '' : 's'}` : `${acc} beats ⚠`}
        </span>
      )}
    </div>
  );
}

export function SongSheet({ song, compactHeader = false, now = null, edit, onOpenGrid }: {
  song: Song;
  compactHeader?: boolean;
  /** The chord being played: line index and segment index in song.lines. */
  now?: { line: number; seg: number; bar?: number; slot?: number } | null;
  edit?: EditCtl;
  /** Leaders: tap a bar section to edit it. Gets the section's number among the song's grids. */
  onOpenGrid?: (n: number) => void;
}) {
  let gridN = -1;
  const Row: any = edit ? 'div' : Fragment;
  return (
    <article className={'sheet' + (edit ? ' sheet-edit' : '')}>
      {!compactHeader && (
        <header className="sheet-head">
          <h2>{song.title}</h2>
          <div className="sheet-meta">
            {song.artist && <span>{song.artist}</span>}
            {song.key && <span>Key <b>{song.key}</b></span>}
            {song.tempo && <span>{song.tempo} BPM</span>}
            {song.time && <span>{song.time}</span>}
            {song.capo && <span>Capo {song.capo}</span>}
          </div>
          {song.order && <div className="sheet-order" title="Play order">Order: <b>{song.order}</b></div>}
        </header>
      )}
      {song.lines.map((line, i) => (
        <Row key={i} {...(edit ? { className: 'lrow' + (edit.sel?.line === i ? ' sel' : '') } : {})}>
          {edit && <button className="lh" aria-label={`Select line ${i + 1}`} title="Select this line (move, edit text, delete)" onClick={() => edit.onLine(i)}>⋮</button>}
          {line.type === 'section' && <div className="sec">{line.label}</div>}
          {line.type === 'grid' && (() => { const n = ++gridN; return <GridChart grid={line.grid} playing={now && now.line === i && now.bar !== undefined ? { bar: now.bar, slot: now.slot ?? 0 } : null} onOpen={onOpenGrid ? () => onOpenGrid(n) : undefined} />; })()}
          {line.type === 'comment' && <div className="cmt">{line.text}</div>}
          {line.type === 'empty' && <div className="gap" />}
          {line.type === 'lyric' && <LyricLine line={line} li={i} nowSeg={now && now.line === i ? now.seg : -1} edit={edit} />}
        </Row>
      ))}
      {song.note && <div className="note">{song.note}</div>}
    </article>
  );
}
