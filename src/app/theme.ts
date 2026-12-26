import { useState } from 'react';
import { store } from './storage';

export type Theme = 'light' | 'dark';

/** White background unless the user has picked dark on this device. */
function read(): Theme {
  return store.get<Theme>('wr:theme') === 'dark' ? 'dark' : 'light';
}

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = t === 'dark' ? '#15120f' : '#faf7f1';
}

apply(read()); // before first paint, so every page (home included) starts in the saved theme

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(read);
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    store.set('wr:theme', next);
    apply(next);
    setTheme(next);
  };
  return [theme, toggle] as const;
}
