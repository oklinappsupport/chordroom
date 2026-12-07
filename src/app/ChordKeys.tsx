import type { ReactNode } from 'react';
import { tapAccidental, tapBackspace, tapNote, tapQuality, tapSlash } from '../engine';

const NOTES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// Words and digits combine: maj + 7, sus + 4, add + 9, 1 + 3 = 13.
const WORDS = ['maj', 'sus', 'add'];
const MORE = ['dim', 'aug', 'ø'];
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * The chord-building keys, seven to a row so the notes C D E F G A B always fit on one line (also on a phone).
 * Each key turns the draft chord text into new text; the parent owns the draft.
 */
export function ChordKeys({ draft, onDraft, onBackspace, noChord = false, after, onPress }: {
  draft: string;
  onDraft: (d: string) => void;
  /** Override what ⌫ does (default: delete the last character of the draft). */
  onBackspace?: () => void;
  /** Offer N.C. (no chord): bar grids only. */
  noChord?: boolean;
  /** Extra keys after the standard ones (e.g. Undo, %, Next in the bar editor). */
  after?: ReactNode;
  /** Called after every key, e.g. to put the focus back in the text field. */
  onPress?: () => void;
}) {
  const key = (label: string, fn: () => void, cls = '', title?: string) => (
    <button type="button" key={label} className={'kp-key ' + cls} title={title}
      onMouseDown={e => e.preventDefault()} onClick={() => { fn(); onPress?.(); }}>{label}</button>
  );
  return (
    <div className="kp-keys">
      {NOTES.map(n => key(n, () => onDraft(tapNote(draft, n)), 'nt'))}
      {key('♭', () => onDraft(tapAccidental(draft, 'b')), 'acc', 'Flat')}
      {key('♯', () => onDraft(tapAccidental(draft, '#')), 'acc', 'Sharp')}
      {key('/', () => onDraft(tapSlash(draft)), 'acc', 'Slash chord: the next note is the bass')}
      {key('m', () => onDraft(tapQuality(draft, 'm')), 'q', 'Minor')}
      {WORDS.map(q => key(q, () => onDraft(tapQuality(draft, q)), 'q'))}
      {MORE.map(q => key(q, () => onDraft(tapQuality(draft, q)), 'q'))}
      {noChord && key('N.C.', () => onDraft('N.C.'), 'fn', 'No chord')}
      {DIGITS.map(q => key(q, () => onDraft(tapQuality(draft, q)), 'q'))}
      {key('⌫', onBackspace ?? (() => onDraft(tapBackspace(draft))), 'fn', 'Backspace')}
      {after}
    </div>
  );
}
