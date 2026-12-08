/** 식물 규칙 파일들이 같이 쓰는 도구: 칸 놓기, 둘레 지표 고르기, 둘레 개수 세기, 줄기 높이 제한 */
import { STEM_GROW } from '../params';
import { H4, TOP, X, XZ, Z, type World, idx } from '../world';

/** 이끼·클로버가 번지는 방향: 수평 4방향 × 위·같은 높이·아래 */
export const COVER_DIRS: number[] = [];
for (const dy of [-1, 0, 1]) for (const o of H4) COVER_DIRS.push(dy * XZ + o);

/** 칸 j에 t를 에너지 e로 놓는다. 이번 틱에 다시 처리하지 않게 움직임 표시를 한다 */
export function place(w: World, j: number, t: number, e: number): void {
  w.type[j] = t;
  w.energy[j] = e;
  w.moved[j] = w.tick;
}

/**
 * (x, z)에서 수평 ±r 안 무작위 열의 지표 칸 인덱스. 지표 위에 칸이 남지 않으면 −1.
 * 지표가 흙인지는 부르는 쪽이 확인한다
 */
export function randomSurface(w: World, x: number, z: number, r: number): number {
  const { rng } = w;
  const x2 = Math.min(X - 2, Math.max(1, x + Math.round((rng.next() - 0.5) * 2 * r)));
  const z2 = Math.min(Z - 2, Math.max(1, z + Math.round((rng.next() - 0.5) * 2 * r)));
  const sy = w.surface[z2 * X + x2];
  return sy + 1 > TOP ? -1 : idx(x2, sy, z2);
}

/** 칸 i 둘레 수평 반경 r(원), 위아래 1칸 안에 있는 t 칸 수 (i 자신은 뺀다) */
export function countNear(type: Uint8Array, i: number, t: number, r: number): number {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r || (!dx && !dz && !dy)) continue;
        const j = i + dy * XZ + dz * X + dx;
        if (j >= 0 && j < type.length && type[j] === t) n++;
      }
  return n;
}

/** 줄기가 자랄 수 있는 지면 위 높이. 위치마다 정해져 있다 */
export const stemLimit = (x: number, z: number): number =>
  STEM_GROW.heightBase + ((x * 7 + z * 13) % STEM_GROW.heightSpread);

/** 줄기 칸이 더 자랄 수 없는 높이(높이 제한 또는 천장)에 닿았는가. h는 지면 위 높이 */
export const stemFullHeight = (x: number, y: number, z: number, h: number): boolean =>
  h >= stemLimit(x, z) || y >= TOP - STEM_GROW.ceilingGap;
