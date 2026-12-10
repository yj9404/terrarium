/**
 * 화면의 한 점에서 광선을 쏴 처음 만나는 칸을 찾는다 (개입 도구·관찰용).
 * 인스턴스 3만 개를 레이캐스트하는 대신 격자를 칸 단위로 따라가는(DDA) 방식이라 가볍고,
 * 단면으로 잘린 쪽 칸은 건너뛰어 화면에 보이는 것과 맞춘다.
 */
import * as THREE from 'three';
import { Cell, X, Y, Z, idx, isGround } from '../sim/world';
import { CENTER } from './scene';

export interface Hit {
  x: number;
  y: number;
  z: number;
  /** 광선이 그 칸에 들어간 지점 (월드 좌표)과 광선 방향 (단위 벡터) */
  point: THREE.Vector3;
  dir: THREE.Vector3;
}

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

/**
 * clientX/Y는 캔버스 기준 픽셀. cut은 단면 법선 (없으면 null).
 * 칸 (x, y, z)의 중심은 월드 (x − CENTER, y, z − CENTER)에 있다 (voxels.ts와 같다).
 */
export function pickCell(
  cells: Uint8Array,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  cut: { nx: number; nz: number } | null,
): Hit | null {
  const r = canvas.getBoundingClientRect();
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const { origin, direction: d } = raycaster.ray;
  // 칸 번호 = floor(u). u = 월드 + (CENTER + 0.5, 0.5, CENTER + 0.5)
  const o = [origin.x + CENTER + 0.5, origin.y + 0.5, origin.z + CENTER + 0.5];
  const dir = [d.x, d.y, d.z];
  const size = [X, Y, Z];

  // 격자 상자 [0, size]에 들어가는 지점까지 건너뛴다
  let tEnter = 0;
  let tExit = Infinity;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dir[a]) < 1e-9) {
      if (o[a] < 0 || o[a] > size[a]) return null;
      continue;
    }
    const t1 = (0 - o[a]) / dir[a];
    const t2 = (size[a] - o[a]) / dir[a];
    tEnter = Math.max(tEnter, Math.min(t1, t2));
    tExit = Math.min(tExit, Math.max(t1, t2));
  }
  if (tEnter > tExit) return null;

  const p = o.map((v, a) => v + dir[a] * (tEnter + 1e-6));
  const cell = p.map((v, a) => Math.min(size[a] - 1, Math.max(0, Math.floor(v))));
  const stepA = dir.map((v) => (v > 0 ? 1 : -1));
  const tDelta = dir.map((v) => (Math.abs(v) < 1e-9 ? Infinity : Math.abs(1 / v)));
  const tMax = dir.map((v, a) => {
    if (Math.abs(v) < 1e-9) return Infinity;
    const next = v > 0 ? cell[a] + 1 : cell[a];
    return tEnter + (next - p[a]) / v;
  });

  // 지금 칸에 들어간 광선 거리
  let tCell = tEnter;
  for (let n = 0; n < X + Y + Z; n++) {
    const [x, y, z] = cell;
    if (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z) return null;
    const t = cells[idx(x, y, z)];
    const clipped = cut !== null && cut.nx * (x - CENTER) + cut.nz * (z - CENTER) < 0;
    // 떨어지는 빗방울(아래가 빈 물 칸)은 지나친다: 누르려던 건 그 아래 땅이다
    const falling = t === Cell.WATER && y > 0 && cells[idx(x, y - 1, z)] === Cell.AIR;
    if (t !== Cell.AIR && t !== Cell.OUT && !clipped && !falling)
      return { x, y, z, point: origin.clone().addScaledVector(d, tCell), dir: d.clone() };
    const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : tMax[1] < tMax[2] ? 1 : 2;
    tCell = tMax[a];
    cell[a] += stepA[a];
    tMax[a] += tDelta[a];
  }
  return null;
}

/**
 * 확대 지점 (setAim): 커서 광선이 처음 닿는 칸의 면 위 지점 (월드 좌표). 없으면 null.
 * ground(격자 x, z → 매끄러운 지표 높이)를 주면(실사풍) 땅 칸에 닿았을 때 그 근처에서 광선이 매끄러운 지표와 만나는 곳으로 고친다.
 * 직교 시점에서는 광선 위 어느 깊이든 화면 자리가 같아 깊이 차가 문제 되지 않지만, 원근 시점에서는 보이는 면과 맞아야 한다
 */
export function aimPoint(
  cells: Uint8Array,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  cut: { nx: number; nz: number } | null,
  ground: ((x: number, z: number) => number) | null,
): THREE.Vector3 | null {
  const hit = pickCell(cells, camera, canvas, clientX, clientY, cut);
  if (!hit) return null;
  if (!ground || !isGround(cells[idx(hit.x, hit.y, hit.z)])) return hit.point;
  return onSmoothGround(hit.point, hit.dir, ground) ?? hit.point;
}

/** 칸 면에서 광선 앞뒤로 이만큼(칸) 안에서 매끄러운 지표를 찾는다. 찾는 간격 */
const AIM_REACH = 1.5;
const AIM_STEP = 0.05;

/** 매끄러운 지표 높이 (월드 x, z): 열 가운데 높이를 겹선형으로 잇는다 */
function smoothGround(ground: (x: number, z: number) => number, x: number, z: number): number {
  const gx = x + CENTER;
  const gz = z + CENTER;
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const at = (cx: number, cz: number) => ground(Math.min(X - 2, Math.max(1, cx)), Math.min(Z - 2, Math.max(1, cz)));
  const fx = gx - x0;
  const fz = gz - z0;
  const a = at(x0, z0) + (at(x0 + 1, z0) - at(x0, z0)) * fx;
  const b = at(x0, z0 + 1) + (at(x0 + 1, z0 + 1) - at(x0, z0 + 1)) * fx;
  return a + (b - a) * fz;
}

/** 칸 면 지점 p에서 광선(dir) 앞뒤로 AIM_REACH칸 안에서 매끄러운 지표 아래로 처음 들어가는 지점. 못 찾으면 null */
function onSmoothGround(p: THREE.Vector3, dir: THREE.Vector3, ground: (x: number, z: number) => number): THREE.Vector3 | null {
  const q = new THREE.Vector3();
  const above = (s: number) => {
    q.copy(p).addScaledVector(dir, s);
    return q.y - smoothGround(ground, q.x, q.z);
  };
  let s0 = -AIM_REACH;
  let f0 = above(s0);
  if (Number.isNaN(f0) || f0 < 0) return null;
  for (let s = s0 + AIM_STEP; s <= AIM_REACH; s += AIM_STEP) {
    const f = above(s);
    if (Number.isNaN(f)) return null;
    if (f <= 0) return q.copy(p).addScaledVector(dir, s0 + (s - s0) * (f0 / (f0 - f)));
    s0 = s;
    f0 = f;
  }
  return null;
}
