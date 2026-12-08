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

- Every device has its own view of the shared setlist: tap any song to open it on your device only. Songs, chords and edits are shared by everyone; which song you are looking at is not.
- **Transpose** is per person: use **My key − / +** (and **reset**); nobody else is affected. The leader's **Song key** selector only declares which key the chart is written in (fix it if ChordRoom guessed wrong); it never moves chords. Leaders can also press **set for everyone** next to their transposition to rewrite the chart in that key.
- **▶ Play** (left end of the toolbar; on a phone in the **⋯** menu, with a **■ Stop** button floating while it plays) gives a one-bar count-in click, then plays the chords bar by bar. Set BPM and time signature beside it. Chord lengths follow the bar editor; plain lyric chords last one bar unless you set beats.
- **Layout**: *1 per page* (default), *2 per page* (side by side) or *4 per page* on screen. **Save as PDF…** has its own layouts, including a two-column flow.
- Font size (**A− / A+**), full screen (**⛶**) and songs **On screen** are in the toolbar; the light/dark theme button (☀/☾) is in the header; printing is under **Download**.

### Live view and one page

- **▣ Live** shows the song and nothing else: no bars, buttons or setlist (and full screen where the browser allows it; not on iPhone). Tap the right side of the screen for the next song and the left side to go back, swipe, or use the arrow keys. A tap in the middle shows a small bar for a few seconds with **✕ Exit**, the song list and your key − / +. The faint **✕** in the top corner (or Esc) always leaves live view; the first time, a short hint explains this. The screen stays awake.
- Live view always fits the whole song on the screen, whatever the One page setting: it picks the largest text that fits, and uses two or more columns when that gives clearly bigger text (for example on a tablet or a phone turned sideways). Only when even that would be too small to read does the song scroll instead. It recalculates when you rotate the device or change songs.
- **⤢ One page** shrinks or grows the text so the whole song fits on the screen with no scrolling in the normal view.

## 4. Editing chords

**✎ Edit chords** (editors) edits the song right on the sheet:

- **Chords:** tap a chord to select it. **◀ ▶** move it one character left or right (a letter, a space or one Chinese character). Moving it left past the first character makes room in front of the words (they move right); moving it right past the end adds room after the last word, and moving back takes that room away again. Tap the chord's name to change it on the keypad (on a wide screen the keypad is always open); set its length in beats below. With a chord selected, the arrow keys on a keyboard move it too.
- **Gap:** with a chord selected, **Gap before it − +** adds or takes away room in front of that chord: the chord and everything after it move, but no chord gets longer or shorter and the bars stay the same. Use it to spread out chords that sit close together (for example an instrumental line "G C D"). It shows in the normal view, live view and print, and is saved in the file as extra spaces. − never removes the one space between two words. **◀ ▶** are different: they move the chord itself along the words.
- **Adding chords:** tap an empty spot above the words to add one there, or beside the last word to add one after the end. For a chord in front of the first word, add it on the first word and press ◀.
- **Drag** a chord to move it (on touch: press and hold, then drag). Drop it in the margin left of a line (it lights up while dragging) to put it in front of the words, or beside the last word to put it after the end.
- **Words:** tap the words of a line to retype them; chords stay on their syllables and remain visible above the text field while you type. Enter saves, Esc cancels. Spaces at the start of a line are kept.
- **Sections:** **＋ Add section** offers Intro, Verse, Pre-chorus, Chorus, Bridge, Interlude, Instrumental, Tag, Outro a **Note** for the band, or your own name, and lets you choose where it goes (after / before the current section, at the start or the end). Drag **⠿** to move a whole section; **⧉** repeats it, **🗑** deletes it (no question asked — **↶ Undo** brings it back).
- **Lines:** tap the faint **⋮** beside a line for line options: move it **↑ ↓**, indent it **⇤ ⇥** (the whole line, chords and all), delete it, add a line or a blank line below.

The bar at the top of the song while editing holds **＋ Section**, **↶ Undo** and **Done** (and says what was just deleted). The chord editor and line options appear at the bottom only while a chord or line is selected. **Undo** steps back; changes save instantly for everyone.

## 5. Bar sections (the bar-grid editor)

**Width on the sheet** (below the bars in the editor): *Narrow* (the default, also for sections saved before), *Medium* or *Full*, set for each section. The bars you tap stay full size; a small preview underneath shows how the section will look on the song sheet. In the file it is written as `{x_grid: intro 4/4 medium}` or `… full`; narrow needs nothing.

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

**Download** offers **Whole setlist (.pro)** (this is your backup), **This song (.pro)** and **Save as PDF…**. A `.pro` file can be added again through **+ Add songs**. Editors also find **Close session…** here: it deletes the session for everyone, so use it with care.

In the print flow layout each song starts a new column. Use the selector beside a song to put it in a particular column, or to let it **follow on under the previous song**.

## Leaving

**⌂ Home** (top right; on a phone **⋯ → Leave session**) leaves the session and returns to the home page; rejoin from **Recent**.

## Phones and tablets

ChordRoom works in the browser on phones and tablets. On a phone (also turned sideways) and a tablet held upright, the song gets nearly the whole screen: one slim bar at the top with the setlist (☰ or tap the song's name), ‹ › for the previous / next song and **⋯**. The **⋯** menu slides up from the bottom with everything else (Live, Edit chords, One page, Play, my key, tempo, text size, layout, Share, People, Download / Save as PDF, theme, help, leaving the session) and closes again when you tap outside it. While editing, the panel at the bottom stays small: a chord's keypad only opens when you tap the chord's name, and the line you are editing stays visible above it. You can add it to your home screen (Share → Add to Home Screen on iPhone/iPad, or the install option in Chrome) to open it like an app.

Your name is asked for the first time you open each session; change it later from the people list (👥 → **Change my name…**).

## Troubleshooting

- *Can't edit*: you joined as a viewer. Use **View only · Edit…** in the top bar and enter the editor passcode, or ask the owner for it.
- *“Reconnecting…”*: ChordRoom retries automatically.
- *No sound*: tap Play once (browsers need a tap before audio); check device volume.
- *Chords look wrong after import*: check the warnings in the preview and edit the source text.
