import type { Mock } from './steps';

/** Simplified copies of the real screens. They use the app's own class names so they follow the theme, but nothing here is interactive. */
const Btn = ({ t, tour, primary, sm }: { t: string; tour?: string; primary?: boolean; sm?: boolean }) => (
  <span className={'btn' + (primary ? ' primary' : '') + (sm ? ' sm' : '')} data-tour={tour}>{t}</span>
);

function Sheet({ m, edit }: { m: Mock; edit?: boolean }) {
  const title = m.song === 2 ? 'Be Thou My Vision' : 'Amazing Grace';
  return (
    <div className={'sheet tour-sheet' + (m.onePage ? ' tour-fit' : '')}>
      <h2>{title}</h2>
      <div className="sec">Verse 1</div>
      {m.song === 1 ? (
        <>
          <div className="tour-line">
            {edit && <span className="lh" data-tour="handle">⋮</span>}
            <span className="seg"><span className="ch">G</span><span className="tx">Amazing </span></span>
            <span className="seg"><span className="ch">G7</span><span className="tx">grace, how </span></span>
            <span className={'seg' + (edit ? ' tour-edit' : '')}>
              <span className={'ch' + (m.panel ? ' sel' : '')} data-tour="chord">{m.chord}{edit && <span className="bt">{m.beats}</span>}</span>
              <span className="tx">sweet </span>
            </span>
            <span className="seg"><span className="ch">G</span><span className="tx">the sound</span></span>
          </div>
          <div className="tour-line"><span className="seg"><span className="ch"></span><span className="tx">That saved a wretch like me</span></span></div>
          {m.barsAdded && <div className="tour-bars">| G | D | D | D |</div>}
        </>
      ) : (
        <>
          <div className="tour-line"><span className="seg"><span className="ch">D</span><span className="tx">Be Thou my </span></span><span className="seg"><span className="ch">G</span><span className="tx">Vision, O </span></span><span className="seg"><span className="ch">A</span><span className="tx">Lord</span></span></div>
          <div className="tour-line"><span className="seg"><span className="ch"></span><span className="tx">Naught be all else to me</span></span></div>
        </>
      )}
    </div>
  );
}

export function MockScreen({ m }: { m: Mock }) {
  if (m.scene === 'home') {
    return (
      <div className="tour-pad">
        <div className="card tour-card">
          <h3>Start a session</h3>
          <div className="tour-field"><small>Your name</small><div className="tour-input" data-tour="name">{m.name}<i className="tour-caret" /></div></div>
          <div className="tour-field"><small>Session</small><div className="tour-input">Jam Session</div></div>
          <div className="tour-field"><small>Editor passcode</small><div className="tour-input" data-tour="pass">k7m2x</div></div>
          <Btn t={m.creating ? 'Creating…' : 'Create session'} tour="create" primary />
        </div>
      </div>
    );
  }
  if (m.scene === 'add') {
    return (
      <div className="tour-pad">
        <div className="modal tour-modal">
          <h3>Add songs</h3>
          <div className="tour-cols">
            <div className="tour-input tour-paste" data-tour="paste">{m.pasted}<i className="tour-caret" /></div>
            <div className="tour-input tour-preview">{m.pasted ? <><b>Amazing grace</b><br /><small>Read as chords-over-lyrics · Key G</small></> : <small className="muted">Preview</small>}</div>
          </div>
          <div className="tour-right"><Btn t="Add to setlist" tour="save-song" primary /></div>
        </div>
      </div>
    );
  }
  if (m.scene === 'bars') {
    const cells = [0, 1, 2, 3];
    return (
      <div className="tour-pad">
        <div className="modal tour-modal">
          <h3>Add instrumental section</h3>
          <div className="tour-grid">
            {cells.map(i => (
              <div key={i} className={'tour-cell' + (m.cursorBar === i ? ' cur' : '')}>{m.keys[i] ?? (m.keys.length === 3 && i === 3 ? '' : '')}</div>
            ))}
          </div>
          <div className="tour-keys">
            {['C', 'D', 'E', 'F', 'G', 'A', 'B', '♭', '♯', 'm', '/', '7'].map(k => (
              <span key={k} className="btn sm" data-tour={k === 'G' ? 'key-G' : k === 'D' ? 'key-D' : undefined}>{k}</span>
            ))}
            <span className="btn sm" data-tour="key-repeat">%</span>
            <span className="btn sm primary" data-tour="key-next">Next ›</span>
          </div>
          <div className="tour-right"><Btn t="Add section" tour="save-bars" primary sm /></div>
        </div>
      </div>
    );
  }
  if (m.scene === 'live') {
    return (
      <div className="tour-live">
        <div className="live-bar tour-livebar"><span className="btn sm">1. Amazing Grace ▾</span><span className="btn sm">My key − G +</span><span className={'btn sm' + (m.onePage ? ' primary' : '')} data-tour="one-page">⤢ One page</span><span className="spacer" /><span className="btn sm">Exit live</span></div>
        <div className="tour-stage-live"><Sheet m={m} /><div className="tour-edge" data-tour="edge" /></div>
      </div>
    );
  }
  // room and edit
  return (
    <div className="tour-room">
      <div className="topbar tour-top">
        <span className="btn icon">☰</span><b>Jam Session</b><span className="spacer" />
        <span className="btn ghost" data-tour="share">Share</span>
      </div>
      <div className="tour-toolbar">
        <Btn t="▣ Live" tour="live" sm /><Btn t="⤢ One page" sm /><Btn t={m.editing ? '✎ Editing' : '✎ Edit chords'} sm primary={m.editing} />
      </div>
      <div className="tour-body">
        <div className="tour-list">
          <Btn t="+ Add songs" tour="add-songs" primary sm />
          {m.added && <div className="tour-item">1 &nbsp;Amazing Grace <small>G</small></div>}
        </div>
        <div className="tour-main">
          {m.added ? <Sheet m={m} edit={m.editing} /> : <div className="muted tour-empty">Add a song to get started.</div>}
          {m.sharePanel && (
            <div className="popover tour-pop">
              <small>Session link — everyone uses this one</small>
              <div className="tour-input">chordroom…/#/r/x7k2…</div>
              <small>Editor passcode: <b className="passcode">k7m2x</b></small>
              <small>Owner link — keep private</small>
            </div>
          )}
          {m.joinChoice && (
            <div className="card tour-join">
              <b>Join session</b>
              <div className="seg-toggle join-mode"><span className="seg-b">View only</span><span className="seg-b on" data-tour="edit-choice">Edit</span></div>
              <div className="tour-input">k7m2x</div>
            </div>
          )}
          {m.panel && (
            <div className="edit-panel tour-panel">
              <div className="row gap-s"><b className="small">Chord</b><span className="tour-input tour-chip">{m.chord}</span></div>
              <div className="row gap-s">{['G', 'C', 'Am', 'D'].map(c => <span key={c} className="btn sm" data-tour={c === 'Am' ? 'pick-am' : undefined}>{c}</span>)}</div>
              <div className="row gap-s"><small>Lasts (beats):</small>{[1, 2, 4].map(n => <span key={n} className={'btn sm' + (m.beats === n ? ' primary' : '')} data-tour={n === 2 ? 'beat-2' : undefined}>{n}</span>)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
