import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  // `npm run presence` starts the viewer counter for local development
  server: { port: 5173, open: false, proxy: { '/api': 'http://127.0.0.1:8081' } },
});
