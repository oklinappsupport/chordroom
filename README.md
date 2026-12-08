# ChordRoom

One link for the whole team: the setlist, the chord sheets and the keys, kept in sync live.

ChordRoom is a free, open-source chord-sheet app for bands and worship teams. Someone creates a session, adds songs and shares the link; everyone else opens it on a phone, tablet or laptop. There are no accounts, no ads and nothing to install. Lyrics in Chinese, English or a mix work the same way.

## What it does

- **Shared setlist with live sync:** edits appear on every device. An editor’s key change applies to the whole band; which song you are looking at and your text size stay your own.
- **Import:** paste or upload ChordPro, chords-over-lyrics or plain lyrics. Lines that are not clearly chords are flagged, not guessed.
- **Edit on the sheet:** tap a chord to change or move it, drag it, space chords apart, retype lyrics, and add, reorder or repeat sections.
- **Bar charts** for intros and instrumentals, with repeats and 1st/2nd endings.
- **Live view:** the song only, fitted to the screen; tap or swipe to move through the set.
- **Play-along** with a count-in and a piano sound.
- **Song details and notes:** key, tempo, time, capo, song order, leader's note, and plain-text pages in the setlist.
- **Viewers and editors:** one link for everyone; editing needs a passcode.
- **Save as PDF** with column layouts, and download the setlist as `.pro` files.

How to use it: **[usage guide](USAGE.md)**, or the in-app tutorial at `/#/help`.

## Quick start

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
git clone https://github.com/oklinappsupport/chordroom.git
cd chordroom
npm install
npm run dev
```

`npm run dev` builds the site and runs it with `wrangler dev` on <http://localhost:8787>. No Cloudflare account is needed for this.

For UI work with hot reload, run `npx wrangler dev` in one terminal and `npm run dev:ui` in another (Vite proxies `/api` to the Worker). `npm run build:preview` writes `preview/index.html`, a single file that runs in **demo mode** with no backend: sessions live in the browser and tabs on one device sync with each other.

## Host your own

ChordRoom runs on Cloudflare Workers, and the free plan is enough for a team:

```bash
npx wrangler login
npm run deploy
```

See **[DEPLOY.md](DEPLOY.md)** for the first-time checklist, free-plan limits and the optional admin page.

## How it works

- **Frontend:** React, TypeScript and Vite, with plain CSS.
- **Backend:** one Cloudflare Worker that serves the site and handles `/api/*`.
- **State:** one SQLite-backed Durable Object per session, with hibernating WebSockets.
- **Expiry:** a session is deleted 14 days after its last activity. Set `ROOM_TTL_HOURS` in `wrangler.jsonc` to change this.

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

A short passcode is easier to guess, and anyone you give it to can edit or delete the session. Keep your own copies of anything you care about.

## Status

In use and under active development (December 2026). Phones, tablets and the saved PDF have had limited testing, so please report what you find.

**Ideas for later:**

- Lead / follow mode: an editor leads and everyone's view follows the song they open
- Offline cache, so musicians keep the last synced set if Wi-Fi drops
- Import from `.docx` and Google Docs links (pasting already works)
- One-click restore of a downloaded setlist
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
