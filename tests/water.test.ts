import { describe, expect, it } from 'vitest';
import { census, waterTotal } from '../src/sim/census';
import { TIME } from '../src/sim/params';
import { newWorld } from '../src/sim/setup';
import { run } from '../src/sim/step';
import { Cell, N, createWorld } from '../src/sim/world';

/** 3일(1800틱)은 기본 제한 5초를 넘길 수 있다 */
const LONG = 60_000;

describe('물 순환', () => {
  it('뚜껑을 닫은 채 3일 돌려도 물 총량이 1e-6 이내로 같다 (생물 포함)', () => {
    const w = newWorld(7);
    const before = waterTotal(w);
    run(w, 3 * TIME.dayTicks);
    expect(Math.abs(waterTotal(w) - before)).toBeLessThan(1e-6);
  }, LONG);

  it('뚜껑을 열면 습도가 빠져나가 총량이 줄어든다', () => {
    const w = createWorld(7);
    const before = waterTotal(w);
    w.lidOpen = true;
    run(w, TIME.dayTicks);
    expect(waterTotal(w)).toBeLessThan(before - 1);
  });

  it('같은 시드면 같은 결과가 나온다 (생물 포함)', () => {
    const a = newWorld(11);
    const b = newWorld(11);
    run(a, 300);
    run(b, 300);
    expect(a.type).toEqual(b.type);
    expect(a.moist).toEqual(b.moist);
    expect(a.humidity).toBe(b.humidity);
    expect(a.critters).toEqual(b.critters);
  });

  it('흙 수분은 0~1을 벗어나지 않는다', () => {
    const w = createWorld(5);
    run(w, TIME.dayTicks);
    for (let i = 0; i < N; i++)
      if (w.type[i] === Cell.SOIL) {
        expect(w.moist[i]).toBeGreaterThanOrEqual(0);
        expect(w.moist[i]).toBeLessThanOrEqual(1);
      }
  });

  it('하루가 지나면 아래층 흙이 지표보다 젖어 있다 (중력)', () => {
    const w = createWorld(3);
    run(w, TIME.dayTicks);
    const c = census(w);
    expect(c.bottomMoisture).toBeGreaterThan(c.topMoisture);
  });

  it('밤에 습도가 한도를 넘으면 윗줄에 물방울이 맺힌다', () => {
    const w = createWorld(1);
    // 밤 시각으로 옮기고 습도를 한도 위로 올린다
    w.tick = Math.round(TIME.dayTicks * 0.75);
    w.humidity = 1000;
    const cells = census(w).waterCells;
    run(w, 1);
    expect(census(w).waterCells).toBeGreaterThan(cells);
  });
});
