import { describe, expect, it } from 'vitest';
import { census } from '../src/sim/census';
import { INITIAL } from '../src/sim/params';
import { run } from '../src/sim/step';
import {
  Cell,
  N,
  TOP,
  X,
  Y,
  Z,
  createWorld,
  daylight,
  idx,
  isInside,
  morningTick,
  pondWaterLevel,
  xOf,
  yOf,
  zOf,
} from '../src/sim/world';

const count = (t: Uint8Array, c: number) => t.reduce((n, v) => (v === c ? n + 1 : n), 0);

describe('world', () => {
  it('인덱스 계산이 SPEC과 같다', () => {
    expect(idx(1, 2, 3)).toBe((2 * Z + 3) * X + 1);
    const i = idx(17, 9, 40);
    expect([xOf(i), yOf(i), zOf(i)]).toEqual([17, 9, 40]);
  });

  it('바깥 한 겹은 유리벽이고 내부에는 유리벽이 없다', () => {
    const w = createWorld(1);
    for (let y = 0; y < Y; y++)
      for (let z = 0; z < Z; z++)
        for (let x = 0; x < X; x++)
          expect(w.type[idx(x, y, z)] === Cell.OUT).toBe(!isInside(x, y, z));
  });

  it('새 상자는 황무지다: 흙·돌·물에 이끼 몇 곳, 새싹·다육 몇 포기, 낙엽 조금 (SPEC-v2 5절)', () => {
    const w = createWorld(1);
    expect(count(w.type, Cell.SOIL)).toBeGreaterThan(20000);
    expect(count(w.type, Cell.ROCK)).toBeGreaterThan(50);
    expect(count(w.type, Cell.WATER)).toBeGreaterThan(200);
    const moss = count(w.type, Cell.MOSS);
    expect(moss).toBeGreaterThan(0);
    expect(moss).toBeLessThanOrEqual(INITIAL.mossSpots * (2 * INITIAL.mossSpotRadius + 1) ** 2);
    expect(count(w.type, Cell.STEM)).toBe(INITIAL.sprouts);
    expect(count(w.type, Cell.DEAD)).toBe(INITIAL.litterCount);
    expect(count(w.type, Cell.SUCC)).toBe(INITIAL.succulents);
    for (const t of [Cell.LEAF, Cell.FERN, Cell.CLOVER, Cell.FLOWER]) expect(count(w.type, t)).toBe(0);
  });

  it('흙에는 수분과 양분이 범위 안에 있다', () => {
    const w = createWorld(2);
    for (let i = 0; i < N; i++) {
      if (w.type[i] !== Cell.SOIL) continue;
      expect(w.moist[i]).toBeCloseTo(INITIAL.soilMoisture, 5);
      expect(w.nutr[i]).toBeGreaterThanOrEqual(INITIAL.soilNutrientMin);
      expect(w.nutr[i]).toBeLessThan(INITIAL.soilNutrientMax);
    }
  });

  it('물 칸은 흙이나 다른 물 위에 떠 있지 않다 (공중에 뜬 물 없음)', () => {
    const w = createWorld(3);
    for (let y = 2; y <= TOP; y++)
      for (let z = 1; z < Z - 1; z++)
        for (let x = 1; x < X - 1; x++)
          if (w.type[idx(x, y, z)] === Cell.WATER) expect(w.type[idx(x, y - 1, z)]).not.toBe(Cell.AIR);
  });

  it('같은 시드면 같은 세계, 다른 시드면 다른 배치', () => {
    const a = createWorld(42);
    const b = createWorld(42);
    const c = createWorld(43);
    expect(a.type).toEqual(b.type);
    expect(a.nutr).toEqual(b.nutr);
    expect(a.type).not.toEqual(c.type);
  });

  it('세계는 햇빛이 0.7쯤인 아침에 시작한다', () => {
    const w = createWorld(1);
    expect(w.tick).toBe(morningTick());
    expect(daylight(w.tick)).toBeGreaterThanOrEqual(0.7);
    expect(daylight(w.tick)).toBeLessThan(0.75);
    // 해가 오르는 쪽이어야 한다 (저녁이 아니라 아침)
    expect(daylight(w.tick + 10)).toBeGreaterThan(daylight(w.tick));
  });

  it('햇빛은 0~1이고 하루의 약 60%가 낮이다', () => {
    let day = 0;
    for (let t = 0; t < 600; t++) {
      const d = daylight(t);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1);
      if (d > 0) day++;
    }
    expect(day / 600).toBeGreaterThan(0.55);
    expect(day / 600).toBeLessThan(0.65);
  });
});

describe('점토 웅덩이', () => {
  it('처음 웅덩이 물에 닿은 흙은 모두 점토다', () => {
    const w = createWorld(1);
    let clay = 0;
    for (let i = X * Z; i < N - X * Z; i++) {
      if (w.type[i] === Cell.CLAY) clay++;
      if (w.type[i] !== Cell.WATER) continue;
      for (const o of [-X * Z, 1, -1, X, -X]) expect(w.type[i + o]).not.toBe(Cell.SOIL);
    }
    expect(clay).toBeGreaterThan(100);
  });

  it('수면이 둘레 최저 지표를 넘지 않아 첫날 넘치지 않는다', () => {
    const w = createWorld(1);
    for (let i = 0; i < N; i++) if (w.type[i] === Cell.WATER) expect(yOf(i)).toBeLessThanOrEqual(pondWaterLevel());
    // 비가 오기 전(습도가 응결 한도에 닿기 전) 60틱 동안 웅덩이 밖에 물이 생기지 않는다
    run(w, 60);
    const c = census(w);
    expect(c.waterCells - c.pondWater).toBe(0);
  });
});
