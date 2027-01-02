import { GridChart } from './GridChart';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { chordSegs, lineBeats, lineWords, moveChord, sectionBlocks, setLineWords, type ChordRef, type Line, type Segment, type Song, type TextRef } from '../engine';
import { beginDrag, DragOverlay } from './drag';

/**
 * What is selected in the editor:
 * - chord: an existing chord (change it, its length, move the words under it)
 * - add:   an empty chord position; `at` is a character position in the line's words, -1 = in front of the words
 * - line:  a whole line (move, delete, add lines)
 * - text:  the line's words (or a label / note) are being typed; `fresh` = select all (a just-added line)
 */
export type EditSel =
  | { kind: 'chord'; line: number; seg: number }
  | { kind: 'add'; line: number; at: number; afterSeg?: number }
  /** One line, or all lines from `line` to `to`; while `more` is on, tapping another line sets `to`. */
  | { kind: 'line'; line: number; to?: number; more?: boolean }
  | { kind: 'text'; line: number; fresh?: boolean; at?: number };

export interface EditCtl {
  /** Beats per bar, and the length given to chords with no explicit length. */
  bpb: number;
  fallback: number;
  sel: EditSel | null;
  onChord: (line: number, seg: number) => void;
  /** Tap directly on a floating alternate chord above a chord. */
  onAltChord?: (line: number, seg: number) => void;
  /** Tap on an empty chord position. */
  onAdd: (line: number, at: number) => void;
  /** Select a whole line (the ⋮ handle); `extend` (Shift) selects everything up to it. */
  onLine: (line: number, extend?: boolean) => void;
  /** Start typing a line's words, a section label or a note; `at` = where to put the cursor. */
  onText: (line: number, at?: number) => void;
  onTextSave: (line: number, text: string) => void;
  /** Enter in the middle of a line's words: save them and break the line at the cursor. */
  onTextSplit?: (line: number, text: string, caret: number) => void;
  onTextCancel: () => void;
  /** Remove one line (the ✕ on a note). */
  onDeleteLine?: (line: number) => void;
  /** A chord was dragged to another place in the words (seg -1 = in front of the words). */
  onMoveChord?: (from: ChordRef, to: TextRef) => void;
  /** Whole sections (blocks from sectionBlocks): move before block `to`, repeat, delete, add. */
  onSectionMove?: (from: number, to: number) => void;
  onSectionDuplicate?: (b: number) => void;
  onSectionDelete?: (b: number) => void;
  /** `at` = the line index to add at; left out, the picker offers the usual places. */
  onAddSection?: (at?: number) => void;
  /** Append a plain lyric line straight after the last line of the song. */
  onAddLineEnd?: () => void;
}

// Chinese, Japanese and Korean text has no spaces: every character is its own box, so a long line can wrap
// anywhere (closing punctuation stays with the character before it).
const CJK = '\\u2e80-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\uff00-\\uffef';
const CLOSE = '，。！？；：、」』）》〉…,.!?;:';
const TOKEN = new RegExp(`[${CJK}][${CLOSE}\\s]*|[^\\s${CJK}]+\\s*|\\s+`, 'g');
const CJK_START = new RegExp(`^[${CJK}]`);
const CJK_END = new RegExp(`[${CJK}]$`);

/** Split a chord segment into word boxes so long lines can wrap without detaching chords. */
function boxes(seg: Segment): { chord: string | null; text: string; offset: number }[] {
  const words = seg.text.match(TOKEN) ?? [''];
  // the chord sits over as many CJK characters as it is wide, so it does not push the next character away
  if (seg.chord && CJK_START.test(words[0])) {
    const k = Math.ceil(seg.chord.length * 0.52 + 0.25);
    while (words.length > 1 && Array.from(words[0]).length < k && CJK_START.test(words[1]) && !/\s$/.test(words[0])) words.splice(0, 2, words[0] + words[1]);
  }
  let offset = 0;
  return words.map((w, i) => {
    const b = { chord: i === 0 ? seg.chord : null, text: w, offset };
    offset += w.length;
    return b;
  });
}

const fmtBeats = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : n.toFixed(1));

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

/** A one-line text field in place of a line: Enter or leaving the field saves, Escape cancels. */
function LineInput({ value, fresh, at, label, className = '', onType, onScroll, onSave, onSplit, onCancel }: {
  value: string; fresh?: boolean; at?: number; label: string; className?: string;
  /** Every keystroke (for a live preview). */
  onType?: (v: string) => void;
  /** How far a long line has scrolled sideways inside the field. */
  onScroll?: (left: number) => void;
  onSave: (v: string) => void; onCancel: () => void;
  /** Shift+Enter with the cursor inside the words (not at the very start or end). */
  onSplit?: (v: string, caret: number) => void;
}) {
  const [v, setV] = useState(value);
  const done = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const caret = Math.min(at ?? el.value.length, el.value.length);
    if (fresh) el.select(); else el.setSelectionRange(caret, caret);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save) onSave(v); else onCancel();
  };
  const scrolled = () => { if (onScroll) requestAnimationFrame(() => ref.current && onScroll(ref.current.scrollLeft)); };
  return (
    <input ref={ref} onScroll={scrolled} onSelect={scrolled} onKeyUp={scrolled} className={'line-in ' + className} value={v} aria-label={label} spellCheck={false} autoCorrect="off"
      enterKeyHint="done" onChange={e => { setV(e.target.value); onType?.(e.target.value); }} onBlur={() => finish(true)}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const caret = e.currentTarget.selectionStart ?? v.length;
          if (e.shiftKey && onSplit && caret > 0 && caret < v.length && caret === e.currentTarget.selectionEnd) {
            if (done.current) return;
            done.current = true;
            onSplit(v, caret);
          } else finish(true);
        }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      }} />
  );
}

/**
 * Spaces after a chord's words that the chord itself would cover, because the words are narrower than it.
 * The one space between two words is not room, unless only chords follow.
 */
function hiddenRoom(line: Extract<Line, { type: 'lyric' }>, i: number, text: string, soleBox: boolean): number {
  const chord = line.segments[i].chord;
  const words = text.trimEnd();
  const trailing = text.length - words.length;
  if (!soleBox || !chord || !trailing) return 0;
  const width = Array.from(words).reduce((n, c) => n + (c.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);
  if (width > chord.length) return 0;
  const moreWords = !!line.segments[i + 1]?.text.trim();
  return moreWords && !CJK_END.test(words) ? trailing - 1 : trailing;
}

let ruler: CanvasRenderingContext2D | null | undefined;
let rulerFont = '';
/** Width of `text` in the app's font, in em. */
function emWidth(text: string, bold: boolean): number {
  if (ruler === undefined) {
    ruler = document.createElement('canvas').getContext('2d');
    rulerFont = getComputedStyle(document.body).fontFamily || 'sans-serif';
  }
  if (!ruler) return text.length * 0.55;
  ruler.font = `${bold ? 700 : 400} 100px ${rulerFont}`;
  return ruler.measureText(text).width / 100;
}

/**
 * Visual text for a chord when consecutive parenthesized chords sit next to each other with only spaces
 * between them: `(Am/F#)` `(Bm/G#)` `(Cm/A)` displays cleanly as `(Am/F#` `Bm/G#` `Cm/A)` while staying
 * individually stored and editable.
 */
function displayChordParen(line: Extract<Line, { type: 'lyric' }>, i: number, chord: string): string {
  const isP = (c: string | null | undefined) => !!c && c.length > 2 && c[0] === '(' && c[c.length - 1] === ')';
  if (!isP(chord)) return chord;
  const segs = line.segments;
  const prevSeg = segs[i - 1];
  const nextSeg = segs[i + 1];
  const joinPrev = !!prevSeg && isP(prevSeg.chord) && !prevSeg.text.trim();
  const joinNext = !!nextSeg && isP(nextSeg.chord) && !segs[i].text.trim();
  let out = chord;
  if (joinPrev && out[0] === '(') out = out.slice(1);
  if (joinNext && out[out.length - 1] === ')') out = out.slice(0, -1);
  return out;
}

/**
 * A word with chords inside it ("abl[D/F#]e") is drawn unbroken: each chord starts above its letter, or just
 * after the chord before it when that one is still in the way. `shift` = how far each chord moves right and
 * `over` = how far the last one sticks out past the word (room to leave after it), both in em of the words.
 */
function placeChords(pieces: { text: string; chord: string | null; alt?: string; altTag?: string }[], editing: boolean) {
  let x = 0, end = 0;
  const shift = pieces.map(p => {
    let by = 0;
    if (p.chord) {
      const size = p.chord.startsWith('(') ? 0.72 : 0.86;
      const at = Math.max(x, end);
      by = (at - x) / size;
      const altTxt = p.alt ? (p.altTag ? `${p.altTag} ${p.alt}` : p.alt) : '';
      const altW = altTxt ? emWidth(altTxt, true) * size * 0.8 : 0;
      const mainW = emWidth(p.chord, true) * size + (editing ? 0.55 : 0);
      end = at + Math.max(mainW, altW) + 0.3; // editor: the beats beside the name
    }
    x += emWidth(p.text, false);
    return by;
  });
  return { shift, over: Math.max(0, end - 0.3 - x) };
}

/** The chords above the words while they are typed: each one starts where its letter is in the text field. */
function TypingChords({ line, scroll }: { line: Extract<Line, { type: 'lyric' }>; scroll: number }) {
  let x = 0, end = 0;
  const chords = line.segments.map((s, i) => {
    let el = null;
    if (s.chord) {
      const size = s.chord.startsWith('(') ? 0.72 : 0.86;
      const left = Math.max(x, end);
      end = left + emWidth(s.chord, true) * size + 0.3;
      el = <span className="tc" key={i} style={{ left: `${left}em` }}><span className={'ch' + (s.chord.startsWith('(') ? ' paren' : '')}>{s.chord}</span></span>;
    }
    x += emWidth(s.text, false);
    return el;
  });
  return (
    <div className="typing-chords" aria-hidden onMouseDown={e => e.preventDefault()}>
      <div style={{ transform: `translateX(${-scroll}px)` }}>{chords}</div>
    </div>
  );
}

function LyricLine({ line, li, nowSeg = -1, edit }: {
  line: Extract<Line, { type: 'lyric' }>;
  li: number;
  nowSeg?: number;
  edit?: EditCtl;
}) {
  const sel = edit?.sel;
  const [draft, setDraft] = useState<string | null>(null);
  const [scroll, setScroll] = useState(0);
  const isTyping = !!edit && sel?.kind === 'text' && sel.line === li;
  useEffect(() => { if (!isTyping) { setDraft(null); setScroll(0); } }, [isTyping]);
  if (edit && sel?.kind === 'text' && sel.line === li) {
    // The words are typed where they are; the chords stay above them, placed as saving will put them.
    const next = draft === null ? line : setLineWords({ lines: [line] } as unknown as Song, 0, draft, edit.fallback).lines[0];
    return (
      <div className="ln ln-edit ln-typing" data-li={li}>
        {next.type === 'lyric' && next.segments.some(s => s.chord) && <TypingChords line={next} scroll={scroll} />}
        <LineInput value={lineWords(line)} fresh={sel.fresh} at={sel.at} label={`Words of line ${li + 1}`} className="lyric-in" onType={setDraft} onScroll={setScroll}
          onSave={v => edit.onTextSave(li, v)} onSplit={edit.onTextSplit && ((v, caret) => edit.onTextSplit!(li, v, caret))} onCancel={edit.onTextCancel} />
      </div>
    );
  }
  // Two languages lined up: one column per chord, the other language under the first.
  if (!edit && line.segments.some(s => s.under !== undefined)) {
    const hasUnder = line.segments.some(s => s.under?.trim());
    return (
      <div className="ln ln-pair" data-li={li}>
        {line.segments.map((s, i) => {
          const paren = !!s.chord?.startsWith('(');
          const shownChord = s.chord ? displayChordParen(line, i, s.chord) : '';
          const altText = s.alt ? (s.alt.startsWith('(') && s.alt.endsWith(')') ? s.alt : `(${s.alt})`) : '';
          const altEl = s.alt ? (
            <span className="ch-alt">
              {s.altTag && <span className="ch-alt-tag">{s.altTag}</span>}
              {altText}
            </span>
          ) : null;
          return (
            <span className="seg" key={i}>
              <span className={'ch' + (paren ? ' paren' : '') + (i === nowSeg ? ' now' : '')} style={s.shift ? { marginLeft: `${emWidth(s.shift, false) / (paren ? 0.72 : 0.86)}em` } : undefined}>
                {altEl ? <span className="ch-stack">{altEl}<span className="ch-main">{shownChord}</span></span> : shownChord}
              </span>
              {/* a chord inside a word: the other language is indented to start under the chord too */}
              {(hasUnder ? [s.text, s.under ?? ''] : [s.text]).map((t, row) => (
                <span className="tx" key={row} style={s.shift && !/^\p{sc=Latin}/u.test(t) ? { paddingLeft: `${emWidth(s.shift, false)}em` } : undefined}>{t.trimEnd() || ' '}</span>
              ))}
            </span>
          );
        })}
      </div>
    );
  }
  const hasChords = line.segments.some(s => !!s.chord || !!s.alt);
  if (!hasChords && !edit) return <div className="ln ln-plain">{line.segments.map(s => s.text).join('') || ' '}</div>;
  const hasAlt = line.segments.some(s => s.alt);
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

  const starts: number[] = [];
  line.segments.reduce((n, s, i) => { starts[i] = n; return n + s.text.length; }, 0);
  const total = line.segments.reduce((n, s) => n + s.text.length, 0);
  const addAt = sel?.kind === 'add' && sel.line === li && sel.afterSeg === undefined ? sel.at : null;

  /** Tap in the chord row: on the chord's name edits it; on the floating alt chord opens Above (alt); anywhere else adds a chord above that character. */
  const chordRow = (e: React.MouseEvent<HTMLElement>, i: number, boxOff: number, chordHere: boolean) => {
    if (!edit) return;
    if (chordHere && (e.target as HTMLElement).closest('.ch-alt')) { (edit.onAltChord ?? edit.onChord)(li, i); return; }
    if (chordHere && (e.target as HTMLElement).closest('.cn')) { edit.onChord(li, i); return; }
    const node = e.currentTarget.parentElement?.querySelector('.tx')?.firstChild;
    const off = node instanceof Text ? offsetAtX(node, e.clientX) : 0;
    if (chordHere && boxOff + off === 0) { edit.onChord(li, i); return; }
    edit.onAdd(li, starts[i] + boxOff + off);
  };

  const flat = line.segments.flatMap((seg, i) => boxes(seg).map((b, j, arr) => ({ seg, i, b, j, arr })));
  // A chord in the middle of a word ("bless[Bb7]ed") must not let the line break inside the word, or pull it
  // apart: boxes that continue a word are kept together and drawn whole.
  const runs: (typeof flat)[] = [];
  let run: typeof flat = [];
  flat.forEach((f, n) => {
    run.push(f);
    const t = f.b.text, next = flat[n + 1]?.b.text;
    if (!(!!t && !/\s$/.test(t) && !CJK_END.test(t) && !!next && !/^\s/.test(next))) { runs.push(run); run = []; }
  });

  const draw = ({ seg, i, b, j, arr }: (typeof flat)[number], word?: { shift: number; over: number; last: boolean }) => {
    const chordHere = j === 0 && (!!seg.chord || !!seg.alt);
    const selChord = chordHere && sel?.line === li && sel.kind === 'chord' && sel.seg === i;
    const selAfter = chordHere && sel?.line === li && sel.kind === 'add' && sel.afterSeg === i;
    const inf = info.get(i);
    const pos = starts[i] + b.offset;
    const markAt = addAt !== null && addAt >= pos && addAt < pos + b.text.length ? addAt - pos : -1;
    const spaces = b.text.length > 0 && !b.text.trim();
    // Spaces with no words (chords only, after or in front of the words) are narrow or not drawn at all,
    // so each one is drawn as padding: every press of Gap shows, whatever the chord's own width.
    // The same for spaces after a word narrower than its chord ("e" under D/F#): they would be hidden under it.
    let room = spaces ? 0 : hiddenRoom(line, i, b.text, chordHere && arr.length === 1);
    if (word) { // inside a whole word: only the end of the word makes room, for a chord that sticks out
      const gaps = b.text.length - b.text.trimEnd().length - (line.segments[i + 1]?.text.trim() ? 1 : 0);
      room = word.last && word.over ? word.over / 0.6 + Math.max(0, gaps) : 0;
    }
    const pad = spaces && (chordOnly || chordHere) ? { paddingRight: `${b.text.length * 0.6}em` } : room ? { paddingRight: `${room * 0.6}em` } : undefined;
    const shownChord = chordHere && b.chord ? (edit ? b.chord : displayChordParen(line, i, b.chord)) : b.chord ?? '';
    const emptyBase = chordHere && !b.chord && !!seg.alt;
    const altText = chordHere && seg.alt ? (seg.alt.startsWith('(') && seg.alt.endsWith(')') ? seg.alt : `(${seg.alt})`) : '';
    const altEl = chordHere && seg.alt ? (
      <span className="ch-alt" title={edit ? 'Tap to edit floating alternate chord' : undefined}>
        {seg.altTag && <span className="ch-alt-tag">{seg.altTag}</span>}
        {altText}
      </span>
    ) : null;
    const baseText = emptyBase ? <span className="ch-empty">{edit ? '—' : '\u00A0'}</span> : shownChord;
    const mainName = edit && chordHere ? <span className="cn">{baseText}{inf && <span className="bt">{fmtBeats(inf.beats)}</span>}</span> : baseText;
    const name = altEl ? <span className="ch-stack">{altEl}<span className="ch-main">{mainName}</span></span> : mainName;
    return (
      <span className={'seg' + (edit && inf?.barEnd && j === arr.length - 1 && (!word || word.last) ? ' bar-end' : '')} key={`${i}-${j}`} style={pad}
        {...(edit ? { 'data-si': i, 'data-off': b.offset, 'data-len': b.text.length } : {})}>
        <span
          className={'ch' + (b.chord?.startsWith('(') ? ' paren' : '') + (i === nowSeg && j === 0 ? ' now' : '') + (selChord ? ' sel' : '') + (selAfter ? ' sel-after' : '') + (edit ? (chordHere ? ' editable' : ' slot') : '')}
          onClick={edit ? e => chordRow(e, i, b.offset, chordHere) : undefined}
          title={edit ? (chordHere ? 'Tap to change · drag to move (touch: press and hold)' : 'Tap to add a chord here') : undefined}
        >
          {word && chordHere ? <span className="shift" style={word.shift ? { marginLeft: `${word.shift}em` } : undefined}>{name}</span> : name}
        </span>
        <span className={'tx' + (edit ? ' editable' : '')} onClick={edit ? e => {
          const node = e.currentTarget.firstChild;
          edit.onText(li, pos + (node instanceof Text ? offsetAtX(node, e.clientX) : 0));
        } : undefined}>
          {markAt >= 0 ? <>{b.text.slice(0, markAt)}<mark className="add-at">{b.text.slice(markAt)}</mark></> : b.text || ' '}
        </span>
      </span>
    );
  };

  const groups = runs.map((r, n) => {
    if (r.length === 1) return draw(r[0]);
    if (inline) return <span className="wd" key={`w${n}`}>{r.map(f => draw(f))}</span>;
    const at = placeChords(r.map(f => ({ text: f.b.text, chord: f.b.chord, alt: f.j === 0 ? f.seg.alt : undefined, altTag: f.j === 0 ? f.seg.altTag : undefined })), !!edit);
    return <span className="wd whole" key={`w${n}`}>{r.map((f, k) => draw(f, { shift: at.shift[k], over: at.over, last: k === r.length - 1 }))}</span>;
  });

  /** Tap beside the words, after the last one: add a chord after the end of the line. */
  const besideWords = (e: React.MouseEvent<HTMLElement>) => {
    if (!edit || e.target !== e.currentTarget) return;
    const segs = e.currentTarget.querySelectorAll<HTMLElement>('.seg[data-si]');
    const last = segs[segs.length - 1]?.getBoundingClientRect();
    if (last && e.clientX > last.right && e.clientY >= last.top) edit.onAdd(li, total);
  };

  return (
    <div className={'ln' + (chordOnly ? ' ln-chords-only' : '') + (hasAlt ? ' has-alt' : '') + (inline ? ' ln-inline' : '') + (edit ? ' ln-edit' : '') + (addAt !== null && addAt >= total ? ' add-end' : '') + (addAt === -1 ? ' add-front' : '')}
      {...(edit ? { 'data-li': li, onClick: besideWords } : {})}>
      {groups}
      {edit && cs.length > 0 && (
        <span className={'line-total' + (whole ? '' : ' warn')} title={whole ? 'Length of this line' : `This line is ${acc} beats: not a whole number of bars`}>
          {whole ? `${bars} bar${bars === 1 ? '' : 's'}` : <><span className="lt-n">{acc} beats </span>⚠</>}
        </span>
      )}
    </div>
  );
}

export interface RemoteEditor {
  cid: string;
  name: string;
  color: string;
  kind?: string;
}

export function SongSheet({ song, compactHeader = false, now = null, edit, onOpenGrid, tools, marked, onMark, onPlayMarked, hidden, remoteFocus }: {
  song: Song;
  compactHeader?: boolean;
  /** The chord being played: line index and segment index in song.lines. */
  now?: { line: number; seg: number; bar?: number; slot?: number } | null;
  edit?: EditCtl;
  /** Leaders: tap a bar section to edit it. Gets the section's number among the song's grids. */
  onOpenGrid?: (n: number) => void;
  /** Extra controls in the song's heading. */
  tools?: ReactNode;
  /** Reading: the line tapped to play from, and what a tap or its button does. */
  marked?: number | null;
  onMark?: (line: number) => void;
  onPlayMarked?: () => void;
  /** Editing: lines of the other language, left out of sight. */
  hidden?: Set<number>;
  /** Other editors currently focused on specific lines of this song (line index → editors). */
  remoteFocus?: Map<number, RemoteEditor[]>;
}) {
  const ref = useRef<HTMLElement>(null);
  const scroller = () => ref.current?.closest<HTMLElement>('.stage') ?? null;

  /** The place in the words under (x, y): a word box and a character offset in it, in front of the words, or the end of a line. */
  function hitText(x: number, y: number): { to: TextRef; caret: { left: number; top: number; width: number; height: number } } | null {
    const art = ref.current;
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!art || !el || !art.contains(el)) return null;
    const ln = el.closest<HTMLElement>('.ln[data-li]') ?? el.closest<HTMLElement>('.lrow')?.querySelector<HTMLElement>('.ln[data-li]') ?? null;
    if (!ln) return null;
    const segs = ln.querySelectorAll<HTMLElement>('.seg[data-si]');
    // In the margin left of the line (where ⋮ is): in front of the words, which then move right to make room.
    const fr = segs[0]?.getBoundingClientRect();
    if (fr && x < fr.left && y < fr.bottom) {
      return { to: { line: Number(ln.dataset.li), seg: -1, offset: 0 }, caret: { left: fr.left - 5, top: fr.top, width: 3, height: fr.height } };
    }
    let seg = el.closest<HTMLElement>('.seg[data-si]');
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
    const cn = (e.target as HTMLElement).closest<HTMLElement>('.cn');
    const ch = cn?.closest<HTMLElement>('.ch.editable');
    const segEl = ch?.closest<HTMLElement>('.seg[data-si]');
    const lnEl = ch?.closest<HTMLElement>('.ln[data-li]');
    if (!ch || !segEl || !lnEl) return;
    const from: ChordRef = { line: Number(lnEl.dataset.li), seg: Number(segEl.dataset.si) };
    const l = song.lines[from.line];
    const name = l?.type === 'lyric' ? l.segments[from.seg]?.chord ?? '' : '';
    const sel = edit.sel;
    const selected = sel?.kind === 'chord' && sel.line === from.line && sel.seg === from.seg;
    const touch = e.pointerType === 'touch';
    let ov: DragOverlay | null = null;
    let target: TextRef | null = null;
    let ok = false;
    const move = edit.onMoveChord;
    beginDrag(e, {
      immediate: !touch || selected, // a selected chord can be dragged straight away; others need press-and-hold on touch
      scroller: scroller(),
      cb: {
        start: () => { ov = new DragOverlay(name, 'chord', 'caret'); ch.classList.add('drag-src'); ref.current?.classList.add('chord-drag'); },
        move: (x, y) => {
          // Aim directly at the finger's line (touch ghost floats slightly above so the label stays readable).
          const hit = hitText(x, y);
          target = hit?.to ?? null;
          ok = !!target && (target.seg < 0 || moveChord(song, from, target, edit.fallback).seg >= 0);
          ov?.ghostAt(x, touch ? y - 28 : y - 6, ok || !target);
          ov?.markAt(hit?.caret ?? null, ok);
        },
        end: commit => {
          ov?.remove();
          ch.classList.remove('drag-src');
          ref.current?.classList.remove('chord-drag');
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

  const typing = (i: number) => edit?.sel?.kind === 'text' && edit.sel.line === i;
  let gridN = -1;
  const Row: any = edit ? 'div' : Fragment;
  /** Reading: a line with chords (or a bar chart) can be tapped to choose where play starts. */
  const markable = (line: Line, i: number, inner: ReactNode) => {
    if (edit || !onMark || !(line.type === 'grid' || (line.type === 'lyric' && line.segments.some(s => s.chord)))) return inner;
    return (
      <div key={i} className={'mk' + (marked === i ? ' marked' : '')} onClick={() => { if (!window.getSelection()?.toString()) onMark(i); }}>
        {inner}
        {marked === i && <button className="mk-play" onClick={e => { e.stopPropagation(); onPlayMarked?.(); }}>▶ From here</button>}
      </div>
    );
  };
  const row = (line: Line, i: number) => {
    if (edit && (line.type === 'section' || hidden?.has(i))) return null; // headings are shown in the section bar
    const lineSel = edit?.sel?.kind === 'line' && i >= Math.min(edit.sel.line, edit.sel.to ?? edit.sel.line) && i <= Math.max(edit.sel.line, edit.sel.to ?? edit.sel.line);
    const remotes = remoteFocus?.get(i);
    const tag = remotes?.length ? (
      <span className="remote-tags" aria-hidden>
        {remotes.map(r => <span key={r.cid} className="remote-tag" style={{ background: r.color }}>{r.name}</span>)}
      </span>
    ) : null;
    const inner = (
      <Row key={i} {...(edit ? { className: 'lrow' + (lineSel ? ' sel' : '') + (remotes?.length ? ' has-remote' : ''), style: remotes?.length ? { ['--remote-color' as any]: remotes[0].color } : undefined } : {})}>
        {edit && <button className="lh" aria-label={`Line ${i + 1} options`} title="Line options: move, delete, add a line" onClick={e => edit.onLine(i, e.shiftKey)}>⋮</button>}
        {edit && tag}
        {line.type === 'section' && <div className="sec">{line.label}</div>}
        {line.type === 'grid' && (() => { const n = ++gridN; return <GridChart grid={line.grid} playing={now && now.line === i && now.bar !== undefined ? { bar: now.bar, slot: now.slot ?? 0 } : null} onOpen={onOpenGrid ? () => onOpenGrid(n) : undefined} />; })()}
        {line.type === 'comment' && !edit && <div className="cmt">{line.text}</div>}
        {line.type === 'comment' && edit && (
          <div className="cmt note-line">
            <span className="note-ico" aria-hidden>📝</span>
            {typing(i)
              ? <LineInput value={line.text} fresh={edit.sel?.kind === 'text' && edit.sel.fresh} label="Note" className="note-in" onSave={v => edit.onTextSave(i, v)} onCancel={edit.onTextCancel} />
              : <button className="note-text" title="Tap to edit this note" onClick={() => edit.onText(i)}>{line.text || 'Note'}</button>}
            {edit.onDeleteLine && !typing(i) && <button className="note-del" aria-label="Delete this note" title="Delete this note" onClick={() => edit.onDeleteLine!(i)}>✕</button>}
          </div>
        )}
        {line.type === 'empty' && <div className="gap" />}
        {line.type === 'lyric' && <LyricLine line={line} li={i} nowSeg={now && now.line === i ? now.seg : -1} edit={edit} />}
      </Row>
    );
    if (!edit && remotes?.length) {
      return (
        <div key={i} className="remote-line" style={{ ['--remote-color' as any]: remotes[0].color }}>
          {tag}
          {inner}
        </div>
      );
    }
    return inner;
  };

  const blocks = edit ? sectionBlocks(song) : [];
  return (
    <article className={'sheet' + (edit ? ' sheet-edit' : '')} ref={ref} onPointerDown={edit?.onMoveChord ? chordDown : undefined}>
      {!compactHeader && (
        <header className="sheet-head">
          {/* one line: a long title gets smaller instead of wrapping */}
          <h2 style={{ ['--title-em' as any]: emWidth(song.title, true) || 1 }}>{song.title}</h2>
          <div className="sheet-meta">
            {song.artist && <span>{song.artist}</span>}
            {song.key && <span>Key <b>{song.key}</b></span>}
            {song.tempo && <span>{song.tempo} BPM</span>}
            {song.time && <span>{song.time}</span>}
            {song.capo && <span>Capo {song.capo}</span>}
          </div>
          {tools}
          {song.order && <div className="sheet-order" title="Play order">Order: <b>{song.order}</b></div>}
        </header>
      )}
      {!edit && song.lines.map((line, i) => markable(line, i, row(line, i)))}
      {edit && blocks.map((b, bi) => {
        const label = b.label ?? '';
        const shown = b.kind === 'grid' ? `Bars · ${label}` : label;
        const selected = (edit.sel?.kind === 'line' || edit.sel?.kind === 'text') && edit.sel.line === b.start;
        const secRemotes = remoteFocus?.get(b.start);
        return (
          <Fragment key={`${b.start}-${bi}`}>
          {edit.onAddSection && (
            <div className="sec-gap">
              <button className="sec-plus" aria-label={label ? `Add a section before “${label}”` : 'Add a section at the start'} title="Add a section or a note here" onClick={() => edit.onAddSection!(b.start)}>＋</button>
            </div>
          )}
          <div className={'sblock sblock-' + b.kind} data-b={bi}>
            {b.kind !== 'start' && (
              <div className={'sec-bar' + (selected ? ' sel' : '') + (secRemotes?.length ? ' has-remote' : '')}
                style={secRemotes?.length ? { ['--remote-color' as any]: secRemotes[0].color } : undefined}>
                {secRemotes?.length ? (
                  <span className="remote-tags" aria-hidden>
                    {secRemotes.map(r => <span key={r.cid} className="remote-tag" style={{ background: r.color }}>{r.name}</span>)}
                  </span>
                ) : null}
                {edit.onSectionMove && (
                  <button className="sec-grip" aria-label={`Move section “${label}” (drag, or arrow keys)`} title="Drag to move this whole section"
                    onPointerDown={e => sectionDown(e, bi, label)}
                    onKeyDown={e => {
                      if (e.key === 'ArrowUp' && bi > 0) { e.preventDefault(); edit.onSectionMove!(bi, bi - 1); }
                      if (e.key === 'ArrowDown' && bi < blocks.length - 1) { e.preventDefault(); edit.onSectionMove!(bi, bi + 2); }
                    }}
                  >⠿</button>
                )}
                {(b.kind === 'section' || b.kind === 'grid') && typing(b.start)
                  ? <LineInput value={label} fresh label="Section name" className="sec-in" onSave={v => edit.onTextSave(b.start, v)} onCancel={edit.onTextCancel} />
                  : <button className="sec-name" title="Tap to rename this section"
                      onClick={() => edit.onText(b.start)}>{shown || 'Section'}</button>}
                <span className="spacer" />
                {edit.onSectionDuplicate && <button className="sec-tool" title="Repeat: add a copy of this section right after it" aria-label={`Repeat section “${label}”`} onClick={() => edit.onSectionDuplicate!(bi)}>⧉<span className="sec-tool-t"> Repeat</span></button>}
                {edit.onSectionDelete && <button className="sec-tool danger" title="Delete this whole section (Undo brings it back)" aria-label={`Delete section “${label}”`} onClick={() => edit.onSectionDelete!(bi)}>🗑</button>}
              </div>
            )}
            {song.lines.slice(b.start, b.end).map((line, k) => row(line, b.start + k))}
          </div>
          </Fragment>
        );
      })}
      {(edit?.onAddSection || edit?.onAddLineEnd) && (
        <div className="add-end-row">
          {edit.onAddLineEnd && <button className="add-sec-end" onClick={() => edit.onAddLineEnd!()}>＋ Line</button>}
          {edit.onAddSection && <button className="add-sec-end" onClick={() => edit.onAddSection!()}>＋ Add section</button>}
        </div>
      )}
      {song.note && <div className="note">{song.note}</div>}
    </article>
  );
}
