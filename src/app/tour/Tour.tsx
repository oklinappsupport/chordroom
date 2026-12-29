import { useCallback, useEffect, useRef, useState } from 'react';
import { MockScreen } from './MockScreen';
import { BLANK, STEPS, type Act, type Mock } from './steps';

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')); }, { once: true });
  });

/** "Press **Share** or `Shift+Enter`" → text with **bold** and `code` spans. */
const rich = (t: string) =>
  t.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <b key={i}>{p.slice(2, -2)}</b>;
    if (p.startsWith('`') && p.endsWith('`')) return <code key={i}>{p.slice(1, -1)}</code>;
    return p;
  });

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A short, self-playing walkthrough of the real screens (drawn as a mock). Scripts live in steps.ts. */
export default function Tour() {
  const [step, setStep] = useState(0);
  const [m, setM] = useState<Mock>({ ...BLANK, ...STEPS[0].start });
  const [playing, setPlaying] = useState(() => !reduced());
  const [run, setRun] = useState(0); // bump to replay
  const [cursor, setCursor] = useState<{ x: number; y: number; show: boolean; down: boolean }>({ x: 20, y: 20, show: false, down: false });
  const [ring, setRing] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  const rectOf = useCallback((id: string) => {
    const st = stage.current; const el = st?.querySelector<HTMLElement>(`[data-tour="${id}"]`);
    if (!st || !el) return null;
    const a = st.getBoundingClientRect(); const b = el.getBoundingClientRect();
    return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2 };
  }, []);

  // One pass of the current step's script. Cancelled when the step changes, on pause, or on unmount.
  useEffect(() => {
    const ac = new AbortController();
    const s = STEPS[step];
    const instant = !playing; // paused or reduced motion: show the finished screen instead of animating
    setM({ ...BLANK, ...s.start });
    setRing(null); setCursor(c => ({ ...c, show: false }));
    (async () => {
      try {
        await sleep(instant ? 0 : 500, ac.signal);
        for (const a of s.acts as Act[]) {
          if (a.k === 'set') { setM(prev => ({ ...prev, ...a.patch })); if (!instant) await sleep(350, ac.signal); continue; }
          if (a.k === 'wait') { if (!instant) await sleep(a.ms, ac.signal); continue; }
          if (a.k === 'type') {
            if (instant) { setM(prev => ({ ...prev, [a.field]: a.text })); continue; }
            const p = rectOf(a.to); if (p) { setCursor({ ...p, show: true, down: false }); await sleep(600, ac.signal); }
            for (let i = 1; i <= a.text.length; i++) { setM(prev => ({ ...prev, [a.field]: a.text.slice(0, i) })); await sleep(a.text[i - 1] === '\n' ? 200 : 45, ac.signal); }
            continue;
          }
          if (instant) { if (a.k === 'click') setRing(a.to); continue; }
          await sleep(60, ac.signal);
          const p = rectOf(a.to);
          if (p) setCursor({ ...p, show: true, down: false });
          await sleep(650, ac.signal);
          if (a.k === 'click') {
            setRing(a.to); setCursor(c => ({ ...c, down: true }));
            await sleep(220, ac.signal);
            setCursor(c => ({ ...c, down: false }));
            await sleep(180, ac.signal);
            setRing(null);
          }
        }
        if (!instant) {
          await sleep(1500 + 2200 * s.guide.length, ac.signal); // time to read this step's guide
          if (step < STEPS.length - 1) setStep(step + 1); else setPlaying(false); // one pass, then stop with ↻ Replay
        }
      } catch { /* cancelled */ }
    })();
    return () => ac.abort();
  }, [step, playing, run, rectOf]);

  // Pause when the tab is hidden.
  useEffect(() => {
    const on = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // The ring is drawn on the real element so it follows layout.
  useEffect(() => {
    const st = stage.current; if (!st) return;
    st.querySelectorAll('.tour-ring').forEach(e => e.classList.remove('tour-ring'));
    if (ring) st.querySelector(`[data-tour="${ring}"]`)?.classList.add('tour-ring');
  }, [ring, m]);

  const go = (n: number) => { setStep(Math.max(0, Math.min(STEPS.length - 1, n))); };
  const s = STEPS[step];
  return (
    <section className="tour card" aria-label="Interactive walkthrough">
      <div className="tour-head">
        <h2>Step by step</h2>
        <span className="muted small">Step {step + 1} of {STEPS.length}</span>
      </div>
      <div className="tour-tabs" role="group" aria-label="Steps">
        {STEPS.map((x, i) => <button key={x.id} className={'tour-tab' + (i === step ? ' on' : '')} title={x.title} aria-label={x.title} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>{i + 1}</button>)}
      </div>
      <h3 className="tour-title">{s.title}</h3>
      <div className="tour-stage" ref={el => { stage.current = el; el?.setAttribute('inert', ''); }} aria-hidden="true">
        <div className="tour-screen"><MockScreen m={m} /></div>
        <span className={'tour-cursor' + (cursor.show ? ' show' : '') + (cursor.down ? ' down' : '')} style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }} />
      </div>
      <div className="tour-controls">
        <button className="btn sm" onClick={() => go(step - 1)} disabled={step === 0}>‹ Prev</button>
        <button className="btn sm primary" onClick={() => { if (playing) setPlaying(false); else { setPlaying(true); setRun(r => r + 1); } }}>{playing ? '⏸ Pause' : '▶ Play'}</button>
        <button className="btn sm" onClick={() => go(step + 1)} disabled={step === STEPS.length - 1}>Next ›</button>
        <button className="btn sm" onClick={() => { setStep(0); setPlaying(true); setRun(r => r + 1); }}>↻ Replay</button>
      </div>
      <ul className="tour-guide" aria-live="polite">
        {s.guide.map((g, i) => <li key={`${s.id}-${i}`}>{rich(g)}</li>)}
      </ul>
    </section>
  );
}
