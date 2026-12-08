/**
 * 지형 상자의 모서리 음영 (정점 AO). 보이는 면마다 네 모서리가 이웃 땅 칸에 얼마나 막혔는지
 * 0~3 단계로 세어(0이 가장 어둡다) 인스턴스 속성 하나(vec2)에 담는다:
 * 면 6개 × 모서리 4개 × 2비트 = 48비트를 float 두 개에 24비트씩 (float32는 2^24까지 정수가 정확하다).
 * 셰이더는 면 안에서 네 모서리 값을 텍스처 도트 단위로 이중선형 보간해 바탕색에 곱한다.
 * 삼각형을 따라 보간하지 않으므로 인스턴스마다 사각형 대각선을 뒤집지 않아도 음영이 비뚤어지지 않는다.
 */
import * as THREE from 'three';
import { Cell, X, XZ } from '../sim/world';
import { TEX } from './textures';

/** 막힘 단계(0~3) → 밝기 배율: 0 = AO_MIN, 3 = 1 */
const AO_MIN = 0.58;
const AO_STEP = (1 - AO_MIN) / 3;
/** 모든 모서리가 트인 면 (모서리 4개 × 3) */
export const AO_OPEN = 0xff;

/** BoxGeometry 면 순서: +x, −x, +y, −y, +z, −z. 면마다 바깥쪽 이웃 칸 [dx, dy, dz] */
export const FACE_DIR = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;
const off = (dx: number, dy: number, dz: number) => dx + dz * X + dy * XZ;

/** 모서리(면 f × 4 + 정점 k)마다 바깥층에서 살피는 칸 셋의 인덱스 차이: 옆 1, 옆 2, 대각선 */
const CORNER_OFF = new Int32Array(24 * 3);
{
  const pos = new THREE.BoxGeometry(1, 1, 1).getAttribute('position');
  for (let v = 0; v < 24; v++) {
    const f = v >> 2;
    const n = FACE_DIR[f];
    const axis = n.findIndex((c) => c !== 0);
    const [t1, t2] = [0, 1, 2].filter((a) => a !== axis);
    const p = [pos.getX(v), pos.getY(v), pos.getZ(v)];
    const d1 = [0, 0, 0];
    const d2 = [0, 0, 0];
    d1[t1] = Math.sign(p[t1]);
    d2[t2] = Math.sign(p[t2]);
    const cells = [
      [n[0] + d1[0], n[1] + d1[1], n[2] + d1[2]],
      [n[0] + d2[0], n[1] + d2[1], n[2] + d2[2]],
      [n[0] + d1[0] + d2[0], n[1] + d1[1] + d2[1], n[2] + d1[2] + d2[2]],
    ];
    cells.forEach(([dx, dy, dz], s) => (CORNER_OFF[v * 3 + s] = off(dx, dy, dz)));
  }
}

/**
 * 그림자를 드리우는 칸: 상자로 그려지는 땅. 낙엽(2)은 묻혀서 상자로 그려질 때만 (위가 공기·물이 아닐 때).
 * 공기·물은 빠른 확인용으로 따로 표시해 둔다.
 */
const OCCLUDES = new Uint8Array(256);
OCCLUDES[Cell.SOIL] = OCCLUDES[Cell.ROCK] = OCCLUDES[Cell.CLAY] = 1;
OCCLUDES[Cell.DEAD] = 2;
const OPEN_ABOVE = new Uint8Array(256);
OPEN_ABOVE[Cell.AIR] = OPEN_ABOVE[Cell.WATER] = 1;

/**
 * 칸마다 그림자를 드리우는지(1/0)를 occ에 채운다. 재구성마다 한 번: 모서리마다 칸 종류와 단면을 다시 따지지 않게.
 * 단면이 켜져 있으면 잘려 나간 쪽(중심의 단면 거리가 음수) 칸은 0이다.
 * center: 격자 좌표 → 장면 좌표 이동량 (scene.ts의 CENTER)
 */
export function fillOcclusion(T: Uint8Array, occ: Uint8Array, cut: { nx: number; nz: number } | null, center: number): void {
  const n = T.length;
  const top = n - XZ;
  for (let i = 0; i < n; i++) {
    const o = OCCLUDES[T[i]];
    occ[i] = o === 2 ? (i < top && OPEN_ABOVE[T[i + XZ]] === 0 ? 1 : 0) : o;
  }
  if (!cut) return;
  // 법선이 축 방향(nx 또는 nz만 ±1)이므로 잘린 쪽은 x 범위나 z 범위 하나다. 줄 단위로 지운다
  const lo = (s: number) => (s > 0 ? 0 : Math.floor(center) + 1);
  const hi = (s: number) => (s > 0 ? Math.floor(center) + 1 : X);
  if (cut.nx !== 0) {
    const x0 = lo(cut.nx);
    const x1 = hi(cut.nx);
    for (let j = 0; j < n; j += X) occ.fill(0, j + x0, j + x1);
  } else {
    const z0 = lo(cut.nz);
    const z1 = hi(cut.nz);
    for (let j = 0; j < n; j += XZ) occ.fill(0, j + z0 * X, j + z1 * X);
  }
}

/**
 * 칸 i의 보이는 면(open 비트, 면 f가 보이면 1 << f)에 대한 AO 묶음을 out[0], out[1]에 쓴다.
 * 안 보이는 면은 모두 트인 것(AO_OPEN)으로 둔다. occ는 fillOcclusion 결과.
 */
export function packAo(occ: Uint8Array, i: number, open: number, out: Float32Array): void {
  let w0 = (AO_OPEN << 16) | (AO_OPEN << 8) | AO_OPEN;
  let w1 = w0;
  for (let f = 0; f < 6; f++) {
    if ((open & (1 << f)) === 0) continue;
    let bits = 0;
    for (let k = 0; k < 4; k++) {
      const c = (f * 4 + k) * 3;
      const s1 = occ[i + CORNER_OFF[c]];
      const s2 = occ[i + CORNER_OFF[c + 1]];
      // 두 옆이 다 막히면 대각선과 상관없이 가장 어둡다 (0fps.net의 복셀 AO 규칙)
      const level = s1 & s2 ? 0 : 3 - s1 - s2 - occ[i + CORNER_OFF[c + 2]];
      bits |= level << (k * 2);
    }
    const shift = (f % 3) * 8;
    if (f < 3) w0 = (w0 & ~(0xff << shift)) | (bits << shift);
    else w1 = (w1 & ~(0xff << shift)) | (bits << shift);
  }
  out[0] = w0;
  out[1] = w1;
}

/** 지형 상자 지오메트리에 정점마다 면 번호(aoFace)를 붙인다. 인스턴스 속성 aoPack은 Instances가 단다 */
export function addAoFace(g: THREE.BufferGeometry): void {
  const face = new Float32Array(24);
  for (let v = 0; v < 24; v++) face[v] = v >> 2;
  g.setAttribute('aoFace', new THREE.BufferAttribute(face, 1));
}

const f3 = (v: number) => v.toFixed(4);

/** 재질에 AO를 입힌다. 이 재질로 그리는 지오메트리에는 aoFace와 aoPack이 있어야 한다 */
export function withAo<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 aoPack;
attribute float aoFace;
varying vec4 vAo4;
varying vec2 vAoUv;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
{
  uint face = uint(aoFace + 0.5);
  uint word = uint((face < 3u ? aoPack.x : aoPack.y) + 0.5);
  uint b = (word >> ((face % 3u) * 8u)) & 255u;
  vAo4 = vec4(float(b & 3u), float((b >> 2u) & 3u), float((b >> 4u) & 3u), float(b >> 6u));
  vAoUv = uv;
}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vAo4;
varying vec2 vAoUv;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  // 모서리 순서: BoxGeometry 면 정점 순서 (u0,v1) (u1,v1) (u0,v0) (u1,v0). 도트 칸 가운데에서 보간한다
  vec2 q = (floor(vAoUv * ${f3(TEX)}) + 0.5) / ${f3(TEX)};
  vec4 a = ${f3(AO_MIN)} + vAo4 * ${f3(AO_STEP)};
  diffuseColor.rgb *= mix(mix(a.z, a.w, q.x), mix(a.x, a.y, q.x), q.y);
}`,
      );
  };
  m.customProgramCacheKey = () => 'terrain-ao';
  return m;
}
