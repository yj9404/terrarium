/** 자리다툼 규칙: 풀은 둘레에 다른 줄기가 있으면 싹트지 않고, 달팽이·지렁이는 붐비면 새끼를 치지 않는다 */
import { afterEach, describe, expect, it } from 'vitest';
import { updateCritters } from '../src/sim/critters';
import { newCritter } from '../src/sim/critters/common';
import { SEEDS, SNAIL, WORM } from '../src/sim/params';
import { updateParticles } from '../src/sim/rules/particles';
import { Cell, TOP, X, XZ, type World, createWorld, idx } from '../src/sim/world';

/** 테스트 동안만 밸런스 값을 바꾼다 (끝나면 되돌린다) */
const saved: [Record<string, number>, string, number][] = [];
function setParam<T extends object>(group: T, key: keyof T & string, value: number): void {
  const g = group as unknown as Record<string, number>;
  saved.push([g, key, g[key]]);
  g[key] = value;
}
afterEach(() => {
  for (const [g, k, v] of saved.splice(0).reverse()) g[k] = v;
});

/** (20, 30) 둘레 반경 r+1을 지표 높이 h의 평평한 흙으로 고르고, 지표 바로 위 칸을 돌려준다 */
function flatSpot(w: World, r: number): [number, number, number] {
  const x = 20;
  const z = 30;
  const h = w.surface[z * X + x];
  for (let dz = -r - 1; dz <= r + 1; dz++)
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let y = 1; y <= TOP; y++) w.type[idx(x + dx, y, z + dz)] = y <= h ? Cell.SOIL : Cell.AIR;
      w.surface[(z + dz) * X + x + dx] = h;
    }
  return [x, h + 1, z];
}

/** (x, y, z)에 젖은 흙 위 씨앗을 두고 입자 한 틱 */
function sow(w: World, x: number, y: number, z: number): number {
  const i = idx(x, y, z);
  w.type[i] = Cell.SEED;
  w.energy[i] = 0;
  w.moist[i - XZ] = 0.6;
  updateParticles(w, 1);
  return w.type[i];
}

describe('자리다툼', () => {
  it('씨앗은 둘레에 다른 줄기가 없으면 싹트고, 반경 안에 있으면 싹트지 않는다', () => {
    setParam(SEEDS, 'germinateChance', 1);
    const r = SEEDS.spacing;
    const a = createWorld(1);
    const [x, y, z] = flatSpot(a, r);
    expect(sow(a, x, y, z)).toBe(Cell.STEM);

    const b = createWorld(1);
    flatSpot(b, r);
    b.type[idx(x + r, y, z)] = Cell.STEM;
    expect(sow(b, x, y, z)).toBe(Cell.SEED);

    const c = createWorld(1);
    flatSpot(c, r);
    c.type[idx(x + r + 1, y, z)] = Cell.STEM;
    expect(sow(c, x, y, z)).toBe(Cell.STEM);
  });

  it('달팽이는 반경 안에 다른 달팽이가 기준 수만큼 있으면 새끼를 치지 않는다', () => {
    setParam(SNAIL, 'breedChance', 1);
    const breeders = (w: World, n: number, x: number, y: number, z: number) => {
      for (let k = 0; k < n; k++) {
        const s = newCritter(w, x, y, z, SNAIL.maxEnergy, { lifeMin: 1e6, lifeSpread: 0 });
        s.age = SNAIL.breedAge + 1;
        w.critters.snails.push(s);
      }
    };
    const a = createWorld(1);
    const [x, y, z] = flatSpot(a, 1);
    breeders(a, 1, x, y, z);
    updateCritters(a);
    expect(a.critters.snails.length).toBe(2);

    const b = createWorld(1);
    flatSpot(b, 1);
    breeders(b, SNAIL.crowdMax + 1, x, y, z);
    updateCritters(b);
    expect(b.critters.snails.length).toBe(SNAIL.crowdMax + 1);
  });

  it('지렁이도 붐비면 새끼를 치지 않는다', () => {
    const w = createWorld(1);
    const [x, y, z] = flatSpot(w, 1);
    for (let k = 0; k < WORM.crowdMax + 1; k++) {
      const v = newCritter(w, x, y - 2, z, WORM.maxEnergy, { lifeMin: 1e6, lifeSpread: 0 });
      v.age = WORM.breedAge + 1;
      w.critters.worms.push(v);
    }
    updateCritters(w);
    expect(w.critters.worms.length).toBe(WORM.crowdMax + 1);
  });
});
