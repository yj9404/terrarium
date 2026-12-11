/**
 * 실사풍 생물 모델(render/critter-models.ts): 가까이서 쓰는 모델만 다리를 갖고, 다리 정점은 rig(rig.ts)로 걸음 위상을 받는다.
 */
import { describe, expect, it } from 'vitest';
import { pillBug, spider } from '../src/render/critter-models';
import { PART } from '../src/render/rig';

/** rig 속성에서 다리 정점의 (위상, 쪽) 쌍 모음 */
function legPhases(g: ReturnType<typeof pillBug>): Set<string> {
  const rig = g.getAttribute('rig');
  const out = new Set<string>();
  if (!rig) return out;
  for (let i = 0; i < rig.count; i++) if (rig.getX(i) === PART.LEG) out.add(`${rig.getY(i).toFixed(3)}|${rig.getZ(i)}`);
  return out;
}

describe('실사풍 생물 모델', () => {
  it('쥐며느리: 가까이 모델은 다리 7쌍(서로 다른 위상 14개), 먼 모델은 다리가 없다', () => {
    expect(legPhases(pillBug(false, true)).size).toBe(14);
    expect(legPhases(pillBug(false, false)).size).toBe(0);
    expect(legPhases(pillBug(true, true)).size).toBe(14);
  });

  it('거미: 다리 8개가 두 묶음(위상 0·π)으로 나뉘어 좌우 네 개씩', () => {
    const p = [...legPhases(spider(false, true))];
    expect(p.length).toBe(4);
    for (const side of [1, -1]) expect(p.filter((k) => k.endsWith(`|${side}`)).length).toBe(2);
  });

  it('먼 모델은 가까이 모델보다 삼각형이 적다', () => {
    const tris = (g: ReturnType<typeof pillBug>) => g.getIndex()!.count / 3;
    expect(tris(pillBug(false, false))).toBeLessThan(tris(pillBug(false, true)) * 0.6);
    expect(tris(spider(false, false))).toBeLessThan(tris(spider(false, true)) * 0.5);
  });
});
