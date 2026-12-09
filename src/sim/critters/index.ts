/**
 * 생물 한 틱 (틱 순서 7단계): 쥐며느리 → 거미 → 지렁이 → 달팽이, 그다음 번식과 죽음, 마지막에 휴면 알.
 */
import { BUG, CODEX, INITIAL, SNAIL, SPIDER, WORM } from '../params';
import { Cell, type Counters, type Critter, Variant, X, type World, idx } from '../world';
import { bugTick } from './bug';
import { updateDormant } from './dormant';
import { corpse, newCritter, reverse, walkable } from './common';
import { snailTick } from './snail';
import { spiderTick } from './spider';
import { wormTick } from './worm';

interface Breed {
  breedEnergy: number;
  breedAge: number;
  childEnergy: number;
  breedCost: number;
  maxEnergy: number;
  cap: number;
  lifeMin: number;
  lifeSpread: number;
  /** 있으면 조건이 맞아도 틱마다 이 확률로만 새끼를 친다 */
  breedChance?: number;
  /** 있으면 새끼를 친 뒤 이 틱 동안 다시 치지 못한다 */
  breedCooldown?: number;
}

/** 태어날 때의 희귀 변이 (SPEC-v2 2절). 장식 쪽 난수로 정해 생태계 난수 흐름을 바꾸지 않는다 */
function birthVariant(w: World, species: keyof Counters['births']): number {
  if (species === 'bugs') return w.codexRng['white-bug'].chance(CODEX.whiteBug) ? Variant.WHITE : Variant.NONE;
  if (species === 'snails') return w.codexRng['gold-snail'].chance(CODEX.goldSnail) ? Variant.GOLD : Variant.NONE;
  return Variant.NONE;
}

/**
 * 죽은 개체를 빼고(onDeath), 조건이 맞으면 새끼를 친다. canBreed는 종별 추가 조건(부모와 이번에 태어난 새끼들을 받는다).
 * 새끼는 부모 자리에서 반대 방향을 보고 태어난다. breedCooldown이 있으면 친 뒤 그만큼 쉰다.
 */
function lifecycle(
  w: World,
  species: keyof Counters['births'],
  list: Critter[],
  p: Breed,
  onDeath: (c: Critter) => void,
  canBreed: (c: Critter, kids: Critter[]) => boolean = () => true,
): Critter[] {
  const kids: Critter[] = [];
  const alive: Critter[] = [];
  for (const c of list) {
    if (c.eaten) {
      w.counters.deaths[species]++;
      continue;
    }
    if (c.e <= 0 || c.age > c.maxAge) {
      w.counters.deaths[species]++;
      onDeath(c);
      continue;
    }
    if (c.cool > 0) c.cool--;
    else if (c.e > p.breedEnergy && c.age > p.breedAge && list.length + kids.length < p.cap && canBreed(c, kids) && (p.breedChance === undefined || w.rng.chance(p.breedChance))) {
      c.e -= p.breedCost;
      c.cool = p.breedCooldown ?? 0;
      const kid = newCritter(w, c.x, c.y, c.z, p.childEnergy, p, reverse(c.dir));
      kid.variant = birthVariant(w, species);
      kids.push(kid);
    }
    if (c.e > p.maxEnergy) c.e = p.maxEnergy;
    alive.push(c);
  }
  for (const k of kids) alive.push(k);
  w.counters.births[species] += kids.length;
  return alive;
}

/** c 둘레 수평 반경 r 안에 있는 다른 개체 수 (죽어서 빠질 개체도 센다) */
function crowd(c: Critter, list: Critter[], r: number): number {
  let n = 0;
  for (const o of list) {
    const dx = o.x - c.x;
    const dz = o.z - c.z;
    if (o !== c && dx * dx + dz * dz <= r * r) n++;
  }
  return n;
}

export function updateCritters(w: World): void {
  const cr = w.critters;
  for (const b of cr.bugs) bugTick(w, b);
  for (const s of cr.spiders) spiderTick(w, s);
  cr.bugs = lifecycle(w, 'bugs', cr.bugs, BUG, (c) => corpse(w, c));
  cr.spiders = lifecycle(
    w,
    'spiders',
    cr.spiders,
    SPIDER,
    (c) => corpse(w, c),
    (_, kids) => cr.bugs.length > SPIDER.breedPreyRatio * (cr.spiders.length + kids.length),
  );
  for (const v of cr.worms) wormTick(w, v);
  for (const n of cr.snails) snailTick(w, n);
  cr.worms = lifecycle(
    w,
    'worms',
    cr.worms,
    WORM,
    (c) => {
      const i = idx(c.x, c.y, c.z);
      if (w.type[i] === Cell.SOIL) w.nutr[i] = Math.min(1, w.nutr[i] + WORM.deathNutrient);
    },
    (c, kids) => crowd(c, cr.worms, WORM.crowdRadius) + crowd(c, kids, WORM.crowdRadius) < WORM.crowdMax,
  );
  cr.snails = lifecycle(
    w,
    'snails',
    cr.snails,
    SNAIL,
    (c) => corpse(w, c),
    (c, kids) => crowd(c, cr.snails, SNAIL.crowdRadius) + crowd(c, kids, SNAIL.crowdRadius) < SNAIL.crowdMax,
  );
  updateDormant(w);
}

// ---------- 처음 배치 ----------

/** 지표 위 걸을 수 있는 칸에 둔다. 실패하면 null */
function onSurface(w: World): [number, number, number] | null {
  const span = X - 2 * INITIAL.critterMargin;
  const x = INITIAL.critterMargin + w.rng.int(span);
  const z = INITIAL.critterMargin + w.rng.int(span);
  const y = w.surface[z * X + x] + 1;
  return walkable(w.type[idx(x, y, z)]) ? [x, y, z] : null;
}

function underground(w: World): [number, number, number] | null {
  const span = X - 2 * INITIAL.critterMargin;
  const x = INITIAL.critterMargin + w.rng.int(span);
  const z = INITIAL.critterMargin + w.rng.int(span);
  const depth = INITIAL.wormDepthMin + w.rng.int(INITIAL.wormDepthMax - INITIAL.wormDepthMin + 1);
  const y = w.surface[z * X + x] - depth;
  return y >= 1 && w.type[idx(x, y, z)] === Cell.SOIL ? [x, y, z] : null;
}

function spawn(
  w: World,
  list: Critter[],
  count: number,
  where: (w: World) => [number, number, number] | null,
  p: { startEnergy: number; lifeMin: number; lifeSpread: number },
): void {
  for (let attempt = 0, placed = 0; placed < count && attempt < count * 50; attempt++) {
    const at = where(w);
    if (!at) continue;
    list.push(newCritter(w, at[0], at[1], at[2], p.startEnergy, p));
    placed++;
  }
}

/** SPEC 1절의 처음 생물 수만큼 놓는다 */
export function populate(w: World): void {
  const cr = w.critters;
  spawn(w, cr.bugs, INITIAL.bugs, onSurface, BUG);
  spawn(w, cr.spiders, INITIAL.spidersMin + w.rng.int(INITIAL.spidersExtra + 1), onSurface, { ...SPIDER, startEnergy: SPIDER.initialEnergy });
  spawn(w, cr.snails, INITIAL.snails, onSurface, SNAIL);
  spawn(w, cr.worms, INITIAL.worms, underground, WORM);
}
