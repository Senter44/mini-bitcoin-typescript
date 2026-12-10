import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',

  resolve: {
    alias: {
      'node:crypto': fileURLToPath(new URL('./node-crypto-browser.ts', import.meta.url))
    }
  },

  build: {
    outDir: '../dist/playground',
    emptyOutDir: true
  }
});
