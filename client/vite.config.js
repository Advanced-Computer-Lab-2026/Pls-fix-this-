import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The API runs on PORT from server/.env. Proxying /api keeps the client and API on one origin,
// which the refresh cookie needs (sameSite: strict, path /api/auth).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
});
