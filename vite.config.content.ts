import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Content scripts must be a single IIFE bundle: MV3 injects them as classic scripts.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome116',
    sourcemap: false,
    minify: 'oxc',
    lib: {
      entry: fileURLToPath(new URL('./src/content/index.ts', import.meta.url)),
      name: 'SightChat',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
    rollupOptions: {
      output: { inlineDynamicImports: true, extend: true },
    },
  },
});
