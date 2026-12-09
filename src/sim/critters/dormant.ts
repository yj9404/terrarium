/**
 * 휴면 알 (SPEC-v2 3절): 걷는 생물 4종 중 한 종이 0마리가 되면 며칠 뒤 습한 지표에서 몇 마리가 다시 깨어난다.
 * 살아 있는 개체가 있으면(사용자가 넣은 것 포함) 기다리던 알은 없어진다. 난수는 알을 정할 때와 깨어날 때만 쓴다.
 */
import { BUG, DORMANT, SNAIL, SPIDER, TIME, WORM } from '../params';
import { note, dayOf } from '../journal';
import { Cell, type Critter, type Species, X, XZ, type World, idx } from '../world';
import { newCritter, walkable } from './common';

const SPECIES: readonly Species[] = ['bugs', 'spiders', 'snails', 'worms'];
const LIFE = { bugs: BUG, spiders: SPIDER, snails: SNAIL, worms: WORM } as const;

/** 지표 흙 수분이 minMoisture 이상인 열의 [x, 지표 높이, z]. 못 찾으면 null */
function moistSpot(w: World): [number, number, number] | null {
  for (let k = 0; k < DORMANT.attempts; k++) {
    const x = 1 + w.rng.int(X - 2);
    const z = 1 + w.rng.int(X - 2);
    const sy = w.surface[z * X + x];
    const s = idx(x, sy, z);
    if (w.type[s] === Cell.SOIL && w.moist[s] >= DORMANT.minMoisture && walkable(w.type[s + XZ])) return [x, sy, z];
  }
  return null;
}

function hatch(w: World, sp: Species, list: Critter[]): boolean {
  const at = moistSpot(w);
  if (!at) return false;
  const [x, sy, z] = at;
  const y = sp === 'worms' ? sy - DORMANT.wormDepth : sy + 1;
  if (sp === 'worms' && (y < 1 || w.type[idx(x, y, z)] !== Cell.SOIL)) return false;
  const n = DORMANT.countMin + w.rng.int(DORMANT.countSpread);
  const p = LIFE[sp];
  for (let k = 0; k < n; k++) list.push(newCritter(w, x, y, z, p.startEnergy, p));
  w.counters.hatched[sp]++;
  note(w, { day: dayOf(w.tick), kind: 'hatch', what: sp });
  return true;
}

export function updateDormant(w: World): void {
  const cr = w.critters;
  for (const sp of SPECIES) {
    const list = cr[sp];
    if (list.length > 0) {
      cr.dormant[sp] = -1;
      continue;
    }
    if (cr.dormant[sp] < 0) {
      const days = DORMANT.delayDaysMin + w.rng.next() * DORMANT.delayDaysSpread;
      cr.dormant[sp] = w.tick + Math.round(days * TIME.dayTicks);
    } else if (w.tick >= cr.dormant[sp] && hatch(w, sp, list)) cr.dormant[sp] = -1;
  }
}
