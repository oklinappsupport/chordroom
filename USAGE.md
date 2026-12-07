# ChordRoom usage guide

ChordRoom is a shared chord-sheet room for a band or worship team. One person (the **leader**) builds the setlist; everyone else (the **musicians**) opens a link and sees it live. No accounts.

An in-app version of the basics lives at `/#/help`.

## 1. Start a session

1. Open the site, enter your name and a session name (and optional date), press **Create session**.
2. Press **Share**. Two links:
   - **Session link**: the one link to send to the team. Opening it, each person picks **View only** (read, transpose their own copy) or **Edit** (needs the editor passcode you chose when creating the session).
   - **Owner link**: keep private. It lets you manage the session from another device, and always works even if the passcode is forgotten.
   - Change or remove the passcode any time in **Share** (any editor). Changing it puts current editors back to viewing until they enter the new one. Editors can edit songs and close the session; viewers can only look.
3. Musicians open the link and type their name.

Sessions are deleted after 14 days without activity. Use **Download** to keep your own copy.

## 2. Add songs

**+ Add songs** → paste text or drop files (ChordPro `.cho/.pro`, plain `.txt`). ChordRoom detects chords-over-lyrics and converts it to ChordPro. Pasting is only a head start: the original paste is not kept, and the final polish is done on screen with **✎ Edit chords**. If you only have lyrics, tick **Plain lyrics (add chords later)**; the song opens straight in the chord editor so you can tap above a word and put a chord over it. Lines it cannot read with confidence are flagged as warnings instead of guessed — fix them in the preview. Reorder by dragging in the setlist.

Switch the dialog's **Songs / Notes** toggle to **Notes** to add a plain-text page (announcement, prayer, order of service). It sits in the setlist with a 📝, has no chords or key controls, and is edited with ✎ like a song.

Chord-sheet formats:

```
{title: Amazing Grace}
{key: G}
{time: 3/4}
[G]Amazing [G7]grace, how [C]sweet the [G]sound
```

## 3. Playing live

- Every device has its own view of the shared setlist: tap any song to open it on your device only. Songs, chords and edits are shared by everyone; which song you are looking at is not. Songs, chords and edits are shared by everyone; which song you are looking at is not.
- **Transpose** is per person: use **My key − / +** (and **reset**); nobody else is affected. The leader's **Song key** selector only declares which key the chart is written in (fix it if ChordRoom guessed wrong); it never moves chords. Leaders can also press **set for everyone** next to their transposition to rewrite the chart in that key.
- **▶ Play** (left end of the toolbar) gives a one-bar count-in click, then plays the chords bar by bar. Set BPM and time signature beside it. Chord lengths follow the bar editor; plain lyric chords last one bar unless you set beats.
- **Layout**: *1 per page* (default), *2 per page* (side by side) or *4 per page* on screen. **Print / PDF…** has its own layouts, including a two-column flow.
- Font size (**A− / A+**), full screen (**⛶**) and songs **On screen** are in the toolbar; the light/dark theme button (☀/☾) is in the header; printing is under **Download**.

### Live view and one page

- **▣ Live** switches to a full-screen performance view: a slim bar with a song picker, key − / +, text size and **Exit live** (or press Esc). Tap the left or right edge of the song, use Prev/Next, or the arrow keys to change songs. Everyone moves freely this way.
- **⤢ One page** shrinks or grows the text so the whole song fits on the screen with no scrolling. It works in and out of Live view.

## 4. Editing chords

**✎ Edit chords** (editors) edits the song right on the sheet:

- **Chords:** tap a chord to change it (chord keypad) or set its length in beats; tap an empty spot above the words to add one, or the **+** in front of / after a line. **Drag** a chord to move it (on touch: press and hold, then drag). With a chord selected, **◀ ▶** move the words under it to make room.
- **Words:** tap the words of a line to retype them; chords stay on their syllables. Enter saves, Esc cancels. Spaces at the start of a line are kept.
- **Sections:** **＋ Add section** offers Intro, Verse, Pre-chorus, Chorus, Bridge, Interlude, Instrumental, Tag, Outro a **Note** for the band, or your own name, and lets you choose where it goes (after / before the current section, at the start or the end). Drag **⠿** to move a whole section; **⧉** repeats it, **🗑** deletes it (no question asked — **↶ Undo** brings it back).
- **Lines:** tap **⋮** beside a line for line options: move it **↑ ↓**, push it **◀ ▶**, delete it, add a line below.

**Undo** steps back; changes save instantly for everyone.

## 5. Bar sections (the bar-grid editor)

Use for intros, turnarounds and instrumentals, where there are no lyrics to hang chords on.

Open it from **+ Add instrumental section (bars)** in the song dialog, from **＋ Add section → Intro / Interlude / Instrumental** while editing chords, or by tapping an existing bar section in Edit mode.

| Control | Does |
| --- | --- |
| C D E F G A B | pick the root of the chord |
| ♭ ♯ | flat / sharp |
| m maj sus add dim aug ø N.C. | chord quality (N.C. = no chord) |
| 1–9 | extensions, combine freely (e.g. m + 7, sus + 4, add + 9) |
| / | bass note (D/F♯) |
| Next › (or Space) | move to next beat; at the end of a bar with chords it adds a bar |
| \| (keyboard only) | jump to the next bar |
| % | repeat the previous bar |
| ⌫ / ↶ | delete / undo |
| Bar tab | add/delete bars, repeat start/end (tap again for ×3, ×4), 1st and 2nd endings, bar labels, time signature (4/4, 3/4, 6/8) |
| Section tab | section label, kind, and a box to type the bars (fast entry, below) |

Suggestions above the keypad are chords that fit the song's key; your recently used chords appear too. On a keyboard: letters, Space, `|`, Enter, arrow keys.

**Fast entry** (also valid in a ChordPro file):

```
{start_of_grid: Intro}
{x_grid: instrumental 4/4}
|: G . D/F# . | Em . C . :|x2
{end_of_grid}
```

In edit mode, **Song details** at the top holds title, artist, song key, tempo, time, capo, **song order** and the **leader's note**. Tempo and time are saved in the file, and the order and note travel in the `.pro` too.

`.` holds the previous chord, `%` repeats the previous bar, `:|x3` plays the repeat three times in total, `1.` / `2.` mark endings.

## 6. Printing and saving

**Download** offers **Whole setlist (.pro)** (this is your backup), **This song (.pro)** and **Print / PDF…**. A `.pro` file can be added again through **+ Add songs**. Editors also find **Close session…** here: it deletes the session for everyone, so use it with care.

## Leaving

**⌂ Home** (top right) leaves the session and returns to the home page; rejoin from **Recent**.

## Phones and tablets

ChordRoom works in the browser on phones and tablets. On a phone the toolbar folds behind **⚙ More controls**, and editing hides it to leave room for the song. You can add it to your home screen (Share → Add to Home Screen on iPhone/iPad, or the install option in Chrome) to open it like an app.

Your name is asked for the first time you open each session; change it later from the people list (👥 → **Change my name…**).

## Troubleshooting

- *Can't edit*: you joined as a viewer. Use **View only · Edit…** in the top bar and enter the editor passcode, or ask the owner for it.
- *“Reconnecting…”*: ChordRoom retries automatically.
- *No sound*: tap Play once (browsers need a tap before audio); check device volume.
- *Chords look wrong after import*: check the warnings in the preview and edit the source text.
