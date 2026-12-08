/**
 * 세계 → 스냅샷 배열 (셀 타입, 표시값, 생물). Worker와 개발용 bench가 같이 쓴다.
 * 현황(status)과 초당 틱 수는 Worker의 상태라 여기서 다루지 않는다.
 */
import { Cell, type Critter, Kind, N, type World, isPlant } from '../sim/world';
import { CRITTER_STRIDE } from './protocol';

/** 셀 타입 사본과 칸별 표시값 0~255 (흙은 수분, 식물·버섯은 에너지) */
export function packCells(w: World): { cells: Uint8Array; values: Uint8Array } {
  const cells = w.type.slice();
  const values = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const t = cells[i];
    const v = t === Cell.SOIL ? w.moist[i] : isPlant(t) || t === Cell.FUNG ? w.energy[i] : 0;
    values[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
  }
  return { cells, values };
}

/**
 * 생물: CRITTER_STRIDE개씩 [id, x, y, z, kind, dir]. 위치는 시뮬레이션 칸 그대로다.
 * 이끼·낙엽 칸 안에 선 생물을 그 위에 올려 그리는 일은 화면 쪽(render/critters.ts)이 칸 모양을 보고 정한다.
 */
export function packCritters(w: World): Int32Array {
  const cr = w.critters;
  const groups: Array<[Critter[], number]> = [
    [cr.bugs, Kind.BUG],
    [cr.spiders, Kind.SPIDER],
    [cr.snails, Kind.SNAIL],
    [cr.worms, Kind.WORM],
  ];
  const critters = new Int32Array(groups.reduce((n, [list]) => n + list.length, 0) * CRITTER_STRIDE);
  let o = 0;
  for (const [list, kind] of groups)
    for (const c of list) {
      critters[o++] = c.id;
      critters[o++] = c.x;
      critters[o++] = c.y;
      critters[o++] = c.z;
      critters[o++] = kind;
      critters[o++] = c.dir;
    }
  return critters;
}
