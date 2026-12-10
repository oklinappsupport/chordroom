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
        <h3>Good to know</h3>
        <ul>
          <li>With no signal, the last session you opened still opens (read-only) on this device.</li>
          <li>Sessions are deleted after 7 days without activity. Keep your own copy: <b>Download</b> saves the setlist as a file.</li>
          <li>Lost the passcode? Any editor can set a new one under <b>Share</b>.</li>
          <li>Lost the connection? ChordRoom reconnects by itself.</li>
          <li>Only add songs you have the right to use.</li>
        </ul>
      </section>
      <p><button className="btn primary" onClick={onBack}>Got it — back to start</button></p>
    </div>
  );
}
