import { describe, expect, it } from 'vitest';
import { updateParticles } from '../src/sim/rules/particles';
import { Cell, type World, createWorld, idx } from '../src/sim/world';
import { packCells } from '../src/worker/snapshot';

const FLOOR = 4;
const LO = 8;
const HI = 44;

/** LO..HI 네모 안: y ≤ FLOOR는 돌(물을 빨아들이지 않는다), 그 위는 빈 칸 */
function flat(): World {
  const w = createWorld(1);
  for (let z = LO; z <= HI; z++)
    for (let x = LO; x <= HI; x++)
      for (let y = 1; y < 30; y++) {
        const i = idx(x, y, z);
        w.type[i] = y <= FLOOR ? Cell.ROCK : Cell.AIR;
        w.energy[i] = 0;
      }
  return w;
}

function tick(w: World): void {
  w.tick++;
  updateParticles(w, 0);
}

/** 스냅샷에서 빗방울로 표시된 물 칸 수 */
function drops(w: World): number {
  const { cells, values } = packCells(w);
  let n = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] === Cell.WATER && values[i] === 255) n++;
  return n;
}

describe('빗방울 표시 (화면 전용)', () => {
  it('공중을 떨어지는 물 칸은 내려앉는 틱까지 빗방울로 표시되고, 고이면 표시가 없어진다', () => {
    const w = flat();
    const x = 26;
    const z = 26;
    w.type[idx(x, 20, z)] = Cell.WATER;
    // 처음 놓은 칸은 아직 떨어진 적이 없다. 아래가 비어 있으니 첫 틱부터 빗방울이다
    for (let y = 19; y > FLOOR; y--) {
      tick(w);
      expect(w.type[idx(x, y, z)]).toBe(Cell.WATER);
      expect(drops(w)).toBe(1);
    }
    // 바닥에 닿은 다음 틱에는 고인 물이다 (옆으로 퍼져도 떨어진 것은 아니다)
    tick(w);
    expect(drops(w)).toBe(0);
  });

  it('고인 물기둥 바닥이 스며들어 한 칸씩 내려앉는 것은 빗방울이 아니다', () => {
    const w = flat();
    const x = 26;
    const z = 26;
    // 돌벽으로 둘러싼 한 칸 굴, 바닥만 마른 흙
    for (let y = FLOOR + 1; y <= FLOOR + 4; y++)
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        w.type[idx(x + dx, y, z + dz)] = Cell.ROCK;
    w.type[idx(x, FLOOR, z)] = Cell.SOIL;
    w.moist[idx(x, FLOOR, z)] = 0;
    for (let y = FLOOR + 1; y <= FLOOR + 3; y++) w.type[idx(x, y, z)] = Cell.WATER;
    tick(w);
    // 맨 아래 물이 흙에 스며들고 위 두 칸이 한 칸씩 내려앉았다
    expect(w.type[idx(x, FLOOR + 3, z)]).toBe(Cell.AIR);
    expect(w.type[idx(x, FLOOR + 1, z)]).toBe(Cell.WATER);
    expect(drops(w)).toBe(0);
  });
});
