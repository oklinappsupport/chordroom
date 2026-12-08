import { lazy, Suspense, useEffect } from 'react';

const Tour = lazy(() => import('./tour/Tour'));

/** First-timer tutorial: a short, plain-language walkthrough. Shown at #/help. */
export function Help({ onBack }: { onBack: () => void }) {
  // Start the tutorial at its top, not at the scroll position of the page that linked here.
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="home help">
      <p><button className="btn ghost" onClick={onBack}>← Back</button></p>
      <h1>Getting started with ChordRoom</h1>
      <p className="muted">No account and nothing to install. One person starts a session; everyone else opens a link.</p>

      <Suspense fallback={<p className="muted small">Loading the walkthrough…</p>}><Tour /></Suspense>

      <section className="card">
        <h3>1 · Start and share</h3>
        <ol>
          <li>On the home page, type your name and press <b>Create session</b>. Keep the suggested <b>editor passcode</b> or choose your own.</li>
          <li>Press <b>Share</b> and send the session link. People open it and pick <b>View only</b>, or <b>Edit</b> with the passcode.</li>
        </ol>
      </section>

      <section className="card">
        <h3>2 · Add songs</h3>
        <ul>
          <li>Press <b>+ Add songs</b> in the setlist. Paste a chord sheet (chords above the words, or ChordPro) or <b>Choose files…</b>, check the preview, then <b>Add to setlist</b>.</li>
          <li>Only have the words? Paste them and add the chords on the page. If a line of words is read as chords, tick <b>Plain lyrics</b>.</li>
          <li><b>Notes</b> (top of the same window) adds a page of plain text, such as the order of service.</li>
          <li>Drag songs by <b>⠿</b> to reorder them.</li>
        </ul>
        <p className="muted small">Only add songs you have the right to use.</p>
      </section>

      <section className="card">
        <h3>3 · Play along</h3>
        <ul>
          <li>Tap a song to open it. The song you look at and your key (<b>My key − +</b>) are yours alone; songs and edits are shared.</li>
          <li><b>▣ Live</b> shows just the song, sized to fit. Tap the right side for the next song, the left to go back, the middle for your key and the list. <b>✕</b> or Esc leaves.</li>
          <li><b>⤢ One page</b> fits a song on the screen without scrolling. <b>▶ Play</b> plays the chords bar by bar.</li>
          <li>On a phone, everything else is in the <b>⋯</b> menu at the top.</li>
        </ul>
      </section>

      <section className="card">
        <h3>4 · Edit chords</h3>
        <ul>
          <li>Press <b>✎ Edit chords</b>. The bar at the top has <b>＋ Section</b>, <b>↶ Undo</b> and <b>Done</b>. Changes save at once for everyone.</li>
          <li>Tap a chord: <b>◀ ▶</b> move it one letter (or character), <b>Lasts − +</b> sets its beats, and tapping its name opens the keys to change it. <b>Gap before it +</b> spaces out chords that sit too close.</li>
          <li>Tap above the words to add a chord. Drag a chord to move it (touch: press and hold). Tap the words to retype them.</li>
          <li>Tap <b>⋮</b> beside a line to move, indent or delete it, or add a line. Nothing asks before deleting: <b>↶ Undo</b> brings it back.</li>
        </ul>
      </section>

      <section className="card">
        <h3>5 · Bars for intros and instrumentals</h3>
        <ul>
          <li><b>＋ Section</b> → Intro, Interlude or Instrumental opens the bar editor. Tap a beat, then build the chord on the keys (C–B, ♭ ♯, m, 7, <b>/</b> for a bass note).</li>
          <li><b>Next ›</b> (or Space) moves on; <b>%</b> repeats the bar before. Repeats, endings and the time signature are on the <b>Bar</b> tab.</li>
          <li>Bars are drawn narrow on the sheet; choose <b>Medium</b> or <b>Full</b> under the chart. Tap a bar section while editing to change it.</li>
        </ul>
      </section>

      <section className="card">
        <h3>6 · Print or save a PDF</h3>
        <ul>
          <li><b>Download</b> (phone: <b>⋯</b>) → <b>Save as PDF…</b>. Pick the songs, layout and paper.</li>
          <li>Each song starts a new column. Press <b>−</b> to put a song under the one before it, <b>+</b> to give it its own column again.</li>
          <li>Press <b>Save as PDF</b>, then choose <b>Save as PDF</b> in the print window (iPhone/iPad: Share → Save to Files).</li>
        </ul>
      </section>

      <section className="card">
        <h3>Good to know</h3>
        <ul>
          <li>Sessions are deleted after 14 days without activity. Keep your own copy: <b>Download</b> saves the setlist as a file.</li>
          <li>Lost the passcode? Any editor can set a new one under <b>Share</b>.</li>
          <li>Lost the connection? ChordRoom reconnects by itself.</li>
        </ul>
      </section>
      <p><button className="btn primary" onClick={onBack}>Got it — back to start</button></p>
    </div>
  );
}
