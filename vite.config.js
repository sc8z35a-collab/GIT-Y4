import { defineConfig } from 'vite';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
  publicDir: false,
  worker: {
    format: 'es',
  },
  build: {
    outDir: '.build_tmp',
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(rootDir, 'dev.html'),
      output: {
        manualChunks(id) {
          if (/[\\/]node_modules[\\/]three([\\/]|$)/.test(id)) return 'three-vendor';
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
  },
});
