/**
 * 클로버 (SPEC-v2 1절): 이끼처럼 맨흙 지표를 덮어 번지지만 빛을 더 바란다.
 * 아래 흙에 양분을 조금씩 더하고(질소 고정, plants.ts), 기운 없는 이끼 칸을 차지할 수 있다.
 */
import { CLOVER } from '../params';
import { Cell, XZ, type World } from '../world';
import { COVER_DIRS, place, randomSurface } from './flora';

const { AIR, SOIL, MOSS } = Cell;

/** 빛 반응: (L / fullLight)², fullLight 이상이면 1 */
export function cloverResponse(l: number): number {
  if (l >= CLOVER.fullLight) return 1;
  const r = l / CLOVER.fullLight;
  return r * r;
}

export function growClover(w: World, i: number, x: number, z: number, dl: number): void {
  const { type, energy, rng } = w;
  const j = i + COVER_DIRS[rng.int(COVER_DIRS.length)];
  // 흙 바로 위에만 자란다 (이끼처럼 겹쳐 쌓이지 않는다)
  if (type[j - XZ] === SOIL && (type[j] === AIR || (type[j] === MOSS && energy[j] < CLOVER.takeMossBelow))) {
    place(w, j, Cell.CLOVER, CLOVER.childEnergy);
    energy[i] -= CLOVER.parentCost;
    return;
  }
  if (!rng.chance(CLOVER.sporeChance)) return;
  const s = randomSurface(w, x, z, CLOVER.sporeRange);
  if (s < 0) return;
  const k = s + XZ;
  if (type[k] !== AIR || type[s] !== SOIL || w.moist[s] <= CLOVER.sporeMinMoisture) return;
  if (w.light[k] <= CLOVER.sporeMinLight * dl) return;
  place(w, k, Cell.CLOVER, CLOVER.sporeEnergy);
  energy[i] -= CLOVER.sporeCost;
}
