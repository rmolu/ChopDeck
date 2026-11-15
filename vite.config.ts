import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes the list of built files, so the offline support (public/sw.js) can store all of them up front. */
const precacheList = (): Plugin => ({
  name: 'chopdeck-precache-list',
  apply: 'build',
  generateBundle(_options, bundle) {
    const files = ['./', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png', 'icon-512.png', ...Object.keys(bundle).filter((f) => f !== 'index.html')];
    this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) });
  },
});

// One fixed address (PLAN.md §5.1): saved work belongs to http://localhost:5173.
export default defineConfig({
  // Relative addresses, so the built app also works when hosted in a sub-folder of a website.
  base: './',
  plugins: [react(), precacheList()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
