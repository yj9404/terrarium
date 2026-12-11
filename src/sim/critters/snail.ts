/**
 * 달팽이 (SPEC 6절): 밤이나 습할 때 활발하다. 버섯을 가장 좋아하고 꽃·클로버도 먹으며, 껍데기 때문에 거미에게 먹히지 않는다.
 * 잎·꽃은 배고플 때만 먹는다
 */
import { SNAIL } from '../params';
import { Cell, type Critter, H4, XZ, type World, daylight, isFlower, isFungus } from '../world';
import { type Climb, cellOf, escapeWater, maybeTurn, onGroundWall, reverse, shouldFall, sniff, surfaceSoil, trackTrap, trapped, tryMove, unstick } from './common';

const { AIR, MOSS, CLOVER, LEAF, DEAD } = Cell;
const xz = XZ;
const isFood = (t: number) => isFungus(t) || t === DEAD || t === LEAF || t === MOSS || t === CLOVER || isFlower(t);

function eat(w: World, n: Critter): void {
  const { type, energy } = w;
  const i = cellOf(n);
  for (const j of [i, i - xz, i + H4[0], i + H4[1], i + H4[2], i + H4[3], i + xz]) {
    const t = type[j];
    const cover = t === MOSS || t === CLOVER;
    if (
      isFungus(t) ||
      t === DEAD ||
      ((t === LEAF || isFlower(t)) && n.e < SNAIL.leafBelow) ||
      (cover && n.e < SNAIL.mossBelow && energy[j] > SNAIL.mossMinEnergy)
    ) {
      type[j] = AIR;
      energy[j] = 0;
      n.e += isFungus(t) ? SNAIL.fungusGain : SNAIL.foodGain;
      return;
    }
  }
}

export function snailTick(w: World, n: Critter): void {
  unstick(w, n);
  // 갇혔을 때(TRAP)만 흙·돌 벽을 타고, 타는 동안은 떨어지지 않는다
  const climb: Climb = trapped(n) ? 'ground' : 'none';
  const falls = shouldFall(w, n) && !(climb === 'ground' && onGroundWall(w, n));
  // 이번 틱에 움직이려 했는가 (헤엄·걷기): 갇힘 판정에 쓴다
  let tried = false;
  if (falls) n.y--;
  else if (escapeWater(w, n, climb)) tried = true;
  else {
    if (n.e < SNAIL.eatBelow && w.rng.chance(SNAIL.eatChance)) eat(w, n);
    const active = daylight(w.tick) < SNAIL.nightBelow || w.humidity > SNAIL.humidMin;
    if (w.rng.chance(active ? SNAIL.moveChanceActive : SNAIL.moveChance)) {
      let dir = n.dir;
      if (n.e < SNAIL.sniffBelow) {
        const f = sniff(w, n, SNAIL.sniffRange, isFood);
        if (f >= 0) dir = f;
      }
      dir = maybeTurn(w, dir);
      tried = true;
      if (tryMove(w, n, dir, climb)) n.dir = dir;
      else n.dir = w.rng.chance(0.5) ? reverse(dir) : w.rng.int(4);
    }
  }
  trackTrap(w, n, tried);
  n.age++;
  n.e -= SNAIL.metabolism;
  const s = surfaceSoil(w, n);
  if (s >= 0 && w.moist[s] < SNAIL.dryMoisture) n.e -= SNAIL.dryPenalty;
}
