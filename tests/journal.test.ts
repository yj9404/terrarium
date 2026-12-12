import { describe, expect, it } from 'vitest';
import { TIME } from '../src/sim/params';
import { newWorld } from '../src/sim/setup';
import { run } from '../src/sim/step';
import { applyTool, inspect, setLid } from '../src/sim/tools';
import { Cell, X, idx } from '../src/sim/world';

describe('관찰 일지', () => {
  it('30틱마다 기록하고, 하루가 끝나면 요약을 남긴다', () => {
    const w = newWorld(1);
    expect(w.journal.events[0].kind).toBe('start');
    const before = w.journal.samples.length;
    const toDayEnd = TIME.dayTicks - (w.tick % TIME.dayTicks);
    run(w, toDayEnd);
    expect(w.journal.samples.length).toBeGreaterThan(before);
    const summary = w.journal.events.find((e) => e.kind === 'summary');
    expect(summary).toMatchObject({ kind: 'summary', day: 1 });
  }, 30_000);

  it('어떤 무리가 사라지면 사건으로 남긴다', () => {
    const w = newWorld(2);
    w.critters.spiders = [];
    run(w, 30);
    expect(w.journal.events.some((e) => e.kind === 'extinct' && e.what === 'spiders')).toBe(true);
  });
});

describe('개입 도구', () => {
  /** (x, z) 열의 지표 칸 */
  const ground = (w: ReturnType<typeof newWorld>, x: number, z: number) => w.surface[z * X + x];

  it('생물을 지표 위에 넣고 일지에 남긴다', () => {
    const w = newWorld(3);
    const n = w.critters.bugs.length;
    expect(applyTool(w, 'bug', 20, ground(w, 20, 40), 40)).toBe(true);
    expect(w.critters.bugs.length).toBe(n + 1);
    expect(w.journal.events.at(-1)).toMatchObject({ kind: 'tool', tool: 'bug' });
    expect(applyTool(w, 'worm', 20, ground(w, 20, 40), 40)).toBe(true);
    const worm = w.critters.worms.at(-1)!;
    expect(w.type[idx(worm.x, worm.y, worm.z)]).toBe(Cell.SOIL);
  });

  it('물방울은 공중에 물 칸을 만든다', () => {
    const w = newWorld(4);
    const count = () => w.type.reduce((k, t) => (t === Cell.WATER ? k + 1 : k), 0);
    const before = count();
    expect(applyTool(w, 'water', 20, ground(w, 20, 40), 40)).toBe(true);
    expect(count()).toBeGreaterThan(before);
  });

  it('놓을 자리가 없으면 아무것도 바꾸지 않는다', () => {
    const w = newWorld(5);
    const events = w.journal.events.length;
    expect(applyTool(w, 'bug', 0, 5, 0)).toBe(false);
    expect(w.journal.events.length).toBe(events);
  });

  it('뚜껑을 열고 닫으면 일지에 남는다', () => {
    const w = newWorld(6);
    setLid(w, true);
    setLid(w, true);
    setLid(w, false);
    expect(w.journal.events.filter((e) => e.kind === 'lid').map((e) => e.kind === 'lid' && e.open)).toEqual([true, false]);
  });

  it('뚜껑이 하루 넘게 열려 있으면 마른다는 사건을 한 번 남긴다', () => {
    const w = newWorld(6);
    setLid(w, true);
    const drying = () => w.journal.events.filter((e) => e.kind === 'drying').length;
    run(w, 30);
    expect(drying()).toBe(0);
    // 하루를 건너뛴 것처럼 시계만 옮긴다 (일지 판정만 본다)
    w.tick += TIME.dayTicks;
    run(w, 60);
    expect(drying()).toBe(1);
    run(w, 60);
    expect(drying()).toBe(1);
    // 닫았다가 다시 열면 새로 센다
    setLid(w, false);
    setLid(w, true);
    run(w, 30);
    expect(drying()).toBe(1);
  });

  it('칸 정보에 그 칸에 있는 생물이 나온다', () => {
    const w = newWorld(7);
    const b = w.critters.bugs[0];
    const info = inspect(w, b.x, b.y, b.z);
    expect(info?.critter?.species).toBe('bugs');
    const s = inspect(w, 20, ground(w, 20, 40), 40);
    expect(s?.type).toBe(w.type[idx(20, ground(w, 20, 40), 40)]);
  });
});
