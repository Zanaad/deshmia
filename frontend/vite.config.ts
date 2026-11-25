import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// envDir: VITE_* values come from the root .env. Two entries: console/verifier and the safe page
export default defineConfig({
  plugins: [react()],
  envDir: '..',
  build: { rollupOptions: { input: ['index.html', 'safe.html'] } },
});
