import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base path for GitHub Pages: set VITE_BASE or default to repo-name path in CI
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || '/',
  server: { host: true },
});
