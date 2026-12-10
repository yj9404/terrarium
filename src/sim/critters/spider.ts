/**
 * 거미 (SPEC 6절): 배고프면 가장 가까운 쥐며느리를 쫓는다. 벽에 매달릴 수 있다.
 * 끼임 방지: 쫓는 축이 막히면 다른 축으로 우회하고, 그래도 막히면 돌아서서 잠시 사냥을 쉰다.
 * 붙잡을 확률은 둘레 쥐며느리 밀도에 따라 달라진다: 드물면 급격히 낮아진다 (params.ts SPIDER.densityHalf).
 */
import { SPIDER } from '../params';
import { type Critter, H4, type World } from '../world';
import { cellOf, escapeWater, maybeTurn, reverse, shouldFall, tryMove, unstick, walkable } from './common';

function nearestBug(w: World, s: Critter): Critter | null {
  let best: Critter | null = null;
  let bestD: number = SPIDER.huntRange;
  for (const q of w.critters.bugs) {
    if (q.eaten) continue;
    const d = Math.abs(q.x - s.x) + Math.abs(q.y - s.y) + Math.abs(q.z - s.z);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

/** 쥐며느리 q 둘레 수평 반경 densityRadius 안 쥐며느리 수(q 포함)로 정한 붙잡을 확률 */
export function catchChance(w: World, q: Critter): number {
  const r2 = SPIDER.densityRadius * SPIDER.densityRadius;
  let n = 0;
  for (const o of w.critters.bugs) {
    if (o.eaten) continue;
    const dx = o.x - q.x;
    const dz = o.z - q.z;
    if (dx * dx + dz * dz <= r2) n++;
  }
  const h2 = SPIDER.densityHalf * SPIDER.densityHalf;
  return (SPIDER.catchChance * n * n) / (n * n + h2);
}

/** 옆 칸 중 하나라도 막혀 있으면 벽에 붙어 있는 것으로 보고 떨어지지 않는다 */
function clinging(w: World, s: Critter): boolean {
  const i = cellOf(s);
  for (const o of H4) if (!walkable(w.type[i + o])) return true;
  return false;
}

/** dx, dz 쪽으로 가는 방향(common.ts의 DX/DZ 순서): 먼 축이 먼저, 가까운 축이 우회로. 축 거리가 0이면 −1 */
function axisDirs(dx: number, dz: number): [number, number] {
  const xDir = dx > 0 ? 0 : dx < 0 ? 1 : -1;
  const zDir = dz > 0 ? 2 : dz < 0 ? 3 : -1;
  return Math.abs(dx) >= Math.abs(dz) ? [xDir, zDir] : [zDir, xDir];
}

export function spiderTick(w: World, s: Critter): void {
  unstick(w, s);
  if (shouldFall(w, s) && !clinging(w, s)) s.y--;
  else if (escapeWater(w, s)) {
    // 물 위에서는 사냥하지 않고 물가로 간다
  } else if (w.rng.chance(SPIDER.moveChance)) {
    let dir = s.dir;
    let detour = -1;
    if (s.rest > 0) s.rest--;
    else if (s.e < SPIDER.huntBelow) {
      const q = nearestBug(w, s);
      if (q) {
        const dx = q.x - s.x;
        const dz = q.z - s.z;
        if (Math.abs(dx) <= 1 && Math.abs(q.y - s.y) <= 1 && Math.abs(dz) <= 1) {
          if (w.rng.chance(catchChance(w, q))) {
            q.eaten = true;
            s.e += SPIDER.catchGain;
            w.counters.hunts++;
          }
        } else {
          const [main, side] = axisDirs(dx, dz);
          if (main >= 0) dir = main;
          detour = side;
        }
      }
    }
    dir = maybeTurn(w, dir);
    if (tryMove(w, s, dir, 'any')) s.dir = dir;
    else if (detour >= 0 && tryMove(w, s, detour, 'any')) s.dir = detour;
    else {
      s.dir = reverse(dir);
      s.rest = SPIDER.blockedRest;
    }
  }
  s.age++;
  s.e -= SPIDER.metabolism;
}
