/**
 * 실사풍 식물 그리기(render/flora.ts)의 꽃 단계: 처음 그릴 때 이미 핀 꽃은 활짝, 그 뒤 새로 핀 꽃은
 * 봉오리 → 벌어짐 → 활짝으로 틱에 따라 넘어가고, 남은 개화 일수가 줄면 시듦 → 마름. 사라진 꽃 자리에 다시 피면 봉오리부터.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createFlora } from '../src/render/flora';

const BUD = 0;
const OPENING = 1;
const OPEN = 2;
const WILTING = 3;
const DRY = 4;

/** 스냅샷 한 번: 꽃 칸 [i, 표시값 v] 목록의 단계 */
function frame(flora: ReturnType<typeof createFlora>, tick: number, cells: Array<[number, number]>): number[] {
  flora.begin(tick);
  const out = cells.map(([i, v]) => flora.flowerStage(i, v));
  flora.end();
  return out;
}

describe('실사풍 꽃 단계', () => {
  const flora = createFlora(new THREE.Scene(), []);

  it('처음 그릴 때 있던 꽃은 활짝 핀 것으로 둔다', () => {
    expect(frame(flora, 1000, [[5, 1]])).toEqual([OPEN]);
  });

  it('새로 핀 꽃은 봉오리에서 틱이 지나며 활짝 핀다', () => {
    expect(frame(flora, 1010, [[5, 1], [9, 1]])).toEqual([OPEN, BUD]);
    expect(frame(flora, 1100, [[5, 1], [9, 1]])).toEqual([OPEN, OPENING]);
    expect(frame(flora, 1200, [[5, 1], [9, 1]])).toEqual([OPEN, OPEN]);
  });

  it('남은 개화 일수가 마지막 하루 안에서 줄면 시들고 마른다', () => {
    expect(frame(flora, 1300, [[9, 0.5]])).toEqual([WILTING]);
    expect(frame(flora, 1400, [[9, 0.1]])).toEqual([DRY]);
  });

  it('사라졌다가 같은 자리에 다시 핀 꽃은 봉오리부터', () => {
    frame(flora, 1500, []);
    expect(frame(flora, 1510, [[9, 1]])).toEqual([BUD]);
  });
});
