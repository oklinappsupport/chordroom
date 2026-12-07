import { Component, type ReactNode } from 'react';

/** If a song somehow breaks rendering, show a way out instead of a white screen. */
export class ErrorBoundary extends Component<{ children: ReactNode; onLeave: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error('ChordRoom render error', e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty-stage" style={{ padding: 24, display: 'grid', gap: 12, justifyItems: 'start' }}>
        <h2>Something went wrong showing this session</h2>
        <p className="muted">A song or setting could not be displayed. Try again; if it keeps happening, ask the leader to check the last song they edited.</p>
        <div className="row">
          <button className="btn primary" onClick={() => location.reload()}>Reload</button>
          <button className="btn" onClick={this.props.onLeave}>Leave session</button>
        </div>
      </div>
    );
  }
}
