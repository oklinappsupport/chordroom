# ChordRoom usage guide

ChordRoom is a shared chord-sheet room for a band or worship team. One person (the **leader**) builds the setlist; everyone else (the **musicians**) opens a link and sees it live. No accounts.

An in-app version of the basics lives at `/#/help`.

## 1. Start a session

1. Open the site, enter your name and a session name (and optional date), press **Create session**.
2. Press **Share**. Two links:
   - **Musician link**: send to the team. View-only, can transpose their own copy.
   - **Leader link**: keep private. Contains the key that allows editing. Open it once on each leader device; the device remembers it.
3. Musicians open the link and type their name.

Sessions are deleted after 14 days without activity. Use **Download** to keep your own copy.

## 2. Add songs

**+ Add songs** → paste text or drop files (ChordPro `.cho/.pro`, plain `.txt`). ChordRoom detects chords-over-lyrics and converts it. Lines it cannot read with confidence are flagged as warnings instead of guessed — fix them in the preview. Reorder by dragging in the setlist.

Chord-sheet formats:

```
{title: Amazing Grace}
{key: G}
{time: 3/4}
[G]Amazing [G7]grace, how [C]sweet the [G]sound
```

## 3. Playing live

- Tap a song to show it. Musicians following the leader move with you; others can tap **jump there**.
- **Transpose** is per person: use **My key − / +** (and **reset**); nobody else is affected. The leader's **Song key** selector only declares which key the chart is written in (fix it if ChordRoom guessed wrong); it never moves chords. Leaders can also press **set for everyone** next to their transposition to rewrite the chart in that key.
- **▶ Play** (left end of the toolbar) gives a one-bar count-in click, then plays the chords bar by bar. Set BPM and time signature beside it. Chord lengths follow the bar editor; plain lyric chords last one bar unless you set beats.
- Font size (**A− / A+**), full screen (**⛶**) and songs **On screen** are in the toolbar; the light/dark theme button (☀/☾) is in the header; printing is under **Download**.

## 4. Editing chords

**✎ Edit chords** (leader). Tap a chord to change it or set its length in beats; tap a word to add a chord; **Undo** steps back; changes save instantly for everyone.

## 5. Bar sections (the bar-grid editor)

Use for intros, turnarounds and instrumentals, where there are no lyrics to hang chords on.

Open it from **+ Add instrumental section (bars)** in the song dialog, from **＋ Bar section** while editing chords, or by tapping an existing bar section in Edit mode.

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

`.` holds the previous chord, `%` repeats the previous bar, `:|x3` plays the repeat three times in total, `1.` / `2.` mark endings.

## 6. Printing and backup

**Download** offers **Whole setlist (.pro)**, **This song (.pro)**, **Session backup (.json)** (leader only) and **Print / PDF…**. A `.pro` file can be added again later through **+ Add songs**; there is no one-click restore of a `.json` backup. Keep your own copies of songs. The leader also finds **Close session…** here.

## Troubleshooting

- *Can't edit*: you opened the musician link. Use the leader link.
- *“Reconnecting…”*: ChordRoom retries automatically.
- *No sound*: tap Play once (browsers need a tap before audio); check device volume.
- *Chords look wrong after import*: check the warnings in the preview and edit the source text.
