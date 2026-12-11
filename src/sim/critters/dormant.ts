/**
 * 휴면 알 (SPEC-v2 3절): 걷는 생물 4종 중 한 종이 0마리가 되면 며칠 뒤 습한 지표에서 몇 마리가 다시 깨어난다.
 * 살아 있는 개체가 있으면(사용자가 넣은 것 포함) 기다리던 알은 없어진다. 난수는 알을 정할 때와 깨어날 때만 쓴다.
 */
import { BUG, DORMANT, SNAIL, SPIDER, TIME, WORM } from '../params';
import { note, dayOf } from '../journal';
import { type BankId, Cell, type Critter, type Species, X, XZ, type World, idx } from '../world';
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

/**
 * 습한 지표 한 곳에서 n마리(없으면 2~3마리)가 깨어나 일지에 남는다. 자리를 못 찾으면 false.
 * 흙 속 알(bank.ts)도 이것을 쓴다. 전멸 뒤 돌아온 횟수(counters.hatched)는 부르는 쪽이 센다
 */
export function hatch(w: World, sp: Species, n?: number, energy?: number): boolean {
  const at = moistSpot(w);
  if (!at) return false;
  const [x, sy, z] = at;
  const y = sp === 'worms' ? sy - DORMANT.wormDepth : sy + 1;
  if (sp === 'worms' && (y < 1 || w.type[idx(x, y, z)] !== Cell.SOIL)) return false;
  const count = n ?? DORMANT.countMin + w.rng.int(DORMANT.countSpread);
  const p = LIFE[sp];
  const list: Critter[] = w.critters[sp];
  for (let k = 0; k < count; k++) list.push(newCritter(w, x, y, z, energy ?? p.startEnergy, p));
  note(w, { day: dayOf(w.tick), kind: 'hatch', what: sp });
  return true;
}

export function updateDormant(w: World): void {
  const cr = w.critters;
  for (const sp of SPECIES) {
    const list = cr[sp];
    // 흙 속 알이 있는 종(새 상자의 달팽이·거미)은 휴면 알 대신 흙 속 알이 맡는다 (bank.ts)
    if (w.bank.includes(sp as BankId)) continue;
    if (list.length > 0) {
      cr.dormant[sp] = -1;
      continue;
    }
    if (cr.dormant[sp] < 0) {
      const days = DORMANT.delayDaysMin + w.rng.next() * DORMANT.delayDaysSpread;
      cr.dormant[sp] = w.tick + Math.round(days * TIME.dayTicks);
    } else if (w.tick >= cr.dormant[sp] && hatch(w, sp)) {
      w.counters.hatched[sp]++;
      cr.dormant[sp] = -1;
    }
  }
}
