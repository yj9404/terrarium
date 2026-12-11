import { describe, expect, it } from 'vitest';
import { census } from '../src/sim/census';
import { TIME } from '../src/sim/params';
import { newWorld } from '../src/sim/setup';
import { step } from '../src/sim/step';
import { Cell, X, XZ, Z, createWorld, idx, type World } from '../src/sim/world';

/** 지표 바로 위 빈 칸 하나를 찾는다 (웅덩이·돌 제외) */
function openSpot(w: World): number {
  for (let z = 4; z < Z - 4; z++)
    for (let x = 4; x < X - 4; x++) {
      const s = idx(x, w.surface[z * X + x], z);
      if (w.type[s] === Cell.SOIL && w.type[s + XZ] === Cell.AIR && w.type[s + 3 * XZ] === Cell.AIR) return s + XZ;
    }
  throw new Error('빈 지표가 없습니다');
}

describe('식물과 분해', () => {
  it('공중에 뜬 이끼는 받침이 없어 낙엽이 된다', () => {
    const w = createWorld(1);
    const i = openSpot(w) + 2 * XZ;
    w.type[i] = Cell.MOSS;
    w.energy[i] = 0.6;
    step(w);
    expect(w.type[i - XZ] === Cell.DEAD || w.type[i] === Cell.DEAD).toBe(true);
  });

  it('줄기가 없는 잎은 낙엽이 된다', () => {
    const w = createWorld(1);
    const i = openSpot(w) + XZ;
    w.type[i] = Cell.LEAF;
    w.energy[i] = 0.6;
    step(w);
    expect(w.type[i] === Cell.DEAD || w.type[i - XZ] === Cell.DEAD).toBe(true);
  });

  it('에너지가 바닥난 식물은 낙엽이 된다', () => {
    const w = createWorld(1);
    // 밤에는 광합성이 없어 유지비만 낸다
    w.tick = Math.round(TIME.dayTicks * 0.75);
    const i = openSpot(w);
    w.type[i] = Cell.MOSS;
    w.energy[i] = 0.0001;
    step(w);
    expect(w.type[i]).toBe(Cell.DEAD);
  });

  it('받침 없는 버섯은 낙엽이 된다', () => {
    const w = createWorld(1);
    const i = openSpot(w) + 2 * XZ;
    w.type[i] = Cell.FUNG;
    w.energy[i] = 0.5;
    step(w);
    expect(w.type[i] === Cell.DEAD || w.type[i - XZ] === Cell.DEAD).toBe(true);
  });

  it('흙 위 낙엽은 시간이 지나면 분해되어 양분이 된다', () => {
    const w = createWorld(1);
    const i = openSpot(w);
    w.type[i] = Cell.DEAD;
    w.energy[i] = 0;
    const s = i - XZ;
    const before = w.nutr[s];
    for (let k = 0; k < 400 && w.type[i] === Cell.DEAD; k++) step(w);
    expect(w.type[i]).not.toBe(Cell.DEAD);
    expect(w.nutr[s]).toBeGreaterThan(before);
  });

  it('사흘 동안 식물이 사라지지 않고 줄기가 자란다 (새 상자: 흙 속 풀 씨앗이 싹튼다)', () => {
    const w = newWorld(2);
    const start = census(w);
    for (let k = 0; k < 3 * TIME.dayTicks; k++) step(w);
    const c = census(w);
    expect(c.moss).toBeGreaterThan(0);
    expect(c.stems).toBeGreaterThan(start.stems);
    expect(c.plants).toBeGreaterThan(start.plants);
  }, 60_000);
});
