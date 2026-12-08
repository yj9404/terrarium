import { describe, expect, it } from 'vitest';
import { FERN, FLOWER, SUCC, TIME } from '../src/sim/params';
import { growClover } from '../src/sim/rules/clover';
import { fernBurn, fernResponse } from '../src/sim/rules/fern';
import { stemLimit } from '../src/sim/rules/flora';
import { flowerCell, tryBloom } from '../src/sim/rules/flower';
import { updatePlants } from '../src/sim/rules/plants';
import { Cell, H4, N, X, XZ, Z, createWorld, idx, type World } from '../src/sim/world';

/** 둘레(수평 반경 3, 위로 높이 15)가 모두 빈 맨흙 지표 바로 위 칸. 지표 높이 조건을 줄 수 있다 */
function openSpot(w: World, ok: (sy: number) => boolean = () => true): number {
  for (let z = 6; z < Z - 6; z++)
    for (let x = 6; x < X - 6; x++) {
      const sy = w.surface[z * X + x];
      if (!ok(sy) || sy + 16 > 30) continue;
      let clear = true;
      for (let dz = -3; dz <= 3 && clear; dz++)
        for (let dx = -3; dx <= 3 && clear; dx++) {
          if (w.surface[(z + dz) * X + x + dx] !== sy || w.type[idx(x + dx, sy, z + dz)] !== Cell.SOIL) clear = false;
          for (let dy = 1; dy <= 15 && clear; dy++) if (w.type[idx(x + dx, sy + dy, z + dz)] !== Cell.AIR) clear = false;
        }
      if (clear) return idx(x, sy + 1, z);
    }
  throw new Error('빈 지표가 없습니다');
}

/** 칸 i 하나만 남기고 다른 식물이 끼어들지 않게, 이 칸만 처리되는 세계를 만든다 */
function lone(t: number, energy: number, moist: number, sy?: (h: number) => boolean): { w: World; i: number; s: number } {
  const w = createWorld(1);
  // 다른 식물·버섯은 걷어낸다 (updatePlants가 그 칸들도 처리하며 난수를 쓴다)
  for (let k = 0; k < N; k++) if (w.type[k] >= Cell.MOSS && w.type[k] !== Cell.CLAY && w.type[k] !== Cell.DEAD) w.type[k] = Cell.AIR;
  const i = openSpot(w, sy);
  w.type[i] = t;
  w.energy[i] = energy;
  const s = i - XZ;
  w.moist[s] = moist;
  w.nutr[s] = 0.3;
  return { w, i, s };
}

describe('새 식물 4종 (SPEC-v2 1절)', () => {
  it('고사리 빛 반응은 그늘(0.2~0.5)에서 가장 높고, 땡볕(0.7 넘음)에서는 잎이 탄다', () => {
    expect(fernResponse(0.35)).toBe(1);
    expect(fernResponse(0.1)).toBeLessThan(1);
    expect(fernResponse(0.8)).toBe(0);
    expect(fernBurn(0.5)).toBe(0);
    expect(fernBurn(1)).toBeCloseTo(FERN.burn);
  });

  it('고사리는 땡볕에서 에너지를 잃고, 젖은 그늘에서 얻는다', () => {
    const sun = lone(Cell.FERN, 0.5, 0.5);
    const shade = lone(Cell.FERN, 0.5, 0.5);
    for (let k = 0; k < 50; k++) {
      sun.w.light[sun.i] = 1;
      shade.w.light[shade.i] = 0.35;
      updatePlants(sun.w, 1);
      updatePlants(shade.w, 1);
    }
    expect(sun.w.energy[sun.i]).toBeLessThan(0.5);
    expect(shade.w.energy[shade.i]).toBeGreaterThan(0.5);
  });

  it('고사리는 마른 흙에서는 그늘이어도 광합성하지 못한다', () => {
    const { w, i } = lone(Cell.FERN, 0.5, FERN.minMoisture - 0.1);
    for (let k = 0; k < 50; k++) {
      w.light[i] = 0.35;
      updatePlants(w, 1);
    }
    expect(w.energy[i]).toBeLessThan(0.5);
  });

  it('다육은 젖은 흙에서 하루 안에 썩어 낙엽이 되고, 마른 흙에서는 버틴다', () => {
    const wet = lone(Cell.SUCC, 1, SUCC.rotMoisture + 0.1);
    const dry = lone(Cell.SUCC, 1, 0.1);
    for (let k = 0; k < TIME.dayTicks; k++) {
      wet.w.moist[wet.s] = SUCC.rotMoisture + 0.1;
      updatePlants(wet.w, 0);
      updatePlants(dry.w, 0);
    }
    expect(wet.w.type[wet.i]).toBe(Cell.DEAD);
    expect(dry.w.type[dry.i]).toBe(Cell.SUCC);
  });

  it('다육은 아주 마른 흙(M 0.05)에서도 광합성한다', () => {
    const { w, i } = lone(Cell.SUCC, 0.5, 0.06);
    for (let k = 0; k < 50; k++) {
      w.light[i] = 1;
      updatePlants(w, 1);
    }
    expect(w.energy[i]).toBeGreaterThan(0.5);
  });

  it('클로버는 아래 흙에 양분을 더한다 (질소 고정)', () => {
    const { w, s } = lone(Cell.CLOVER, 1, 0.5);
    const before = w.nutr[s];
    for (let k = 0; k < 100; k++) updatePlants(w, 0);
    expect(w.nutr[s]).toBeGreaterThan(before);
  });

  it('클로버는 기운 없는 이끼 칸을 차지한다', () => {
    const { w, i } = lone(Cell.CLOVER, 1, 0.5);
    for (const o of H4) {
      w.type[i + o] = Cell.MOSS;
      w.energy[i + o] = 0.1;
    }
    const x = i % X;
    const z = ((i / X) | 0) % Z;
    for (let k = 0; k < 100 && H4.every((o) => w.type[i + o] === Cell.MOSS); k++) {
      w.energy[i] = 1;
      growClover(w, i, x, z, 1);
    }
    expect(H4.some((o) => w.type[i + o] === Cell.CLOVER)).toBe(true);
  });

  it('다 자란 줄기 끝은 꽃이 되고, 다 피면 씨앗을 떨구고 사라진다', () => {
    const { w, i: base, s } = lone(Cell.STEM, 1, 0.5);
    const x = base % X;
    const z = ((base / X) | 0) % Z;
    const limit = stemLimit(x, z);
    for (let h = 1; h <= limit; h++) {
      w.type[s + h * XZ] = Cell.STEM;
      w.energy[s + h * XZ] = 1;
    }
    w.nutr[s] = FLOWER.minNutrient + 0.2;
    const tip = s + limit * XZ;
    const y = (tip / XZ) | 0;
    w.light[tip] = 1;
    let bloomed = false;
    for (let k = 0; k < 20000 && !bloomed; k++) bloomed = tryBloom(w, tip, x, y, z);
    expect(bloomed).toBe(true);
    expect(w.type[tip]).toBe(Cell.FLOWER);
    expect(w.energy[tip]).toBeGreaterThanOrEqual(FLOWER.bloomDaysMin);

    // 한 줄기 아래 칸은 꽃이 되지 않는다 (끝이 아니다)
    expect(tryBloom(w, tip - XZ, x, y - 1, z)).toBe(false);

    const seedsBefore = w.type.filter((t) => t === Cell.SEED).length;
    for (let k = 0; k < (FLOWER.bloomDaysMin + FLOWER.bloomDaysSpread) * TIME.dayTicks + 1 && w.type[tip] === Cell.FLOWER; k++)
      flowerCell(w, tip);
    expect(w.type[tip]).toBe(Cell.AIR);
    expect(w.type.filter((t) => t === Cell.SEED).length).toBeGreaterThan(seedsBefore);
  });

  it('줄기를 잃은 꽃은 낙엽이 된다', () => {
    const { w, i } = lone(Cell.FLOWER, 2, 0.5);
    flowerCell(w, i);
    expect(w.type[i]).toBe(Cell.DEAD);
  });
});
