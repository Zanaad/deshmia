import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// envDir: VITE_* values come from the root .env
export default defineConfig({ plugins: [react()], envDir: '..' });
