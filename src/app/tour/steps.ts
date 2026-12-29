// The tour is a script: each step starts from a scene and plays a list of acts (move the cursor, click, type, change the mock).

export type Scene = 'home' | 'room' | 'add' | 'bars' | 'live' | 'pdf';

export interface Mock {
  scene: Scene;
  name: string;          // typed into "Your name"
  creating: boolean;     // Create session was clicked
  sharePanel: boolean;
  joinChoice: boolean;   // the View only / Edit screen
  pasted: string;        // text in the paste box
  added: boolean;        // song is in the setlist
  editing: boolean;      // Edit chords mode (top bar with Undo and Done)
  chord: string;         // chord over "sweet"
  panel: boolean;        // chord panel is open
  keypad: boolean;       // the chord's keys are open (tap its name)
  draft: string;         // chord being built on the keys
  nudged: boolean;       // the chord was moved one letter right (◀ ▶)
  beats: number;
  picker: boolean;       // the "Add a section" sheet
  keys: string[];        // bar cells filled in the bar editor
  cursorBar: number;
  beat: number;          // beat of the cursor in its bar
  barsAdded: boolean;
  live: boolean;
  onePage: boolean;
  song: 1 | 2;
  download: boolean;     // the Download menu
  under: boolean;        // PDF: song 2 put under song 1
}

export const BLANK: Mock = {
  scene: 'home', name: '', creating: false, sharePanel: false, joinChoice: false, pasted: '', added: false, editing: false,
  chord: 'C', panel: false, keypad: false, draft: '', nudged: false, beats: 4, picker: false, keys: [], cursorBar: 0, beat: 1,
  barsAdded: false, live: false, onePage: false, song: 1, download: false, under: false,
};

export type Act =
  | { k: 'move'; to: string }
  | { k: 'click'; to: string }
  | { k: 'type'; to: string; field: 'name' | 'pasted'; text: string }
  | { k: 'set'; patch: Partial<Mock> }
  | { k: 'wait'; ms: number };

/** `guide`: the written how-to shown with the animation; **words** are bold. */
export interface Step { id: string; title: string; guide: string[]; start: Partial<Mock>; acts: Act[] }

export const PASTE = 'G      C\nAmazing grace, how sweet\n';

export const STEPS: Step[] = [
  {
    id: 'create', title: '1 · Start a session',
    guide: [
      'On the start page, type your name and the session’s name.',
      'Keep the suggested **editor passcode**, or choose your own.',
      'Press **Create session**.',
    ],
    start: { scene: 'home' },
    acts: [
      { k: 'type', to: 'name', field: 'name', text: 'Daniel – leader' },
      { k: 'move', to: 'pass' }, { k: 'wait', ms: 700 },
      { k: 'click', to: 'create' }, { k: 'set', patch: { creating: true, scene: 'room' } },
    ],
  },
  {
    id: 'share', title: '2 · Share one link',
    guide: [
      'Press **Share** and send the session link to your team. **Copy link + passcode (for editors)** sends both together; **Copy link** shares read-only.',
      'Sessions stay private by default. To let teammates find one from the home page, turn on **Allow finding this session by name** (and set the owner name) inside **Share**.',
      'They open it, type a name and pick **View only**, or **Edit** with the passcode.',
    ],
    start: { scene: 'room' },
    acts: [
      { k: 'click', to: 'share' }, { k: 'set', patch: { sharePanel: true } }, { k: 'wait', ms: 1600 },
      { k: 'set', patch: { sharePanel: false, joinChoice: true } }, { k: 'move', to: 'edit-choice' }, { k: 'wait', ms: 500 }, { k: 'click', to: 'edit-choice' },
    ],
  },
  {
    id: 'add', title: '3 · Add a song',
    guide: [
      'Press **+ Add songs** in the setlist.',
      'Paste a chord sheet (chords above the words, or ChordPro), import a **Google Docs link**, or upload `.txt`, `.docx`, `.rtf`, `.pdf`, or `.html`. Only have the words? Paste them and add chords on the page.',
      'Check the preview, then **Add to setlist**. Drag songs by **⠿** to reorder them.',
      '**Notes**, at the top of the same window, adds a page of plain text such as the order of service.',
    ],
    start: { scene: 'room' },
    acts: [
      { k: 'click', to: 'add-songs' }, { k: 'set', patch: { scene: 'add' } },
      { k: 'type', to: 'paste', field: 'pasted', text: PASTE },
      { k: 'wait', ms: 600 }, { k: 'click', to: 'save-song' }, { k: 'set', patch: { scene: 'room', added: true } },
    ],
  },
  {
    id: 'edit', title: '4 · Fix a chord',
    guide: [
      'Press **✎ Edit chords** and tap a chord.',
      '**◀ ▶** (`← / →`) move it one letter (or character), **Gap before − / +** (`Shift + ← / →`) or **Line − / +** spreads crowded chords, and **Lasts − +** sets its beats.',
      'Tap **＋ After** (`+`) and **Add & next ›** (`Shift+Enter`) to chain chords. Toggle **( )** for small optional chords, or use the **Above (alt)** tab to float an alternate chord above it.',
      'Tap above the words to add a chord, or tap the words to retype them (**Enter** saves, **Shift+Enter** splits). Drag a chord to move it (touch: press and hold).',
      '**⋮** beside a line moves, indents, duplicates or deletes it; **＋ Line** and **＋ Add section** sit at the bottom. **↶ Undo** brings anything back; teammates see which song and line you are editing live.',
    ],
    start: { scene: 'room', editing: true, added: true },
    acts: [
      { k: 'click', to: 'chord' }, { k: 'set', patch: { panel: true } }, { k: 'wait', ms: 400 },
      { k: 'click', to: 'nudge-right' }, { k: 'set', patch: { nudged: true } },
      { k: 'click', to: 'beats-less' }, { k: 'set', patch: { beats: 3.5 } },
      { k: 'click', to: 'beats-less' }, { k: 'set', patch: { beats: 3 } },
      { k: 'click', to: 'chord-name' }, { k: 'set', patch: { keypad: true } },
      { k: 'click', to: 'kp-A' }, { k: 'set', patch: { draft: 'A' } },
      { k: 'click', to: 'kp-m' }, { k: 'set', patch: { draft: 'Am' } },
      { k: 'click', to: 'kp-change' }, { k: 'set', patch: { chord: 'Am', keypad: false, draft: '' } },
    ],
  },
  {
    id: 'bars', title: '5 · Bars for intros and instrumentals',
    guide: [
      'While editing, press the small **＋** between two sections (or **＋ Add section** at the bottom) and pick Intro, Interlude or Instrumental.',
      'Tap a beat, build the chord on the keys (**/** adds a bass note), then **Next ›** or Space.',
      '**%** repeats the bar before. **Add section** saves it.',
      'The row above **Next** has repeats (**𝄆 𝄇**), endings, time signature and **+bar −bar**. For wider bars choose **Medium** or **Full**.',
    ],
    start: { scene: 'room', editing: true, added: true },
    acts: [
      { k: 'click', to: 'add-section' }, { k: 'set', patch: { picker: true } }, { k: 'wait', ms: 400 },
      { k: 'click', to: 'pick-interlude' }, { k: 'set', patch: { picker: false, scene: 'bars' } },
      { k: 'click', to: 'key-G' }, { k: 'set', patch: { draft: 'G' } },
      { k: 'click', to: 'key-next' }, { k: 'set', patch: { keys: ['G'], draft: '', beat: 2 } },
      { k: 'click', to: 'cell-1' }, { k: 'set', patch: { cursorBar: 1, beat: 1 } },
      { k: 'click', to: 'key-D' }, { k: 'set', patch: { draft: 'D' } },
      { k: 'click', to: 'key-next' }, { k: 'set', patch: { keys: ['G', 'D'], draft: '', beat: 2 } },
      { k: 'click', to: 'cell-2' }, { k: 'set', patch: { cursorBar: 2, beat: 1 } },
      { k: 'click', to: 'key-repeat' }, { k: 'set', patch: { keys: ['G', 'D', 'D'], cursorBar: 3 } },
      { k: 'wait', ms: 400 }, { k: 'click', to: 'save-bars' }, { k: 'set', patch: { scene: 'room', barsAdded: true } },
    ],
  },
  {
    id: 'live', title: '6 · Play it live',
    guide: [
      '**▣ Live** shows just the song inside your browser, sized to fit, with a **Lyrics / Chords** toggle. **✕** or Esc leaves.',
      'Tap the right side for the next song, the left to go back, the middle for your key, **My note**, **Draw** and the song list.',
      '**My note** and **Draw** (black/red/blue pen, eraser, undo, two-finger pinch-zoom/pan) are saved privately on your device only.',
      'Editors can switch **Edit / View** at the top: in **View**, **My key − +** and **♭ / ♯** change only your own screen (handy for a capo). Use **⌂ Home** on the top-left to return to the start page.',
    ],
    start: { scene: 'room', added: true },
    acts: [
      { k: 'click', to: 'live' }, { k: 'set', patch: { scene: 'live', live: true, onePage: true } }, { k: 'wait', ms: 700 },
      { k: 'click', to: 'edge' }, { k: 'set', patch: { song: 2 } },
    ],
  },
  {
    id: 'pdf', title: '7 · Print or save a PDF',
    guide: [
      'Press **Download** (phone: **⋯**), then **Save as PDF…**, and pick the songs, layout and paper. On phones/portrait tablets, switch between **Preview** and **⚙ Settings** at the top.',
      'Each song starts a new column. **−** puts a song under the one before it; **+** gives it its own column again.',
      'Press **Save as PDF**, then choose **Save as PDF** in the print window (iPhone/iPad: Share → Save to Files).',
    ],
    start: { scene: 'room', added: true },
    acts: [
      { k: 'click', to: 'download' }, { k: 'set', patch: { download: true } },
      { k: 'click', to: 'save-pdf' }, { k: 'set', patch: { download: false, scene: 'pdf' } }, { k: 'wait', ms: 600 },
      { k: 'click', to: 'col-minus' }, { k: 'set', patch: { under: true } }, { k: 'wait', ms: 600 },
      { k: 'click', to: 'print' },
    ],
  },
];
