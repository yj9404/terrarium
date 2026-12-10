/**
 * 쥐며느리 (SPEC 6절): 낙엽을 먼저 먹고, 배가 덜 차면 이끼·클로버·잎도 먹는다.
 * 배고프면 냄새로 낙엽을 찾는다. 이끼·클로버는 찾아가지 않고 지나가다 만난 다 자란 것만 먹는다 (피난처)
 */
import { BUG } from '../params';
import { Cell, type Critter, H4, XZ, type World } from '../world';
import { cellOf, escapeWater, maybeTurn, onGroundWall, reverse, shouldFall, sniff, surfaceSoil, tryMove, unstick } from './common';

const { AIR, MOSS, CLOVER, LEAF, DEAD } = Cell;
const xz = XZ;
const isLitter = (t: number) => t === DEAD;

function eat(w: World, b: Critter): void {
  const { type, energy, rng } = w;
  const i = cellOf(b);
  const spots = [i, i - xz, i + H4[0], i + H4[1], i + H4[2], i + H4[3]];
  for (const j of spots)
    if (type[j] === DEAD) {
      type[j] = AIR;
      energy[j] = 0;
      b.e += BUG.litterGain;
      const s = surfaceSoil(w, b);
      if (s >= 0) w.nutr[s] = Math.min(1, w.nutr[s] + BUG.litterNutrient);
      return;
    }
  if (b.e > BUG.hungry) return;
  if (rng.chance(BUG.mossChance))
    for (const j of spots)
      if ((type[j] === MOSS || type[j] === CLOVER) && energy[j] > BUG.mossMinEnergy) {
        type[j] = AIR;
        energy[j] = 0;
        b.e += BUG.mossGain;
        return;
      }
  if (rng.chance(BUG.leafChance))
    for (const j of spots)
      if (type[j] === LEAF) {
        type[j] = AIR;
        energy[j] = 0;
        b.e += BUG.leafGain;
        return;
      }
}

export function bugTick(w: World, b: Critter): void {
  unstick(w, b);
  // 흙·돌 벽을 타는 중이면 떨어지지 않는다
  if (shouldFall(w, b) && !onGroundWall(w, b)) b.y--;
  else if (!escapeWater(w, b, 'ground')) {
    eat(w, b);
    if (w.rng.chance(BUG.moveChance)) {
      let dir = b.dir;
      if (b.e < BUG.sniffBelow) {
        const f = sniff(w, b, BUG.sniffRange, isLitter);
        if (f >= 0) dir = f;
      }
      dir = maybeTurn(w, dir);
      if (tryMove(w, b, dir, 'ground')) b.dir = dir;
      else b.dir = w.rng.chance(0.5) ? reverse(dir) : w.rng.int(4);
    }
  }
  b.age++;
  b.e -= BUG.metabolism;
  const s = surfaceSoil(w, b);
  if (s >= 0 && w.moist[s] < BUG.dryMoisture) b.e -= BUG.dryPenalty;
}
