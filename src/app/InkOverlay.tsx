import { useRef, useState } from 'react';

export interface InkStroke {
  color: string;
  /** Stroke width in 1000-unit viewBox coordinates. */
  width: number;
  /** Alpha (1 for pen, lower for highlighter). */
  opacity?: number;
  /** Normalized coordinates [0..1000, 0..1000]. */
  pts: [number, number][];
}

export const INK_TOOLS = [
  { id: 'red', label: 'Red pen', color: '#ef4444', width: 5, opacity: 0.95 },
  { id: 'blue', label: 'Blue pen', color: '#2563eb', width: 5, opacity: 0.95 },
  { id: 'hl', label: 'Highlighter', color: '#facc15', width: 28, opacity: 0.42 },
] as const;

function toPath(pts: [number, number][]): string {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)} l0.1,0.1`;
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}

/**
 * Freehand SVG annotation layer positioned over the current song sheet.
 * When `active` is false, pointer events pass straight through so scrolling/tapping works normally.
 */
export function InkOverlay({ strokes, active, tool, onAdd }: {
  strokes: InkStroke[];
  active: boolean;
  tool: (typeof INK_TOOLS)[number];
  onAdd: (s: InkStroke) => void;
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

  function down(e: React.PointerEvent) {
    if (!active || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.stopPropagation();
    e.preventDefault();
    const p = pointOf(e);
    if (!p) return;
    activePtr.current = e.pointerId;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setLive([p]);
  }
  function move(e: React.PointerEvent) {
    if (!active || activePtr.current !== e.pointerId) return;
    e.stopPropagation();
    e.preventDefault();
    const p = pointOf(e);
    if (!p) return;
    setLive(prev => (prev ? [...prev, p] : [p]));
  }
  function up(e: React.PointerEvent) {
    if (activePtr.current !== e.pointerId) return;
    e.stopPropagation();
    activePtr.current = null;
    if (live && live.length > 0) onAdd({ color: tool.color, width: tool.width, opacity: tool.opacity, pts: live });
    setLive(null);
  }

  if (!active && !strokes.length) return null;
  return (
    <svg
      ref={svgRef}
      className={'ink-layer' + (active ? ' drawing' : '')}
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
  toolId: string;
  onTool: (id: (typeof INK_TOOLS)[number]['id']) => void;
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
          onClick={() => onTool(t.id)}>
          <span className="ink-dot" style={{ background: t.color, opacity: t.opacity, width: t.id === 'hl' ? 18 : 13, height: t.id === 'hl' ? 12 : 13 }} />
        </button>
      ))}
      <button className="btn sm" disabled={!canUndo} onClick={onUndo} title="Undo last stroke" aria-label="Undo last stroke">↶</button>
      <button className="btn sm" disabled={!canClear} onClick={onClear} title="Clear all drawings on this song" aria-label="Clear drawings">Clear</button>
      <button className="btn sm primary" onClick={onDone}>Done</button>
    </div>
  );
}
