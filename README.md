# ChordRoom

One link for the whole team: the setlist, the chord sheets and the keys, kept in sync live.

ChordRoom is a free, open-source chord-sheet app for bands and worship teams. Someone creates a session, adds songs and shares the link; everyone else opens it on a phone, tablet or laptop. There are no accounts, no ads and nothing to install. Lyrics in Chinese, English or a mix work the same way.

![A shared setlist with chords over the lyrics](docs/images/sheet.png)

## What it does

**Sharing**

- **One link, live sync:** songs and edits appear on every device. Which song you are looking at and your text size stay your own.
- **Viewers and editors:** editing needs a passcode. **Copy invite for editors** copies the link and passcode together.
- **Keys:** an editor’s **Key − / +** changes the key for the whole band. A viewer’s changes only their own screen (handy for a capo).

**Songs**

- **Import:** paste, upload or drop ChordPro, chords-over-lyrics or plain lyrics. Lines that are not clearly chords are flagged, not guessed.
- **Edit on the sheet:** tap a chord to change or move it, drag it, space chords apart, type lyrics right on the line, and add, reorder or repeat sections. A word with chords inside it is never split apart.
- **Bar charts** for intros and instrumentals, with repeats and 1st/2nd endings.
- **Song details and notes:** key, tempo, time, capo, song order, leader’s note, and plain-text pages in the setlist.

**Playing**

- **Live view:** the song only, fitted to the screen; tap or swipe to move through the set.
- **Play-along:** a count-in, then a piano plays the chords while the sheet scrolls to the one playing.
- **No signal:** the device keeps the last session you opened, so it still opens, read-only, without a connection.

**Keeping copies**

- **Save as PDF** with column layouts.
- **Download** a song or the whole setlist as `.pro` files, in the key on your screen, with tempo, time, chord lengths, bar sections and notes. Add the file back with **+ Add songs** to restore the songs.

Sessions are temporary: one is **deleted after 7 days in which nobody opens or edits it**. The time left is shown in the session.

How to use it: **[usage guide](USAGE.md)**, or the in-app tutorial at `/#/help`.

## Screenshots

**Edit on the sheet:** tap a chord and change it on the keypad, move it, add space or set how long it lasts.

![Editing a chord with the on-screen keypad](docs/images/edit.png)

**Save as PDF:** choose the songs and columns and see the pages before saving.

![The Save as PDF preview with two songs side by side](docs/images/pdf.png)

**On a phone:** the song fills the screen, and everything else is in one menu.

<p>
  <img src="docs/images/phone-song.png" width="300" alt="A Chinese song with its intro bars on a phone">
  <img src="docs/images/phone-menu.png" width="300" alt="The phone menu: live view, editing, key, tempo and sharing">
</p>

## Quick start

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
git clone https://github.com/oklinappsupport/chordroom.git
cd chordroom
npm install
npm run dev
```

`npm run dev` builds the site and runs it with `wrangler dev` on <http://localhost:8787>. No Cloudflare account is needed for this.

For UI work with hot reload, run `npm run build` once, then `npx wrangler dev` in one terminal and `npm run dev:ui` in another (Vite proxies `/api` to the Worker). `npm run build:preview` writes `preview/index.html`, a single file that runs in **demo mode** with no backend: sessions live in the browser and tabs on one device sync with each other.

## Host your own

ChordRoom runs on Cloudflare Workers, and the free plan is enough for a team:

```bash
npx wrangler login
npm run deploy
```

See **[DEPLOY.md](DEPLOY.md)** for the first-time checklist, free-plan limits and the optional admin page.

## How it works

- **Frontend:** React, TypeScript and Vite, with plain CSS. React is the only runtime dependency.
- **Backend:** one Cloudflare Worker that serves the site and handles `/api/*`.
- **State:** one SQLite-backed Durable Object per session, with hibernating WebSockets.
- **Expiry:** a session is deleted 7 days after its last activity (an edit, or someone opening it, counted at most once every 6 hours). Set `ROOM_TTL_HOURS` in `wrangler.jsonc` to change this.
- **Offline:** a small service worker (`public/sw.js`) keeps the app on the device, and the browser keeps a copy of the last session opened.
- **Limits per session:** 40 songs, 20,000 characters per song, about 700,000 characters in all, and 200 connections.

```
src/engine/   chord recognition, import, ChordPro parser/serialiser, transposition, bar grids, editing, page layout
src/shared/   session state and operations (the same code runs in the Durable Object and in demo mode)
src/worker/   Worker entry, session Durable Object, admin registry
src/app/      React UI
tests/        unit tests (vitest)
```

## Access and privacy

- A session id is random (about 80 bits). Whoever has the link can view the session.
- Editing needs the **editor passcode** (at least 5 letters or digits). The creating device also keeps a hidden owner key. The server stores only hashes of both.
- Keys and passcodes are sent as a WebSocket message, never in a URL. Wrong guesses are rate-limited.
- The server checks every operation (types, lengths, a size budget per session), accepts requests from its own origin only, and caps connections and message rates.
- Names are labels, not logins. There is no tracking.
- **On your device:** the browser remembers your name, recent sessions, the passcode or owner key for them, and the songs of the last session you opened. Clearing the site’s data removes it all. Keep that in mind on a shared device.

A short passcode is easier to guess, and anyone you give it to can edit or delete the session. Keep your own copies of anything you care about.

## Status

In use and under active development (December 2026). Phones, tablets and the saved PDF have had limited testing, so please report what you find.

**Ideas for later:**

- Lead / follow mode: an editor leads and everyone's view follows the song they open
- Import from `.docx` and Google Docs links (pasting already works)
- Nashville numbers and a capo helper
- Rate limit on creating sessions

## Contributing

Contributions are welcome. Before sending a change, run:

```bash
npm test
npx tsc -p tsconfig.json
npx tsc -p tsconfig.worker.json
```

Please do not add copyrighted lyrics or chord charts to the repository.

## Songs and copyright

The built-in demo songs are old hymns in the public domain (Amazing Grace, Be Thou My Vision, Holy, Holy, Holy) with chord arrangements written for this project, plus one short Chinese demo song written for it.

**Song content is yours to clear.** What you paste into a session may be under copyright, so use ChordRoom for what your licence covers (for example CCLI), and don't share copyrighted songs publicly.

## Credits

**Piano sound:** eight notes from the *Salamander Grand Piano* (Yamaha C5) by Alexander Holm, licensed under [Creative Commons Attribution 3.0](http://creativecommons.org/licenses/by/3.0/). The files are in `public/samples/piano/` with the author's README. Keep this credit if you redistribute the app.

## License

The code is under the [MIT License](LICENSE). The piano recordings are not: they remain CC BY 3.0.
