import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The API runs on PORT from server/.env (5000 if it isn't set). Proxying /api keeps the client and
// API on one origin, which the refresh cookie needs (sameSite: strict, path /api/auth).
// Read from that file so a different port (e.g. 5001, when macOS AirPlay holds 5000) needs no change here.
const { PORT = '5000' } = loadEnv('', fileURLToPath(new URL('../server', import.meta.url)), '');

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': `http://localhost:${PORT}`,
    },
  },
  // Vitest: component tests run in jsdom (npm test)
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{js,jsx}'],
  },
});
