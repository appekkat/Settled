import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    proxy: {
      // The browser always calls the web app origin. Vite forwards /api to Express.
      '/api': {
        target: 'http://localhost:3001',
        // Add the browser's address to X-Forwarded-For, so the API sees each client.
        xfwd: true,
      },
    },
  },
});
