import { GridChart } from './GridChart';
import { Fragment, useRef } from 'react';
import { chordSegs, lineBeats, moveChord, sectionBlocks, type ChordRef, type Line, type Segment, type Song, type TextRef } from '../engine';
import { beginDrag, DragOverlay } from './drag';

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
  /** A chord was dragged to another place in the words. */
  onMoveChord?: (from: ChordRef, to: TextRef) => void;
  /** Whole sections (blocks from sectionBlocks): move before block `to`, repeat, delete, add. */
  onSectionMove?: (from: number, to: number) => void;
  onSectionDuplicate?: (b: number) => void;
  onSectionDelete?: (b: number) => void;
  onAddSection?: () => void;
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
        <span className={'seg' + (edit && inf?.barEnd && j === arr.length - 1 ? ' bar-end' : '')} key={`${i}-${j}`}
          {...(edit ? { 'data-si': i, 'data-off': b.offset, 'data-len': b.text.length } : {})}>
          <span
            className={'ch' + (b.chord?.startsWith('(') ? ' paren' : '') + (i === nowSeg && j === 0 ? ' now' : '') + (selChord ? ' sel' : '') + (edit && chordHere ? ' editable' : '')}
            onClick={edit && chordHere ? () => edit.onChord(li, i) : undefined}
            title={edit && chordHere && edit.onMoveChord ? 'Tap to change · drag to move (touch: press and hold)' : undefined}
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
    <div className={'ln' + (chordOnly ? ' ln-chords-only' : '') + (inline ? ' ln-inline' : '') + (edit ? ' ln-edit' : '')} {...(edit ? { 'data-li': li } : {})}>
      {els}
      {edit && cs.length > 0 && (
        <span className={'line-total' + (whole ? '' : ' warn')} title="Length of this line">
          {whole ? `${bars} bar${bars === 1 ? '' : 's'}` : `${acc} beats ⚠`}
        </span>
      )}
    </div>
  );
}

/** Character offset in a text node nearest to x (between characters). */
function offsetAtX(node: Text, x: number): number {
  const len = node.length;
  const r = document.createRange();
  for (let i = 0; i < len; i++) {
    r.setStart(node, i);
    r.setEnd(node, i + 1);
    const b = r.getBoundingClientRect();
    if (x < b.left + b.width / 2) return i;
  }
  return len;
}

/** Screen x of the gap before character `off` of a text node. */
function xAtOffset(node: Text, off: number): number | null {
  const r = document.createRange();
  if (off < node.length) { r.setStart(node, off); r.setEnd(node, off + 1); return r.getBoundingClientRect().left; }
  if (node.length) { r.setStart(node, node.length - 1); r.setEnd(node, node.length); return r.getBoundingClientRect().right; }
  return null;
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
  const ref = useRef<HTMLElement>(null);
  const scroller = () => ref.current?.closest<HTMLElement>('.stage') ?? null;

  /** The place in the words under (x, y): a word box and a character offset in it, or the end of a line. */
  function hitText(x: number, y: number): { to: TextRef; caret: { left: number; top: number; width: number; height: number } } | null {
    const art = ref.current;
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!art || !el || !art.contains(el)) return null;
    const ln = el.closest<HTMLElement>('.ln[data-li]');
    if (!ln) return null;
    let seg = el.closest<HTMLElement>('.seg[data-si]');
    const segs = ln.querySelectorAll<HTMLElement>('.seg[data-si]');
    let atEnd = false;
    if (!seg) { seg = segs[segs.length - 1] ?? null; atEnd = true; } // beside the words: the end of the line
    if (!seg) return null;
    const len = Number(seg.dataset.len);
    const tx = seg.querySelector<HTMLElement>('.tx');
    const node = tx?.firstChild instanceof Text ? tx.firstChild : null;
    const sr = seg.getBoundingClientRect();
    const visible = !!tx && tx.getClientRects().length > 0 && !!node;
    let off = atEnd ? len : visible ? Math.min(offsetAtX(node!, x), len) : x < sr.left + sr.width / 2 ? 0 : len;
    const text = node?.data ?? '';
    while (off < len && /\s/.test(text[off])) off++; // never in front of a space: snap to the next word
    const cx = visible && len ? xAtOffset(node!, off) ?? sr.left : off ? sr.right : sr.left;
    return {
      to: { line: Number(ln.dataset.li), seg: Number(seg.dataset.si), offset: Number(seg.dataset.off) + off },
      caret: { left: cx - 1.5, top: sr.top, width: 3, height: sr.height },
    };
  }

  function chordDown(e: React.PointerEvent) {
    if (!edit?.onMoveChord) return;
    const ch = (e.target as HTMLElement).closest<HTMLElement>('.ch.editable');
    const segEl = ch?.closest<HTMLElement>('.seg[data-si]');
    const lnEl = ch?.closest<HTMLElement>('.ln[data-li]');
    if (!ch || !segEl || !lnEl) return;
    const from: ChordRef = { line: Number(lnEl.dataset.li), seg: Number(segEl.dataset.si) };
    const l = song.lines[from.line];
    const name = l?.type === 'lyric' ? l.segments[from.seg]?.chord ?? '' : '';
    const selected = edit.sel?.line === from.line && edit.sel.seg === from.seg && edit.sel.offset === null;
    const touch = e.pointerType === 'touch';
    let ov: DragOverlay | null = null;
    let target: TextRef | null = null;
    let ok = false;
    const move = edit.onMoveChord;
    beginDrag(e, {
      immediate: !touch || selected, // a selected chord can be dragged straight away; others need press-and-hold on touch
      scroller: scroller(),
      cb: {
        start: () => { ov = new DragOverlay(name, 'chord', 'caret'); ch.classList.add('drag-src'); },
        move: (x, y) => {
          const hy = touch ? y - 36 : y; // on touch, aim just above the finger so the words stay visible
          const hit = hitText(x, hy);
          target = hit?.to ?? null;
          ok = !!target && moveChord(song, from, target, edit.fallback).seg >= 0;
          ov?.ghostAt(x, hy - 6, ok || !target);
          ov?.markAt(hit?.caret ?? null, ok);
        },
        end: commit => {
          ov?.remove();
          ch.classList.remove('drag-src');
          if (commit && target && ok) move(from, target);
        },
      },
    });
  }

  function sectionDown(e: React.PointerEvent, bi: number, label: string) {
    const art = ref.current;
    const onMove = edit?.onSectionMove;
    if (!art || !onMove) return;
    let ov: DragOverlay | null = null;
    let pos = -1;
    const src = art.querySelector(`.sblock[data-b="${bi}"]`);
    beginDrag(e, {
      immediate: true,
      scroller: scroller(),
      cb: {
        start: () => { ov = new DragOverlay(label, 'section', 'line'); src?.classList.add('drag-src'); },
        move: (x, y) => {
          const els = Array.from(art.querySelectorAll<HTMLElement>('.sblock'));
          pos = els.length;
          for (let i = 0; i < els.length; i++) {
            const r = els[i].getBoundingClientRect();
            if (y < r.top + r.height / 2) { pos = i; break; }
          }
          const ar = art.getBoundingClientRect();
          const at = pos < els.length ? els[pos].getBoundingClientRect().top - 3 : els[els.length - 1].getBoundingClientRect().bottom + 1;
          const noop = pos === bi || pos === bi + 1;
          ov?.markAt({ left: ar.left, top: at, width: ar.width, height: 4 }, !noop);
          ov?.ghostAt(x, y - 10, !noop);
        },
        end: commit => {
          ov?.remove();
          src?.classList.remove('drag-src');
          if (commit && pos >= 0 && pos !== bi && pos !== bi + 1) onMove(bi, pos);
        },
      },
    });
  }

  let gridN = -1;
  const Row: any = edit ? 'div' : Fragment;
  const row = (line: Line, i: number) => {
    if (edit && line.type === 'section') return null; // shown in the section bar
    return (
      <Row key={i} {...(edit ? { className: 'lrow' + (edit.sel?.line === i ? ' sel' : '') } : {})}>
        {edit && <button className="lh" aria-label={`Select line ${i + 1}`} title="Select this line (move, edit text, delete)" onClick={() => edit.onLine(i)}>⋮</button>}
        {line.type === 'section' && <div className="sec">{line.label}</div>}
        {line.type === 'grid' && (() => { const n = ++gridN; return <GridChart grid={line.grid} playing={now && now.line === i && now.bar !== undefined ? { bar: now.bar, slot: now.slot ?? 0 } : null} onOpen={onOpenGrid ? () => onOpenGrid(n) : undefined} />; })()}
        {line.type === 'comment' && <div className="cmt">{line.text}</div>}
        {line.type === 'empty' && <div className="gap" />}
        {line.type === 'lyric' && <LyricLine line={line} li={i} nowSeg={now && now.line === i ? now.seg : -1} edit={edit} />}
      </Row>
    );
  };

  const blocks = edit ? sectionBlocks(song) : [];
  return (
    <article className={'sheet' + (edit ? ' sheet-edit' : '')} ref={ref} onPointerDown={edit?.onMoveChord ? chordDown : undefined}>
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
      {!edit && song.lines.map(row)}
      {edit && blocks.map((b, bi) => {
        const label = b.label ?? '';
        const shown = b.kind === 'grid' ? `Bars · ${label}` : label;
        const selected = edit.sel?.line === b.start;
        return (
          <div className={'sblock sblock-' + b.kind} data-b={bi} key={`${b.start}-${bi}`}>
            {b.kind !== 'start' && (
              <div className={'sec-bar' + (selected ? ' sel' : '')}>
                {edit.onSectionMove && (
                  <button className="sec-grip" aria-label={`Move section “${label}” (drag, or arrow keys)`} title="Drag to move this whole section"
                    onPointerDown={e => sectionDown(e, bi, label)}
                    onKeyDown={e => {
                      if (e.key === 'ArrowUp' && bi > 0) { e.preventDefault(); edit.onSectionMove!(bi, bi - 1); }
                      if (e.key === 'ArrowDown' && bi < blocks.length - 1) { e.preventDefault(); edit.onSectionMove!(bi, bi + 2); }
                    }}
                  >⠿</button>
                )}
                <button className="sec-name" title={b.kind === 'section' ? 'Select this label (rename it with ✎ Line text)' : 'Select this bar section'} onClick={() => edit.onLine(b.start)}>{shown || 'Section'}</button>
                <span className="spacer" />
                {edit.onSectionDuplicate && <button className="sec-tool" title="Repeat: add a copy of this section right after it" aria-label={`Repeat section “${label}”`} onClick={() => edit.onSectionDuplicate!(bi)}>⧉<span className="sec-tool-t"> Repeat</span></button>}
                {edit.onSectionDelete && <button className="sec-tool danger" title="Delete this whole section" aria-label={`Delete section “${label}”`} onClick={() => edit.onSectionDelete!(bi)}>🗑</button>}
              </div>
            )}
            {song.lines.slice(b.start, b.end).map((line, k) => row(line, b.start + k))}
          </div>
        );
      })}
      {edit?.onAddSection && <button className="add-sec-end" onClick={edit.onAddSection}>＋ Add section</button>}
      {song.note && <div className="note">{song.note}</div>}
    </article>
  );
}
