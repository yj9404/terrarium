import { defineConfig } from 'vitest/config';

export default defineConfig({
  worker: { format: 'es' },
  // three.js만으로 ~570kB라 기본 경고(500kB)를 조금 올린다
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
