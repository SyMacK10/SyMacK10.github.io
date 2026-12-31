import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any sub-path.
  base: './',
  // Havok locates its .wasm relative to itself; pre-bundling would break that.
  optimizeDeps: { exclude: ['@babylonjs/havok'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 10000 },
  test: { environment: 'node', testTimeout: 30000 },
});
