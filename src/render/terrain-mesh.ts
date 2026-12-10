/**
 * 실사풍 지형 메시 계산 (Surface Nets). Three.js 없이 배열만 다뤄 Node 테스트에서도 그대로 돈다.
 *
 * - 땅 종류(흙·점토 / 돌)마다 칸이 차 있으면 1인 값을 [1,2,1] 필터로 흐리게 한 장(field)을 만들고, 그 장의 0.5 등치면을
 *   Surface Nets로 뽑는다. 흐리게 하면 칸 계단이 둥근 비탈이 되고, 평평한 땅의 높이(칸 윗면)는 그대로다.
 *   흐릴 때 유리벽·바닥 너머는 맞닿은 안쪽 칸 값을 이어 쓴다(벽에서 땅이 둥글게 깎이지 않게).
 * - 유리벽(안쪽 끝 칸 바깥 면)과 단면(가운데 칸 경계)은 그 너머를 비운 것으로 보고, 그 면을 가로지르는 꼭짓점을
 *   면 위로 옮겨(snap) 평평한 옆면을 만든다. 옆면 꼭짓점 법선은 그 면의 법선이다. 바닥(받침대에 가려짐)은 만들지 않는다.
 * - 청크는 16×16 열(높이 전체)이다. 모서리(두 칸 사이)를 시작 칸이 속한 청크가 맡아 면이 한 번씩만 생긴다.
 *   단면을 켜면 남는 쪽 청크 중 단면에 붙은 것이 단면 바로 앞 모서리까지 맡는다 (잘려 나간 쪽 청크는 그리지 않는다).
 * - 법선은 장의 기울기(칸 중심 중앙 차분을 꼭짓점 자리로 삼선형 보간)라 청크 경계에서도 이어진다.
 * 좌표는 칸 좌표(칸 중심이 정수)로 계산하고, 장면 좌표(x·z에서 CENTER를 뺀 것)로 내보낸다.
 */
import { Cell, N, TOP, X, XZ, Y, Z, idx } from '../sim/world';

/** 청크 한 변 (칸). 64칸이면 4 × 4 청크 */
export const CHUNK = 16;
/** 단면이 지나는 칸 경계 (칸 좌표). 장면 원점(0)과 같다 */
export const CUT_AT = (X - 1) / 2;
/** 흐리기 횟수. 두 번이면 [1,4,6,4,1] 너비라 칸 높이 1의 계단이 약 4칸에 걸친 비탈이 된다 */
const BLUR_PASSES = 2;

/** 단면: 장면에서 nx·x + nz·z ≥ 0인 쪽이 남는다 (controls.ts의 자르는 면과 같다) */
export interface CutSide {
  nx: number;
  nz: number;
}

/** 한 땅 종류의 흐린 장과 그 장이 차 있을 수 있는 높이 범위 */
export interface Field {
  /** 칸마다 0~1 (안쪽 칸만 채운다) */
  value: Float32Array;
  /** 칸이 하나라도 있는 가장 낮은·높은 y. 없으면 yLo > yHi */
  yLo: number;
  yHi: number;
}

export interface MeshSpec {
  field: Field;
  /** 등치면 값. 작을수록 덩어리가 부푼다 */
  iso: number;
  /** 칸 하나를 몇 등분해 뽑는지 (1이면 칸마다 꼭짓점 하나) */
  res: number;
  /** 장에 더하는 울퉁불퉁함 (칸 좌표 → 값). 없으면 null */
  noise: ((x: number, y: number, z: number) => number) | null;
  /** 범프 텍스처 좌표: top은 위에서 내려다본 x·z, box는 법선이 가장 큰 축을 뺀 두 축 */
  uv: 'top' | 'box';
  /** 텍스처 한 장이 덮는 칸 수 */
  uvTile: number;
}

export interface MeshData {
  /** 장면 좌표 */
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** 꼭짓점을 둘러싼 칸 8개 중 가장 작은 칸 번호 (수분·이끼 값을 읽을 때 쓴다) */
  cells: Int32Array;
  index: Uint32Array;
}

/** 칸 좌표 범위: 안쪽 칸은 x, z ∈ [1, X-2], y ∈ [1, TOP] */
const XLO = 1;
const XHI = X - 2;
const ZLO = 1;
const ZHI = Z - 2;
const YLO = 1;
const YHI = TOP;

/** 칸 값 1/0을 [1,2,1]/4로 BLUR_PASSES번 흐린다. 안쪽 밖 이웃은 맞닿은 안쪽 칸 값을 쓴다 */
export function blurField(cells: Uint8Array, solid: (t: number) => boolean): Field {
  let a = new Float32Array(N);
  let b = new Float32Array(N);
  let yLo = Y;
  let yHi = -1;
  for (let y = YLO; y <= YHI; y++)
    for (let z = ZLO; z <= ZHI; z++)
      for (let x = XLO; x <= XHI; x++) {
        const i = idx(x, y, z);
        if (!solid(cells[i])) continue;
        a[i] = 1;
        if (y < yLo) yLo = y;
        if (y > yHi) yHi = y;
      }
  if (yLo > yHi) return { value: a, yLo, yHi };
  for (let p = 0; p < BLUR_PASSES; p++) {
    // x, y, z 축 차례로. 축마다 이웃 오프셋과 그 축의 좌표 범위
    for (const [step, lo, hi, coord] of [
      [1, XLO, XHI, (i: number) => i % X],
      [XZ, YLO, YHI, (i: number) => (i / XZ) | 0],
      [X, ZLO, ZHI, (i: number) => ((i / X) | 0) % Z],
    ] as const) {
      for (let y = YLO; y <= YHI; y++)
        for (let z = ZLO; z <= ZHI; z++) {
          const row = idx(0, y, z);
          for (let x = XLO; x <= XHI; x++) {
            const i = row + x;
            const c = coord(i);
            const prev = c > lo ? a[i - step] : a[i];
            const next = c < hi ? a[i + step] : a[i];
            b[i] = (prev + 2 * a[i] + next) * 0.25;
          }
        }
      const t = a;
      a = b;
      b = t;
    }
  }
  return { value: a, yLo, yHi };
}

/** 칸 좌표 (x, y, z)의 장 값: 안쪽 칸 중심 값을 삼선형 보간한다. 안쪽 밖은 가장 가까운 안쪽 칸 값 */
function sampleField(f: Float32Array, x: number, y: number, z: number): number {
  const cx = x < XLO ? XLO : x > XHI ? XHI : x;
  const cy = y < YLO ? YLO : y > YHI ? YHI : y;
  const cz = z < ZLO ? ZLO : z > ZHI ? ZHI : z;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const z0 = Math.floor(cz);
  const fx = cx - x0;
  const fy = cy - y0;
  const fz = cz - z0;
  const i = idx(x0, y0, z0);
  if (fx === 0 && fy === 0 && fz === 0) return f[i];
  const dx = x0 < XHI ? 1 : 0;
  const dy = y0 < YHI ? XZ : 0;
  const dz = z0 < ZHI ? X : 0;
  const c00 = f[i] + (f[i + dx] - f[i]) * fx;
  const c10 = f[i + dy] + (f[i + dy + dx] - f[i + dy]) * fx;
  const c01 = f[i + dz] + (f[i + dz + dx] - f[i + dz]) * fx;
  const c11 = f[i + dy + dz] + (f[i + dy + dz + dx] - f[i + dy + dz]) * fx;
  const c0 = c00 + (c10 - c00) * fy;
  const c1 = c01 + (c11 - c01) * fy;
  return c0 + (c1 - c0) * fz;
}

/** 축 하나의 잘라 낸 쪽 판정: 유리벽(안쪽 끝 칸 바깥 면) 너머와 단면이 잘라 낸 쪽 */
function remover(lo: number, hi: number, cutSign: number): (c: number) => boolean {
  if (cutSign > 0) return (c) => c < lo || c > hi || c < CUT_AT;
  if (cutSign < 0) return (c) => c < lo || c > hi || c > CUT_AT;
  return (c) => c < lo || c > hi;
}

/** 잘린 면이 [a, b] 사이에 있으면 그 좌표 (유리벽 두 면과 단면 중) */
function planeBetween(a: number, b: number, lo: number, hi: number): number {
  if (a <= lo && lo <= b) return lo;
  if (a <= hi && hi <= b) return hi;
  return CUT_AT;
}

/** 청크 둘레(이웃 청크와 겹치는 여백 포함)에 흐린 장 값이 하나라도 있나 */
function nearChunk(field: Field, x0: number, z0: number): boolean {
  const f = field.value;
  for (let y = Math.max(YLO, field.yLo - 2); y <= Math.min(YHI, field.yHi + 2); y++)
    for (let z = Math.max(ZLO, z0 - 2); z <= Math.min(ZHI, z0 + CHUNK + 1); z++) {
      const row = idx(0, y, z);
      for (let x = Math.max(XLO, x0 - 2); x <= Math.min(XHI, x0 + CHUNK + 1); x++) if (f[row + x] > 0) return true;
    }
  return false;
}

/**
 * 청크 (x0, z0)(칸 좌표, CHUNK의 배수)의 메시. 면이 없으면 null.
 * cut이 있으면 잘려 나간 쪽 칸을 비우고 단면에 옆면을 세운다. 잘려 나간 쪽 청크는 부르지 않는다고 본다.
 */
export function buildChunk(spec: MeshSpec, x0: number, z0: number, cut: CutSide | null): MeshData | null {
  const { field, iso, res, noise } = spec;
  if (field.yLo > field.yHi || !nearChunk(field, x0, z0)) return null;
  const h = 1 / res;
  const f = field.value;
  // 표본 격자: x·z는 [x0-1-h, x1+h] (기울기용 여백 h 포함), y는 땅 범위 위아래로 여유를 둔다
  const ox = x0 - 1 - h;
  const oz = z0 - 1 - h;
  const oy = Math.max(0, field.yLo - 3);
  const nx = (CHUNK + 1) * res + 3;
  const nz = nx;
  const ny = (Math.min(Y - 1, field.yHi + 3) - oy) * res + 1;
  const sxy = nx;
  const sxyz = nx * ny;
  const g = new Float32Array(nx * ny * nz);

  const cutX = cut && cut.nx !== 0 ? cut.nx : 0;
  const cutZ = cut && cut.nz !== 0 ? cut.nz : 0;
  const remX = remover(XLO - 0.5, XHI + 0.5, cutX);
  const remZ = remover(ZLO - 0.5, ZHI + 0.5, cutZ);
  const remY = (c: number) => c < YLO - 0.5 || c > YHI + 0.5;

  let max = 0;
  for (let k = 0; k < nz; k++) {
    const cz = oz + k * h;
    const rz = remZ(cz);
    for (let j = 0; j < ny; j++) {
      const cy = oy + j * h;
      const ry = remY(cy);
      for (let i = 0; i < nx; i++) {
        const cx = ox + i * h;
        if (rz || ry || remX(cx)) continue;
        // 울퉁불퉁함은 덩어리 둘레(흐린 장이 0이 아닌 곳)에만 더한다. 그 밖은 등치면에 닿지 않는다
        const base = sampleField(f, cx, cy, cz);
        if (base === 0) continue;
        const v = noise ? base + noise(cx, cy, cz) : base;
        g[i + j * sxy + k * sxyz] = v;
        if (v > max) max = v;
      }
    }
  }
  if (max <= iso) return null;

  // 맡는 모서리 시작 표본: 칸 좌표 [x0, x0+CHUNK). 단면에 붙어 남는 쪽(+) 청크는 단면 앞 칸부터
  const ownHi = (CHUNK + 1) * res + 1;
  const ownLoX = cutX > 0 && x0 === CUT_AT + 0.5 ? 1 : res + 1;
  const ownLoZ = cutZ > 0 && z0 === CUT_AT + 0.5 ? 1 : res + 1;

  const cubeOf = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const cellsOf: number[] = [];
  const index: number[] = [];

  const at = (i: number, j: number, k: number) => g[i + j * sxy + k * sxyz];
  /** 표본 (i, j, k)의 장 기울기 (중앙 차분, 격자 끝은 한쪽 차분) */
  const grad = (i: number, j: number, k: number, out: number[], w: number) => {
    const i0 = i > 0 ? i - 1 : i;
    const i1 = i < nx - 1 ? i + 1 : i;
    const j0 = j > 0 ? j - 1 : j;
    const j1 = j < ny - 1 ? j + 1 : j;
    const k0 = k > 0 ? k - 1 : k;
    const k1 = k < nz - 1 ? k + 1 : k;
    out[0] += (w * (at(i1, j, k) - at(i0, j, k))) / (i1 - i0);
    out[1] += (w * (at(i, j1, k) - at(i, j0, k))) / (j1 - j0);
    out[2] += (w * (at(i, j, k1) - at(i, j, k0))) / (k1 - k0);
  };
  const gsum = [0, 0, 0];
  const corner = new Float32Array(8);

  /** 큐브 (i, j, k)(최소 모서리 표본)의 꼭짓점 번호. 처음이면 만든다 */
  function vertex(i: number, j: number, k: number): number {
    const ci = i + j * (nx - 1) + k * (nx - 1) * (ny - 1);
    const have = cubeOf[ci];
    if (have >= 0) return have;
    for (let c = 0; c < 8; c++) corner[c] = at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
    // 열두 모서리 중 등치면을 지나는 곳의 평균 자리 (큐브 안 0~1)
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let n = 0;
    for (let c = 0; c < 8; c++)
      for (const bit of [1, 2, 4]) {
        if (c & bit) continue;
        const d = c | bit;
        const va = corner[c];
        const vb = corner[d];
        if (va > iso === vb > iso) continue;
        const t = (iso - va) / (vb - va);
        const ax = c & 1;
        const ay = (c >> 1) & 1;
        const az = (c >> 2) & 1;
        sx += bit === 1 ? t : ax;
        sy += bit === 2 ? t : ay;
        sz += bit === 4 ? t : az;
        n++;
      }
    const u = sx / n;
    const v = sy / n;
    const w = sz / n;
    let px = ox + (i + u) * h;
    let py = oy + (j + v) * h;
    let pz = oz + (k + w) * h;
    // 유리벽·단면·바닥을 가로지르는 큐브는 꼭짓점을 그 면 위로 옮기고 법선을 그 면 바깥쪽으로 둔다
    let fx = 0;
    let fy = 0;
    let fz = 0;
    const ax0 = ox + i * h;
    const az0 = oz + k * h;
    const ay0 = oy + j * h;
    if (remX(ax0) !== remX(ax0 + h)) {
      px = planeBetween(ax0, ax0 + h, XLO - 0.5, XHI + 0.5);
      fx = remX(ax0) ? -1 : 1;
    }
    if (remZ(az0) !== remZ(az0 + h)) {
      pz = planeBetween(az0, az0 + h, ZLO - 0.5, ZHI + 0.5);
      fz = remZ(az0) ? -1 : 1;
    }
    if (remY(ay0) !== remY(ay0 + h)) {
      py = ay0 < YLO - 0.5 ? YLO - 0.5 : YHI + 0.5;
      fy = remY(ay0) ? -1 : 1;
    }
    let nnx: number;
    let nny: number;
    let nnz: number;
    if (fx || fz) {
      nnx = fx;
      nny = 0;
      nnz = fz;
    } else if (fy) {
      nnx = 0;
      nny = fy;
      nnz = 0;
    } else {
      gsum[0] = gsum[1] = gsum[2] = 0;
      for (let c = 0; c < 8; c++) {
        const wx = c & 1 ? u : 1 - u;
        const wy = c & 2 ? v : 1 - v;
        const wz = c & 4 ? w : 1 - w;
        grad(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1), gsum, wx * wy * wz);
      }
      // 장은 안쪽이 크므로 바깥 법선은 기울기의 반대
      nnx = -gsum[0];
      nny = -gsum[1];
      nnz = -gsum[2];
    }
    const len = Math.hypot(nnx, nny, nnz) || 1;
    nnx /= len;
    nny /= len;
    nnz /= len;
    if (len === 1 && nnx === 0 && nny === 0 && nnz === 0) nny = 1;

    const out = pos.length / 3;
    pos.push(px - CUT_AT, py, pz - CUT_AT);
    nor.push(nnx, nny, nnz);
    const tile = spec.uvTile;
    if (spec.uv === 'top') uvs.push(px / tile, pz / tile);
    else {
      const ax = Math.abs(nnx);
      const ay = Math.abs(nny);
      const az = Math.abs(nnz);
      if (ay >= ax && ay >= az) uvs.push(px / tile, pz / tile);
      else if (ax >= az) uvs.push(pz / tile, py / tile);
      else uvs.push(px / tile, py / tile);
    }
    const bx = Math.min(X - 2, Math.max(0, Math.floor(px)));
    const by = Math.min(Y - 2, Math.max(0, Math.floor(py)));
    const bz = Math.min(Z - 2, Math.max(0, Math.floor(pz)));
    cellsOf.push(idx(bx, by, bz));
    cubeOf[ci] = out;
    return out;
  }

  /** 네 큐브 꼭짓점으로 사각형 하나. inside면 a→b→c→d가 바깥을 본다 */
  const quad = (a: number, b: number, c: number, d: number, inside: boolean) => {
    if (inside) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  };
  const cubeOk = (i: number, j: number, k: number) => i >= 0 && j >= 0 && k >= 0 && i < nx - 1 && j < ny - 1 && k < nz - 1;

  for (let k = 0; k < nz - 1; k++) {
    const kOwn = k >= ownLoZ && k < ownHi;
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const iOwn = i >= ownLoX && i < ownHi;
        const v0 = at(i, j, k) > iso;
        // x 모서리: 둘레 큐브 (y, z) = (−,−) (+,−) (+,+) (−,+)
        if (iOwn && kOwn && j >= 1 && k >= 1 && v0 !== at(i + 1, j, k) > iso && cubeOk(i, j, k))
          quad(vertex(i, j - 1, k - 1), vertex(i, j, k - 1), vertex(i, j, k), vertex(i, j - 1, k), v0);
        // y 모서리: 둘레 큐브 (z, x). 바닥(받침대에 가려짐)은 만들지 않는다
        if (iOwn && kOwn && i >= 1 && k >= 1 && v0 !== at(i, j + 1, k) > iso && !remY(oy + j * h) && cubeOk(i, j, k))
          quad(vertex(i - 1, j, k - 1), vertex(i - 1, j, k), vertex(i, j, k), vertex(i, j, k - 1), v0);
        // z 모서리: 둘레 큐브 (x, y)
        if (iOwn && kOwn && i >= 1 && j >= 1 && v0 !== at(i, j, k + 1) > iso && cubeOk(i, j, k))
          quad(vertex(i - 1, j - 1, k), vertex(i, j - 1, k), vertex(i, j, k), vertex(i - 1, j, k), v0);
      }
  }
  if (!index.length) return null;
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    uvs: new Float32Array(uvs),
    cells: new Int32Array(cellsOf),
    index: new Uint32Array(index),
  };
}

/** 땅 꼭대기 열 높이와, 매끄러운 지표가 칸 윗면보다 얼마나 높은지(lift) */
export interface Lift {
  /** 열 (z*X + x)의 가장 높은 땅 칸 y (없으면 0) */
  top: Int16Array;
  /** 열의 매끄러운 지표 높이 − 칸 윗면 높이 (칸) */
  lift: Float32Array;
}

/** lift는 이 범위를 넘지 않는다 (흐리기 폭으로 생길 수 있는 차이보다 넉넉하게) */
const LIFT_MAX = 0.75;

/**
 * 열마다 매끄러운 지표 높이: 칸 중심 세로줄에서 장(흙과 돌 중 큰 값)이 0.5를 지나는 곳.
 * 돌은 등치면이 rockIso라 0.5에 맞게 옮겨 견준다 (울퉁불퉁함은 넣지 않는다)
 */
export function liftTable(cells: Uint8Array, soil: Field, rock: Field, rockIso: number): Lift {
  const top = new Int16Array(X * Z);
  const lift = new Float32Array(X * Z);
  const s = soil.value;
  const r = rock.value;
  const shift = 0.5 - rockIso;
  const at = (i: number) => Math.max(s[i], r[i] > 0 ? r[i] + shift : 0);
  for (let z = ZLO; z <= ZHI; z++)
    for (let x = XLO; x <= XHI; x++) {
      let y = YHI;
      while (y >= YLO) {
        const t = cells[idx(x, y, z)];
        if (t === Cell.SOIL || t === Cell.ROCK || t === Cell.CLAY) break;
        y--;
      }
      const c = z * X + x;
      top[c] = Math.max(0, y);
      if (y < YLO) continue;
      // 칸 윗면(y + 0.5) 둘레에서 0.5를 지나는 칸 사이 [yy, yy+1]를 찾는다
      let yy = y;
      while (yy > YLO && at(idx(x, yy, z)) < 0.5) yy--;
      while (yy < YHI - 1 && at(idx(x, yy + 1, z)) >= 0.5) yy++;
      const a = at(idx(x, yy, z));
      const b = at(idx(x, yy + 1, z));
      if (a < 0.5 || b >= 0.5) continue;
      const hgt = yy + (a - 0.5) / (a - b);
      lift[c] = Math.max(-LIFT_MAX, Math.min(LIFT_MAX, hgt - (y + 0.5)));
    }
  return { top, lift };
}

/** 정수 격자 해시 → 0~1 */
function ihash(x: number, y: number, z: number): number {
  let v = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f);
  v = Math.imul(v ^ (v >>> 13), 0x5bd1e995);
  return ((v ^ (v >>> 15)) >>> 0) * 2.3283064365386963e-10;
}

/** 3차원 값 노이즈 (0~1, 부드러운 보간). 돌 꼭짓점마다 여러 번 부르므로 클로저 없이 풀어 쓴다 */
export function valueNoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const sx = x - xi;
  const sy = y - yi;
  const sz = z - zi;
  const u = sx * sx * (3 - 2 * sx);
  const v = sy * sy * (3 - 2 * sy);
  const w = sz * sz * (3 - 2 * sz);
  const x1 = xi + 1;
  const y1 = yi + 1;
  const z1 = zi + 1;
  const a0 = ihash(xi, yi, zi);
  const a1 = ihash(x1, yi, zi);
  const b0 = ihash(xi, y1, zi);
  const b1 = ihash(x1, y1, zi);
  const c0 = ihash(xi, yi, z1);
  const c1 = ihash(x1, yi, z1);
  const d0 = ihash(xi, y1, z1);
  const d1 = ihash(x1, y1, z1);
  const e0 = a0 + (a1 - a0) * u;
  const e1 = b0 + (b1 - b0) * u;
  const f0 = c0 + (c1 - c0) * u;
  const f1 = d0 + (d1 - d0) * u;
  const g0 = e0 + (e1 - e0) * v;
  const g1 = f0 + (f1 - f0) * v;
  return g0 + (g1 - g0) * w;
}

// ---------- 흙·돌 메시 설정 (화면과 지형 Worker가 같이 쓴다) ----------

/** 흙 텍스처 한 장이 덮는 칸 수 */
export const SOIL_TILE = 4;
/** 돌 등치면과 해상도: 조금 부풀려(흙과 맞닿는 틈을 막는다) 칸 반 간격으로 더 둥글게 뽑는다 */
export const ROCK_ISO = 0.4;
const ROCK_RES = 2;
/** 돌 표면 울퉁불퉁함 (장 값 단위). 장 기울기가 칸당 약 0.4라 0.1이면 약 0.25칸 */
const ROCK_NOISE = { big: 0.22, small: 0.08, bigScale: 0.9, smallScale: 2.1 };
/** 청크 수 (x 방향 청크 수 × z 방향). 청크 k의 원점은 chunkOrigin(k) */
export const CHUNKS_X = X / CHUNK;
export const CHUNK_COUNT = CHUNKS_X * (Z / CHUNK);
export const chunkOrigin = (k: number): [number, number] => [(k % CHUNKS_X) * CHUNK, Math.floor(k / CHUNKS_X) * CHUNK];

/** 땅 칸에서 만든 흙·돌 장과 높이 차 표 */
export interface TerrainFields {
  soil: Field;
  rock: Field;
  lift: Lift;
}

export function terrainFields(cells: Uint8Array): TerrainFields {
  const soil = blurField(cells, (t) => t === Cell.SOIL || t === Cell.CLAY);
  const rock = blurField(cells, (t) => t === Cell.ROCK);
  return { soil, rock, lift: liftTable(cells, soil, rock, ROCK_ISO) };
}

export const soilSpec = (field: Field): MeshSpec => ({ field, iso: 0.5, res: 1, noise: null, uv: 'top', uvTile: SOIL_TILE });

export const rockSpec = (field: Field): MeshSpec => ({
  field,
  iso: ROCK_ISO,
  res: ROCK_RES,
  noise: (x, y, z) =>
    (valueNoise(x * ROCK_NOISE.bigScale, y * ROCK_NOISE.bigScale, z * ROCK_NOISE.bigScale) - 0.5) * ROCK_NOISE.big +
    (valueNoise(x * ROCK_NOISE.smallScale + 3, y * ROCK_NOISE.smallScale, z * ROCK_NOISE.smallScale) - 0.5) * ROCK_NOISE.small,
  uv: 'box',
  uvTile: 3,
});

/** 장면 열 (x, z)의 매끄러운 지표 높이 (장면 y). 땅이 없는 열은 0.5 (바닥) */
export function groundHeight(lift: Lift, x: number, z: number): number {
  const c = z * X + x;
  return lift.top[c] + 0.5 + lift.lift[c];
}
