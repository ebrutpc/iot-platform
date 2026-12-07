import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const API = process.env.API_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    // Same origin for the browser: no CORS, and the WebSocket upgrade is proxied too.
    proxy: { '/graphql': { target: API, ws: true, changeOrigin: true } },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
