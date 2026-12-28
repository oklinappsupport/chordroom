// Small monochrome stroke icons shared across the toolbar so Note, Draw, and Edit are distinct at a glance.
const base = {
  width: 15,
  height: 15,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  className: 'tb-ico',
};

/** Sticky note / personal text reminder. */
export function NoteIcon() {
  return (
    <svg {...base}>
      <path d="M5 3h10l4 4v14H5z" />
      <path d="M15 3v4h4" />
      <path d="M8 12h8" />
      <path d="M8 16h5" />
    </svg>
  );
}

/** Freehand ink / squiggle stroke. */
export function DrawIcon() {
  return (
    <svg {...base}>
      <path d="M3 17c2-4 5-4 7 0s5 4 7 0 3-4 4-4" />
      <path d="M14 5l5 5" />
      <path d="M4 21h16" opacity={0.35} />
    </svg>
  );
}

/** Edit song chords / lyrics. */
export function EditIcon() {
  return (
    <svg {...base}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

/** Eraser tool for freehand annotations. */
export function EraserIcon() {
  return (
    <svg {...base}>
      <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
      <path d="M22 21H7" />
      <path d="m5 11 9 9" />
    </svg>
  );
}
