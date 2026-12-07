/** 지렁이 (SPEC 6절): 흙 속에서만 다니며 흙의 양분을 섞고, 바로 위 낙엽을 끌어내려 먹는다 */
import { WORM } from '../params';
import { Cell, type Critter, XZ, type World, idx, xOf, yOf, zOf } from '../world';
import { DX, DZ, cellOf } from './common';

const { AIR, SOIL, DEAD } = Cell;
const xz = XZ;

export function wormTick(w: World, v: Critter): void {
  const { type, energy, moist, nutr, rng } = w;
  let i = cellOf(v);
  // 흙이 아닌 곳에 있으면 흙을 찾아 내려간다. 바닥까지 흙이 없으면 죽는다
  if (type[i] !== SOIL) {
    if (v.y > 1) v.y--;
    else v.e = -1;
    return;
  }
  if (rng.chance(WORM.moveChance)) {
    // 배고프면 지표 쪽으로, 아니면 수평 4 · 위 · 아래 중 하나
    const r = v.e < WORM.hungry && rng.chance(WORM.upChance) ? 4 : rng.int(6);
    const j = r < 4 ? idx(v.x + DX[r], v.y, v.z + DZ[r]) : r === 4 ? i + xz : i - xz;
    if (type[j] === SOIL) {
      const avg = (nutr[i] + nutr[j]) / 2;
      nutr[i] = nutr[j] = avg;
      v.x = xOf(j);
      v.y = yOf(j);
      v.z = zOf(j);
      i = j;
    }
  }
  const up = i + xz;
  if (type[up] === DEAD && v.e < WORM.eatBelow && rng.chance(WORM.eatChance)) {
    type[up] = AIR;
    energy[up] = 0;
    v.e += WORM.litterGain;
    nutr[i] = Math.min(1, nutr[i] + WORM.litterNutrient);
  }
  if (nutr[i] > WORM.soilMinNutrient && v.e < WORM.soilGainBelow) {
    v.e += WORM.soilGain;
    nutr[i] -= WORM.soilNutrientUse;
  }
  v.age++;
  v.e -= moist[i] < WORM.dryMoisture ? WORM.metabolismDry : WORM.metabolism;
}
