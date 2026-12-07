/**
 * 스냅샷 → InstancedMesh 갱신 (SPEC 8절).
 * 노출된 면이 있는 칸만 인스턴스로 그린다. 단면 보기 중에는 자르는 면 바로 뒤 칸도 그린다.
 */
import * as THREE from 'three';
import { Cell, N, TOP, X, XZ, Y, Z, idx } from '../sim/world';
import type { Snapshot } from '../worker/protocol';
import { CENTER } from './scene';

/** 내부 칸 수. 고체·물 인스턴스 상한으로 쓴다 (넘칠 일이 없다) */
const INTERIOR = (X - 2) * (Z - 2) * TOP;

/** 칸마다 고정된 0~1 노이즈. 같은 칸은 늘 같은 색 차이를 갖는다 */
const NOISE = new Float32Array(N);
for (let y = 0; y < Y; y++)
  for (let z = 0; z < Z; z++)
    for (let x = 0; x < X; x++) {
      const v = Math.sin(x * 12.99 + y * 78.23 + z * 37.71) * 43758.5;
      NOISE[idx(x, y, z)] = v - Math.floor(v);
    }

/** 이 타입이 이웃이면 그쪽 면이 보인다 (속이 비치거나 꽉 차지 않은 칸) */
const SEE_THROUGH = new Uint8Array(256);
for (const t of [Cell.AIR, Cell.OUT, Cell.WATER, Cell.MOSS, Cell.STEM, Cell.LEAF, Cell.DEAD, Cell.SEED, Cell.FUNG])
  SEE_THROUGH[t] = 1;

/**
 * 흙 수분은 대부분 0.4~0.6 사이에 머물러 그대로 색을 매기면 깊이 차이가 안 보인다.
 * 색을 정할 때만 0.5를 중심으로 대비를 키운다 (시뮬레이션 값은 그대로).
 */
const SOIL_CONTRAST = 2.5;
const soilShade = (m: number) => Math.min(1, Math.max(0, 0.5 + (m - 0.5) * SOIL_CONTRAST));

const col = new THREE.Color();
/** 프로토타입 색 공식(sRGB 0~255)을 그대로 쓴다 */
const rgb = (r: number, g: number, b: number) => col.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

/** v: 흙은 수분, 식물·버섯은 에너지 (0~1) */
function cellColor(i: number, t: number, v: number): THREE.Color {
  const n = NOISE[i];
  switch (t) {
    case Cell.SOIL:
      v = soilShade(v);
      return rgb(150 - 94 * v + n * 14, 116 - 79 * v + n * 10, 80 - 58 * v + n * 6);
    case Cell.ROCK: {
      const g = 120 + n * 40;
      return rgb(g, g, g + 6);
    }
    case Cell.MOSS:
      return rgb(172 - 110 * v + n * 10, 160 - 30 * v + n * 16, 80 - 40 * v);
    case Cell.STEM:
      return rgb(64, 102, 44);
    case Cell.LEAF:
      return rgb(188 - 108 * v, 170 + n * 12, 80 - 22 * v);
    case Cell.DEAD:
      return rgb(124 + n * 12, 104 + n * 8, 84);
    case Cell.SEED:
      return rgb(214, 172, 110);
    case Cell.CLAY: {
      // 회청색 점토
      const g = 112 + n * 16;
      return rgb(g, g + 8, g + 22);
    }
    case Cell.FUNG:
      return rgb(226 - 40 * n, 200 - 50 * v, 176 - 60 * v);
  }
  return rgb(255, 0, 255);
}

export interface VoxelLayer {
  materials: THREE.Material[];
  /** cut이 주어지면 그 면(법선 nx,nz, 원점 통과) 바로 뒤의 칸도 그린다 */
  rebuild(snap: Snapshot, cut: { nx: number; nz: number } | null): void;
}

export function createVoxels(scene: THREE.Scene, clipPlanes: THREE.Plane[]): VoxelLayer {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const solidMat = new THREE.MeshLambertMaterial({ clippingPlanes: clipPlanes });
  const waterMat = new THREE.MeshLambertMaterial({
    color: 0x50a0d7,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    clippingPlanes: clipPlanes,
  });
  const solid = new THREE.InstancedMesh(geo, solidMat, INTERIOR);
  const water = new THREE.InstancedMesh(geo, waterMat, INTERIOR);
  water.renderOrder = 1;
  for (const m of [solid, water]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 인스턴스가 상자 전체에 퍼져 있어 바운딩 계산을 매번 하느니 컬링을 끈다
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
  }
  // instanceColor 버퍼를 미리 만들어 둔다
  solid.setColorAt(0, col.set(0xffffff));
  solid.instanceColor!.setUsage(THREE.DynamicDrawUsage);

  const mtx = new THREE.Matrix4();

  return {
    materials: [solidMat, waterMat],
    rebuild(snap, cut) {
      const T = snap.cells;
      const V = snap.values;
      let ns = 0;
      let nw = 0;
      for (let y = 1; y <= TOP; y++)
        for (let z = 1; z < Z - 1; z++)
          for (let x = 1; x < X - 1; x++) {
            const i = idx(x, y, z);
            const t = T[i];
            if (t === Cell.AIR) continue;
            mtx.makeTranslation(x - CENTER, y, z - CENTER);
            if (t === Cell.WATER) {
              water.setMatrixAt(nw++, mtx);
              continue;
            }
            let show =
              t >= Cell.MOSS ||
              SEE_THROUGH[T[i + 1]] === 1 ||
              SEE_THROUGH[T[i - 1]] === 1 ||
              SEE_THROUGH[T[i + X]] === 1 ||
              SEE_THROUGH[T[i - X]] === 1 ||
              SEE_THROUGH[T[i + XZ]] === 1 ||
              SEE_THROUGH[T[i - XZ]] === 1;
            if (!show && cut) {
              const d = cut.nx * (x - CENTER) + cut.nz * (z - CENTER);
              show = d > -0.2 && d < 1.2;
            }
            if (!show) continue;
            solid.setMatrixAt(ns, mtx);
            solid.setColorAt(ns, cellColor(i, t, V[i] / 255));
            ns++;
          }
      solid.count = ns;
      water.count = nw;
      solid.instanceMatrix.needsUpdate = true;
      solid.instanceColor!.needsUpdate = true;
      water.instanceMatrix.needsUpdate = true;
    },
  };
}
