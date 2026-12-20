import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the React app proxies /api to the Express server, so the
// browser only ever talks to one origin and no secrets or CORS tricks are needed.
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.js'], include: ['src/test/**/*.test.jsx'] },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
});
