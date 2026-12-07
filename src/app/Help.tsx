import { useEffect } from 'react';

import { lazy, Suspense } from 'react';

const Tour = lazy(() => import('./tour/Tour'));

/** First-timer tutorial: a short, plain-language walkthrough. Shown at #/help. */
export function Help({ onBack }: { onBack: () => void }) {
  // The link sits at the foot of the home page; start the tutorial at its top, not at that scroll position.
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="home help">
      <p><button className="btn ghost" onClick={onBack}>← Back</button></p>
      <h1>Getting started with ChordRoom</h1>
      <p className="muted">Five minutes, no account needed. One person leads; everyone else just opens a link.</p>

      <Suspense fallback={<p className="muted small">Loading the walkthrough…</p>}><Tour /></Suspense>

      <section className="card">
        <h3>1 · Start a session (leader)</h3>
        <ol>
          <li>On the home page, type your name and a session name (for example “Friday jam”) and press <b>Create session</b>.</li>
          <li>Choose an <b>editor passcode</b> (a random one is suggested), then press <b>Share</b> and send the one <b>session link</b> to your team. Keep the <b>owner link</b> private: it always lets you in.</li>
          <li>Everyone opens the link, types a name and chooses <b>View only</b> or <b>Edit</b> (editing asks for the passcode). No install, no sign-up.</li>
        </ol>
      </section>

      <section className="card">
        <h3>2 · Add songs</h3>
        <ol>
          <li>Press <b>+ Add songs</b> in the setlist.</li>
          <li>Paste a chord sheet (chords above the lyrics, or ChordPro with [G] in the text) or upload a file. ChordRoom shows a preview with any warnings.</li>
          <li>Check the preview, then <b>Add to setlist</b>. Drag songs in the list to reorder them.</li>
          <li>Pasting is just a head start. Only have the words? Tick <b>Plain lyrics</b> and add the chords on the page afterwards. Everything can be fixed there with <b>✎ Edit chords</b>.</li>
        </ol>
        <p className="muted small">Only paste songs you have the right to use. Lines that are not clearly chords are flagged rather than guessed.</p>
      </section>

      <section className="card">
        <h3>3 · Play along and change keys</h3>
        <ul>
          <li>Everyone has their own view: tap any song to open it on your device only. The leader can tick <b>Lead the band</b> so musicians who tick <b>Follow leader</b> move along.</li>
          <li>Each person can <b>transpose</b> their own copy to a key that suits their instrument without affecting anyone else.</li>
          <li><b>▣ Live</b> is a full-screen view for performing: tap the left or right edge to change songs. <b>⤢ One page</b> fits a whole song on one screen, no scrolling.</li>
          <li><b>▶ Play</b> counts in one bar, then plays the chords bar by bar so you can hear the progression. Set BPM and time signature beside it.</li>
        </ul>
      </section>

      <section className="card">
        <h3>4 · Edit chords (leader)</h3>
        <ul>
          <li>Press <b>✎ Edit chords</b>. Tap a chord to change it or set how many beats it lasts. Tap a word to add a chord above it.</li>
          <li>Tap the <b>⋮</b> beside a line to move it up or down, delete it, or retype it. <b>＋ Lyric line / Section / Blank</b> add new lines.</li>
          <li>Made a mistake? <b>↶ Undo</b> steps back. Changes save instantly for everyone.</li>
        </ul>
      </section>

      <section className="card">
        <h3>5 · Bars: intros, turnarounds, instrumentals</h3>
        <p>For parts with no lyrics, use a <b>bar section</b> — a grid of bars like a real chart.</p>
        <ul>
          <li>In the editor press <b>＋ Bar section</b> (or <b>＋ Add instrumental section (bars)</b> when adding a song). Tap a beat, then pick a chord on the keypad.</li>
          <li>Keypad: letter (C D E F G A B), then <b>♭ ♯</b>, then quality (m, maj, sus, add, dim, aug) and extensions 1–9, and <b>/</b> for a bass note like D/F♯.</li>
          <li><b>Next ›</b> (or Space) moves to the next beat; <b>%</b> repeats the previous bar; <b>⌫</b> deletes; <b>↶</b> undoes. On a keyboard, <b>|</b> jumps to the next bar.</li>
          <li>Repeat signs, 1st/2nd endings, bar labels and the time signature are on the <b>Bar</b> tab. An empty beat keeps the previous chord ringing.</li>
          <li>Suggested chords for the song’s key sit above the keypad; your recent chords are remembered.</li>
          <li>In Edit chords mode, tap any bar section to reopen its editor.</li>
        </ul>
      </section>

      <section className="card">
        <h3>Good to know</h3>
        <ul>
          <li>Sessions are deleted after 14 days without activity. Use <b>Download</b> to keep your own copy of the setlist.</li>
          <li>If someone loses the connection, ChordRoom reconnects automatically.</li>
          <li>Lost the passcode? The owner can set a new one under <b>Share</b> (the creating device also shows the current one). Lost the owner link? Anyone with the passcode can still edit, but only the owner link can change the passcode.</li>
        </ul>
      </section>
      <p><button className="btn primary" onClick={onBack}>Got it — back to start</button></p>
    </div>
  );
}
