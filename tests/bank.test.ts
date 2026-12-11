import { describe, expect, it } from 'vitest';
import { BANK_TICK, updateBank } from '../src/sim/bank';
import { updateDormant } from '../src/sim/critters/dormant';
import { BANK, SPIDER, TIME } from '../src/sim/params';
import { deserialize, serialize } from '../src/sim/save';
import { newWorld } from '../src/sim/setup';
import { updateLight } from '../src/sim/rules/light';
import { BANK_IDS, Cell, type Sample, X, type World, daylight, idx } from '../src/sim/world';
import { eventText } from '../src/ui/text';

/** 다음 날 한낮(은행을 살피는 틱)으로 옮기고 마지막 기록의 개체 수를 바꾼다 (흙 속 은행은 마지막 기록만 본다) */
function at(w: World, over: Partial<Sample>): void {
  w.tick = Math.floor(w.tick / TIME.dayTicks) * TIME.dayTicks + BANK_TICK;
  w.tick += TIME.dayTicks;
  const s = w.journal.samples[w.journal.samples.length - 1];
  Object.assign(s, over);
}
const count = (w: World, t: number) => w.type.reduce((n, v) => (v === t ? n + 1 : n), 0);

describe('흙 속 포자·씨앗·알', () => {
  it('새 상자에는 모두 기다리고 있고, 저장했다 불러와도 그대로다. 옛 저장(목록 없음)은 빈 목록이다', () => {
    const w = newWorld(1);
    expect(w.bank).toEqual([...BANK_IDS]);
    expect(deserialize(serialize(w, 0))!.world.bank).toEqual([...BANK_IDS]);
    const old = JSON.parse(serialize(w, 0));
    delete old.bank;
    expect(deserialize(JSON.stringify(old))!.world.bank).toEqual([]);
  });

  it('달팽이 알은 이끼가, 거미 알은 쥐며느리가 넉넉해야 깨어나고 일지에 남는다. 거미는 배부른 채 깨어난다', () => {
    const w = newWorld(2);
    /** 쥐며느리를 n마리로 (거미 알은 지금 쥐며느리 수를 본다) */
    const bugs = (n: number) => {
      const b = w.critters.bugs[0];
      w.critters.bugs = Array.from({ length: n }, () => ({ ...b }));
    };
    bugs(BANK.spiderBugs);
    at(w, { moss: BANK.snailMoss });
    updateBank(w);
    expect(w.critters.snails.length + w.critters.spiders.length).toBe(0);
    bugs(BANK.spiderBugs + 1);
    at(w, { moss: BANK.snailMoss + 1 });
    updateBank(w);
    expect(w.critters.snails.length).toBe(BANK.snails);
    expect(w.critters.spiders.length).toBe(BANK.spiders);
    for (const s of w.critters.spiders) expect(s.e).toBe(SPIDER.maxEnergy);
    const e = w.journal.events.find((x) => x.kind === 'hatch' && x.what === 'snails')!;
    expect(eventText(e)).toBe('A snail hatched from an egg in the soil');
    // 전멸 뒤 휴면 알로 돌아온 횟수에는 세지 않는다
    expect(w.counters.hatched.snails).toBe(0);
    expect(w.counters.bank.spiders).toBe(1);
    // 살아 있는 동안은 더 깨어나지 않고, 모두 사라지면 다시 깨어난다
    updateBank(w);
    at(w, { moss: BANK.snailMoss + 1 });
    updateBank(w);
    expect(w.critters.spiders.length).toBe(BANK.spiders);
    w.critters.spiders = [];
    at(w, { moss: BANK.snailMoss + 1 });
    updateBank(w);
    expect(w.critters.spiders.length).toBe(BANK.spiders);
    expect(w.counters.bank.spiders).toBe(2);
  });

  it('흙 속 알이 있는 종은 없어도 휴면 알을 치지 않는다', () => {
    const w = newWorld(3);
    updateDormant(w);
    expect(w.critters.dormant.snails).toBe(-1);
    expect(w.critters.dormant.spiders).toBe(-1);
  });

  it('클로버 씨앗은 이끼가 덮이고 해가 들 때 맨흙에서 싹트고, 클로버가 있는 동안은 다시 싹트지 않는다', () => {
    const w = newWorld(4);
    updateLight(w, daylight(BANK_TICK));
    at(w, { moss: BANK.cloverMoss + 1, bugs: 0, clover: 0, plants: 0 });
    updateBank(w);
    const n = count(w, Cell.CLOVER);
    expect(n).toBeGreaterThan(0);
    expect(w.counters.bank.clover).toBe(1);
    expect(w.bank).toContain('clover');
    expect(eventText(w.journal.events.at(-1)!)).toBe('Clover sprouted from seeds in the soil');
    at(w, { moss: BANK.cloverMoss + 1, bugs: 0, clover: n, plants: 0 });
    updateBank(w);
    expect(count(w, Cell.CLOVER)).toBe(n);
  });

  it('흙 속 풀 씨앗은 처음 며칠 동안 며칠에 한 포기씩 다른 줄기와 떨어져 싹튼다', () => {
    const w = newWorld(6);
    const sown: number[] = [];
    for (let d = 2; d <= BANK.grassDays + 4; d++) {
      const before = count(w, Cell.STEM);
      at(w, {});
      updateBank(w);
      sown.push(count(w, Cell.STEM) - before);
    }
    // 2일차부터: grassEvery일마다 한 포기, grassDays일차 뒤로는 없다
    sown.forEach((n, i) => expect(n).toBe(i + 2 <= BANK.grassDays && (i + 2) % BANK.grassEvery === 0 ? 1 : 0));
  });

  it('고사리 포자는 fernFromDay일차부터, 잎 그늘이 알맞은 젖은 흙 지표가 생겨야 돋는다', () => {
    const w = newWorld(5);
    w.bank = ['ferns'];
    w.tick = (BANK.fernFromDay - 1) * TIME.dayTicks;
    updateLight(w, daylight(BANK_TICK));
    at(w, { ferns: 0 });
    updateBank(w);
    // 그늘이 없는 황무지에는 돋지 않는다
    expect(count(w, Cell.FERN)).toBe(0);
    // 한 곳 위에 잎 지붕을 두 겹 씌운다 (한 겹 그늘은 찾는 그늘 0.6보다 밝다)
    const x = 20;
    const z = 40;
    const sy = w.surface[z * X + x];
    for (const y of [sy + 6, sy + 7])
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) w.type[idx(x + dx, y, z + dz)] = Cell.LEAF;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) w.moist[idx(x + dx, w.surface[(z + dz) * X + x + dx], z + dz)] = 0.55;
    updateLight(w, daylight(BANK_TICK));
    for (let k = 0; k < 200 && count(w, Cell.FERN) === 0; k++) {
      at(w, { ferns: 0 });
      updateBank(w);
    }
    expect(count(w, Cell.FERN)).toBe(BANK.ferns);
    expect(Math.floor(w.tick / TIME.dayTicks) + 1).toBeGreaterThanOrEqual(BANK.fernFromDay);
    // 그늘 밖에는 돋지 않는다
    for (let i = 0; i < w.type.length; i++)
      if (w.type[i] === Cell.FERN) expect(Math.abs((i % X) - x) <= 3 && Math.abs((Math.floor(i / X) % 64) - z) <= 3).toBe(true);
  });
});
