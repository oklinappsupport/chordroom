// The tour is a script: each step starts from a scene and plays a list of acts (move the cursor, click, type, change the mock).

export type Scene = 'home' | 'room' | 'add' | 'edit' | 'bars' | 'live';

export interface Mock {
  scene: Scene;
  name: string;          // typed into "Your name"
  creating: boolean;     // Create session was clicked
  sharePanel: boolean;
  joinChoice: boolean;   // the View only / Edit screen
  pasted: string;        // text in the paste box
  added: boolean;        // song is in the setlist
  editing: boolean;
  chord: string;         // chord over "sweet"
  panel: boolean;        // chord edit panel is open
  nudged: boolean;       // the chord was moved one letter right (◀ ▶)
  beats: number;
  keys: string[];        // bar cells filled in the bar editor
  cursorBar: number;
  barsAdded: boolean;
  live: boolean;
  onePage: boolean;
  song: 1 | 2;
}

export const BLANK: Mock = {
  scene: 'home', name: '', creating: false, sharePanel: false, joinChoice: false, pasted: '', added: false, editing: false,
  chord: 'C', panel: false, nudged: false, beats: 4, keys: [], cursorBar: 0, barsAdded: false, live: false, onePage: false, song: 1,
};

export type Act =
  | { k: 'move'; to: string }
  | { k: 'click'; to: string }
  | { k: 'type'; to: string; field: 'name' | 'pasted'; text: string }
  | { k: 'set'; patch: Partial<Mock> }
  | { k: 'wait'; ms: number };

export interface Step { id: string; title: string; caption: string; start: Partial<Mock>; acts: Act[] }

export const PASTE = 'G      C\nAmazing grace, how sweet\n';

export const STEPS: Step[] = [
  {
    id: 'create', title: '1 · Start a session',
    caption: 'Type your name, keep or change the suggested editor passcode, and press Create session.',
    start: { scene: 'home' },
    acts: [
      { k: 'type', to: 'name', field: 'name', text: 'Daniel – leader' },
      { k: 'move', to: 'pass' }, { k: 'wait', ms: 700 },
      { k: 'click', to: 'create' }, { k: 'set', patch: { creating: true, scene: 'room' } },
    ],
  },
  {
    id: 'share', title: '2 · Share one link',
    caption: 'Press Share and send the session link. People choose View only, or Edit with your passcode.',
    start: { scene: 'room' },
    acts: [
      { k: 'click', to: 'share' }, { k: 'set', patch: { sharePanel: true } }, { k: 'wait', ms: 1600 },
      { k: 'set', patch: { sharePanel: false, joinChoice: true } }, { k: 'move', to: 'edit-choice' }, { k: 'wait', ms: 500 }, { k: 'click', to: 'edit-choice' },
    ],
  },
  {
    id: 'add', title: '3 · Add a song',
    caption: 'Press + Add songs and paste a chord sheet, or just the lyrics. Pasting is only a head start: it need not be perfect, because you finish it on the page.',
    start: { scene: 'room' },
    acts: [
      { k: 'click', to: 'add-songs' }, { k: 'set', patch: { scene: 'add' } },
      { k: 'type', to: 'paste', field: 'pasted', text: PASTE },
      { k: 'wait', ms: 600 }, { k: 'click', to: 'save-song' }, { k: 'set', patch: { scene: 'room', added: true } },
    ],
  },
  {
    id: 'edit', title: '4 · Change a chord',
    caption: 'Press Edit chords and tap a chord: ◀ ▶ move it one letter at a time (past the first word the words make room). Pick another chord and say how many beats it lasts. Tap above a word to add a chord, tap the words to retype them.',
    start: { scene: 'edit', editing: true, added: true },
    acts: [
      { k: 'click', to: 'chord' }, { k: 'set', patch: { panel: true } }, { k: 'wait', ms: 500 },
      { k: 'click', to: 'nudge-right' }, { k: 'set', patch: { nudged: true } }, { k: 'wait', ms: 500 },
      { k: 'click', to: 'pick-am' }, { k: 'set', patch: { chord: 'Am' } }, { k: 'wait', ms: 400 },
      { k: 'click', to: 'beat-2' }, { k: 'set', patch: { beats: 2 } },
    ],
  },
  {
    id: 'bars', title: '5 · Bars for intros and instrumentals',
    caption: 'Press ＋ Add section and pick Interlude, then tap chords on the keypad. Next moves along, % repeats the last bar. Add section saves it.',
    start: { scene: 'bars' },
    acts: [
      { k: 'click', to: 'key-G' }, { k: 'set', patch: { keys: ['G'] } },
      { k: 'click', to: 'key-next' }, { k: 'set', patch: { cursorBar: 1 } },
      { k: 'click', to: 'key-D' }, { k: 'set', patch: { keys: ['G', 'D'] } },
      { k: 'click', to: 'key-next' }, { k: 'set', patch: { cursorBar: 2 } },
      { k: 'click', to: 'key-repeat' }, { k: 'set', patch: { keys: ['G', 'D', 'D'], cursorBar: 3 } },
      { k: 'wait', ms: 500 }, { k: 'click', to: 'save-bars' }, { k: 'set', patch: { barsAdded: true } },
    ],
  },
  {
    id: 'live', title: '6 · Play it live',
    caption: 'Live shows only the song, fitted to the screen. Tap the right side for the next song, the left side to go back, the middle for your key and the song list. ✕ in the corner leaves. Everyone has their own view and their own key.',
    start: { scene: 'room', added: true },
    acts: [
      { k: 'click', to: 'live' }, { k: 'set', patch: { scene: 'live', live: true, onePage: true } }, { k: 'wait', ms: 700 },
      { k: 'click', to: 'edge' }, { k: 'set', patch: { song: 2 } },
    ],
  },
];
