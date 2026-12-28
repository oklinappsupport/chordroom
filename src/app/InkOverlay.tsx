import { useRef, useState } from 'react';

export interface InkStroke {
  color: string;
  /** Stroke width in 1000-unit viewBox coordinates. */
  width: number;
  /** Alpha (defaults to 0.95). */
  opacity?: number;
  /** Normalized coordinates [0..1000, 0..1000]. */
  pts: [number, number][];
}

export const INK_TOOLS = [
  { id: 'black', label: 'Black pen', color: 'var(--text)', width: 5, opacity: 0.95 },
  { id: 'red', label: 'Red pen', color: '#ef4444', width: 5, opacity: 0.95 },
  { id: 'blue', label: 'Blue pen', color: '#2563eb', width: 5, opacity: 0.95 },
] as const;

export type InkToolId = (typeof INK_TOOLS)[number]['id'] | 'eraser';

function toPath(pts: [number, number][]): string {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} l0.1,0.1`;
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}

function hitsStroke(s: InkStroke, p: [number, number], radius = 26): boolean {
  const r2 = radius * radius;
  for (const q of s.pts) {
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    if (dx * dx + dy * dy <= r2) return true;
  }
  return false;
}

/**
 * Freehand SVG annotation layer positioned over the current song sheet.
 * When `active` is false, pointer events pass straight through so scrolling/tapping works normally.
 */
export function InkOverlay({ strokes, active, tool, erasing = false, onAdd, onErase }: {
  strokes: InkStroke[];
  active: boolean;
  tool: (typeof INK_TOOLS)[number];
  erasing?: boolean;
  onAdd: (s: InkStroke) => void;
  onErase?: (index: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<[number, number][] | null>(null);
  const activePtr = useRef<number | null>(null);

  function pointOf(e: React.PointerEvent): [number, number] | null {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    const x = Math.max(0, Math.min(1000, ((e.clientX - r.left) / r.width) * 1000));
    const y = Math.max(0, Math.min(1000, ((e.clientY - r.top) / r.height) * 1000));
    return [x, y];
  }

  function tryErase(p: [number, number]) {
    if (!onErase) return;
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (hitsStroke(strokes[i], p)) { onErase(i); return; }
    }
  }

  function down(e: React.PointerEvent) {
    if (!active || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.stopPropagation();
    e.preventDefault();
    const p = pointOf(e);
    if (!p) return;
    activePtr.current = e.pointerId;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (erasing) { tryErase(p); return; }
    setLive([p]);
  }
  function move(e: React.PointerEvent) {
    if (!active || activePtr.current !== e.pointerId) return;
    e.stopPropagation();
    e.preventDefault();
    const p = pointOf(e);
    if (!p) return;
    if (erasing) { tryErase(p); return; }
    setLive(prev => (prev ? [...prev, p] : [p]));
  }
  function up(e: React.PointerEvent) {
    if (activePtr.current !== e.pointerId) return;
    e.stopPropagation();
    activePtr.current = null;
    if (!erasing && live && live.length > 0) onAdd({ color: tool.color, width: tool.width, opacity: tool.opacity, pts: live });
    setLive(null);
  }

  if (!active && !strokes.length) return null;
  return (
    <svg
      ref={svgRef}
      className={'ink-layer' + (active ? (erasing ? ' drawing erasing' : ' drawing') : '')}
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      aria-hidden={!active}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={e => active && e.stopPropagation()}
    >
      {strokes.map((s, i) => (
        <path key={i} d={toPath(s.pts)} fill="none" stroke={s.color} strokeWidth={s.width}
          strokeOpacity={s.opacity ?? 0.95} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {live && (
        <path d={toPath(live)} fill="none" stroke={tool.color} strokeWidth={tool.width}
          strokeOpacity={tool.opacity} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/** Compact floating toolbar shown while freehand drawing is active. */
export function InkBar({ toolId, onTool, canUndo, onUndo, canClear, onClear, onDone }: {
  toolId: InkToolId;
  onTool: (id: InkToolId) => void;
  canUndo: boolean;
  onUndo: () => void;
  canClear: boolean;
  onClear: () => void;
  onDone: () => void;
}) {
  return (
    <div className="ink-bar" role="toolbar" aria-label="Drawing tools" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
      {INK_TOOLS.map(t => (
        <button key={t.id} className={'ink-tool' + (toolId === t.id ? ' on' : '')} aria-label={t.label} title={t.label}
          aria-pressed={toolId === t.id} onClick={() => onTool(t.id)}>
          <span className="ink-dot" style={{ background: t.color }} />
        </button>
      ))}
      <button className={'btn sm ink-btn' + (toolId === 'eraser' ? ' primary' : '')} aria-label="Eraser" title="Eraser: drag over a stroke to remove it"
        aria-pressed={toolId === 'eraser'} onClick={() => onTool('eraser')}>⌫ Erase</button>
      <button className="btn sm ink-btn ink-undo" disabled={!canUndo} onClick={onUndo} title="Undo last stroke" aria-label="Undo last stroke">↶ Undo</button>
      <button className="btn sm ink-btn" disabled={!canClear} onClick={onClear} title="Clear all drawings on this song" aria-label="Clear drawings">Clear</button>
      <button className="btn sm primary ink-btn" onClick={onDone}>Done</button>
      <span className="muted small ink-scope" title="Your drawings are saved only on this device and are not shown to others.">Only you</span>
    </div>
  );
}
