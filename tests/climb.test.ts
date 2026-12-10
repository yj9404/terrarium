import { describe, expect, it } from 'vitest';
import { bugTick } from '../src/sim/critters/bug';
import { newCritter, onGroundWall, trapped, tryMove } from '../src/sim/critters/common';
import { CRITTER, TRAP } from '../src/sim/params';
import { snailTick } from '../src/sim/critters/snail';
import { Cell, type World, createWorld, idx } from '../src/sim/world';

const FLOOR = 4;
const LO = 8;
const HI = 44;
const C = 26;
/** 구덩이 벽 높이 (칸): 한 칸 턱 오르기로는 못 나온다 */
const DEPTH = 4;
const forever = { lifeMin: 1e9, lifeSpread: 0 };

/** 평평한 땅(y ≤ FLOOR+DEPTH는 흙) 가운데를 반경 r만큼 DEPTH칸 파낸 구덩이. water면 바닥 한 칸을 물로 채운다 */
function pit(r: number, water = false): World {
  const w = createWorld(1);
  for (let z = LO; z <= HI; z++)
    for (let x = LO; x <= HI; x++)
      for (let y = 1; y < 30; y++) {
        const inPit = Math.abs(x - C) <= r && Math.abs(z - C) <= r;
        const i = idx(x, y, z);
        w.type[i] = y <= FLOOR || (y <= FLOOR + DEPTH && !inPit) ? Cell.SOIL : Cell.AIR;
        if (water && inPit && y === FLOOR + 1) w.type[i] = Cell.WATER;
        w.energy[i] = 0;
      }
  return w;
}
const TOP_OF_WALL = FLOOR + DEPTH + 1;

describe('갇혔을 때만 흙·돌 벽 타기 (쥐며느리·달팽이)', () => {
  it('앞이 흙 벽이면 한 칸 위로 오르고, 위가 막히면 오르지 못한다', () => {
    const w = pit(2);
    const b = newCritter(w, C + 2, FLOOR + 1, C, 1, forever);
    expect(tryMove(w, b, 0, 'ground')).toBe(true);
    expect([b.x, b.y]).toEqual([C + 2, FLOOR + 2]);
    w.type[idx(b.x, b.y + 1, b.z)] = Cell.ROCK;
    expect(tryMove(w, b, 0, 'ground')).toBe(false);
    // 벽 타기를 못 하는 생물은 그대로 막힌다
    const n = newCritter(w, C + 2, FLOOR + 1, C, 1, forever);
    expect(tryMove(w, n, 0, 'none')).toBe(false);
  });

  it('갇히지 않았으면 벽에 매달리지 않고 떨어진다', () => {
    const w = pit(2);
    const b = newCritter(w, C + 2, FLOOR + 3, C, 1, forever);
    expect(trapped(b)).toBe(false);
    bugTick(w, b);
    expect(b.y).toBe(FLOOR + 2);
  });

  it('갇힌 동안 벽에 붙어 있으면 떨어지지 않는다', () => {
    const w = pit(2);
    const b = newCritter(w, C + 2, FLOOR + 3, C, 1, forever);
    b.trapY = FLOOR + 1;
    for (let k = 0; k < 200; k++) {
      const [x, y, z] = [b.x, b.y, b.z];
      const clinging = trapped(b) && onGroundWall(w, b);
      bugTick(w, b);
      b.e = 1;
      // 벽에 붙어 있다가 같은 열에 머문 틱에는 아래로 내려가지 않는다
      if (clinging && b.x === x && b.z === z) expect(b.y).toBeGreaterThanOrEqual(y);
    }
  });

  it('구덩이(벽 4칸)에 갇힌 쥐며느리·달팽이가 벽을 타고 나온다', () => {
    for (const [tick, n] of [
      [bugTick, 4000],
      [snailTick, 20000],
    ] as const) {
      const w = pit(1);
      const c = newCritter(w, C, FLOOR + 1, C, 1, forever);
      let out = false;
      for (let t = 0; t < n && !out; t++) {
        tick(w, c);
        c.e = 1;
        out = c.y >= TOP_OF_WALL && (Math.abs(c.x - C) > 1 || Math.abs(c.z - C) > 1);
      }
      expect(out).toBe(true);
      // 빠져나오면 평소 상태로 돌아가고 탈출로 센다
      expect(trapped(c)).toBe(false);
      expect(w.counters.trapEscapes).toBe(1);
    }
  });

  it(`갇힘은 ${TRAP.ticks}틱 넘게 ${TRAP.reach}칸 안에 머물러야 한다: 그 전에는 벽을 타지 않는다`, () => {
    const w = pit(1);
    const b = newCritter(w, C, FLOOR + 1, C, 1, forever);
    for (let t = 0; t < TRAP.ticks - 1; t++) {
      bugTick(w, b);
      b.e = 1;
      expect(b.y).toBe(FLOOR + 1);
    }
    expect(trapped(b)).toBe(false);
  });

  it('넓은 평지를 돌아다니는 쥐며느리는 거의 갇히지 않는다', () => {
    const w = pit(0);
    // 구덩이 없이 평지: 가운데 한 칸만 파여 있다. 여러 마리를 3일 돌려 갇힌 틱 비율을 본다
    const bugs = Array.from({ length: 20 }, (_, k) => newCritter(w, 12 + k, FLOOR + DEPTH + 1, 16, 1, forever));
    let trappedTicks = 0;
    let total = 0;
    for (let t = 0; t < 1800; t++)
      for (const b of bugs) {
        bugTick(w, b);
        b.e = 1;
        total++;
        if (trapped(b)) trappedTicks++;
      }
    expect(trappedTicks / total).toBeLessThan(0.05);
  });

  it('물이 찬 구덩이에서도 빠져 죽기 전에 헤엄치다 벽을 타고 나온다', () => {
    const w = pit(1, true);
    const b = newCritter(w, C, FLOOR + 2, C, 1, forever);
    let out = false;
    for (let t = 0; t < CRITTER.drownTicks && !out; t++) {
      bugTick(w, b);
      b.e = 1;
      out = b.y >= TOP_OF_WALL && (Math.abs(b.x - C) > 1 || Math.abs(b.z - C) > 1);
    }
    expect(out).toBe(true);
  });
});
