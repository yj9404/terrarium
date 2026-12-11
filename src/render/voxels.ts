/**
 * 스냅샷 → 칸 그리기 (SPEC 8절).
 * - 땅(흙·돌·점토)과 묻힌 낙엽: 16×16 도트 텍스처를 면별 재질(윗면/옆면)로 입힌 상자.
 *   노출된 면이 있는 칸만 그린다. 단면 보기 중에는 자르는 면 바로 뒤 칸도 그린다.
 * - 이끼·줄기·잎·버섯·낙엽·씨앗·고사리·다육·클로버·꽃: 종류별로 미리 합친 미니 복셀 모델(models.ts)을 인스턴스로 놓는다.
 *   이끼·클로버는 멀리서 텍스처 판, 가까이서 덩어리 모델(LOD).
 *   모양 변형(크기, 방향, 색 조합)은 칸 위치 해시로 고르므로 같은 칸은 늘 같은 모습이다.
 *   보이는 면에는 모서리 음영(정점 AO, ao.ts)을 입힌다.
 * - 물: 고인 물은 열마다 수면 높이로 만든 매끄러운 수면(water.ts), 빗방울은 작은 반투명 물방울.
 *   빗방울인지는 칸 모양으로 짐작하지 않고 시뮬레이션이 붙여 보낸 표시(표시값 255)만 따른다.
 *   예전에는 "아래나 옆에 물이 있으면 고인 물"로 짐작해, 웅덩이 바로 위나 다른 빗방울 옆을 지나는 빗방울이 큰 상자로 그려졌다.
 * - 실사풍(품질 보통·높음): 땅(흙·돌·점토)은 terrain.ts가 매끄러운 메시로 그리므로 여기서는 그리지 않는다.
 *   식물·버섯·낙엽·이끼는 실사풍 모델(flora.ts, plant-models.ts)로 바꿔 그리고, 열마다 매끄러운 지표와 칸 윗면의
 *   높이 차(lift)만큼 올리거나 내린다. 이끼·클로버는 멀리서 지형 메시 색만 보이고 가까이서 모델이 나온다.
 */
import * as THREE from 'three';
import { Cell, N, TOP, X, XZ, Y, Z, idx } from '../sim/world';
import type { Snapshot } from '../worker/protocol';
import { FACE_DIR, addAoFace, fillOcclusion, packAo, withAo } from './ao';
import { createFlora } from './flora';
import { Instances } from './instances';
import type { QualityProfile } from './quality';
import {
  BROWN_MUSHROOM,
  BLUE_FLOWER,
  FLOWER_COLORS,
  FLOWER_PALETTES,
  glowMushroom,
  LEAF_BACK,
  LEAF_LITTER,
  SEED,
  STEM,
  cloverPatch,
  deadLeaf,
  fernBundle,
  flowerHead,
  leafPlate,
  mossClumps,
  redMushroom,
  succRosette,
  voxGeometry,
} from './models';
import { CENTER } from './scene';
import type { LiftFn } from './terrain';
import { createTerrainTextures, hash } from './textures';
import { createWater } from './water';

const TAU = Math.PI * 2;
/** 이끼 판 높이 (칸의 1/4) */
export const MOSS_PLATE = 0.25;
/** 화면에서 칸 한 변이 이 픽셀(그리는 해상도 기준) 이상이면 이끼를 덩어리 모델로 바꾼다 */
const MOSS_DETAIL_PX = 12;
/** 잎이 줄기를 찾는 거리 (칸) */
const LEAF_STEM_RADIUS = 2;
/** 빗방울: 칸의 약 1/4 크기 (폭, 높이) */
const DROP_W = 0.2;
const DROP_H = 0.3;

/** 칸마다 고정된 0~1 노이즈. 같은 칸은 늘 같은 색 차이를 갖는다 */
const NOISE = new Float32Array(N);
for (let y = 0; y < Y; y++)
  for (let z = 0; z < Z; z++)
    for (let x = 0; x < X; x++) NOISE[idx(x, y, z)] = hash(x, y, z);

/** 이 타입이 이웃이면 그쪽 면이 보인다 (속이 비치거나 꽉 차지 않은 칸) */
const SEE_THROUGH = new Uint8Array(256);
for (const t of [
  Cell.AIR,
  Cell.OUT,
  Cell.WATER,
  Cell.MOSS,
  Cell.STEM,
  Cell.LEAF,
  Cell.DEAD,
  Cell.SEED,
  Cell.FUNG,
  Cell.FERN,
  Cell.SUCC,
  Cell.CLOVER,
  Cell.FLOWER,
  Cell.FLOWER_BLUE,
  Cell.FUNG_GLOW,
])
  SEE_THROUGH[t] = 1;

/** 낙엽 칸 위가 비어 있지 않으면 더미 속이라 잎 한 장 대신 낙엽 더미 상자로 그린다 */
export const isBuriedLitter = (cells: Uint8Array, i: number): boolean =>
  cells[i] === Cell.DEAD && cells[i + XZ] !== Cell.AIR && cells[i + XZ] !== Cell.WATER;

/**
 * 흙 수분은 대부분 0.4~0.6 사이에 머물러 그대로 색을 매기면 깊이 차이가 안 보인다.
 * 색을 정할 때만 0.5를 중심으로 대비를 키운다 (시뮬레이션 값은 그대로).
 */
const SOIL_CONTRAST = 2.5;
const soilShade = (m: number) => Math.min(1, Math.max(0, 0.5 + (m - 0.5) * SOIL_CONTRAST));
/**
 * 흙 밝기 배율 (sRGB 기준): 마른 흙은 텍스처보다 밝게, 젖은 흙은 어둡게. 텍스처 색은 그대로 두고 밝기만 곱한다.
 * 예전 단색(마름 150,116,80 → 젖음 56,37,22)을 텍스처 평균(약 83,61,45)으로 나눈 비율에 맞췄다.
 */
const SOIL_DRY = 1.75;
const SOIL_WET = 0.7;
/** 빛나는 버섯의 스스로 내는 빛: 늘 이만큼, 품질 높음에서는 한밤에 night만큼 더 (1을 넘겨 블룸 문턱을 넘게) */
const GLOW = { base: 0.55, night: 1.8 };
/** 칸마다 밝기 차이 (선형 배율 ±). 작게 둬서 지형 굴곡은 색 차이가 아니라 모서리 음영(AO)으로 읽히게 한다 */
const CELL_NOISE = 0.05;
/** 수분 표시값(0~255) → 선형 밝기 배율. pow를 칸마다 부르지 않게 표로 둔다 */
const SOIL_BRIGHT = new Float32Array(256);
for (let k = 0; k < 256; k++) SOIL_BRIGHT[k] = Math.pow(SOIL_DRY + (SOIL_WET - SOIL_DRY) * soilShade(k / 255), 2.2);

/**
 * sRGB 0~255 → 선형 (three.js 작업 색공간). 칸마다 pow를 세 번 부르지 않게 0.25 단위 표로 바꾼다.
 * 140ms마다 만 칸 넘게 색을 다시 매기므로 휴대폰에서는 이 차이가 프레임 하나를 좌우한다.
 */
const LUT_STEP = 4;
const SRGB_TO_LINEAR = new Float32Array(255 * LUT_STEP + 1);
for (let k = 0; k < SRGB_TO_LINEAR.length; k++) {
  const c = k / LUT_STEP / 255;
  SRGB_TO_LINEAR[k] = c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}
const lin = (v: number) => SRGB_TO_LINEAR[v <= 0 ? 0 : v >= 255 ? 255 * LUT_STEP : (v * LUT_STEP + 0.5) | 0];

/**
 * 에너지 색: 예전 단색 공식(sRGB)을 에너지가 가득할 때 색으로 나눈 비율을 모델 정점 색에 곱한다.
 * 에너지가 가득하면 모델 색 그대로, 낮으면 예전처럼 누렇게 바랜다.
 */
const MOSS_FULL = [lin(67), lin(138), lin(40)];
const LEAF_FULL = [lin(80), lin(176), lin(58)];
/**
 * 새 식물(고사리·다육·클로버) 에너지 색: 가득하면 모델 색 그대로, 바닥이면 누런 갈색 쪽으로 (선형 배율).
 * 초록 정점 색에 곱하면 빨강이 늘고 파랑이 줄어 시든 잎 색이 된다
 */
const FADE = [0.9, -0.1, -0.55];

/**
 * 땅 상자: 윗면(재질 1)과 나머지 다섯 면(재질 0)을 그룹 두 개로 묶어 그리기 호출을 줄인다.
 * AO 인스턴스 속성이 지오메트리에 달리므로 레이어마다 따로 만든다.
 */
function terrainGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  // BoxGeometry 면 순서: +x, −x, +y, −y, +z, −z (면마다 인덱스 6개)
  const src = g.getIndex()!.array;
  const face = (f: number) => Array.from(src.slice(f * 6, f * 6 + 6));
  g.setIndex([...face(2), ...face(0), ...face(1), ...face(3), ...face(4), ...face(5)]);
  g.clearGroups();
  g.addGroup(0, 6, 1);
  g.addGroup(6, 30, 0);
  addAoFace(g);
  return g;
}

/** 이끼 판: 바닥이 원점인 1 × 1/4 × 1 상자. 옆면은 텍스처 아래 1/4만 써서 도트가 눌리지 않게 한다 */
function mossPlateGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, MOSS_PLATE, 1);
  g.translate(0, MOSS_PLATE / 2, 0);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let v = 0; v < uv.count; v++) {
    const f = Math.floor(v / 4);
    if (f !== 2 && f !== 3) uv.setY(v, uv.getY(v) * MOSS_PLATE);
  }
  return g;
}

export interface VoxelLayer {
  materials: THREE.Material[];
  /** cut이 주어지면 그 면(법선 nx,nz, 원점 통과) 바로 뒤의 칸도 그린다 */
  rebuild(snap: Snapshot, cut: { nx: number; nz: number } | null): void;
  /** 매 프레임: 수면 높이 따라가기와 잔물결 */
  update(now: number): void;
  /** 격자 열 (x, z)의 지금 그리는 수면 높이 (장면 y). 물이 없으면 NaN */
  waterLevel(x: number, z: number): number;
  /** 매 프레임: 화면에서 칸 한 변의 픽셀 수. 이끼 LOD를 정한다 */
  setDetail(cellPixels: number): void;
  /** 측정용: 이끼 LOD를 강제한다 (true 덩어리, false 판, null 자동) */
  forceMossDetail(on: boolean | null): void;
  /** 품질: 수면 모양과 밤 발광 */
  setQuality(q: QualityProfile): void;
  /** 햇빛: 수면 반사색, 빛나는 버섯의 밤 밝기 */
  setDaylight(dl: number, night: number): void;
  /** 실사풍이면 땅 칸을 그리지 않고 모델을 매끄러운 지표 높이에 붙인다 (다음 rebuild부터) */
  setRealistic(on: boolean): void;
}

/** lift: 실사풍에서 모델을 매끄러운 지표에 붙이는 높이 차 (terrain.ts). 복셀 화면에서는 쓰지 않는다 */
/** ground: 실사풍 물이 깊이를 잴 매끄러운 지표 높이 (terrain.ts) */
export function createVoxels(scene: THREE.Scene, clipPlanes: THREE.Plane[], lift: LiftFn = () => 0, groundAt: (x: number, z: number) => number = () => NaN): VoxelLayer {
  const tx = createTerrainTextures();
  const textured = (map: THREE.Texture) => new THREE.MeshLambertMaterial({ map, clippingPlanes: clipPlanes });
  const terrain = (map: THREE.Texture) => withAo(textured(map));
  const soilMat = [terrain(tx.soilSide), terrain(tx.soilTop)];
  const rockMat = [terrain(tx.rockSide), terrain(tx.rockTop)];
  const mossSoilMat = [terrain(tx.mossSide), terrain(tx.mossTop)];
  const clayMat = terrain(tx.clay);
  const litterMat = terrain(tx.litter);
  // 이끼 판은 이끼 윗면 텍스처를 쓰되 AO 속성이 없으니 AO 없는 재질로
  const mossPlateMat = textured(tx.mossTop);
  const cloverPlateMat = textured(tx.cloverTop);
  const modelMat = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipPlanes });
  const water = createWater(scene, clipPlanes);
  // 빗방울: 고인 물보다 밝고 더 비친다
  const dropMat = new THREE.MeshLambertMaterial({
    color: 0x9ccff0,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    clippingPlanes: clipPlanes,
  });

  const ground = (mat: THREE.Material | THREE.Material[]) => new Instances(scene, terrainGeometry(), mat, true, true);
  const soil = ground(soilMat);
  const rock = ground(rockMat);
  const mossSoil = ground(mossSoilMat);
  // 면이 모두 같은 재질이면 배열 대신 하나만 줘서 그리기 호출 하나로 끝낸다
  const clay = ground(clayMat);
  const litter = ground(litterMat);
  const mossPlate = new Instances(scene, mossPlateGeometry(), mossPlateMat, true);
  const mossClump = new Instances(scene, voxGeometry(mossClumps()), modelMat, true);
  const stem = new Instances(scene, voxGeometry(STEM), modelMat, false);
  const leaf = new Instances(scene, voxGeometry(leafPlate()), modelMat, true);
  const redShroom = new Instances(scene, voxGeometry(redMushroom()), modelMat, false);
  const brownShroom = new Instances(scene, voxGeometry(BROWN_MUSHROOM), modelMat, false);
  // 밤에 빛나는 버섯: 스스로 빛을 내 어두울 때 도드라진다. 품질 높음에서는 밤에 더 밝혀 블룸으로 번지게 한다
  const glowMat = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipPlanes, emissive: '#3fcf9a', emissiveIntensity: GLOW.base });
  const glowShroom = new Instances(scene, voxGeometry(glowMushroom(redMushroom())), glowMat, false);
  const dead = LEAF_LITTER.map((_, p) => new Instances(scene, voxGeometry(deadLeaf(p)), modelMat, false));
  const seed = new Instances(scene, voxGeometry(SEED), modelMat, false);
  const fern = new Instances(scene, voxGeometry(fernBundle()), modelMat, true);
  const succ = new Instances(scene, voxGeometry(succRosette()), modelMat, true);
  const cloverPlate = new Instances(scene, mossPlateGeometry(), cloverPlateMat, true);
  const cloverClump = new Instances(scene, voxGeometry(cloverPatch()), modelMat, true);
  const flower = FLOWER_COLORS.map((_, p) => new Instances(scene, voxGeometry(flowerHead(p)), modelMat, false));
  const drop = new Instances(scene, new THREE.BoxGeometry(DROP_W, DROP_H, DROP_W), dropMat, false);
  // 실사풍 식물: 실사풍일 때만 채우고, 복셀 화면에서는 비어 있다
  const flora = createFlora(scene, clipPlanes);
  drop.mesh.renderOrder = 1;
  const all = [
    soil,
    rock,
    mossSoil,
    clay,
    litter,
    mossPlate,
    mossClump,
    stem,
    leaf,
    redShroom,
    brownShroom,
    glowShroom,
    ...dead,
    seed,
    fern,
    succ,
    cloverPlate,
    cloverClump,
    ...flower,
    drop,
  ];

  const pushDrop = (x: number, y: number, z: number) => drop.push(x - CENTER, y, z - CENTER);

  // 그림자 맵 (품질 높음): 지형은 받고 드리우며(언덕 그늘), 식물은 지형에 드리운다. 판(이끼·클로버)과 낙엽은 받기만 한다
  for (const l of [soil, rock, mossSoil, clay, litter]) l.shadow(false, true);
  for (const l of [mossPlate, cloverPlate, mossClump, cloverClump, ...dead, seed]) l.shadow(false, true);
  for (const l of [stem, leaf, redShroom, brownShroom, glowShroom, fern, succ, ...flower]) l.shadow(true, true);
  water.mesh.receiveShadow = true;
  let nightGlow = false;
  let realistic = false;
  let forced: boolean | null = null;
  let detail = false;
  const showDetail = (on: boolean) => {
    detail = on;
    mossPlate.visible = !on;
    mossClump.visible = on;
    cloverPlate.visible = !on;
    cloverClump.visible = on;
    flora.showDetail(on);
  };
  /** 마지막으로 더한 인스턴스에 에너지 색(v 0~1)과 칸 노이즈 n을 입힌다 */
  const fade = (layer: Instances, v: number, n: number) => {
    const k = 1 - v;
    const b = 1 + (n - 0.5) * CELL_NOISE;
    layer.color((1 + FADE[0] * k) * b, (1 + FADE[1] * k) * b, (1 + FADE[2] * k) * b);
  };
  showDetail(false);

  const aoOut = new Float32Array(2);
  const occ = new Uint8Array(N);
  /**
   * 땅 칸 i의 보이는 면 비트 (면 f가 보이면 1 << f, 면 순서는 ao.ts FACE_DIR). 이웃이 속이 비치는 칸이면 보인다.
   * 단면 바로 뒤 칸(cutD = 칸 중심의 단면 거리가 0~1)은 잘려 나간 쪽 면도 보인다.
   */
  function openFaces(T: Uint8Array, i: number, cutD: number, nx: number, nz: number): number {
    let open =
      SEE_THROUGH[T[i + 1]] |
      (SEE_THROUGH[T[i - 1]] << 1) |
      (SEE_THROUGH[T[i + XZ]] << 2) |
      (SEE_THROUGH[T[i - XZ]] << 3) |
      (SEE_THROUGH[T[i + X]] << 4) |
      (SEE_THROUGH[T[i - X]] << 5);
    if (cutD > 0 && cutD < 1)
      for (let f = 0; f < 6; f++) if (cutD + nx * FACE_DIR[f][0] + nz * FACE_DIR[f][2] < 0) open |= 1 << f;
    return open;
  }

  /** awayFromStem이 찾은 줄기 칸 [x, y, z] (못 찾으면 x = −1) */
  const stemAt = [-1, 0, 0];
  /** 잎 칸 (x, y, z)에서 가장 가까운 줄기로부터 잎 쪽으로 향하는 수평 방향 (없으면 null) */
  function awayFromStem(T: Uint8Array, x: number, y: number, z: number): [number, number] | null {
    let best = Infinity;
    let bx = 0;
    let bz = 0;
    stemAt[0] = -1;
    for (let r = 1; r <= LEAF_STEM_RADIUS && best === Infinity; r++)
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 1 || yy > TOP) continue;
        for (let dz = -r; dz <= r; dz++) {
          const zz = z + dz;
          if (zz < 1 || zz > Z - 2) continue;
          for (let dx = -r; dx <= r; dx++) {
            const xx = x + dx;
            // 바로 위아래 줄기는 방향을 정해 주지 않는다
            if (xx < 1 || xx > X - 2 || (dx === 0 && dz === 0)) continue;
            if (T[idx(xx, yy, zz)] !== Cell.STEM) continue;
            const d = dx * dx + dz * dz + dy * dy * 0.5;
            if (d < best) {
              best = d;
              bx = -dx;
              bz = -dz;
              stemAt[0] = xx;
              stemAt[1] = yy;
              stemAt[2] = zz;
            }
          }
        }
      }
    if (best === Infinity) return null;
    const len = Math.hypot(bx, bz);
    return [bx / len, bz / len];
  }

  return {
    materials: [...soilMat, ...rockMat, ...mossSoilMat, clayMat, litterMat, mossPlateMat, cloverPlateMat, modelMat, ...water.materials, dropMat, ...flora.materials],
    rebuild(snap, cut) {
      const T = snap.cells;
      const V = snap.values;
      const cnx = cut ? cut.nx : 0;
      const cnz = cut ? cut.nz : 0;
      if (!realistic) fillOcclusion(T, occ, cut, CENTER);
      const L: LiftFn = realistic ? lift : () => 0;
      for (const l of all) l.begin();
      flora.begin(snap.tick);
      for (let y = 1; y <= TOP; y++)
        for (let z = 1; z < Z - 1; z++)
          for (let x = 1; x < X - 1; x++) {
            const i = idx(x, y, z);
            const t = T[i];
            if (t === Cell.AIR) continue;
            const wx = x - CENTER;
            const wz = z - CENTER;
            const n = NOISE[i];
            /** 칸 바닥 높이 (모델 원점). 실사풍이면 매끄러운 지표에 붙인다 */
            const dy = t === Cell.SOIL || t === Cell.ROCK || t === Cell.CLAY ? 0 : L(x, y, z);
            const yb = y - 0.5 + dy;
            switch (t) {
              case Cell.WATER:
                // 고인 물은 아래에서 열마다 수면으로 모은다
                if (V[i] === 255) drop.push(wx, y + dy, wz);
                continue;
              case Cell.SOIL:
              case Cell.ROCK:
              case Cell.CLAY: {
                if (realistic) continue;
                const d = cnx * wx + cnz * wz;
                const open = openFaces(T, i, d, cnx, cnz);
                if (!open) continue;
                const jitter = 1 + (n - 0.5) * CELL_NOISE;
                let layer: Instances;
                if (t === Cell.SOIL) {
                  layer = T[i + XZ] === Cell.MOSS ? mossSoil : soil;
                  layer.push(wx, y, wz);
                  const b = SOIL_BRIGHT[V[i]] * jitter;
                  layer.color(b, b, b);
                } else {
                  layer = t === Cell.ROCK ? rock : clay;
                  layer.push(wx, y, wz);
                  layer.color(jitter, jitter, jitter);
                }
                packAo(occ, i, open, aoOut);
                layer.ao(aoOut);
                continue;
              }
              case Cell.DEAD:
                if (realistic) flora.litter(x, y, z, yb, isBuriedLitter(T, i));
                else if (isBuriedLitter(T, i)) {
                  const d = cnx * wx + cnz * wz;
                  const open = openFaces(T, i, d, cnx, cnz);
                  const b = 1 + (n - 0.5) * CELL_NOISE;
                  litter.push(wx, y, wz);
                  litter.color(b, b, b);
                  packAo(occ, i, open, aoOut);
                  litter.ao(aoOut);
                } else {
                  dead[Math.floor(hash(x, y, z + 5.3) * 3)].push(wx, yb, wz, hash(x + 2.1, y, z) * TAU);
                }
                continue;
              case Cell.SEED:
                if (realistic) flora.seed(x, y, z, yb);
                else seed.push(wx, yb, wz, hash(x, y + 3.7, z) * TAU);
                continue;
              case Cell.MOSS: {
                const v = V[i] / 255;
                // 칸 노이즈는 작게: 굴곡은 AO로 읽히게
                const r = lin(172 - 110 * v + n * 4) / MOSS_FULL[0];
                const g = lin(160 - 30 * v + n * 6) / MOSS_FULL[1];
                const b = lin(80 - 40 * v) / MOSS_FULL[2];
                if (realistic) {
                  // 멀리서는 지형 메시의 이끼 색만, 가까이서 쿠션. 쿠션 색은 짙어서 판 공식 대신 다른 식물처럼 누렇게 바랜다
                  flora.moss.push(wx, yb, wz, hash(x, y + 1.3, z) * TAU);
                  fade(flora.moss, v, n);
                  continue;
                }
                mossPlate.push(wx, yb, wz);
                mossPlate.color(r, g, b);
                mossClump.push(wx, yb, wz, Math.floor(hash(x, y + 1.3, z) * 4) * (Math.PI / 2));
                mossClump.color(r, g, b);
                continue;
              }
              case Cell.STEM:
                if (realistic) flora.stem(T, x, y, z, yb);
                else stem.push(wx, yb, wz);
                continue;
              case Cell.FERN:
                if (realistic) {
                  flora.fern.push(wx, yb, wz, hash(x, y + 4.4, z) * TAU, 1.3 + 0.3 * n);
                  flora.fern.set('aSway', 0, hash(x, y + 5.5, z) * TAU);
                  fade(flora.fern, V[i] / 255, n);
                  continue;
                }
                fern.push(wx, yb, wz, hash(x, y + 4.4, z) * TAU, 0.9 + 0.2 * n);
                fade(fern, V[i] / 255, n);
                continue;
              case Cell.SUCC: {
                const sc = hash(x, y, z + 6.2);
                if (realistic) flora.succ.push(wx, yb, wz, hash(x + 3.1, y, z) * TAU, 0.9 + 0.35 * sc);
                else succ.push(wx, yb, wz, Math.floor(hash(x + 3.1, y, z) * 4) * (Math.PI / 2), 0.7 + 0.3 * sc);
                fade(realistic ? flora.succ : succ, V[i] / 255, n);
                continue;
              }
              case Cell.CLOVER: {
                const v = V[i] / 255;
                if (realistic) {
                  flora.clover.push(wx, yb, wz, hash(x, y + 2.3, z) * TAU);
                  fade(flora.clover, v, n);
                  continue;
                }
                cloverPlate.push(wx, yb, wz);
                fade(cloverPlate, v, n);
                cloverClump.push(wx, yb, wz, Math.floor(hash(x, y + 2.3, z) * 4) * (Math.PI / 2));
                fade(cloverClump, v, n);
                continue;
              }
              case Cell.FLOWER:
              case Cell.FLOWER_BLUE: {
                const palette = t === Cell.FLOWER_BLUE ? BLUE_FLOWER : Math.floor(hash(x, y, z + 7.7) * FLOWER_PALETTES);
                // 피고 지는 단계는 복셀 화면에서도 기록해 둔다 (품질을 바꿨을 때 막 핀 꽃이 다시 봉오리가 되지 않게)
                const stage = flora.flowerStage(i, V[i] / 255);
                if (realistic) flora.flower(T, x, y, z, yb, palette, stage);
                else flower[palette].push(wx, yb, wz, hash(x + 1.7, y, z) * TAU, 0.9);
                continue;
              }
              case Cell.FUNG_GLOW:
                if (realistic) flora.glowShroom(x, y, z, yb);
                else glowShroom.push(wx, yb, wz, hash(x, y + 2.9, z) * TAU, 0.85 + 0.3 * hash(x + 8.3, y, z));
                continue;
              case Cell.LEAF: {
                const dir = awayFromStem(T, x, y, z);
                const v = V[i] / 255;
                const r = lin(188 - 108 * v) / LEAF_FULL[0];
                const g = lin(170 + n * 12) / LEAF_FULL[1];
                const b = lin(80 - 22 * v) / LEAF_FULL[2];
                if (realistic) {
                  // 잎은 붙은 줄기 열의 높이 차를 따라야 줄기에서 떨어지지 않는다
                  const sx = stemAt[0];
                  const y0 = y - 0.05 + (sx >= 0 ? L(sx, stemAt[1], stemAt[2]) : dy);
                  flora.pushLeaf(T, x, y, z, y0, sx, stemAt[1], stemAt[2]);
                  flora.leaf.color(r, g, b);
                  continue;
                }
                const yaw = dir ? Math.atan2(dir[0], dir[1]) : hash(x, y, z + 1.9) * TAU;
                // 판은 잎 칸 중심에서 줄기 쪽으로 물러난 곳에서 시작해 잎 칸 너머로 처지며 뻗는다
                leaf.push(wx - Math.sin(yaw) * LEAF_BACK, y + 0.125 + dy, wz - Math.cos(yaw) * LEAF_BACK, yaw);
                leaf.color(r, g, b);
                continue;
              }
              case Cell.FUNG: {
                if (realistic) {
                  flora.fung(x, y, z, yb);
                  continue;
                }
                // 칸 위치 해시로 고르는 세 가지: 붉은 버섯 / 붉은 버섯 + 작은 갈색 버섯 / 갈색 버섯 두 개
                const h = hash(x + 0.7, y, z + 4.1);
                const yaw = hash(x, y + 2.9, z) * TAU;
                if (h < 0.6) {
                  redShroom.push(wx, yb, wz, yaw, 0.75 + 0.35 * hash(x + 8.3, y, z));
                  if (h < 0.25) brownShroom.push(wx + Math.sin(yaw) * 0.5, yb, wz + Math.cos(yaw) * 0.5, -yaw, 0.9);
                } else {
                  brownShroom.push(wx - Math.sin(yaw) * 0.15, yb, wz - Math.cos(yaw) * 0.15, yaw, 1.1);
                  brownShroom.push(wx + Math.sin(yaw) * 0.3, yb, wz + Math.cos(yaw) * 0.3, yaw + 2, 0.8);
                }
                continue;
              }
            }
          }
      water.setCells(T, V, pushDrop, cut);
      for (const l of all) l.end();
      flora.end();
    },
    update(now) {
      water.update(now);
      flora.update(now);
    },
    waterLevel: (x, z) => water.level(x, z),
    setDetail(cellPixels) {
      const on = forced ?? cellPixels >= MOSS_DETAIL_PX;
      if (on !== detail) showDetail(on);
    },
    forceMossDetail(on) {
      forced = on;
      if (on !== null) showDetail(on);
    },
    setQuality(q) {
      water.setLook(q.water);
      nightGlow = q.nightGlow;
      if (!nightGlow) glowMat.emissiveIntensity = flora.glow.emissiveIntensity = GLOW.base;
    },
    setDaylight(dl, night) {
      water.setDaylight(dl);
      if (nightGlow) glowMat.emissiveIntensity = flora.glow.emissiveIntensity = GLOW.base + GLOW.night * night;
    },
    setRealistic(on) {
      realistic = on;
      water.setRealistic(on, on ? groundAt : null);
      for (const l of [soil, rock, mossSoil, clay]) l.visible = !on;
    },
  };
}
