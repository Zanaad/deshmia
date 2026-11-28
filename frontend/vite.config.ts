import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// envDir: VITE_* values come from the root .env. Three entries: console/verifier, the safe page,
// and her access page (SPEC §5.5). /api mirrors Caddy (SPEC §17.1): same origin, prefix stripped
export default defineConfig({
  plugins: [react()],
  envDir: '..',
  build: { rollupOptions: { input: ['index.html', 'safe.html', 'access.html'] } },
  server: {
    proxy: {
      '/api': { target: 'http://localhost:3000', rewrite: (path) => path.replace(/^\/api/, '') },
    },
  },
});
