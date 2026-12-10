import { defineConfig } from 'vitest/config';

export default defineConfig({
  worker: { format: 'es' },
  // three.js만으로 ~570kB라 기본 경고(500kB)를 올린다 (실사풍 렌더까지 ~700kB)
  build: { target: 'es2022', chunkSizeWarningLimit: 760 },
  // 시뮬레이션을 하루쯤 돌리는 테스트가 많아 기본 5초는 기기가 바쁠 때 넘친다
  // 테스트 파일마다 세계(수 MB)를 여럿 만들어 돌리므로 병렬 수를 2로 묶어 메모리 부족을 막는다
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'], environment: 'node', testTimeout: 20_000, maxWorkers: 2 },
});
