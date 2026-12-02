import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Two build targets:
//  - default build   -> dist/ with normal assets (served over HTTP)
//  - SINGLE=1 build  -> dist-single/index.html (one self-contained file, works via file://)
// Both include everything because all textures/audio are generated at runtime.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile({ removeViteModuleLoader: true })] : [],
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096,
    target: 'es2020',
    cssCodeSplit: false,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        manualChunks: mode === 'single' ? undefined : { three: ['three'] },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
}));
