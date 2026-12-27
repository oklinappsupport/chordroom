import type { ReactNode } from 'react';
import { tapAccidental, tapBackspace, tapNote, tapParen, tapQuality, tapSlash } from '../engine';

const NOTES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// Words and digits combine: maj + 7, sus + 4, add + 9, 1 + 3 = 13.
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '9'];
const WORDS = ['maj', 'sus', 'add', 'aug', 'alt', '+'];

/**
 * The chord-building keys, ten to a row: notes with ♭ ♯ m, then every extension, then the words.
 * Each key turns the draft chord text into new text; the parent owns the draft.
 */
export function ChordKeys({ draft, onDraft, onBackspace, noChord = false, paren = false, after, onPress }: {
  draft: string;
  onDraft: (d: string) => void;
  /** Override what ⌫ does (default: delete the last character of the draft). */
  onBackspace?: () => void;
  /** Offer N.C. (no chord): bar grids only. */
  noChord?: boolean;
  /** Offer ( ) to wrap the chord in parentheses (optional / passing chord). */
  paren?: boolean;
  /** Extra keys after the standard ones (e.g. Undo, %, Next in the bar editor). */
  after?: ReactNode;
  /** Called after every key, e.g. to put the focus back in the text field. */
  onPress?: () => void;
}) {
  const isParen = draft.trim().length > 2 && draft.trim().startsWith('(') && draft.trim().endsWith(')');
  const key = (label: string, fn: () => void, cls = '', title?: string) => (
    <button type="button" key={label} className={'kp-key ' + cls} title={title} aria-label={title ?? (label === '+' ? 'Augmented (+)' : undefined)}
      onMouseDown={e => e.preventDefault()} onClick={() => { fn(); onPress?.(); }}>{label}</button>
  );
  return (
    <div className="kp-keys">
      {NOTES.map(n => key(n, () => onDraft(tapNote(draft, n)), 'nt'))}
      {key('♭', () => onDraft(tapAccidental(draft, 'b')), 'acc', 'Flat')}
      {key('♯', () => onDraft(tapAccidental(draft, '#')), 'acc', 'Sharp')}
      {key('m', () => onDraft(tapQuality(draft, 'm')), 'q', 'Minor')}
      {DIGITS.map(q => key(q, () => onDraft(tapQuality(draft, q)), 'q'))}
      {key('°', () => onDraft(tapQuality(draft, 'dim')), 'q', 'Diminished (dim)')}
      {key('ø', () => onDraft(tapQuality(draft, 'ø')), 'q', 'Half-diminished (m7b5)')}
      {WORDS.map(q => key(q, () => onDraft(tapQuality(draft, q)), 'q word'))}
      {key('/', () => onDraft(tapSlash(draft)), 'acc', 'Slash chord: the next note is the bass')}
      {noChord && key('N.C.', () => onDraft('N.C.'), 'fn tight', 'No chord')}
      {!noChord && paren && (
        <button type="button" className={'kp-key fn tight' + (isParen ? ' on' : '')}
          disabled={!draft.trim() || /^n\.?c\.?$/i.test(draft.trim())}
          title="Optional / passing chord in parentheses" aria-label="Optional / passing chord in parentheses" aria-pressed={isParen}
          onMouseDown={e => e.preventDefault()} onClick={() => { onDraft(tapParen(draft)); onPress?.(); }}>( )</button>
      )}
      {key('⌫', onBackspace ?? (() => onDraft(tapBackspace(draft))), 'fn ' + (noChord || paren ? 'wide2' : 'wide3'), 'Backspace')}
      {after}
    </div>
  );
}
