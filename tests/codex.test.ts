import { describe, expect, it } from 'vitest';
import { CODEX, createWatch, observe } from '../src/sim/codex';
import { sample } from '../src/sim/journal';
import { newWorld } from '../src/sim/setup';
import { mergeCodex } from '../src/ui/codex-store';
import { eventText } from '../src/ui/text';

describe('도감', () => {
  it('항목 id는 겹치지 않고, 기본 등급은 모두 판정할 수 있다', () => {
    expect(new Set(CODEX.map((e) => e.id)).size).toBe(CODEX.length);
    for (const e of CODEX.filter((x) => x.grade === 'basic')) expect(e.count).toBeTypeOf('function');
    for (const e of CODEX) expect(e.name.ko && e.name.en && e.hint.ko && e.hint.en).toBeTruthy();
  });

  it('상자 안에 있는 것을 처음 보면 발견으로 일지에 남기고, 이미 아는 것은 다시 남기지 않는다', () => {
    const w = newWorld(1);
    const watch = createWatch(['moss']);
    const r = observe(w, sample(w), watch);
    expect(r.found).toContain('bug');
    expect(r.found).toContain('fern');
    expect(r.found).not.toContain('moss');
    expect(r.found).not.toContain('mushroom');
    // 함께 발견한 것은 한 사건으로 묶는다
    const ev = w.journal.events.filter((e) => e.kind === 'discover');
    expect(ev.length).toBe(1);
    expect(eventText(ev[0])).toMatch(/^New species · .*Woodlouse/);
    expect(watch.max.bug).toBe(w.critters.bugs.length);
    // 같은 기록을 다시 보면 새로 발견한 것도 늘어난 최대 수도 없다
    expect(observe(w, sample(w), watch)).toEqual({ found: [], raised: false });
  });

  it('합칠 때 처음 발견 기록은 그대로 두고 최대 수만 키운다', () => {
    const c = { version: 1, entries: {} };
    expect(mergeCodex(c, 3, ['bug'], { bug: 40 }, 1000)).toEqual(['bug']);
    expect(mergeCodex(c, 9, ['bug'], { bug: 25 }, 2000)).toEqual([]);
    expect(c.entries).toEqual({ bug: { firstDay: 3, firstAt: 1000, maxCount: 40 } });
    mergeCodex(c, 12, [], { bug: 300, snail: 5 }, 3000);
    expect(c.entries).toEqual({ bug: { firstDay: 3, firstAt: 1000, maxCount: 300 } });
  });
});
