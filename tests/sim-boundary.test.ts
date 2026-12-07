import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** src/sim은 Node에서도 돌아야 하므로 브라우저·렌더링 의존을 들이지 않는다 */
const FORBIDDEN = [/from\s+['"]three/, /from\s+['"][^'"]*\/(render|ui|worker)\//, /\b(document|window|localStorage)\./];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('src/sim 경계', () => {
  for (const f of files('src/sim')) {
    it(`${f}에 DOM·Three.js 의존이 없다`, () => {
      const src = readFileSync(f, 'utf8');
      for (const re of FORBIDDEN) expect(src).not.toMatch(re);
    });
  }
});
