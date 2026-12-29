import { useRef, useState } from 'react';
import { EraserIcon } from './Icons';

export interface InkStroke {
  color: string;
  /** Stroke width in screen pixels (with non-scaling-stroke). */
  width: number;
  /** Alpha (defaults to 0.95). */
  opacity?: number;
  /** Normalized coordinates [0..1000, 0..1000]. */
  pts: [number, number][];
}

export interface InkView {
  x: number;
  y: number;
  scale: number;
}

export const INK_TOOLS = [
  { id: 'black', label: 'Black pen', color: 'var(--text)', width: 2.6, opacity: 0.95 },
  { id: 'red', label: 'Red pen', color: '#ef4444', width: 2.6, opacity: 0.95 },
  { id: 'blue', label: 'Blue pen', color: '#2563eb', width: 2.6, opacity: 0.95 },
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

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(b.x - a.x, b.y - a.y);
const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Freehand SVG annotation layer positioned over the current song sheet.
 * - 1 finger draws (or erases).
 * - 2 fingers pinch-zoom around the finger midpoint and pan the song sheet together with its ink strokes.
 * When `active` is false, pointer events pass straight through so scrolling/tapping works normally.
 */
export function InkOverlay({ strokes, active, tool, erasing = false, view, onView, onAdd, onErase }: {
  strokes: InkStroke[];
  active: boolean;
  tool: (typeof INK_TOOLS)[number];
  erasing?: boolean;
  view?: InkView;
  onView?: (v: InkView) => void;
  onAdd: (s: InkStroke) => void;
  onErase?: (index: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<[number, number][] | null>(null);
  const drawPtr = useRef<number | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{
    d0: number;
    ox: number;
    oy: number;
    ux: number;
    uy: number;
    baseW: number;
    baseH: number;
    s0: number;
  } | null>(null);
  const inPinch = useRef(false);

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
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2 && onView) {
      // Second finger landed: cancel any accidental 1-finger stroke and anchor pinch around the finger midpoint.
      drawPtr.current = null;
      setLive(null);
      inPinch.current = true;
      const [a, b] = [...pointers.current.values()];
      const r = svgRef.current?.getBoundingClientRect();
      const v0 = view ?? { x: 0, y: 0, scale: 1 };
      const m0 = mid(a, b);
      const ox = (r?.left ?? 0) - v0.x;
      const oy = (r?.top ?? 0) - v0.y;
      const baseW = (r?.width ?? 360) / v0.scale;
      const baseH = (r?.height ?? 500) / v0.scale;
      pinch.current = {
        d0: Math.max(10, dist(a, b)),
        ox,
        oy,
        ux: (m0.x - ox - v0.x) / v0.scale,
        uy: (m0.y - oy - v0.y) / v0.scale,
        baseW,
        baseH,
        s0: v0.scale,
      };
      return;
    }
    if (pointers.current.size > 2 || inPinch.current) return;

    const p = pointOf(e);
    if (!p) return;
    drawPtr.current = e.pointerId;
    if (erasing) { tryErase(p); return; }
    setLive([p]);
  }
  function move(e: React.PointerEvent) {
    if (!active || !pointers.current.has(e.pointerId)) return;
    e.stopPropagation();
    e.preventDefault();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size >= 2 && pinch.current && onView) {
      const [a, b] = [...pointers.current.values()];
      const d = dist(a, b);
      const m = mid(a, b);
      const { d0, ox, oy, ux, uy, baseW, baseH, s0 } = pinch.current;
      const nextScale = clamp(s0 * (d / d0), 1, 3);
      const pad = nextScale > 1.02 ? 48 : 0;
      const rawX = m.x - ox - ux * nextScale;
      const rawY = m.y - oy - uy * nextScale;
      const x = nextScale <= 1.02 ? 0 : clamp(rawX, -(baseW * (nextScale - 1)) - pad, pad);
      const y = nextScale <= 1.02 ? 0 : clamp(rawY, -(baseH * (nextScale - 1)) - pad, pad);
      onView({ x, y, scale: nextScale <= 1.02 ? 1 : nextScale });
      return;
    }
    if (inPinch.current || drawPtr.current !== e.pointerId) return;
    const p = pointOf(e);
    if (!p) return;
    if (erasing) { tryErase(p); return; }
    setLive(prev => (prev ? [...prev, p] : [p]));
  }
  function up(e: React.PointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) inPinch.current = false;

    if (drawPtr.current === e.pointerId) {
      drawPtr.current = null;
      if (!erasing && !inPinch.current && live && live.length > 0) {
        onAdd({ color: tool.color, width: tool.width, opacity: tool.opacity, pts: live });
      }
      setLive(null);
    }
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
        <path key={i} d={toPath(s.pts)} fill="none" stroke={s.color} strokeWidth={Math.min(s.width, 4)}
          vectorEffect="non-scaling-stroke" strokeOpacity={s.opacity ?? 0.95} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {live && (
        <path d={toPath(live)} fill="none" stroke={tool.color} strokeWidth={tool.width}
          vectorEffect="non-scaling-stroke" strokeOpacity={tool.opacity} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/** Compact single-row floating toolbar shown at the top while freehand drawing is active. */
export function InkBar({ toolId, onTool, canUndo, onUndo, canClear, onClear, zoomed = false, onResetView, onDone }: {
  toolId: InkToolId;
  onTool: (id: InkToolId) => void;
  canUndo: boolean;
  onUndo: () => void;
  canClear: boolean;
  onClear: () => void;
  zoomed?: boolean;
  onResetView?: () => void;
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
      <button className={'ink-tool' + (toolId === 'eraser' ? ' on' : '')} aria-label="Eraser" title="Eraser: drag over a stroke to remove it"
        aria-pressed={toolId === 'eraser'} onClick={() => onTool('eraser')}><EraserIcon /></button>
      <button className="btn sm ink-btn ink-undo" disabled={!canUndo} onClick={onUndo} title="Undo last stroke" aria-label="Undo last stroke">↶ Undo</button>
      <button className="btn sm ink-btn ink-clear" disabled={!canClear} onClick={onClear} title="Clear all drawings on this song" aria-label="Clear all drawings">🗑</button>
      {zoomed && onResetView && <button className="btn sm ink-btn" onClick={onResetView} title="Reset zoom and pan">100%</button>}
      <button className="btn sm primary ink-btn" onClick={onDone}>Done</button>
      <span className="muted small ink-scope" title="Your drawings are saved only on this device and are not shown to others. Use two fingers to zoom or pan.">Only you</span>
    </div>
  );
}
