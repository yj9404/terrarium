import { describe, expect, it } from 'vitest';
import { waterTotal } from '../src/sim/census';
import { SAVE, TIME } from '../src/sim/params';
import { SAVE_VERSION, catchUpTicks, deserialize, fromBase64, serialize, toBase64 } from '../src/sim/save';
import { newWorld } from '../src/sim/setup';
import { run } from '../src/sim/step';
import type { World } from '../src/sim/world';

/** 하루 돌린 세계 (생물·일지·낙엽 타이머가 다 차 있게) */
function dayOld(seed: number): World {
  const w = newWorld(seed);
  run(w, TIME.dayTicks);
  return w;
}

function maxDiff(a: Float32Array, b: Float32Array): number {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
}

describe('저장과 불러오기', () => {
  it('base64는 길이와 상관없이 바이트를 그대로 되돌린다', () => {
    for (const len of [0, 1, 2, 3, 4, 5, 1000]) {
      const bytes = new Uint8Array(len).map((_, i) => (i * 37 + 11) & 255);
      expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
    }
  });

  it('저장 → 불러오기 후 상태가 같다 (수분·양분·에너지는 저장 단위 안에서)', () => {
    const w = dayOld(3);
    const loaded = deserialize(serialize(w, 1234));
    expect(loaded).not.toBeNull();
    const { world: l, savedAt } = loaded!;
    expect(savedAt).toBe(1234);
    expect(l.tick).toBe(w.tick);
    expect(l.lidOpen).toBe(w.lidOpen);
    expect(l.rng.state).toBe(w.rng.state);
    expect(Array.from(l.type)).toEqual(Array.from(w.type));
    expect(Array.from(l.surface)).toEqual(Array.from(w.surface));
    expect(l.critters).toEqual(w.critters);
    expect(l.counters).toEqual(w.counters);
    expect(l.journal).toEqual(w.journal);
    expect(maxDiff(l.moist, w.moist)).toBeLessThanOrEqual(0.5 / 255 + 1e-6);
    expect(maxDiff(l.nutr, w.nutr)).toBeLessThanOrEqual(0.5 / 255 + 1e-6);
    expect(maxDiff(l.energy, w.energy)).toBeLessThanOrEqual(0.5 / 50 + 1e-4);
    // 수분을 줄인 차이는 습도로 넘겨 물 총량이 그대로다
    expect(Math.abs(waterTotal(l) - waterTotal(w))).toBeLessThan(1e-6);
  });

  it('생물 id는 개체마다 다르고, 불러온 뒤 태어나는 새끼도 겹치지 않는 id를 받는다', () => {
    const w = dayOld(4);
    const ids = (x: World) => [...x.critters.bugs, ...x.critters.spiders, ...x.critters.snails, ...x.critters.worms].map((c) => c.id);
    const before = ids(w);
    expect(new Set(before).size).toBe(before.length);
    const l = deserialize(serialize(w, 0))!.world;
    expect(ids(l)).toEqual(before);
    run(l, TIME.dayTicks);
    const after = ids(l);
    expect(new Set(after).size).toBe(after.length);
    for (const id of after) if (!before.includes(id)) expect(id).toBeGreaterThanOrEqual(w.critters.nextId);
  }, 60_000);

  it('불러온 세계는 같은 저장에서 늘 같게 흘러가고, 뚜껑을 닫은 채 물 총량을 지킨다', () => {
    const text = serialize(dayOld(5), 0);
    const a = deserialize(text)!.world;
    const b = deserialize(text)!.world;
    const start = waterTotal(a);
    run(a, 200);
    run(b, 200);
    expect(Array.from(a.type)).toEqual(Array.from(b.type));
    expect(a.critters).toEqual(b.critters);
    expect(Math.abs(waterTotal(a) - start)).toBeLessThan(1e-6);
  });

  it('버전이 다르거나 읽을 수 없는 저장은 버린다', () => {
    const text = serialize(newWorld(1), 0);
    const old = JSON.stringify({ ...JSON.parse(text), v: SAVE_VERSION + 1 });
    expect(deserialize(old)).toBeNull();
    expect(deserialize('not json')).toBeNull();
    expect(deserialize('{}')).toBeNull();
  });

  it('자리 비운 1분은 하루, 최대 7일까지 따라잡는다', () => {
    expect(catchUpTicks(0, 0)).toBe(0);
    expect(catchUpTicks(1000, 0)).toBe(0);
    expect(catchUpTicks(0, 60_000)).toBe(SAVE.ticksPerAwayMinute);
    expect(catchUpTicks(0, 30_000)).toBe(SAVE.ticksPerAwayMinute / 2);
    expect(catchUpTicks(0, 3 * 3600_000)).toBe(SAVE.maxCatchUpDays * TIME.dayTicks);
  });
});
