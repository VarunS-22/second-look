import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Relative paths, so the built site also works in a GitHub Pages subfolder.
  base: './',
});
