import { describe, expect, it } from 'vitest';
import { updateCritters } from '../src/sim/critters';
import { newCritter, onWater, tryMove } from '../src/sim/critters/common';
import { CRITTER } from '../src/sim/params';
import { Cell, type World, createWorld, idx } from '../src/sim/world';

const FLOOR = 4;
const LO = 8;
const HI = 44;

/** LO..HI 네모 안을 평평하게 만든다: y ≤ FLOOR는 흙, 그 위는 빈 칸 */
function flat(): World {
  const w = createWorld(1);
  for (let z = LO; z <= HI; z++)
    for (let x = LO; x <= HI; x++)
      for (let y = 1; y < 30; y++) {
        const i = idx(x, y, z);
        w.type[i] = y <= FLOOR ? Cell.SOIL : Cell.AIR;
        w.energy[i] = 0;
      }
  return w;
}

/** 가운데 (c, c) 둘레 반경 r 웅덩이: 지표 칸(FLOOR)을 물로 */
function pool(w: World, c: number, r: number): void {
  for (let z = c - r; z <= c + r; z++) for (let x = c - r; x <= c + r; x++) w.type[idx(x, FLOOR, z)] = Cell.WATER;
}

const ON = FLOOR + 1;
const forever = { lifeMin: 1e9, lifeSpread: 0 };

describe('물 위의 생물', () => {
  it('물가에서 물 쪽으로는 걸어 들어가지 않는다', () => {
    const w = flat();
    pool(w, 26, 3);
    const b = newCritter(w, 22, ON, 26, 1, forever);
    expect(tryMove(w, b, 0, false)).toBe(false);
    expect(b.x).toBe(22);
  });

  it('낭떠러지 아래가 물이면 그쪽으로 내려서지 않는다', () => {
    const w = flat();
    pool(w, 26, 3);
    // 물가 둔덕을 두 칸 높이고 그 위에 세운다
    for (let y = ON; y <= ON + 1; y++) w.type[idx(22, y, 26)] = Cell.SOIL;
    const b = newCritter(w, 22, ON + 2, 26, 1, forever);
    expect(tryMove(w, b, 0, false)).toBe(false);
  });

  it('물 위에 놓이면 가장 가까운 물가로 헤엄쳐 나온다', () => {
    const w = flat();
    pool(w, 26, 5);
    const b = newCritter(w, 26, ON, 26, 5, forever);
    w.critters.bugs.push(b);
    expect(onWater(w, b)).toBe(true);
    for (let t = 0; t < CRITTER.drownTicks && onWater(w, b); t++) updateCritters(w);
    expect(onWater(w, b)).toBe(false);
    expect(w.critters.bugs).toContain(b);
  });

  it('달팽이·거미도 물에서 나온다', () => {
    const w = flat();
    pool(w, 26, 4);
    const n = newCritter(w, 26, ON, 26, 5, forever);
    const s = newCritter(w, 27, ON, 27, 5, forever);
    w.critters.snails.push(n);
    w.critters.spiders.push(s);
    for (let t = 0; t < CRITTER.drownTicks; t++) updateCritters(w);
    expect(onWater(w, n)).toBe(false);
    expect(onWater(w, s)).toBe(false);
    expect(w.counters.drowned).toBe(0);
  });

  it('가장 가까운 물가가 벽 너머 대각선이어도 돌아서 헤엄쳐 나온다', () => {
    const w = flat();
    pool(w, 26, 5);
    // 서·동·남이 두 칸 높이 벽인 막다른 자리. 남동 대각선 칸만 물 대신 흙이라 거기가 가장 가까운 물가다
    for (const [x, z] of [
      [25, 26],
      [27, 26],
      [26, 27],
    ])
      for (let y = ON; y <= ON + 1; y++) w.type[idx(x, y, z)] = Cell.ROCK;
    w.type[idx(27, FLOOR, 27)] = Cell.SOIL;
    const b = newCritter(w, 26, ON, 26, 5, forever, 0);
    w.critters.bugs.push(b);
    let t = 0;
    for (; t < CRITTER.drownTicks && onWater(w, b); t++) updateCritters(w);
    expect(onWater(w, b)).toBe(false);
    // 반경 5 웅덩이를 돌아 나오는 데 넉넉히 60틱 (헤엄 확률 0.5)
    expect(t).toBeLessThan(60);
  });

  it('둘레가 높은 벽이라 못 나오면 일정 시간 뒤 죽어 낙엽이 된다', () => {
    const w = flat();
    pool(w, 26, 2);
    for (let z = 23; z <= 29; z++)
      for (let x = 23; x <= 29; x++)
        if (x === 23 || x === 29 || z === 23 || z === 29) for (let y = ON; y <= ON + 3; y++) w.type[idx(x, y, z)] = Cell.ROCK;
    const b = newCritter(w, 26, ON, 26, 5, forever);
    w.critters.bugs.push(b);
    for (let t = 0; t <= CRITTER.drownTicks; t++) updateCritters(w);
    expect(w.critters.bugs).not.toContain(b);
    expect(w.counters.drowned).toBe(1);
    expect(w.type[idx(b.x, b.y, b.z)]).toBe(Cell.DEAD);
  });
});
