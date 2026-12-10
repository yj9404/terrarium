import { describe, expect, it } from 'vitest';
import { CHUNK, CUT_AT, type MeshData, type MeshSpec, blurField, buildChunk, liftTable } from '../src/render/terrain-mesh';
import { Cell, N, TOP, X, Z, createWorld, idx, isInside } from '../src/sim/world';

/** 안쪽은 공기, 바깥은 OUT인 빈 격자 */
function emptyCells(): Uint8Array {
  const T = new Uint8Array(N);
  for (let i = 0; i < N; i++) T[i] = Cell.OUT;
  for (let y = 1; y <= TOP; y++) for (let z = 1; z <= Z - 2; z++) for (let x = 1; x <= X - 2; x++) T[idx(x, y, z)] = Cell.AIR;
  return T;
}

const spec = (T: Uint8Array, solid: (t: number) => boolean, res = 1): MeshSpec => ({
  field: blurField(T, solid),
  iso: 0.5,
  res,
  noise: null,
  uv: 'top',
  uvTile: 4,
});

function allChunks(s: MeshSpec, cut: { nx: number; nz: number } | null = null): MeshData[] {
  const out: MeshData[] = [];
  for (let z0 = 0; z0 < Z; z0 += CHUNK)
    for (let x0 = 0; x0 < X; x0 += CHUNK) {
      const mid = (v: number) => v + CHUNK / 2 - 0.5 - CUT_AT;
      if (cut && cut.nx * mid(x0) + cut.nz * mid(z0) < 0) continue;
      const m = buildChunk(s, x0, z0, cut);
      if (m) out.push(m);
    }
  return out;
}

/** 삼각형 면 법선(감은 방향)과 꼭짓점 법선 평균이 같은 쪽을 보는 비율 */
function windingAgreement(meshes: MeshData[]): number {
  let ok = 0;
  let all = 0;
  for (const m of meshes) {
    const p = m.positions;
    const n = m.normals;
    for (let t = 0; t < m.index.length; t += 3) {
      const [a, b, c] = [m.index[t] * 3, m.index[t + 1] * 3, m.index[t + 2] * 3];
      const ux = p[b] - p[a];
      const uy = p[b + 1] - p[a + 1];
      const uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a];
      const vy = p[c + 1] - p[a + 1];
      const vz = p[c + 2] - p[a + 2];
      const fx = uy * vz - uz * vy;
      const fy = uz * vx - ux * vz;
      const fz = ux * vy - uy * vx;
      const d = fx * (n[a] + n[b] + n[c]) + fy * (n[a + 1] + n[b + 1] + n[c + 1]) + fz * (n[a + 2] + n[b + 2] + n[c + 2]);
      if (Math.hypot(fx, fy, fz) < 1e-6) continue;
      all++;
      if (d > 0) ok++;
    }
  }
  return ok / all;
}

describe('실사풍 지형 메시 (Surface Nets)', () => {
  it('평평한 땅은 칸 윗면 높이(y + 0.5)에 평평하게 생기고, 유리벽 옆면은 벽면 위에 선다', () => {
    const T = emptyCells();
    for (let z = 1; z <= Z - 2; z++) for (let x = 1; x <= X - 2; x++) for (let y = 1; y <= 6; y++) T[idx(x, y, z)] = Cell.SOIL;
    const meshes = allChunks(spec(T, (t) => t === Cell.SOIL));
    let tops = 0;
    for (const m of meshes)
      for (let v = 0; v < m.positions.length; v += 3) {
        const [x, y, z] = [m.positions[v], m.positions[v + 1], m.positions[v + 2]];
        const onWall = Math.abs(Math.abs(x) - (X / 2 - 1)) < 1e-6 || Math.abs(Math.abs(z) - (Z / 2 - 1)) < 1e-6;
        // 벽에서 떨어진 꼭짓점은 모두 윗면, 벽을 넘는 꼭짓점은 없다
        expect(Math.abs(x)).toBeLessThanOrEqual(X / 2 - 1 + 1e-6);
        expect(Math.abs(z)).toBeLessThanOrEqual(Z / 2 - 1 + 1e-6);
        if (!onWall) {
          expect(y).toBeCloseTo(6.5, 5);
          tops++;
        }
      }
    expect(tops).toBeGreaterThan(60 * 60);
    expect(windingAgreement(meshes)).toBe(1);
  });

  it('공 모양 덩어리의 면은 모두 바깥을 본다 (돌처럼 칸 반 간격으로 뽑아도)', () => {
    const T = emptyCells();
    for (let y = 1; y <= TOP; y++)
      for (let z = 1; z <= Z - 2; z++)
        for (let x = 1; x <= X - 2; x++) if ((x - 30) ** 2 + (y - 10) ** 2 + (z - 33) ** 2 < 20) T[idx(x, y, z)] = Cell.ROCK;
    for (const res of [1, 2]) {
      const meshes = allChunks(spec(T, (t) => t === Cell.ROCK, res));
      expect(meshes.length).toBeGreaterThan(1);
      expect(windingAgreement(meshes)).toBeGreaterThan(0.99);
      // 꼭짓점 법선은 가운데에서 바깥쪽
      for (const m of meshes)
        for (let v = 0; v < m.positions.length; v += 3) {
          const d = [m.positions[v] - (30 - CUT_AT), m.positions[v + 1] - 10, m.positions[v + 2] - (33 - CUT_AT)];
          expect(d[0] * m.normals[v] + d[1] * m.normals[v + 1] + d[2] * m.normals[v + 2]).toBeGreaterThan(0);
        }
    }
  });

  it('단면을 켜면 남는 쪽 청크가 단면(장면 x = 0)에 옆면을 세우고, 잘린 쪽으로는 넘지 않는다', () => {
    const w = createWorld(1);
    const s = spec(w.type, (t) => t === Cell.SOIL || t === Cell.CLAY);
    for (const nx of [1, -1]) {
      const meshes = allChunks(s, { nx, nz: 0 });
      let onCut = 0;
      for (const m of meshes)
        for (let v = 0; v < m.positions.length; v += 3) {
          const x = m.positions[v];
          expect(nx * x).toBeGreaterThanOrEqual(-1e-6);
          if (Math.abs(x) < 1e-6) {
            onCut++;
            // 유리벽과 만나는 모서리는 두 면 법선의 가운데
            expect(-nx * m.normals[v]).toBeGreaterThan(0.7);
            expect(m.normals[v + 1]).toBe(0);
          }
        }
      // 단면 한 줄(62칸) × 땅 높이 몇 칸
      expect(onCut).toBeGreaterThan(62 * 4);
      expect(windingAgreement(meshes)).toBeGreaterThan(0.99);
    }
  });

  it('lift: 평평한 땅은 0, 둥글게 깎인 언덕 모서리는 칸 윗면보다 낮다', () => {
    const T = emptyCells();
    for (let z = 1; z <= Z - 2; z++)
      for (let x = 1; x <= X - 2; x++) {
        const h = x < 30 ? 8 : 5;
        for (let y = 1; y <= h; y++) T[idx(x, y, z)] = Cell.SOIL;
      }
    const soil = blurField(T, (t) => t === Cell.SOIL);
    const rock = blurField(T, (t) => t === Cell.ROCK);
    const { top, lift } = liftTable(T, soil, rock, 0.4);
    expect(top[20 * X + 10]).toBe(8);
    expect(lift[20 * X + 10]).toBeCloseTo(0, 5);
    expect(lift[20 * X + 50]).toBeCloseTo(0, 5);
    // 높은 쪽 끝 열은 깎여 내려가고, 낮은 쪽 첫 열은 쌓여 올라간다
    expect(lift[20 * X + 29]).toBeLessThan(-0.2);
    expect(lift[20 * X + 30]).toBeGreaterThan(0.2);
  });

  it('처음 지형 전체가 청크 경계에서 이어진다 (꼭짓점 자리가 청크마다 같다)', () => {
    const w = createWorld(1);
    const s = spec(w.type, (t) => t === Cell.SOIL || t === Cell.CLAY);
    const meshes = allChunks(s);
    // 청크 경계(x = 16, 32, 48 칸 → 장면 −15.5, 0.5, 16.5) 바로 위의 꼭짓점은 양쪽 청크에서 같은 자리여야 한다
    const seen = new Map<string, number>();
    for (const m of meshes)
      for (let v = 0; v < m.positions.length; v += 3) {
        const key = `${m.positions[v].toFixed(4)},${m.positions[v + 1].toFixed(4)},${m.positions[v + 2].toFixed(4)}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
    let shared = 0;
    for (const n of seen.values()) if (n > 1) shared++;
    expect(shared).toBeGreaterThan(100);
    expect(isInside(1, 1, 1)).toBe(true);
  });
});
