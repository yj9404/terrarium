import { describe, expect, it } from 'vitest';
import { updateCritters } from '../src/sim/critters';
import { newCritter, walkable } from '../src/sim/critters/common';
import { INITIAL, SPIDER, TIME, WORM } from '../src/sim/params';
import { newWorld } from '../src/sim/setup';
import { run } from '../src/sim/step';
import { Cell, type Critter, X, type World, createWorld, idx } from '../src/sim/world';

/** 생물이 없는 지형 위 (x, z) 지표 바로 위 칸 */
const above = (w: World, x: number, z: number) => w.surface[z * X + x] + 1;

describe('생물', () => {
  it('처음 수만큼 제자리에 놓인다', () => {
    const w = newWorld(1);
    const cr = w.critters;
    expect(cr.bugs.length).toBe(INITIAL.bugs);
    expect(cr.spiders.length).toBeGreaterThanOrEqual(INITIAL.spidersMin);
    expect(cr.spiders.length).toBeLessThanOrEqual(INITIAL.spidersMin + INITIAL.spidersExtra);
    expect(cr.snails.length).toBe(INITIAL.snails);
    expect(cr.worms.length).toBe(INITIAL.worms);
    for (const c of [...cr.bugs, ...cr.spiders, ...cr.snails]) expect(walkable(w.type[idx(c.x, c.y, c.z)])).toBe(true);
    for (const c of cr.worms) expect(w.type[idx(c.x, c.y, c.z)]).toBe(Cell.SOIL);
  });

  it('하루 동안 걷는 생물은 막힌 칸에, 지렁이는 흙 밖에 머물지 않는다', () => {
    const w = newWorld(2);
    for (let t = 0; t < TIME.dayTicks; t++) {
      run(w, 1);
      const cr = w.critters;
      for (const c of [...cr.bugs, ...cr.spiders, ...cr.snails])
        expect(walkable(w.type[idx(c.x, c.y, c.z)]) || w.type[idx(c.x, c.y, c.z)] === Cell.WATER).toBe(true);
      for (const c of cr.worms) expect(w.type[idx(c.x, c.y, c.z)]).toBe(Cell.SOIL);
    }
  }, 60_000);

  it('굶은 쥐며느리는 죽어 낙엽을 남긴다', () => {
    const w = createWorld(1);
    const x = 20;
    const z = 40;
    const y = above(w, x, z);
    w.type[idx(x, y, z)] = Cell.AIR;
    const b = newCritter(w, x, y, z, 0.0001, { lifeMin: 1e6, lifeSpread: 0 });
    w.critters.bugs.push(b);
    // 먹이(이웃 낙엽·이끼)를 치워 둔다
    for (const o of [0, 1, -1, X, -X]) {
      const i = idx(x, y, z) + o;
      if (w.type[i] === Cell.DEAD || w.type[i] === Cell.MOSS) w.type[i] = Cell.AIR;
    }
    updateCritters(w);
    expect(w.critters.bugs.length).toBe(0);
    expect(w.type[idx(b.x, b.y, b.z)]).toBe(Cell.DEAD);
  });

  it('거미는 앞이 막히면 우회하거나 벽을 타고 올라, 갇히지 않는다', () => {
    const w = createWorld(3);
    const x = 30;
    const z = 12;
    const y = above(w, x, z);
    // 쥐며느리 쪽(+x)을 줄기 기둥으로 막는다
    for (let k = 0; k < 4; k++) w.type[idx(x + 1, y + k, z)] = Cell.STEM;
    w.type[idx(x, y, z)] = Cell.AIR;
    const s: Critter = newCritter(w, x, y, z, 0.5, SPIDER, 0);
    const prey = newCritter(w, x + 6, above(w, x + 6, z), z, 1, { lifeMin: 1e6, lifeSpread: 0 });
    w.critters.spiders.push(s);
    w.critters.bugs.push(prey);
    const start = { x: s.x, y: s.y, z: s.z };
    for (let t = 0; t < 200; t++) updateCritters(w);
    expect(Math.abs(s.x - start.x) + Math.abs(s.y - start.y) + Math.abs(s.z - start.z)).toBeGreaterThan(1);
  });

  it('죽은 지렁이는 흙 양분이 된다', () => {
    const w = createWorld(1);
    const x = 20;
    const z = 40;
    const y = w.surface[z * X + x] - 3;
    const i = idx(x, y, z);
    w.type[i] = Cell.SOIL;
    w.nutr[i] = 0.2;
    w.critters.worms.push(newCritter(w, x, y, z, -1, WORM));
    updateCritters(w);
    expect(w.critters.worms.length).toBe(0);
    expect(w.nutr[i]).toBeGreaterThanOrEqual(0.2 + WORM.deathNutrient - 0.01);
  });
});
