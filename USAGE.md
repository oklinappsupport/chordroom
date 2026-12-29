# ChordRoom usage guide

ChordRoom is a shared chord-sheet room for a band or worship team. Someone creates a session and builds the setlist; everyone else opens the link and sees it live. **Editors** can change songs; **viewers** can read them and set their own key. No accounts.

An in-app version of the basics lives at `/#/help`.

## 1. Start a session

1. Open the site, enter your name and a session name (and optional date), press **Create session**.
2. Press **Share** and send the **session link** to the team. **🔑 Copy link + passcode (for editors)** copies the link and the editor passcode together; **Copy link** leaves the passcode out. Opening it, each person picks **View only** (read, and shift the key on their own screen) or **Edit** (needs the editor passcode).
   - **Find by name (opt-in):** sessions stay private by default. To let teammates find one from the home page (**Join a session → Find a session**), turn on **Allow finding this session by name** when creating or inside **Share** (where editors can also edit the **Owner name** for search).
   - Change or remove the passcode any time in **Share** (any editor). Changing it puts current editors back to viewing until they enter the new one. Editors can also **rename the session** by clicking its name at the top (on a phone, open **⋯** first); the browser tab shows that name. Editors can edit songs and close the session; viewers can only look.
   - The device that created the session can always edit it and set a new passcode, even if the old one is forgotten.
3. Musicians open the link and type their name. When an editor edits a song, teammates see Google-Docs-style **live editing presence** (who is editing which song and line).

Sessions are deleted after 7 days without activity; the time left is shown beside **Live** (on a phone, in the **⋯** menu), and hovering it, or opening **Share**, also shows when the session was created. Any change restarts the countdown, and so does someone opening the session (counted at most once every 6 hours). Use **Download** to keep your own copy.

**No signal:** this device keeps the app and the last session you opened, and only that one: opening another session replaces it. With no connection the session opens read-only, marked **Offline · saved copy**, and refreshes when the connection returns. It is cleared when the session is closed or has expired.

## 2. Add songs

**+ Add songs** → paste text (including **📋 Paste clipboard** and smart HTML paste), import a **Google Docs link**, or drop/upload files (ChordPro `.cho/.pro`, `.txt`, `.docx`, `.rtf`, `.pdf`, `.html`, `.md`, `.crd`). If a chord line has lost its spacing (`D G A D` over a long line), the chords are spread along the words and you are asked to check them. Empty sections are automatically removed on import. A downloaded setlist file brings all its songs back at once (a 📝 notes page comes back as an ordinary page). ChordRoom detects chords-over-lyrics and converts it to ChordPro. Pasting is only a head start: the original paste is not kept, and the final polish is done on screen with **✎ Edit chords**. If you only have lyrics, tick **Plain lyrics (add chords later)**; the song opens straight in the chord editor so you can tap above a word and put a chord over it. Lines it cannot read with confidence are flagged as warnings instead of guessed — fix them in the preview. Reorder by dragging in the setlist.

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
- **Key, `♭ / ♯` & `Edit / View` mode:** an editor’s **Key − / +** and **♭ / ♯** (switches *all* chords between flats and sharps, e.g. `D#m ↔ Ebm`, even in natural keys) change the song for the whole band. Editors can switch the top **Edit / View** toggle to **View** anytime so **My key − / +** and **♭ / ♯** change only their own screen (handy for a capo) without touching the band’s chart; true viewers always stay in View mode. If ChordRoom guessed the written key wrong, correct it under **Edit chords → Song details → Song key**; that only renames the key and moves no chords.
- **My note & Draw (private to your device):** tap **My note** to keep personal per-song reminders, or **Draw** to sketch directly on the sheet (Black / Red / Blue pen, Eraser, Undo, Clear, and **two-finger pinch-zoom & pan**). Both are saved only on your device and hidden when printing.
- **▶ Play** (left end of the toolbar; on a phone in the **⋯** menu, with a **■ Stop** button floating while it plays) gives a one-bar count-in click, then plays the chords bar by bar while the sheet scrolls to the chord being played. To start part-way, **tap a line** and press **▶ From here** (tap another line while it plays to jump there; while editing, use **⋮ → Play from here**). Set BPM and time signature beside it. Chord lengths follow the bar editor; plain lyric chords last one bar unless you set beats.
- **Layout**: *1 column per page* (default), *2 columns per page* (two songs side by side) or *4 per page (2 × 2)* on screen. **Save as PDF…** has its own layouts, including a two-column flow.
- Font size (**A− / A+**) and full screen (**⛶**) are in the toolbar; the light/dark theme button (☀/☾) is in the header; **Save as PDF** is under **Download**.

### Live view and one page

- **▣ Live** shows the song and nothing else inside your browser window (it does not jump out into OS fullscreen; press **⛶** in the toolbar if you want browser fullscreen). Tap the right side of the screen for the next song and the left side to go back, swipe, or use the arrow keys. A tap in the middle shows a small bar for a few seconds with **✕ Exit**, the song list, **Key − / +** & **♭ / ♯**, **My note**, **Draw**, and **Lyrics / Chords** (lyrics-only mode). The faint **✕** in the top corner (or Esc) always leaves live view; the first time, a short hint explains this. The screen stays awake.
- Live view always fits the whole song on the screen, whatever the One page setting: it picks the largest text that fits, and uses two or more columns when that gives clearly bigger text (for example on a tablet or a phone turned sideways). Only when even that would be too small to read does the song scroll instead. It recalculates when you rotate the device or change songs.
- **⤢ One page** shrinks or grows the text so the whole song fits on the screen with no scrolling in the normal view.

## 4. Editing chords

**✎ Edit chords** (editors) edits the song right on the sheet. You edit in the key shown on screen, even after a key change.

A word with chords inside it is always drawn whole. When those chords are too wide to sit exactly over their letters, the later ones move slightly right, and extra room is added after the word if needed.

- **Chords:** tap a chord to select it. **◀ ▶** move it one character left or right (a letter, a space or one Chinese character). Moving it left past the first character makes room in front of the words (they move right); moving it right past the end adds room after the last word, and moving back takes that room away again. Tap **( )** (in the toolbar or on the keypad) to toggle small optional/passing parentheses like `(G)` or `(Am7)`—consecutive parenthesized chords automatically display under one pair of parentheses `(Am/F# Bm/G# Cm/A)`. Use the **Above (alt)** tab inside the keypad to float an alternate/tail chord (e.g. `2. F#m7` or `(Em7)`) directly above a chord, saved cleanly as `{x_alt: …}`. Tap the chord's name to change it on the keypad (on a wide screen the keypad is always open); set its length in beats below. With a chord selected, the arrow keys on a keyboard move it too.
- **Gap:** with a chord selected, **Gap before − / +** (or **Shift + ← / →** on a keyboard) adds or takes away blank space in front of that chord, showing the count of extra spaces right between the buttons: the chord and everything after it move, but no chord gets longer or shorter and the bars stay the same. **Line − / +** beside it (and **↔− / ↔+** in **⋮** line options) spreads out or tightens every chord after the first on the whole line in one tap. Use it instead of fake blank chords so `.pro` files, transposition, and play-along audio stay clean (for actual silent bars, use **N.C.** in the bar-grid editor). − never removes the single space between two English words. **◀ ▶** are different: they move the chord itself along the words.
- **Adding chords:** tap an empty spot above the words to add one there, or beside the last word to add one after the end. With an existing chord selected, press **＋ After** (or **`+`** on a keyboard) to drop a new chord right after it—and use **Add & next ›** (or **Shift+Enter**) to keep chaining chords (`G → C → D → Em`) without closing the keypad. For a chord in front of the first word, add it on the first word and press ◀.
- **Drag** a chord to move it (on touch: press and hold, then drag). Drop it in the margin left of a line (it lights up while dragging) to put it in front of the words, or beside the last word to put it after the end.
- **Words:** tap the words of a line and type right there; the cursor goes where you tapped, and the chords stay above on their syllables. Enter saves, Esc cancels. Spaces at the start of a line are kept.
- **Sections & bottom buttons:** the small **＋** before each section (and **＋ Line** / **＋ Add section** at the bottom) adds a lyric line, Intro, Verse, Pre-chorus, Chorus, Bridge, Interlude, Instrumental, Tag, Outro, a **Note** for the band, or your own name. Drag **⠿** to move a whole section; **⧉** repeats it, **🗑** deletes it (no question asked — **↶ Undo** brings it back).
- **Lines:** tap the faint **⋮** beside a line for line options: move it **↑ ↓**, indent it **⇤ ⇥** (the whole line, chords and all), spread/tighten chords **↔− / ↔+**, delete it, or add a line or section below. For **several lines at once**, press **Select more**, then tap the last line (or Shift-click its **⋮**): move, indent, delete them, **⧉ Duplicate**, or **Make section** to put them under a Verse, Chorus, Bridge and so on (tap the heading afterwards to rename it).
- **Break a line in two:** tap a chord and press **↵ Next line**: that chord and everything after it move to a new line below. Or, while typing a line's words, press **Shift+Enter** where you want the break (**Enter** finishes editing). A break never lands inside a word; the whole word moves down. In a two-language song the other language is broken at the matching place, so the pairs stay together. **⤴ Join next** (in the line options) puts two lines back into one.

The bar at the top of the song while editing holds **↶ Undo** and **Done** (and says what was just deleted). The chord editor and line options appear at the bottom only while a chord or line is selected. **Undo** steps back; changes save instantly for everyone.

**Song details**, at the top of the song in edit mode, holds title, artist, song key, tempo, time, capo, **song order** and the **leader's note**. Tempo and time are saved in the file, and the order and note travel in the `.pro` too.

## 5. Bar sections (the bar-grid editor)

Use for intros, turnarounds and instrumentals, where there are no lyrics to hang chords on.

Open it from **+ Add instrumental section (bars)** in the song dialog, from **＋** between sections (or **＋ Add section**) **→ Intro / Interlude / Instrumental** while editing chords, or by tapping an existing bar section in Edit mode.

**Width on the sheet** (below the bars in the editor): *Narrow* (the default, also for sections saved before), *Medium* or *Full*, set for each section. The bars you tap stay full size; a small preview underneath shows how the section will look on the song sheet. In the file it is written as `{x_grid: intro 4/4 medium}` or `… full`; narrow needs nothing.

| Control | Does |
| --- | --- |
| C D E F G A B | pick the root of the chord |
| ♭ ♯ | flat / sharp |
| m maj sus add aug + N.C. | chord quality (N.C. = no chord) |
| ° ø alt | diminished (written `dim`), half-diminished (`m7b5`), altered (`7alt`) |
| 1–7 and 9 | extensions, combine freely (e.g. m + 7, sus + 4, add + 9, 1 + 3 = 13) |
| / | bass note (D/F♯) |
| Next › (or Space) | move to next beat; at the end of a bar with chords it adds a bar |
| \| (keyboard only) | jump to the next bar |
| 𝄆 𝄇 1. 2. | repeat start and end (tap again for ×3, ×4), 1st and 2nd ending |
| [A] and 4/4 | bar label (A to D); time signature of the section |
| +bar −bar | add a bar after this one; delete this bar |
| % | repeat the previous bar |
| ⌫ / ↶ | delete / undo |
| Bar tab | the same bar options with full names, plus **Bar before** and a label of your own |
| Section tab | section label, kind, and a box to type the bars (fast entry, below) |

Your recently used chords appear above the keypad. On a keyboard: letters, Space, `|`, Enter, arrow keys.

**Fast entry** (also valid in a ChordPro file):

```
{start_of_grid: Intro}
{x_grid: instrumental 4/4}
|: G . D/F# . | Em . C . :|x2
{end_of_grid}
```

`.` holds the previous chord, `%` repeats the previous bar, `:|x3` plays the repeat three times in total, `1.` / `2.` mark endings.

## 6. Save as PDF and backups

**Download** offers **Whole setlist (.pro)** (this is your backup), **This song (.pro)** and **Save as PDF…**. The files are saved in the key you see: a key change made by an editor for everyone, or your own **Key − / +** shift as a viewer. They also keep tempo, time, capo, play order, notes, chord lengths and bar sections. A `.pro` file can be added again through **+ Add songs**. Editors also find **Close session…** here: it deletes the session for everyone, so use it with care.

**Save as PDF…** shows a preview of the pages. Choose the layout, paper, orientation and text size, tick the songs you want and reorder them with **↑ ↓**. Then press **Save as PDF** and, in the window that opens, set the destination to **Save as PDF** (iPhone/iPad: tap Share, then Save to Files).

**1 song per page** can set that song in 1, 2 or 3 columns; **Auto** picks whichever allows the biggest text without breaking many lines. A song with Chinese and English lines is shown with both; **Both / English / 中文** under its title changes that on your device only, and the PDF follows it. In **Both**, the two languages are lined up: each chord has one column with both sets of words under it. The same buttons appear while editing: choose **中文** (or **English**) to move chords over that language's words. Each language keeps its own positions; renaming, adding, removing or re-timing a chord changes both. In the columns layouts and **1 song per page**, **＋ Add column** under a song lets you pick which section starts each further column (**✕** removes it). Automatic sizes are chosen so that no line runs onto a second row, unless a line is too long even at the smallest size. Each song in the list also has **A− / A+** for a text size of its own (**Auto** goes back); a song with its own size is not shrunk, so it may take more room or another page. In the flow (columns) layout each song starts a new column. Under a song's name, **−** puts it under the song before it and **+** gives it its own column again. **More options** holds leader notes and, for viewers who shifted their key, those key changes (both on by default), page numbers and margins.

## Leaving

**⌂ Home** (top-left beside **☰** on desktop, or the **⌂** icon beside **☰** on phones and tablets; also in **⋯ → Leave session**) leaves the session and returns to the home page; rejoin from **Recent**.

## Phones and tablets

ChordRoom works in the browser on phones and tablets. On a phone (also turned sideways) and a tablet held upright, the song gets nearly the whole screen: one slim bar at the top with the setlist (☰), **⌂** Home, the song's name, ‹ › for the previous / next song and **⋯**. **⤢ One page** fits the whole song on the screen; pressing it again, or **A−** / **A+**, turns it off. With it off, on a phone the text size is picked so that lines fit across the screen, until you press **A−** or **A+**; from then on your size is kept. On a tablet (≥ 780 px) the top bar also has **▣** Live, **▶** Play, **Key − / +** & **♭ / ♯**, **⤢** One page and **✎** Edit. The **⋯** menu slides up from the bottom with everything else (Live, Edit chords, One page, My note, Draw, Play, Edit/View mode, key, tempo, text size, layout, Share, People, Download / Save as PDF, theme, help, leaving the session) and closes again when you tap outside it. In **Save as PDF…** on phones and portrait tablets, switch between full-screen **Preview** and **⚙ Settings** at the top. While editing, the panel at the bottom stays small: a chord's keypad only opens when you tap the chord's name, and the line you are editing stays visible above it. You can add it to your home screen (Share → Add to Home Screen on iPhone/iPad, or the install option in Chrome) to open it like an app.

Your name is asked for the first time you open each session; change it later from the people list (👥 → **Change my name…**).

## Troubleshooting

- *Can't edit*: you joined as a viewer. Use **View only · Edit…** in the top bar and enter the editor passcode, or ask the owner for it.
- *“Reconnecting…”*: ChordRoom retries automatically.
- *“Offline · saved copy”*: there is no connection, so you are reading the copy kept on this device. It updates by itself when the connection returns. If the page will not open offline at all, open the session once with a connection and reload it, so the device can save it.
- *No sound*: tap Play once (browsers need a tap before audio); check device volume.
- *Chords look wrong after import*: check the warnings in the preview and edit the source text.
