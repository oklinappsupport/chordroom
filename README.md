# ChordRoom

One link for the whole team: the setlist, the chord sheets and the keys, kept in sync live.

**Features:** live shared setlist · paste or upload chord sheets (ChordPro, chords-over-lyrics, text) · per-person transposing · chord editor · **bar-grid editor** for intros/instrumentals with repeats and 1st/2nd endings · play-along with count-in and piano sound · per-song details (key, tempo, time, capo, order, leader's note) · notes pages · flow / 1 / 2 / 4-per-page layouts · live view and one-page fit · viewer/editor roles with an editor passcode · print and download · no accounts, no ads.

New to it? See the **[usage guide](USAGE.md)** or the in-app tutorial at `/#/help`.

- **Frontend:** React + TypeScript + Vite (plain CSS, no Tailwind yet)
- **Backend:** one Cloudflare Worker. It serves the built site as static assets and handles `/api/*`.
- **State:** one SQLite-backed Durable Object per room, with WebSockets (hibernation API) for live sync
- **Expiry:** each room sets a Durable Object alarm for `lastActivity + 14 days`. When the alarm fires, the room calls `deleteAll()`.

## Run locally

```bash
npm install
npm test          # song-engine unit tests (vitest)
npm run dev       # builds the site, then runs `wrangler dev` on http://localhost:8787
```

For UI work with hot reload, run `npx wrangler dev` in one terminal and `npm run dev:ui` in another. Vite proxies `/api` to the Worker.

## Deploy (Workers Free plan works)

```bash
npx wrangler login
npm run deploy
```

To connect GitHub for automatic deploys, go to Cloudflare dashboard → Workers & Pages → Create → Import a repository. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`.

> **Use Workers, not Pages.** Pages can't define Durable Objects, so you would need a second Worker anyway. A single Worker with static assets is simpler.

## Layout

```
src/engine/   chord recognition, chords-over-lyrics → ChordPro, ChordPro parser/serialiser, transposition,
              bar grids (grid.ts, stored as {start_of_grid} blocks), key-aware chord suggestions, keypad text rules
src/shared/   room state + ops (the same reducer runs in the Durable Object and in demo mode)
src/worker/   Worker entry + Room Durable Object
src/app/      React UI (home, room, import dialog, song sheet)
tests/        engine tests
```

## How access works

- `POST /api/rooms` returns a random 16-character room id (about 80 bits) and a 12-character leader key (60 bits, no look-alike characters).
  The Durable Object stores only a SHA-256 hash of the leader key.
- Why 12 is enough: only someone who already holds the room link can guess, and each guess is one online request. 60 bits is out of reach even at 10,000 guesses per second for a year.
  The Room object also slows guessing: after 30 wrong keys in an hour it checks at most one key per 10 seconds. Case, spaces and dashes in a key are ignored.
- **One session link**: `/#/r/<id>`. Everyone opens it and picks **View only** or **Edit**. Editing needs the **editor passcode** the owner set (at least 5 letters/digits; case, spaces and dashes ignored). The server stores only a salted SHA-256 hash of it. Simple passcodes are allowed; how guessable it is stays the owner's choice.
- Editors can set, change or remove the passcode (changing it puts the other editors back to viewing until they re-enter it) and can close (delete) the session, at the team's own risk. The creating device also keeps a hidden 12-character owner key as a fallback; old `?k=` links still work.
- Roles: **viewer** (default, read only) and **editor** (knows the passcode: edit songs, manage the passcode, close the session).
- Everyone joins the WebSocket as a viewer. The key or passcode is proved with an `auth` message, so it is never in a request URL or in Workers Logs. Only editor and owner sockets can send ops. Wrong keys and wrong passcodes share one limiter: after 30 in an hour, at most one check per 10 seconds.
- Names are labels, not logins. People are told apart by role, not name; two devices with the same name show as “Name (2)”, and several tabs of one browser count once.
- The server checks every op (types, lengths, ids, a size budget for the whole room), only accepts requests from its own origin, caps sockets per room and message size, and rate-limits messages per socket.
- Musicians receive the state and keep their own transpose and font size in localStorage.

## Configuration

`ROOM_TTL_HOURS` in `wrangler.jsonc` sets how long a room can be inactive before it is deleted. The default is `336`, which is 14 days. To test expiry, run `wrangler dev --var ROOM_TTL_HOURS:0.001`.

## Preview build

`npm run build:preview` writes `preview/index.html`, a single file that runs in **demo mode**. It has no backend: rooms live in the browser, and tabs on the same device sync through BroadcastChannel.

## Status (December 2026)

**Done and deployed:** shared setlist and live sync; importer (ChordPro, chords-over-lyrics, lyrics-only); on-screen chord and line editor; bar-grid editor; play-along; per-device views; notes-only setlist pages; song details with order and leader's note; layouts; live view and one-page fit; roles (viewer / editor passcode); admin overview with Delete (`#/admin`, Worker secret `ADMIN_TOKEN`); tutorial tour; PWA manifest; phone/tablet layout.

**Not yet verified on real hardware:** phones and tablets, audio on iOS, the tutorial in dark theme at phone width.

## Next steps

- Rate-limit `POST /api/rooms` with the Workers Rate Limiting binding
- Add a PWA/offline cache so musicians keep the last-synced set if Wi-Fi drops
- Import from .docx and Google Docs links (paste already works)
- **Lead / follow mode** (removed for now to keep things simple and safe): an editor taps Lead and everyone's view follows the song they open, with a green marker in the setlist and a chip to stop following. It needs a shared "who is leading" flag in the room state, handling of the leader disconnecting, and a clear way to opt out.
- Add Nashville-number display and a capo helper
- One-click restore of a downloaded setlist

## Demo songs and copyright

The built-in demo songs (Amazing Grace, Be Thou My Vision, Holy, Holy, Holy) use public-domain texts and tunes with original chord arrangements written for this project. Please do not add copyrighted lyrics or chord charts to the repository; your users add their own songs at run time.

## Credits

- **Piano sound:** eight notes from the *Salamander Grand Piano* (Yamaha C5) by Alexander Holm, licensed under [Creative Commons Attribution 3.0](http://creativecommons.org/licenses/by/3.0/). Files are in `public/samples/piano/` (about 640 KB, copied from the Tone.js audio collection), with the author's README. They are loaded only when someone presses Play; if they cannot be loaded, a built-in synthesised sound is used. Keep this credit if you redistribute the app.

## Open source

ChordRoom is free software under the [MIT License](LICENSE). There are no ads, tracking or accounts; the only thing stored on the server is a session's setlist, for 14 days after its last activity.

- The code is MIT. The piano recordings in `public/samples/piano/` are not: they are CC BY 3.0 (see Credits above) and keep that licence.
- **Song content is yours to clear.** The demo songs are old hymns in the public domain. Chord sheets and lyrics you paste into a session may be under copyright, so use ChordRoom for what your church licence covers (for example CCLI), and don't publish copyrighted songs in a public session.
- Contributions are welcome: run `npm test` and both `npx tsc -p tsconfig.json` and `npx tsc -p tsconfig.worker.json` before sending a change.
