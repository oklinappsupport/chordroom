import type { Mock } from './steps';

/** Simplified copies of the real screens. They use the app's own class names so they follow the theme, but nothing here is interactive. */
const Btn = ({ t, tour, primary, sm, cls }: { t: string; tour?: string; primary?: boolean; sm?: boolean; cls?: string }) => (
  <span className={'btn' + (primary ? ' primary' : '') + (sm ? ' sm' : '') + (cls ? ' ' + cls : '')} data-tour={tour}>{t}</span>
);

const fmtBeats = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} beat${n === 1 ? '' : 's'}`;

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
            {m.nudged && <span className="seg"><span className="ch"></span><span className="tx">s</span></span>}
            <span className={'seg' + (edit ? ' tour-edit' : '')}>
              <span className={'ch' + (m.panel ? ' sel' : '')} data-tour="chord">{m.chord}</span>
              <span className="tx">{m.nudged ? 'weet ' : 'sweet '}</span>
            </span>
            <span className="seg"><span className="ch">G</span><span className="tx">the sound</span></span>
          </div>
          <div className="tour-line"><span className="seg"><span className="ch"></span><span className="tx">That saved a wretch like me</span></span></div>
          {m.barsAdded && <><div className="sec">Interlude</div><div className="tour-bars">{['G', 'D', 'D', ''].map((c, i) => <span key={i}>{c}</span>)}</div></>}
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

/** One song drawn as a few grey lines on the PDF preview page. */
const PaperSong = ({ t, n }: { t: string; n: number }) => (
  <div className="tour-psong"><b>{t}</b>{Array.from({ length: n }, (_, i) => <i key={i} style={{ width: `${70 + ((i * 37) % 30)}%` }} />)}</div>
);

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
          <div className="tour-head-row">
            <h3>Add songs</h3>
            <span className="seg-toggle"><span className="seg-b on">Songs</span><span className="seg-b">Notes</span></span>
            <span className="spacer" />
            <Btn t="Choose files…" sm cls="ghost tour-wide" />
          </div>
          <div className="tour-cols">
            <div className="tour-input tour-paste" data-tour="paste">{m.pasted}<i className="tour-caret" /></div>
            <div className="tour-input tour-preview">{m.pasted ? <><b>Amazing grace</b><br /><small className="muted">Read as chords-over-lyrics · Key G</small></> : <small className="muted">Preview appears here</small>}</div>
          </div>
          <div className="tour-right"><Btn t="Cancel" sm cls="ghost" /><Btn t="Add to setlist" tour="save-song" primary sm /></div>
        </div>
      </div>
    );
  }
  if (m.scene === 'bars') {
    const cells = [0, 1, 2, 3];
    return (
      <div className="tour-pad">
        <div className="modal tour-modal">
          <h3>Add bars: Interlude</h3>
          <div className="tour-bar-wrap">
            <div className="tour-grid">
              {cells.map(i => (
                <div key={i} data-tour={`cell-${i}`} className={'tour-cell' + (m.cursorBar === i ? ' cur' : '')}>{m.keys[i] ?? (m.cursorBar === i ? m.draft : '')}</div>
              ))}
            </div>
            <div className="tour-kp">
              <div className="tour-kp-tabs"><b>Chord</b><span>Bar</span><span>Section</span><small className="muted">Bar {m.cursorBar + 1}/4 · beat {m.beat}</small></div>
              <div className="kp-keys">
                {['C', 'D', 'E', 'F', 'G', 'A', 'B', '♭', '♯', 'm'].map(k => <span key={k} className={'kp-key' + ('ABCDEFG'.includes(k) ? ' nt' : '')} data-tour={`key-${k}`}>{k}</span>)}
                {['1', '2', '3', '4', '5', '6', '7', '9', '°', 'ø'].map(k => <span key={k} className="kp-key">{k}</span>)}
                {['𝄆', '𝄇', '1.', '2.', '[A]', '4/4', '+bar', '−bar', '%', '↶'].map(k => <span key={k} className="kp-key opt" data-tour={k === '%' ? 'key-repeat' : undefined}>{k}</span>)}
                <span className="kp-key next" data-tour="key-next">Next ›</span>
              </div>
            </div>
          </div>
          <div className="tour-right"><span className="muted small tour-wide">Width on the sheet: <b>Narrow</b> · Medium · Full</span><span className="spacer" /><Btn t="Add section" tour="save-bars" primary sm /></div>
        </div>
      </div>
    );
  }
  if (m.scene === 'live') {
    return (
      <div className="tour-live">
        <div className="tour-stage-live"><Sheet m={m} /><span className="tour-live-x" aria-hidden>✕</span><div className="tour-edge" data-tour="edge" /></div>
      </div>
    );
  }
  if (m.scene === 'pdf') {
    const songs = [{ t: 'Amazing Grace', col: 1 }, { t: 'Be Thou My Vision', col: m.under ? 1 : 2 }];
    return (
      <div className="tour-pad">
        <div className="modal tour-modal tour-pdf">
          <h3>Save as PDF</h3>
          <div className="tour-pdf-body">
            <div className="tour-pdf-opts">
              <div className="tour-field"><small>Layout</small><div className="tour-input">Flow — as many songs per column as fit</div></div>
              <small><b>Songs (2/2)</b></small>
              {songs.map((s, i) => (
                <div key={s.t} className="tour-pick">
                  <span>☑ {i + 1}. {s.t}</span>
                  {i > 0 && (
                    <span className="tour-step">
                      <span className={'tour-cstep' + (m.under ? ' off' : '')} data-tour="col-minus">−</span>
                      <span className={'tour-cname' + (m.under ? ' chosen' : '')}>Column {s.col}</span>
                      <span className={'tour-cstep' + (m.under ? '' : ' off')}>+</span>
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="tour-paper">
              <div className="tour-pcol"><PaperSong t="Amazing Grace" n={5} />{m.under && <PaperSong t="Be Thou My Vision" n={4} />}</div>
              <div className="tour-pcol">{!m.under && <PaperSong t="Be Thou My Vision" n={4} />}</div>
            </div>
          </div>
          <div className="tour-right"><small className="muted">1 page</small><span className="spacer" /><Btn t="Save as PDF" tour="print" primary sm /></div>
        </div>
      </div>
    );
  }
  // room (also while editing)
  return (
    <div className="tour-room">
      <div className="tour-top">
        <span className="btn sm">☰</span><b>Jam Session</b><span className="spacer" />
        <span className="btn ghost sm" data-tour="share">Share</span>
        <span className="btn ghost sm" data-tour="download">Download</span>
      </div>
      <div className="tour-toolbar">
        <Btn t="▶ Play" sm cls="tour-wide" /><span className="tour-key tour-wide">Key <b>G</b></span>
        <Btn t="▣ Live" tour="live" sm /><Btn t="⤢ One page" sm /><Btn t={m.editing ? '✎ Editing' : '✎ Edit chords'} sm primary={m.editing} />
      </div>
      <div className="tour-body">
        <div className="tour-list">
          <Btn t="+ Add songs" tour="add-songs" primary sm />
          {m.added && <div className="tour-item">1 &nbsp;Amazing Grace <small>G</small></div>}
          {m.added && <div className="tour-item tour-wide">2 &nbsp;Be Thou My Vision <small>D</small></div>}
        </div>
        <div className="tour-main">
          {m.editing && (
            <div className="tour-edit-top">
              <Btn t="↶ Undo" sm />
              <small className="muted grow">Changes save instantly</small>
              <Btn t="Done" sm primary />
            </div>
          )}
          {m.editing && <div><Btn t="＋" tour="add-section" sm cls="tour-plus" /></div>}
          {m.added ? <Sheet m={m} edit={m.editing} /> : <div className="muted tour-empty">Add a song to get started.</div>}
          {m.sharePanel && (
            <div className="popover tour-pop">
              <small>Session link — everyone uses this one</small>
              <div className="tour-input">chordroom…/#/r/x7k2…</div>
              <small>People open it, then choose View only or Edit.</small>
              <small>Editor passcode: <b className="passcode">k7m2x</b></small>
            </div>
          )}
          {m.download && (
            <div className="popover tour-pop tour-dl">
              <span>Whole setlist (.pro)</span>
              <span>This song (.pro)</span>
              <span data-tour="save-pdf">Save as PDF…</span>
            </div>
          )}
          {m.joinChoice && (
            <div className="card tour-join">
              <b>Join session</b>
              <div className="tour-input">Grace – keys</div>
              <div className="seg-toggle join-mode"><span className="seg-b">View only</span><span className="seg-b on" data-tour="edit-choice">Edit</span></div>
              <div className="tour-input">k7m2x</div>
              <Btn t="Join" primary sm />
            </div>
          )}
          {m.picker && (
            <div className="card tour-picker">
              <b>Add a section</b>
              <div className="tour-kinds">
                {['Intro', 'Verse', 'Chorus', 'Bridge', 'Interlude', 'Instrumental', 'Outro', '📝 Note'].map(k => (
                  <span key={k} className="tour-kind" data-tour={k === 'Interlude' ? 'pick-interlude' : undefined}>{k}</span>
                ))}
              </div>
            </div>
          )}
          {m.panel && (
            <div className="edit-panel tour-panel">
              <div className="ep-row">
                <span className={'ep-name' + (m.keypad ? ' on' : '')} data-tour="chord-name">{m.chord}<span className="ep-pen">✎</span></span>
                <span className="btn sm ep-arrow">◀</span><span className="btn sm ep-arrow" data-tour="nudge-right">▶</span>
                <span className="spacer" /><span className="btn sm">🗑</span><span className="btn sm">✕</span>
              </div>
              {m.keypad ? (
                <>
                  <div className="ep-row"><span className="tour-input tour-chip">{m.draft || 'e.g. G, Am7, D/F#'}</span><Btn t="Change" tour="kp-change" sm primary /></div>
                  <div className="kp-keys">
                    {['C', 'D', 'E', 'F', 'G', 'A', 'B', '♭', '♯', 'm'].map(k => <span key={k} className={'kp-key' + ('ABCDEFG'.includes(k) ? ' nt' : '')} data-tour={k === 'A' ? 'kp-A' : k === 'm' ? 'kp-m' : undefined}>{k}</span>)}
                    {['1', '2', '3', '4', '5', '6', '7', '9', '°', 'ø'].map(k => <span key={k} className="kp-key">{k}</span>)}
                  </div>
                </>
              ) : (
                <>
                  <div className="ep-row"><small className="muted ep-lbl">Gap before it</small><span className="btn sm">−</span><span className="muted">⟷</span><span className="btn sm">+</span></div>
                  <div className="ep-row"><small className="muted ep-lbl">Lasts</small><span className="btn sm" data-tour="beats-less">−</span><b>{fmtBeats(m.beats)}</b><span className="btn sm">+</span></div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
