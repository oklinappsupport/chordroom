// Pointer-based drag gestures for the editor (mouse, pen and touch; HTML5 drag-and-drop does not work on touch).
//
// - Mouse / pen: the drag starts once the pointer has moved a few pixels, so a click stays a click.
// - Touch: on elements that let the page scroll (touch-action: pan-y), a drag starts after a short press-and-hold;
//   moving the finger before that scrolls the page as usual. `immediate` elements (touch-action: none, e.g. a
//   drag handle) start dragging as soon as the finger moves.
// - Near the top or bottom edge of the scroller the page scrolls along while dragging.
// - Escape or a cancelled pointer drops nothing.

export interface DragCallbacks {
  /** The gesture became a drag. */
  start: (x: number, y: number) => void;
  /** Pointer moved (also called after auto-scroll, with the last position). */
  move: (x: number, y: number) => void;
  /** Drag finished; `commit` is false when it was cancelled. */
  end: (commit: boolean) => void;
}

const MOVE_PX = 6;
const HOLD_MS = 320;
const EDGE_PX = 64;
const MAX_SPEED = 18;

let active = false;
/** Is a drag running right now (so other gestures can stand aside)? */
export const dragging = () => active;

export function beginDrag(e: React.PointerEvent | PointerEvent, opts: { immediate: boolean; scroller: HTMLElement | null; cb: DragCallbacks }): void {
  if (active || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const touch = e.pointerType === 'touch';
  const id = e.pointerId;
  const x0 = e.clientX, y0 = e.clientY;
  let x = x0, y = y0;
  let state: 'pending' | 'drag' | 'done' = 'pending';
  let raf = 0;
  const hold = touch && !opts.immediate ? window.setTimeout(() => { if (state === 'pending') go(); }, HOLD_MS) : 0;

  const go = () => {
    state = 'drag';
    active = true;
    document.body.classList.add('drag-active');
    window.getSelection()?.removeAllRanges();
    if (touch) navigator.vibrate?.(8);
    opts.cb.start(x, y);
    opts.cb.move(x, y);
    raf = requestAnimationFrame(tick);
  };
  let last = 0;
  const tick = (now: number) => {
    if (state !== 'drag') return;
    const sc = opts.scroller;
    const frames = last ? Math.min(6, (now - last) / 16.7) : 1; // speed by time, not frame rate
    last = now;
    if (sc) {
      const r = sc.getBoundingClientRect();
      const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, window.innerHeight);
      let dy = 0;
      if (y < top + EDGE_PX) dy = -MAX_SPEED * Math.min(1, (top + EDGE_PX - y) / EDGE_PX);
      else if (y > bottom - EDGE_PX) dy = MAX_SPEED * Math.min(1, (y - (bottom - EDGE_PX)) / EDGE_PX);
      if (dy) {
        const before = sc.scrollTop;
        sc.scrollTop += dy * frames;
        if (sc.scrollTop !== before) opts.cb.move(x, y);
      }
    }
    raf = requestAnimationFrame(tick);
  };
  const finish = (commit: boolean) => {
    if (state === 'done') return;
    const wasDrag = state === 'drag';
    state = 'done';
    clearTimeout(hold);
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('contextmenu', onMenu, true);
    if (!wasDrag) return;
    active = false;
    document.body.classList.remove('drag-active');
    opts.cb.end(commit);
    // the click that follows the pointerup must not select or open anything
    const cleanup = () => {
      clearTimeout(clickTimer);
      window.removeEventListener('click', stop, true);
      window.removeEventListener('pointerdown', cleanup, true);
    };
    const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); cleanup(); };
    const clickTimer = window.setTimeout(cleanup, 100);
    window.addEventListener('click', stop, true);
    window.addEventListener('pointerdown', cleanup, true);
  };
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    x = ev.clientX; y = ev.clientY;
    if (state === 'pending') {
      const far = Math.hypot(x - x0, y - y0) > MOVE_PX;
      if (!far) return;
      if (touch && !opts.immediate) { finish(false); return; } // the finger moved before the hold: it is a scroll
      go();
      return;
    }
    if (state === 'drag') { ev.preventDefault(); opts.cb.move(x, y); }
  };
  const onUp = (ev: PointerEvent) => { if (ev.pointerId === id) finish(state === 'drag'); };
  const onCancel = (ev: PointerEvent) => { if (ev.pointerId === id) finish(false); };
  const onBlur = () => { finish(false); };
  const onVis = () => { if (document.hidden) finish(false); };
  const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && state === 'drag') { ev.stopPropagation(); finish(false); } };
  // after a press-and-hold the page must not scroll under the finger
  const onTouchMove = (ev: TouchEvent) => { if (state === 'drag' && ev.cancelable) ev.preventDefault(); };
  const onMenu = (ev: Event) => { if (state !== 'done') ev.preventDefault(); };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('contextmenu', onMenu, true);
}

/** A floating label that follows the pointer, plus a drop marker. Both ignore the pointer, so hit-testing sees through them. */
export class DragOverlay {
  ghost = document.createElement('div');
  mark = document.createElement('div');
  constructor(label: string, ghostClass: string, markClass: string) {
    this.ghost.className = 'drag-ghost ' + ghostClass;
    this.ghost.textContent = label;
    this.mark.className = 'drop-mark ' + markClass;
    this.mark.style.display = 'none';
    document.body.append(this.ghost, this.mark);
  }
  /** Put the ghost's bottom centre at (x, y). */
  ghostAt(x: number, y: number, ok = true) {
    this.ghost.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    this.ghost.classList.toggle('no', !ok);
  }
  markAt(r: { left: number; top: number; width: number; height: number } | null, ok = true) {
    if (!r) { this.mark.style.display = 'none'; return; }
    Object.assign(this.mark.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    this.mark.classList.toggle('no', !ok);
  }
  remove() { this.ghost.remove(); this.mark.remove(); }
}
