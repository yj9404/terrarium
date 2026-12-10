/**
 * 실사풍 지형 (품질 보통·높음). 흙·점토와 돌을 각각 매끄러운 메시(terrain-mesh.ts의 Surface Nets)로 그린다.
 *
 * - 땅 칸은 시뮬레이션에서 처음 만든 뒤 거의 바뀌지 않는다. 처음 스냅샷에서 16×16 열 청크를 모두 만들고,
 *   그 뒤로는 땅 칸이 바뀐 곳 둘레 청크만 다시 만든다. 단면을 켜거나 축이 바뀌면 단면에 붙은 청크 한 줄만 다시 만들고
 *   잘려 나간 쪽 청크는 숨긴다 (재질의 clipping 대신 메시가 단면을 막는다).
 * - 흙 수분·이끼·클로버·점토는 꼭짓점 속성(surf, 0~255 네 칸)이고 스냅샷마다 고친다. 메시는 다시 만들지 않는다.
 *   셰이더가 젖을수록 어둡고 덜 거칠게(살짝 반짝이게), 이끼·클로버 칸 아래 지표는 초록으로 물들인다.
 * - 흙 윗면은 알갱이·작은 돌 점이 있는 텍스처와 범프, 유리벽 쪽 옆면과 단면은 높이에 따라 자갈·숯·이끼층·흙이 보이는
 *   단면 텍스처(화면 전용, 시뮬레이션과 상관없다)를 쓴다. 옆면인지는 프래그먼트 자리가 벽·단면에 붙었는지로 정한다.
 * - 생물·식물 모델이 매끄러운 지표에 붙도록 열마다 높이 차(lift)를 알려 준다.
 * 색 주의: three.js 색 관리가 켜져 있어 THREE.Color(hex)는 sRGB → 선형으로 바뀐다. 셰이더 uniform과 정점 색은
 * 모두 선형 값으로 넣고, 색 텍스처는 SRGBColorSpace로 둬 GPU가 선형으로 읽게 한다.
 */
import * as THREE from 'three';
import { Cell, N, X, XZ, Z, isGround } from '../sim/world';
import type { Snapshot } from '../worker/protocol';
import type { TerrainBuild, TerrainBuilt } from '../worker/terrain-protocol';
import { CHUNK, CHUNK_COUNT, CUT_AT, type CutSide, type Lift, type MeshData, SOIL_TILE, chunkOrigin, groundHeight, valueNoise } from './terrain-mesh';

/** 모델을 매끄러운 지표에 붙이는 높이 차 (격자 칸 → 칸). 실사풍이 아니면 0 */
export type LiftFn = (x: number, y: number, z: number) => number;

/** 흙 텍스처 크기(화소). 한 장이 SOIL_TILE칸을 덮는다 */
const SOIL_PX = 256;
/** 단면 층 텍스처: 가로 16칸 × 세로 4칸 (바닥 y = 0.5부터) */
const SECTION = { w: 16, h: 4, px: 32 };
/** 단면 층 높이 (바닥에서, 칸): 자갈, 숯, 이끼층. 그 위는 흙 */
const LAYERS = { gravel: 1.9, charcoal: 2.35, moss: 2.9 };
/** 흙·돌 범프 세기 */
const SOIL_BUMP = 0.045;
const ROCK_BUMP = 0.06;
/**
 * 밤에 유리벽 쪽 옆면·단면이 새까매지지 않게 더하는 빛 (달빛 색조, 흙 색에 곱한다). 옆면은 대개 달을 등지고 있어
 * 반구광만 받는데, 그것만으로는 단면 층이 보이지 않는다. 한밤(nightness 1)에 이 세기
 */
const NIGHT_FILL = { color: '#9db5e8', strength: 0.5 };
/** 지표 색 (sRGB). 이끼·클로버는 그 아래 지표, 점토는 웅덩이 둘레 */
const COLORS = { moss: '#43652a', clover: '#4f7a33', clay: '#6f747c' };
/** 수분 대비: 흙 수분은 대부분 0.4~0.6이라 0.5를 중심으로 키워 색을 정한다 (voxels.ts와 같은 값) */
const WET_CONTRAST = 2.5;
/** 젖은 흙: 밝기 배율과 거칠기 (마른 흙 거칠기는 재질 값 0.95) */
const WET = { dark: 0.55, rough: 0.36 };
/** 이 칸 수만큼 떨어진 곳까지 땅 칸 변화가 장(흐리기)에 닿는다: 바뀐 칸 둘레 이만큼의 청크를 다시 만든다 */
const BLUR_REACH = 3;

/** 0~1 시드 해시 (주기 p로 감싸 이음매 없는 텍스처를 만든다) */
const h2 = (x: number, y: number, s: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
/** 주기 p로 감싸는 2차원 값 노이즈 (0~1) */
function wrapNoise(x: number, y: number, p: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const m = (a: number) => ((a % p) + p) % p;
  const a = h2(m(xi), m(yi), s);
  const b = h2(m(xi + 1), m(yi), s);
  const c = h2(m(xi), m(yi + 1), s);
  const d = h2(m(xi + 1), m(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

type Rgba = [number, number, number, number];
function dataTexture(w: number, h: number, srgb: boolean, px: (x: number, y: number) => Rgba): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = px(x, y);
      const o = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) data[o + k] = c[k] < 0 ? 0 : c[k] > 255 ? 255 : c[k];
    }
  const t = new THREE.DataTexture(data, w, h);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** 작은 돌 점 (텍스처 화소 좌표, 반지름, 밝기). 색과 범프가 같은 자리를 쓴다 */
interface Pebble {
  x: number;
  y: number;
  r: number;
  shade: number;
}
function pebbles(size: number, cell: number, rate: number, seed: number): Pebble[] {
  const out: Pebble[] = [];
  for (let cy = 0; cy < size / cell; cy++)
    for (let cx = 0; cx < size / cell; cx++) {
      if (h2(cx, cy, seed) > rate) continue;
      out.push({
        x: (cx + h2(cx, cy, seed + 1)) * cell,
        y: (cy + h2(cx, cy, seed + 2)) * cell,
        r: 1.2 + h2(cx, cy, seed + 3) ** 2 * 3.2,
        shade: h2(cx, cy, seed + 4),
      });
    }
  return out;
}
/** 화소 (x, y)에 걸친 돌 점과 그 중심에서의 거리 비 (0 중심 ~ 1 가장자리). 감싸서 잰다 */
function pebbleAt(list: Pebble[], x: number, y: number, size: number): [Pebble, number] | null {
  for (const p of list) {
    let dx = Math.abs(x - p.x);
    let dy = Math.abs(y - p.y);
    if (dx > size / 2) dx = size - dx;
    if (dy > size / 2) dy = size - dy;
    const d = Math.hypot(dx, dy) / p.r;
    if (d < 1) return [p, d];
  }
  return null;
}

/** 흙 색 (sRGB): 바탕 + 화소 알갱이 + 넓은 얼룩. 돌 점은 회색, 드물게 어두운 부스러기 */
function soilColor(x: number, y: number, size: number, peb: Pebble[]): Rgba {
  const grain = (h2(x, y, 3) - 0.5) * 24;
  const blot = (wrapNoise((x / size) * 8, (y / size) * 8, 8, 5) - 0.5) * 22;
  let r = 98 + grain + blot;
  let g = 72 + grain * 0.8 + blot * 0.8;
  let b = 50 + grain * 0.6 + blot * 0.6;
  const hit = pebbleAt(peb, x, y, size);
  if (hit) {
    const [p, d] = hit;
    const lit = 1 - d * 0.35;
    const v = (118 + p.shade * 50) * lit;
    r = v;
    g = v * 0.95;
    b = v * 0.88;
  } else if (h2(x, y, 9) > 0.985) {
    r *= 0.55;
    g *= 0.55;
    b *= 0.55;
  }
  return [r, g, b, 255];
}

interface TerrainTex {
  soil: THREE.DataTexture;
  soilBump: THREE.DataTexture;
  section: THREE.DataTexture;
  rockBump: THREE.DataTexture;
  /** 흙 텍스처 평균 (선형). 점토·이끼 색에 흙 알갱이 결을 옮길 때 나눈다 */
  soilMean: THREE.Color;
}

function createTextures(): TerrainTex {
  const S = SOIL_PX;
  const peb = pebbles(S, 16, 0.42, 11);
  const soil = dataTexture(S, S, true, (x, y) => soilColor(x, y, S, peb));
  const soilBump = dataTexture(S, S, false, (x, y) => {
    let v = h2(x * 1.7, y * 0.91, 4) * 80 + wrapNoise((x / S) * 32, (y / S) * 32, 32, 6) * 110;
    const hit = pebbleAt(peb, x, y, S);
    if (hit) v = 190 + Math.sqrt(1 - hit[1] * hit[1]) * 65;
    return [v, v, v, 255];
  });
  // 흙 평균 색 (sRGB 평균을 선형으로)
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const d = soil.image.data as Uint8Array;
  for (let o = 0; o < d.length; o += 4) {
    sr += d[o];
    sg += d[o + 1];
    sb += d[o + 2];
  }
  const n = d.length / 4;
  const soilMean = new THREE.Color().setRGB(sr / n / 255, sg / n / 255, sb / n / 255, THREE.SRGBColorSpace);

  // 단면 층: 아래부터 자갈·숯·이끼층, 그 위는 알파 0 (셰이더가 흙 텍스처를 쓴다). 층 경계는 가로로 이어지게 물결친다
  const W = SECTION.w * SECTION.px;
  const H = SECTION.h * SECTION.px;
  const P = SECTION.px;
  const wave = (x: number, s: number, amp: number) =>
    amp * (Math.sin((x / W) * Math.PI * 2 * 3 + s) * 0.6 + (wrapNoise((x / W) * 12, s, 12, s) - 0.5) * 1.2);
  const GRAVEL_CELL = 11;
  const section = dataTexture(W, H, true, (x, y) => {
    const cy = y / P;
    const grain = (h2(x, y, 21) - 0.5) * 22;
    if (cy < LAYERS.gravel + wave(x, 1, 0.12)) {
      // 자갈: 가장 가까운 두 점(보로노이)으로 돌 하나하나를 칠하고, 경계는 어두운 틈
      const gx = Math.floor(x / GRAVEL_CELL);
      const gy = Math.floor(y / GRAVEL_CELL);
      let f1 = Infinity;
      let f2 = Infinity;
      let id = 0;
      const cols = W / GRAVEL_CELL;
      for (let oy = -1; oy <= 1; oy++)
        for (let ox = -1; ox <= 1; ox++) {
          const cx = (((gx + ox) % cols) + cols) % cols;
          const px = (gx + ox + h2(cx, gy + oy, 31)) * GRAVEL_CELL;
          const py = (gy + oy + h2(cx, gy + oy, 32)) * GRAVEL_CELL;
          const dd = Math.hypot(x - px, y - py);
          if (dd < f1) {
            f2 = f1;
            f1 = dd;
            id = h2(cx, gy + oy, 33);
          } else if (dd < f2) f2 = dd;
        }
      if (f2 - f1 < 1.6) return [44 + grain * 0.3, 40 + grain * 0.3, 36 + grain * 0.3, 255];
      const v = 96 + id * 80 + grain * 0.5 - (f1 / GRAVEL_CELL) * 30;
      return [v, v * 0.96, v * 0.9, 255];
    }
    if (cy < LAYERS.charcoal + wave(x, 2, 0.08)) {
      const chunk = wrapNoise((x / W) * 64, y / 6, 64, 41);
      const v = 26 + chunk * 22 + grain * 0.4 + (h2(x, y, 42) > 0.97 ? 60 : 0);
      return [v, v * 0.95, v * 0.92, 255];
    }
    if (cy < LAYERS.moss + wave(x, 3, 0.1)) {
      // 이끼층: 가로로 늘어진 섬유 결
      const fiber = wrapNoise((x / W) * 96, y / 1.6, 96, 51);
      return [70 + fiber * 40 + grain, 78 + fiber * 36 + grain, 40 + fiber * 20 + grain * 0.6, 255];
    }
    return [98, 72, 50, 0];
  });
  section.wrapT = THREE.ClampToEdgeWrapping;

  const R = 128;
  const rockBump = dataTexture(R, R, false, (x, y) => {
    const v = wrapNoise((x / R) * 16, (y / R) * 16, 16, 61) * 150 + h2(x, y, 62) * 70 + wrapNoise((x / R) * 4, (y / R) * 4, 4, 63) * 35;
    return [v, v, v, 255];
  });
  return { soil, soilBump, section, rockBump, soilMean };
}

const linear = (hex: string) => new THREE.Color(hex);

/** 흙·점토 재질: MeshStandardMaterial에 지표 색·젖음·옆면 단면을 끼워 넣는다 */
function soilMaterial(tex: TerrainTex, cut: THREE.Vector4, sideFill: THREE.Color): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0,
    bumpMap: tex.soilBump,
    bumpScale: SOIL_BUMP,
    envMapIntensity: 0.6,
  });
  const uniforms = {
    uSoil: { value: tex.soil },
    uSection: { value: tex.section },
    uSoilMean: { value: tex.soilMean },
    uMoss: { value: linear(COLORS.moss) },
    uClover: { value: linear(COLORS.clover) },
    uClay: { value: linear(COLORS.clay) },
    uCut: { value: cut },
    uSideFill: { value: sideFill },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 surf;
varying vec4 vSurf;
varying vec3 vWorldP;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vSurf = surf;
vWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uSoil;
uniform sampler2D uSection;
uniform vec3 uSoilMean;
uniform vec3 uMoss;
uniform vec3 uClover;
uniform vec3 uClay;
uniform vec4 uCut;
uniform vec3 uSideFill;
varying vec4 vSurf;
varying vec3 vWorldP;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// 옆면: 유리벽(안쪽 끝 칸 바깥 면, |x|·|z| = ${(X / 2 - 1).toFixed(1)})이나 단면(x 또는 z = 0)에 붙은 곳
vec3 tP = vWorldP;
float tDX = ${(X / 2 - 1).toFixed(1)} - abs(tP.x);
float tDZ = ${(Z / 2 - 1).toFixed(1)} - abs(tP.z);
if (uCut.x > 0.5) {
  if (uCut.y > 0.5) tDX = min(tDX, abs(tP.x)); else tDZ = min(tDZ, abs(tP.z));
}
float tSide = 1.0 - smoothstep(0.03, 0.12, min(tDX, tDZ));
float tSu = tDX < tDZ ? tP.z : tP.x;
vec3 tTopC = texture2D(uSoil, tP.xz / ${SOIL_TILE.toFixed(1)}).rgb;
vec3 tSideSoil = texture2D(uSoil, vec2(tSu, tP.y) / ${SOIL_TILE.toFixed(1)}).rgb;
vec4 tLay = texture2D(uSection, vec2(tSu / ${SECTION.w.toFixed(1)}, (tP.y - 0.5) / ${SECTION.h.toFixed(1)}));
vec3 tSideC = mix(tSideSoil, tLay.rgb, tLay.a);
vec3 tAlb = mix(tTopC, tSideC, tSide);
// 흙 알갱이 결 (평균 1): 점토·이끼 색에 옮긴다
vec3 tGrainC = mix(tTopC, tSideSoil, tSide) / uSoilMean;
float tGrain = dot(tGrainC, vec3(0.2126, 0.7152, 0.0722));
tAlb = mix(tAlb, uClay * tGrain, vSurf.w * (1.0 - tLay.a * tSide));
float tMoss = smoothstep(0.15, 0.75, vSurf.y) * (1.0 - tSide);
float tClover = smoothstep(0.15, 0.75, vSurf.z) * (1.0 - tSide);
tAlb = mix(tAlb, uMoss * tGrain, tMoss);
tAlb = mix(tAlb, uClover * tGrain, tClover * (1.0 - tMoss));
float tWet = clamp(0.5 + (vSurf.x - 0.5) * ${WET_CONTRAST.toFixed(1)}, 0.0, 1.0) * (1.0 - max(tMoss, tClover));
tAlb *= mix(1.0, ${WET.dark.toFixed(2)}, tWet);
diffuseColor.rgb *= tAlb;
float bumpK = (1.0 - tSide) * (1.0 - 0.5 * tWet);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${WET.rough.toFixed(2)}, tWet);`,
      )
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('dHdxy_fwd()', '(dHdxy_fwd() * bumpK)'))
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += tAlb * uSideFill * tSide;`,
      );
  };
  return mat;
}

/** 청크 하나의 흙·돌 메시 */
interface Chunk {
  x0: number;
  z0: number;
  soil: THREE.Mesh | null;
  rock: THREE.Mesh | null;
  /** 흙 꼭짓점마다 둘레 칸 8개 중 가장 작은 칸 번호 */
  cells: Int32Array | null;
  surf: THREE.BufferAttribute | null;
  /** 땅이나 단면이 바뀌어 다시 만들어야 한다 (숨긴 동안에는 미뤄 둔다) */
  stale: boolean;
  /** 마지막으로 보낸 요청 번호. 그보다 오래된 답은 버린다 */
  want: number;
}

export interface TerrainStats {
  /** 보이는 청크의 꼭짓점 수 (흙, 돌) */
  soilVertices: number;
  rockVertices: number;
  /** 마지막으로 다시 만든 청크 수와 Worker 안에서 걸린 시간 (ms, 장 계산 포함) */
  lastChunks: number;
  lastMs: number;
  /** 처음 만들 때: Worker 안에서 걸린 시간, 요청부터 화면에 붙기까지 (ms) */
  firstMs: number;
  firstWallMs: number;
  /** 처음 메시를 붙이는 데 메인 스레드가 쓴 시간 (ms) */
  firstApplyMs: number;
  /** 지금까지 청크를 다시 만든 횟수 (처음 만든 것 제외) */
  rebuilds: number;
}

export interface Terrain {
  /** 실사풍일 때만 켠다. 끄면 숨기고 아무 계산도 하지 않는다 (만들어 둔 메시는 그대로 둔다) */
  setEnabled(on: boolean): void;
  /** 처음 메시가 준비됐는지. 그 전에는 화면이 복셀 지형을 그린다 */
  ready(): boolean;
  /** 처음 메시가 준비되면 한 번 부른다 */
  onReady(fn: () => void): void;
  /** 스냅샷과 단면으로 맞춘다: 땅이 바뀐 청크·단면에 붙은 청크를 Worker에 다시 만들게 하고, 수분·이끼 꼭짓점 값을 고친다 */
  sync(snap: Snapshot, cut: CutSide | null): void;
  /** 밤인 정도 (0~1): 옆면·단면에 달빛 색 빛을 더한다 */
  setNight(night: number): void;
  lift: LiftFn;
  /** 열 (x, z)의 매끄러운 지표 높이 (장면 y). 준비 전이면 NaN */
  ground(x: number, z: number): number;
  stats(): TerrainStats;
}

const sameCut = (a: CutSide | null, b: CutSide | null) => (a === null || b === null ? a === b : a.nx === b.nx && a.nz === b.nz);

export function createTerrain(scene: THREE.Scene): Terrain {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  let tex: TerrainTex | null = null;
  let soilMat: THREE.MeshStandardMaterial | null = null;
  let rockMat: THREE.MeshStandardMaterial | null = null;
  /** x: 단면이 켜졌는지, y: 1이면 x축(장면 x = 0) 단면 */
  const cutUniform = new THREE.Vector4();
  const sideFill = new THREE.Color(0, 0, 0);
  const fillColor = new THREE.Color(NIGHT_FILL.color);
  fillColor.multiplyScalar(NIGHT_FILL.strength / Math.max(fillColor.r, fillColor.g, fillColor.b));

  let enabled = false;
  /** 마지막으로 맞춘 땅 칸 (땅이 아니면 0) */
  let ground: Uint8Array | null = null;
  let lift: Lift | null = null;
  let builtCut: CutSide | null = null;
  /** 마지막으로 맞춘 스냅샷 (같은 스냅샷·같은 단면이면 다시 할 일이 없다) */
  let synced: Snapshot | null = null;
  const readyFns: Array<() => void> = [];
  const chunks: Chunk[] = [];
  for (let k = 0; k < CHUNK_COUNT; k++) {
    const [x0, z0] = chunkOrigin(k);
    chunks.push({ x0, z0, soil: null, rock: null, cells: null, surf: null, stale: true, want: 0 });
  }
  const stats: TerrainStats = { soilVertices: 0, rockVertices: 0, lastChunks: 0, lastMs: 0, firstMs: 0, firstWallMs: 0, firstApplyMs: 0, rebuilds: 0 };

  // ---------- Worker ----------
  let worker: Worker | null = null;
  let nextId = 1;
  let firstSent = 0;
  const pending = new Map<number, number>();
  function post(cells: Uint8Array | null, cut: CutSide | null, list: number[]): void {
    worker ??= new Worker(new URL('../worker/terrain.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<TerrainBuilt>) => receive(e.data);
    const id = nextId++;
    for (const k of list) chunks[k].want = id;
    pending.set(id, performance.now());
    if (!firstSent) firstSent = performance.now();
    const msg: TerrainBuild = { type: 'build', id, cells, cut: cut ? { nx: cut.nx, nz: cut.nz } : null, chunks: list };
    worker.postMessage(msg, cells ? [cells.buffer as ArrayBuffer] : []);
  }

  function ensureMaterials(): void {
    if (tex) return;
    tex = createTextures();
    soilMat = soilMaterial(tex, cutUniform, sideFill);
    rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0,
      bumpMap: tex.rockBump,
      bumpScale: ROCK_BUMP,
      envMapIntensity: 0.6,
    });
  }

  /** 잘려 나간 쪽 청크인가 */
  const hiddenBy = (c: Chunk, cut: CutSide | null) => {
    if (!cut) return false;
    const mid = (v0: number) => v0 + CHUNK / 2 - 0.5 - CUT_AT;
    return cut.nx * mid(c.x0) + cut.nz * mid(c.z0) < 0;
  };
  /** 단면에 붙어 남는 청크 (단면을 바꾸면 다시 만든다) */
  const touches = (c: Chunk, cut: CutSide | null) => {
    if (!cut || hiddenBy(c, cut)) return false;
    const edge = CUT_AT + 0.5;
    if (cut.nx) return cut.nx > 0 ? c.x0 === edge : c.x0 + CHUNK === edge;
    return cut.nz > 0 ? c.z0 === edge : c.z0 + CHUNK === edge;
  };

  function toMesh(data: MeshData, mat: THREE.Material, colors: Float32Array | null): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    if (colors) g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }

  function drop(m: THREE.Mesh | null): void {
    if (!m) return;
    group.remove(m);
    m.geometry.dispose();
  }

  /** 돌 꼭짓점 색: 회색 바탕에 얼룩, 드문 옅은 이끼빛 (sRGB로 정해 선형으로 바꾼다) */
  const rockColors = (data: MeshData): Float32Array => {
    const out = new Float32Array(data.positions.length);
    const c = new THREE.Color();
    const p = data.positions;
    for (let v = 0; v < p.length; v += 3) {
      const x = p[v] + CUT_AT;
      const y = p[v + 1];
      const z = p[v + 2] + CUT_AT;
      const k = 0.78 + 0.4 * valueNoise(x * 0.9, y * 0.9 + 5, z * 0.9);
      const lichen = Math.max(0, valueNoise(x * 0.45 + 7, y * 0.45, z * 0.45) - 0.62) * 2.2;
      const r = (112 * k) / 255;
      const g = (108 * k) / 255;
      const b = (100 * k) / 255;
      c.setRGB(r + (0.42 - r) * lichen, g + (0.47 - g) * lichen, b + (0.3 - b) * lichen, THREE.SRGBColorSpace);
      out[v] = c.r;
      out[v + 1] = c.g;
      out[v + 2] = c.b;
    }
    return out;
  };

  /** Worker가 만든 청크를 붙인다 */
  function attach(c: Chunk, soil: MeshData | null, rock: MeshData | null): void {
    drop(c.soil);
    drop(c.rock);
    c.soil = c.rock = null;
    c.cells = null;
    c.surf = null;
    if (soil) {
      c.soil = toMesh(soil, soilMat!, null);
      c.cells = soil.cells;
      c.surf = new THREE.BufferAttribute(new Uint8Array(soil.cells.length * 4), 4, true);
      c.surf.setUsage(THREE.DynamicDrawUsage);
      c.soil.geometry.setAttribute('surf', c.surf);
      group.add(c.soil);
    }
    if (rock) {
      c.rock = toMesh(rock, rockMat!, rockColors(rock));
      group.add(c.rock);
    }
    const hidden = hiddenBy(c, builtCut);
    if (c.soil) c.soil.visible = !hidden;
    if (c.rock) c.rock.visible = !hidden;
    if (synced && !hidden) paint(c, synced.cells, synced.values);
  }

  function receive(m: TerrainBuilt): void {
    const sent = pending.get(m.id) ?? performance.now();
    pending.delete(m.id);
    const first = lift === null;
    const t0 = performance.now();
    if (m.lift) lift = m.lift;
    ensureMaterials();
    let built = 0;
    for (const b of m.chunks) {
      const c = chunks[b.chunk];
      // 그 사이에 같은 청크를 다시 요청했으면 이 답은 낡았다
      if (c.want !== m.id) continue;
      attach(c, b.soil, b.rock);
      built++;
    }
    const now = performance.now();
    if (first) {
      stats.firstMs = m.fieldMs + m.chunkMs;
      stats.firstWallMs = now - firstSent;
      stats.firstApplyMs = now - t0;
    } else if (built) stats.rebuilds++;
    if (built) {
      stats.lastChunks = built;
      stats.lastMs = first ? m.fieldMs + m.chunkMs : now - sent;
    }
    count();
    if (first) for (const fn of readyFns.splice(0)) fn();
  }

  /** 땅 칸을 견줘 바뀐 칸 둘레의 청크를 고른다. 처음이면 모두. 바뀐 것이 없으면 null */
  function groundChanges(cells: Uint8Array): Set<Chunk> | null {
    const changed = new Set<Chunk>();
    const first = ground === null;
    if (!ground) ground = new Uint8Array(N);
    let any = first;
    for (let i = 0; i < N; i++) {
      const t = cells[i];
      const g = isGround(t) ? t : 0;
      if (g === ground[i]) continue;
      ground[i] = g;
      any = true;
      if (first) continue;
      const x = i % X;
      const z = ((i / X) | 0) % Z;
      for (const c of chunks)
        if (x + BLUR_REACH >= c.x0 - 1 && x - BLUR_REACH <= c.x0 + CHUNK && z + BLUR_REACH >= c.z0 - 1 && z - BLUR_REACH <= c.z0 + CHUNK) changed.add(c);
    }
    if (!any) return null;
    return first ? new Set(chunks) : changed;
  }

  /** 꼭짓점 둘레 칸 8개로 수분(흙 수분, 고인 물은 흠뻑), 이끼·클로버, 점토 비율을 정한다 */
  function paint(c: Chunk, T: Uint8Array, V: Uint8Array): void {
    if (!c.cells || !c.surf) return;
    const a = c.surf.array as Uint8Array;
    const cells = c.cells;
    let changed = false;
    for (let v = 0; v < cells.length; v++) {
      const base = cells[v];
      let wet = 0;
      let wn = 0;
      let moss = 0;
      let clover = 0;
      let clay = 0;
      let soil = 0;
      for (let k = 0; k < 8; k++) {
        const i = base + (k & 1) + (k & 2 ? XZ : 0) + (k & 4 ? X : 0);
        const t = T[i];
        if (t === Cell.SOIL) {
          wet += V[i];
          wn++;
          soil++;
        } else if (t === Cell.WATER) {
          wet += 255;
          wn++;
        } else if (t === Cell.MOSS) moss++;
        else if (t === Cell.CLOVER) clover++;
        else if (t === Cell.CLAY) clay++;
      }
      const o = v * 4;
      const w = wn ? (wet / wn) | 0 : 0;
      const m = moss * 128 > 255 ? 255 : moss * 128;
      const cl = clover * 128 > 255 ? 255 : clover * 128;
      const cy = clay + soil ? ((clay * 255) / (clay + soil)) | 0 : 0;
      if (a[o] !== w || a[o + 1] !== m || a[o + 2] !== cl || a[o + 3] !== cy) {
        a[o] = w;
        a[o + 1] = m;
        a[o + 2] = cl;
        a[o + 3] = cy;
        changed = true;
      }
    }
    if (changed) c.surf.needsUpdate = true;
  }

  function count(): void {
    stats.soilVertices = 0;
    stats.rockVertices = 0;
    for (const c of chunks) {
      if (c.soil?.visible) stats.soilVertices += c.soil.geometry.getAttribute('position').count;
      if (c.rock?.visible) stats.rockVertices += c.rock.geometry.getAttribute('position').count;
    }
  }

  return {
    setEnabled(on) {
      enabled = on;
      group.visible = on;
      synced = null;
    },
    ready: () => lift !== null,
    onReady(fn) {
      if (lift) fn();
      else readyFns.push(fn);
    },
    sync(snap, cut) {
      if (!enabled || (snap === synced && sameCut(cut, builtCut))) return;
      synced = snap;
      const T = snap.cells;
      const dirty = groundChanges(T) ?? new Set<Chunk>();
      // 땅이 바뀌었으면 칸을 복사해 보낸다 (Worker가 장을 다시 만든다)
      const cells = dirty.size ? new Uint8Array(T) : null;
      const cutChanged = !sameCut(cut, builtCut);
      if (cutChanged) {
        for (const c of chunks) if (touches(c, cut) || touches(c, builtCut)) dirty.add(c);
        builtCut = cut ? { nx: cut.nx, nz: cut.nz } : null;
        cutUniform.set(cut ? 1 : 0, cut && cut.nx ? 1 : 0, 0, 0);
      }
      const list: number[] = [];
      chunks.forEach((c, k) => {
        const hidden = hiddenBy(c, cut);
        if (dirty.has(c)) c.stale = true;
        if (!hidden && c.stale) {
          c.stale = false;
          list.push(k);
        }
        if (c.soil) c.soil.visible = !hidden;
        if (c.rock) c.rock.visible = !hidden;
        if (!hidden) paint(c, T, snap.values);
      });
      if (cells || list.length) post(cells, cut, list);
      if (cutChanged) count();
    },
    setNight(night) {
      sideFill.copy(fillColor).multiplyScalar(night);
    },
    lift(x, y, z) {
      if (!enabled || !lift) return 0;
      const c = z * X + x;
      return y > lift.top[c] ? lift.lift[c] : 0;
    },
    ground: (x, z) => (lift ? groundHeight(lift, x, z) : NaN),
    stats: () => stats,
  };
}
