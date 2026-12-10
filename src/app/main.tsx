import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Lets the app open with no signal (not in the hosted demo or while developing).
if ('serviceWorker' in navigator && !import.meta.env.DEV && import.meta.env.MODE !== 'preview') {
  addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
