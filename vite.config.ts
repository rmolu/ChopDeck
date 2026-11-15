import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// One fixed address (PLAN.md §5.1): saved work belongs to http://localhost:5173.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
