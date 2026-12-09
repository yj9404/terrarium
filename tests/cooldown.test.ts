import { describe, expect, it } from 'vitest';
import { updateCritters } from '../src/sim/critters';
import { newCritter } from '../src/sim/critters/common';
import { BUG } from '../src/sim/params';
import { Cell, X, createWorld, idx } from '../src/sim/world';

describe('번식 쿨다운', () => {
  it('쥐며느리는 새끼를 친 뒤 breedCooldown 틱 동안 다시 치지 못한다', () => {
    const w = createWorld(1);
    const x = 20;
    const z = 40;
    const y = w.surface[z * X + x] + 1;
    w.type[idx(x, y, z)] = Cell.AIR;
    const b = newCritter(w, x, y, z, BUG.maxEnergy, { lifeMin: 1e9, lifeSpread: 0 });
    b.age = BUG.breedAge + 1;
    w.critters.bugs.push(b);
    const births = () => w.counters.births.bugs;
    updateCritters(w);
    expect(births()).toBe(1);
    for (let t = 1; t < BUG.breedCooldown; t++) {
      // 배는 늘 부르게 두고, 새끼들은 치워 부모만 본다
      b.e = BUG.maxEnergy;
      w.critters.bugs = [b];
      updateCritters(w);
    }
    expect(births()).toBe(1);
    b.e = BUG.maxEnergy;
    w.critters.bugs = [b];
    updateCritters(w);
    updateCritters(w);
    expect(births()).toBe(2);
  });
});
