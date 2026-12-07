import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `vite build` → dist/ (served by the Worker).
// `vite build --mode preview` → preview/index.html, one self-contained file running in demo mode.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'preview' ? [react(), viteSingleFile()] : [react()],
  build: { outDir: mode === 'preview' ? 'preview' : 'dist', emptyOutDir: true },
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true } } },
}));
