/** 빛 (SPEC 2절 2단계): 열마다 위에서 아래로 그늘을 쌓으며 내려간다. 땅(흙·돌·점토)에서 멈춘다 */
import { LIGHT } from '../params';
import { Cell, TOP, X, XZ, Z, type World, idx, isGround } from '../world';

// import한 값을 지역 상수로 복사해 둔다. Vitest의 모듈 변환은 import를 getter 접근으로 바꾸는데,
// 틱마다 수십만 번 도는 루프에서는 그것만으로 몇 배 느려진다 (브라우저 번들에는 영향 없음).
const { LEAF, STEM, MOSS } = Cell;
const ground = isGround;
const { falloff, shadeLeaf, shadeStem, shadeMoss } = LIGHT;
const xz = XZ;

export function updateLight(w: World, dl: number): void {
  const { type, light } = w;
  for (let z = 1; z < Z - 1; z++)
    for (let x = 1; x < X - 1; x++) {
      let shade = 0;
      let l = dl;
      for (let i = idx(x, TOP, z); i >= xz; i -= xz) {
        const t = type[i];
        light[i] = l;
        if (ground(t)) break;
        const add = t === LEAF ? shadeLeaf : t === STEM ? shadeStem : t === MOSS ? shadeMoss : 0;
        if (add > 0) {
          // exp는 그늘이 바뀔 때만 다시 계산한다
          shade += add;
          l = dl * Math.exp(-falloff * shade);
        }
      }
    }
}
