import { Component, type ReactNode } from 'react';

/** If a song somehow breaks rendering, show a way out instead of a white screen, plus the technical detail so it can be reported. */
export class ErrorBoundary extends Component<{ children: ReactNode; onLeave: () => void }, { failed: boolean; detail: string }> {
  state = { failed: false, detail: '' };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown, info: { componentStack?: string | null }) {
    console.error('ChordRoom render error', e);
    const err = e instanceof Error ? e : new Error(String(e));
    const detail = [
      `${err.name}: ${err.message}`,
      (err.stack ?? '').split('\n').slice(1, 6).join('\n'),
      'Component stack:' + (info.componentStack ?? '').split('\n').slice(0, 6).join('\n'),
      `Page: ${location.hash.replace(/([?&])k=[^&#]*/gi, '$1k=[redacted]')}`,
      `Browser: ${navigator.userAgent}`,
      `Time: ${new Date().toISOString()}`,
    ].join('\n').slice(0, 2500);
    this.setState({ detail });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const { detail } = this.state;
    return (
      <div className="empty-stage" style={{ padding: 24, display: 'grid', gap: 12, justifyItems: 'start' }}>
        <h2>Something went wrong showing this session</h2>
        <p className="muted">A song or setting could not be displayed. Try again; if it keeps happening, ask the leader to check the last song they edited.</p>
        <div className="row">
          <button className="btn primary" onClick={() => location.reload()}>Reload</button>
          <button className="btn" onClick={this.props.onLeave}>Leave session</button>
        </div>
        {detail && (
          <details style={{ maxWidth: '100%' }}>
            <summary>Technical details (send these to whoever runs ChordRoom)</summary>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, margin: '8px 0' }}>{detail}</pre>
            <button className="btn sm" onClick={() => navigator.clipboard?.writeText(detail).catch(() => {})}>Copy details</button>
          </details>
        )}
      </div>
    );
  }
}
