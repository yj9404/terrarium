/**
 * 꽃 (SPEC-v2 1절): 다 자란 줄기 끝 칸이 꽃이 된다. 2~3일 피어 있다가 씨앗 3~5개를 떨구고 시들어 사라진다.
 * 시든 꽃을 낙엽으로 남기면 둘레 잎에 막혀 줄기 끝에 얹힌 채 며칠씩 썩어, 줄기가 다시 자라지도 꽃이 다시 피지도 못했다.
 * 꽃 칸의 에너지는 남은 개화 일수다. 꽃 색은 화면 쪽이 칸 위치 해시로 고른다.
 */
import { CODEX, FLOWER, TIME } from '../params';
import { Cell, X, XZ, Z, type World, idx } from '../world';
import { place, stemFullHeight } from './flora';

const { AIR, SOIL, STEM, SEED, DEAD } = Cell;

/** 줄기 칸 i가 꽃을 피울 수 있으면 피운다. 피웠으면 true */
export function tryBloom(w: World, i: number, x: number, y: number, z: number): boolean {
  const { type, rng } = w;
  if (type[i + XZ] === STEM || w.light[i] <= FLOWER.minLight) return false;
  const sy = w.surface[z * X + x];
  if (!stemFullHeight(x, y, z, y - sy)) return false;
  const s = idx(x, sy, z);
  if (type[s] !== SOIL || w.nutr[s] <= FLOWER.minNutrient || !rng.chance(FLOWER.chance)) return false;
  // 희귀 변이는 장식 쪽 난수로 정해 생태계 난수 흐름을 바꾸지 않는다
  place(w, i, w.codexRng['blue-flower'].chance(CODEX.blueFlower) ? Cell.FLOWER_BLUE : Cell.FLOWER, FLOWER.bloomDaysMin + rng.next() * FLOWER.bloomDaysSpread);
  w.counters.blooms++;
  return true;
}

/** 꽃 아래 한 칸, 수평 ±seedRange 안 빈 칸들에 씨앗을 떨군다 */
function dropSeeds(w: World, i: number): void {
  const { type, rng } = w;
  const r = FLOWER.seedRange;
  const x = i % X;
  const z = ((i / X) | 0) % Z;
  const n = FLOWER.seedsMin + rng.int(FLOWER.seedsSpread);
  for (let k = 0; k < n; k++) {
    const x2 = Math.min(X - 2, Math.max(1, x + rng.int(2 * r + 1) - r));
    const z2 = Math.min(Z - 2, Math.max(1, z + rng.int(2 * r + 1) - r));
    const j = i - XZ + (z2 - z) * X + (x2 - x);
    if (type[j] === AIR) place(w, j, SEED, 0);
  }
}

export function flowerCell(w: World, i: number): void {
  const { type, energy } = w;
  if (type[i - XZ] !== STEM) {
    type[i] = DEAD;
    energy[i] = 0;
    return;
  }
  energy[i] -= 1 / TIME.dayTicks;
  if (energy[i] > 0) return;
  dropSeeds(w, i);
  type[i] = AIR;
  energy[i] = 0;
}
