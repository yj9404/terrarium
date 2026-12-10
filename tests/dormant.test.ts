import { describe, expect, it } from 'vitest';
import { updateCritters } from '../src/sim/critters';
import { newCritter } from '../src/sim/critters/common';
import { updateDormant } from '../src/sim/critters/dormant';
import { catchChance } from '../src/sim/critters/spider';
import { DORMANT, SPIDER, TIME } from '../src/sim/params';
import { deserialize, serialize } from '../src/sim/save';
import { newWorld } from '../src/sim/setup';
import { applyTool } from '../src/sim/tools';
import { Cell, X, createWorld, idx } from '../src/sim/world';
import { eventText } from '../src/ui/text';

const forever = { lifeMin: 1e9, lifeSpread: 0 };

/** 모든 지표 흙을 촉촉하게 해 깨어날 자리가 있게 한다 */
function wetSurface(w: ReturnType<typeof createWorld>): void {
  for (let z = 1; z < X - 1; z++)
    for (let x = 1; x < X - 1; x++) {
      const s = idx(x, w.surface[z * X + x], z);
      if (w.type[s] === Cell.SOIL) w.moist[s] = 0.55;
    }
}

describe('휴면 알', () => {
  it('한 종이 전멸하면 3~5일 뒤 습한 지표에서 2~3마리가 깨어나고 일지에 남는다', () => {
    const w = createWorld(7);
    wetSurface(w);
    const start = w.tick;
    updateDormant(w);
    const due = w.critters.dormant.bugs;
    expect(due - start).toBeGreaterThanOrEqual(DORMANT.delayDaysMin * TIME.dayTicks);
    expect(due - start).toBeLessThanOrEqual((DORMANT.delayDaysMin + DORMANT.delayDaysSpread) * TIME.dayTicks);
    while (w.tick < due) {
      w.tick++;
      updateDormant(w);
      if (w.tick < due) expect(w.critters.bugs.length).toBe(0);
    }
    const bugs = w.critters.bugs;
    expect(bugs.length).toBeGreaterThanOrEqual(DORMANT.countMin);
    expect(bugs.length).toBeLessThan(DORMANT.countMin + DORMANT.countSpread);
    const b = bugs[0];
    const s = idx(b.x, b.y - 1, b.z);
    expect(w.type[s]).toBe(Cell.SOIL);
    expect(w.moist[s]).toBeGreaterThanOrEqual(DORMANT.minMoisture);
    // 지렁이는 흙 속에서 깨어난다
    for (const v of w.critters.worms) expect(w.type[idx(v.x, v.y, v.z)]).toBe(Cell.SOIL);
    expect(w.counters.hatched.bugs).toBe(1);
    const e = w.journal.events.find((x) => x.kind === 'hatch' && x.what === 'bugs')!;
    expect(eventText(e)).toBe('A woodlouse hatched from an egg in the soil');
    expect(w.critters.dormant.bugs).toBe(-1);
  });

  it('사용자가 넣은 개체도 같은 종으로 쳐서 기다리던 알이 없어진다', () => {
    const w = newWorld(3);
    w.critters.snails.length = 0;
    updateDormant(w);
    expect(w.critters.dormant.snails).toBeGreaterThan(0);
    for (let k = 0; k < 200 && w.critters.snails.length === 0; k++) {
      const x = 5 + w.rng.int(X - 10);
      const z = 5 + w.rng.int(X - 10);
      applyTool(w, 'snail', x, w.surface[z * X + x] + 1, z);
    }
    expect(w.critters.snails.length).toBeGreaterThan(0);
    updateDormant(w);
    expect(w.critters.dormant.snails).toBe(-1);
  });

  it('기다리던 알은 저장했다 불러와도 그대로다', () => {
    const w = newWorld(2);
    w.critters.spiders.length = 0;
    updateCritters(w);
    const due = w.critters.dormant.spiders;
    expect(due).toBeGreaterThan(0);
    expect(deserialize(serialize(w, 0))!.world.critters.dormant.spiders).toBe(due);
  });
});

describe('거미 사냥 성공률', () => {
  it('둘레 쥐며느리가 드물수록 급격히 낮아진다', () => {
    const w = createWorld(1);
    const put = (n: number) => {
      w.critters.bugs = [];
      for (let k = 0; k < n; k++) w.critters.bugs.push(newCritter(w, 30 + (k % 4), 20, 30 + Math.floor(k / 4), 1, forever));
      return catchChance(w, w.critters.bugs[0]);
    };
    const p1 = put(1);
    const p4 = put(4);
    const p16 = put(16);
    expect(p1).toBeCloseTo(SPIDER.catchChance / 17, 6);
    expect(p4).toBeCloseTo(SPIDER.catchChance / 2, 6);
    expect(p16).toBeGreaterThan(SPIDER.catchChance * 0.9);
    // 반경 밖 쥐며느리는 세지 않는다
    w.critters.bugs = [newCritter(w, 30, 20, 30, 1, forever), newCritter(w, 30 + SPIDER.densityRadius + 1, 20, 30, 1, forever)];
    expect(catchChance(w, w.critters.bugs[0])).toBeCloseTo(p1, 6);
  });
});
