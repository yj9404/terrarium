/**
 * 고인 물 (SPEC 8절): 칸마다 상자를 그리지 않고, 열마다 수면 높이로 만든 매끄러운 수면 하나로 그린다.
 * - 열 (x, z)의 물 = 그 열에서 가장 긴 고인 물 덩어리 (같으면 아래 것). 윗면이 수면, 아랫면이 바닥이다.
 *   빗방울(스냅샷 표시값 255)은 세지 않는다. 덩어리에 들지 못한 고인 물 칸(잎 위에 맺힌 물 등)은 onLoose로 돌려줘 물방울로 그리게 한다.
 * - 화면의 수면 높이는 목표를 시간 상수 LEVEL_TAU로 천천히 따라간다. 물이 새로 생긴 열은 바닥에서 차오르고,
 *   마른 열은 바닥까지 가라앉은 뒤 사라진다. 칸이 생기고 없어질 때 수면이 튀지 않게 하려는 것.
 * - 목표 수면은 둘레 열과 평균해 웅덩이 윗겹이 들쭉날쭉해도 평평하게 둔다. 꼭짓점 높이는 그 꼭짓점을 둘러싼 열
 *   (높이 차가 SMOOTH_STEP보다 작은 것만)의 평균이라 칸 경계가 이어진다.
 * - 옆면은 드러난 쪽에만 세운다: 유리벽 쪽, 옆 칸이 땅이 아니고 물이 없거나 SMOOTH_STEP 넘게 낮은 쪽.
 * - 색은 깊이에 따라 얕으면 밝고 투명하게, 깊으면 짙고 덜 투명하게(정점 색·알파).
 *   잔물결은 프래그먼트 셰이더에서 윗면 법선과 밝기를 시간에 따라 흔들어 그린다 (정점은 움직이지 않는다).
 * - 품질(quality.ts)에 따라 수면 모양을 uniform으로 바꾼다 (다시 컴파일하지 않는다): 낮음은 평평, 보통은 잔물결,
 *   높음은 잔물결에 반사(보는 각이 눕을수록 하늘색이 비침)와 굴절 느낌(물결이 모은 빛무늬가 얕은 곳에 어른거림)을 더한다.
 * 수면을 고친 열이 있을 때만 지오메트리를 다시 채운다. 다 따라간 뒤에는 시간 uniform만 바뀐다.
 * - 단면 보기에서 웅덩이가 잘리면 남는 쪽 단면에 물 옆면을 세워 물의 단면이 보이게 한다.
 * 실사풍(품질 보통·높음, setRealistic):
 * - 매끄러운 지형(terrain.ts)의 지표 높이로 깊이를 잰다. 얕은 곳은 거의 투명해 바닥 흙이 비치고 깊을수록 어둡다.
 * - 물가: 물 열 둘레 한 칸까지 수면을 늘이고(물가 열) 거기서 깊이가 0이 되며 투명해진다. 지형보다 낮은 수면은 깊이 시험에
 *   가려지므로 수면이 매끄러운 비탈과 맞닿은 선이 물가가 된다 (칸 경계에서 수면이 떠 보이지 않는다).
 * - 재질은 MeshStandardMaterial: 잔물결 법선, 하늘 환경광 반사(보는 각이 눕을수록 세게, 프레넬), 빗방울이 떨어진 자리의 동심원 파문.
 */
import * as THREE from 'three';
import { Cell, TOP, X, idx, isGround } from '../sim/world';
import type { WaterLook } from './quality';
import { CENTER } from './scene';

/** 안쪽 열 수 (한 변) */
const W = X - 2;
/** 수면이 목표를 따라가는 시간 상수 (초) */
const LEVEL_TAU = 0.45;
/** 마른 열이 바닥에서 이만큼 안으로 가라앉으면 지운다 (칸) */
const GONE = 0.01;
/** 꼭짓점을 이웃 열과 평균할 때 받아들이는 높이 차 (칸). 이보다 차이 나면 단이 진 것으로 본다 */
const SMOOTH_STEP = 0.6;
/** 실사풍: 얕은 물을 지형만큼 내리면 이웃 열 수면이 1칸 가까이 어긋난다. 이만큼까지는 이어진 수면으로 잇고 안쪽 옆면을 세우지 않는다 */
const SMOOTH_STEP_REAL = 1.6;
/** 실사풍: 내려 그린 수면을 이웃 물 열보다 이만큼 넘게 낮지 않게 고른다 (칸, 반복 횟수). 깊은 열 옆 얕은 열이 단을 만들지 않게 */
const RELAX = { step: 0.5, passes: 4 };
/**
 * 실사풍 물가 열: 네 옆 중 이만큼 이상이 물 열이면 웅덩이 안의 열로 보고, 둘레 수면보다 낮아도 수면을 덮는다.
 * 웅덩이 안에서도 씨앗·이끼·클로버·낙엽 칸이 수면 높이를 차지한 열은 물 칸이 없어 물가 열이 된다.
 * 낮은 물가 열을 늘 비워 두면(물이 떠 보이지 않게 하는 규칙) 수면에 칸 크기 사각 구멍이 뚫려 바닥 지형이 비쳤다
 */
const ENCLOSED_SIDES = 3;
/** 목표 수면을 둘레 이 반경(열) 안 물 열과 평균한다 */
const SPREAD = 2;
/** 평균 낸 수면이 바닥보다 낮아지지 않게 두는 최소 깊이 (칸) */
const MIN_DEPTH = 0.15;
/** 깊이 색: 얕은 물(밝고 투명) → 이 깊이(칸)부터 깊은 물 색 */
const DEEP_AT = 3;
const SHALLOW = { color: new THREE.Color('#8fd6ea'), alpha: 0.42 };
const DEEP = { color: new THREE.Color('#215c98'), alpha: 0.82 };
/** 잔물결 기울기 세기와 밝기 흔들림 */
const RIPPLE_SLOPE = 0.14;
const RIPPLE_SHADE = 0.07;
/** 반사 (품질 높음): 늘 비치는 하늘 몫, 보는 각에 따라 더 비치는 몫, 반사가 강한 곳에서 더 불투명해지는 몫 */
const REFLECT = { base: 0.1, fresnel: 1.4, alpha: 0.5 };
/** 굴절 느낌 (품질 높음): 얕은 곳의 빛무늬 밝기 (햇빛에 비례) */
const CAUSTIC = 0.22;
/** 반사되는 하늘색: 한낮과 한밤 (CSS 하늘과 비슷하게) */
const SKY_DAY = new THREE.Color('#c4dfee');
const SKY_NIGHT = new THREE.Color('#1c2944');
/** 반짝임: 보통과 높음 (높음은 햇빛이 더 좁고 밝게 비친다) */
const SPECULAR = {
  1: { shininess: 70, color: new THREE.Color('#6f8ea6') },
  2: { shininess: 140, color: new THREE.Color('#c9dcea') },
} as const;
/** 실사풍 물: 얕은 색·깊은 색 (sRGB), 깊이 상수(칸, 알파가 1 − e^(−깊이/이 값)), 최대 불투명도, 깊은 색이 되는 깊이, 잔물결 기울기 */
const REAL = { shallow: new THREE.Color('#41695f'), deep: new THREE.Color('#0d2422'), depth: 0.95, alpha: 0.9, deepAt: 2.5, slope: 0.06 };
/** 실사풍 반사: 정면에서 비치는 몫(F0), 프레넬 거듭제곱, 반사 세기 */
const REAL_REFLECT = { f0: 0.06, power: 4, gain: 0.9 };
/** 파문: 동시에 그리는 최대 수, 퍼지는 빠르기(칸/초), 사는 시간(초), 물결 간격(라디안/칸), 높이 */
const RINGS = { max: 12, speed: 1.6, life: 2.4, freq: 13, amp: 0.035 };
/** 실사풍: 이 깊이(칸)보다 얕은 물은 매끄러운 바닥이 깎인 만큼 수면을 내린다 (span 칸에 걸쳐 줄인다) */
const SINK = { deep: 2.5, span: 1.5 };
/** 단면(과 실사풍 유리벽)에 세우는 물 옆면을 안쪽으로 이만큼 들인다 (지형 면과 겹쳐 깜박이지 않게 지형이 앞에 온다) */
const CUT_INSET = 0.02;
/** 실사풍 단면·유리벽 쪽 면의 색 깊이 (칸): 물을 옆으로 길게 꿰뚫어 보는 면이라 수심과 상관없이 이만큼 짙게 칠한다 */
const CUT_LOOK_DEPTH = 1.5;
/** 옆면 방향 (+x, −x, +z, −z) */
const SIDE_DX = [1, -1, 0, 0];
const SIDE_DZ = [0, 0, 1, -1];

export interface WaterLayer {
  material: THREE.Material;
  /** 복셀·실사풍 물 재질 (단면을 켜고 끌 때 다시 컴파일한다) */
  materials: THREE.Material[];
  mesh: THREE.Mesh;
  /** 스냅샷 칸으로 열마다 목표 수면을 다시 정한다. 열의 덩어리에 들지 못한 고인 물 칸은 onLoose로 알린다 */
  setCells(T: Uint8Array, V: Uint8Array, onLoose: (x: number, y: number, z: number) => void, cut?: WaterCut | null): void;
  /** 매 프레임: 수면 높이를 목표 쪽으로 옮기고 잔물결 시간을 넘긴다 */
  update(now: number): void;
  /** 격자 열 (x, z)의 지금 그리는 수면 높이 (장면 y). 물이 없으면 NaN */
  level(x: number, z: number): number;
  /** 수면 모양 (품질) */
  setLook(look: WaterLook): void;
  /** 햇빛: 반사되는 하늘색과 빛무늬 밝기 */
  setDaylight(dl: number): void;
  /** 실사풍 물을 켜고 끈다. ground는 열의 매끄러운 지표 높이 (장면 y) */
  setRealistic(on: boolean, ground: ((x: number, z: number) => number) | null): void;
}

/** 단면: 장면에서 nx·x + nz·z ≥ 0인 쪽이 남는다 */
export interface WaterCut {
  nx: number;
  nz: number;
}

const RIPPLE_GLSL = /* glsl */ `
uniform float uWaterTime;
uniform float uWaterLook;
uniform vec3 uWaterSky;
uniform float uWaterSun;
// 물결이 빛을 모은 무늬: 두 겹 일렁임의 곱이 0에 가까운 곳이 밝은 실선이 된다
float waterCaustic(vec2 p, float t) {
  vec2 q = p * 1.7;
  float a = sin(q.x + sin(q.y * 1.3 + t * 0.9) * 1.2 + t * 0.7);
  float b = sin(q.y * 1.1 + sin(q.x * 0.9 - t * 0.8) * 1.3 - t * 0.6);
  return pow(1.0 - abs(a * b), 8.0);
}
varying vec2 vWaterXZ;
varying float vWaterUp;
// 세 방향 물결: x는 높이(−1~1 남짓), yz는 xz 기울기
vec3 waterWave(vec2 p, float t) {
  vec3 w = vec3(0.0);
  vec2 d1 = vec2(0.8, 0.6);
  vec2 d2 = vec2(-0.5, 0.87);
  vec2 d3 = vec2(0.6, -0.8);
  float a1 = dot(p, d1) * 2.1 + t * 1.5;
  float a2 = dot(p, d2) * 2.9 + t * 2.0;
  float a3 = dot(p, d3) * 4.3 - t * 2.7;
  w.x = sin(a1) * 0.5 + sin(a2) * 0.35 + sin(a3) * 0.15;
  w.yz = d1 * cos(a1) * 0.5 * 2.1 + d2 * cos(a2) * 0.35 * 2.9 + d3 * cos(a3) * 0.15 * 4.3;
  return w;
}
`;

interface WaterUniforms {
  time: { value: number };
  look: { value: number };
  sky: { value: THREE.Color };
  sun: { value: number };
}

function rippleMaterial(clipPlanes: THREE.Plane[], u: WaterUniforms): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    shininess: 70,
    specular: new THREE.Color('#6f8ea6'),
    clippingPlanes: clipPlanes,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWaterTime = u.time;
    s.uniforms.uWaterLook = u.look;
    s.uniforms.uWaterSky = u.sky;
    s.uniforms.uWaterSun = u.sun;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vWaterXZ;
varying float vWaterUp;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
vWaterUp = objectNormal.y;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${RIPPLE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 wave = waterWave(vWaterXZ, uWaterTime);
if (vWaterUp > 0.5 && uWaterLook > 0.5) diffuseColor.rgb *= 1.0 + ${RIPPLE_SHADE.toFixed(3)} * wave.x;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (vWaterUp > 0.5 && uWaterLook > 0.5) {
  vec3 wn = normalize(vec3(-wave.y * ${RIPPLE_SLOPE.toFixed(3)}, 1.0, -wave.z * ${RIPPLE_SLOPE.toFixed(3)}));
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (vWaterUp > 0.5 && uWaterLook > 1.5) {
  // 굴절 느낌: 얕아서 바닥이 비치는 곳일수록 빛무늬가 보인다
  outgoingLight += waterCaustic(vWaterXZ, uWaterTime) * ${CAUSTIC.toFixed(3)} * uWaterSun * (1.0 - diffuseColor.a);
  // 반사: 수면을 눕혀 볼수록(프레넬) 하늘색이 비치고 덜 투명해진다. geometryViewDir은 lights_fragment_begin이 정한다
  float fres = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 3.0);
  float refl = clamp(${REFLECT.base.toFixed(3)} + fres * ${REFLECT.fresnel.toFixed(3)}, 0.0, 1.0);
  outgoingLight = mix(outgoingLight, uWaterSky, refl);
  diffuseColor.a = mix(diffuseColor.a, 1.0, refl * ${REFLECT.alpha.toFixed(3)});
}
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'water-ripple';
  return m;
}

interface RealUniforms extends WaterUniforms {
  rings: { value: THREE.Vector4[] };
}

/** 실사풍 물 재질: 잔물결·파문 법선, 환경광 반사(프레넬), 깊이 색 (정점 색·알파) */
function realMaterial(clipPlanes: THREE.Plane[], u: RealUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 0.05,
    metalness: 0,
    clippingPlanes: clipPlanes,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWaterTime = u.time;
    s.uniforms.uWaterLook = u.look;
    s.uniforms.uWaterSky = u.sky;
    s.uniforms.uWaterSun = u.sun;
    s.uniforms.uRings = u.rings;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vWaterXZ;
varying float vWaterUp;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
vWaterUp = objectNormal.y;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${RIPPLE_GLSL}
uniform vec4 uRings[${RINGS.max}];
// 파문 기울기 (xz): 링마다 퍼지는 물결 한 줄기
vec2 waterRings(vec2 p, float t) {
  vec2 g = vec2(0.0);
  for (int k = 0; k < ${RINGS.max}; k++) {
    vec4 r = uRings[k];
    float age = t - r.z;
    if (age < 0.0 || age > ${RINGS.life.toFixed(2)}) continue;
    vec2 d = p - r.xy;
    float dist = length(d) + 1e-4;
    float x = dist - age * ${RINGS.speed.toFixed(2)};
    float env = exp(-x * x * 5.0) * (1.0 - age / ${RINGS.life.toFixed(2)}) * r.w;
    g += d / dist * cos(x * ${RINGS.freq.toFixed(1)}) * env * ${(RINGS.freq * RINGS.amp).toFixed(3)};
  }
  return g;
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (vWaterUp > 0.5) {
  vec3 wave = waterWave(vWaterXZ, uWaterTime);
  vec2 slope = wave.yz * ${REAL.slope.toFixed(3)} + waterRings(vWaterXZ, uWaterTime);
  normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x, 1.0, -slope.y)), 0.0)).xyz);
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (vWaterUp > 0.5) {
  float wFres = ${REAL_REFLECT.f0.toFixed(3)} + ${(1 - REAL_REFLECT.f0).toFixed(3)} * pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), ${REAL_REFLECT.power.toFixed(1)});
  #ifdef USE_ENVMAP
  outgoingLight = mix(outgoingLight, radiance * ${REAL_REFLECT.gain.toFixed(2)}, wFres);
  #else
  outgoingLight = mix(outgoingLight, uWaterSky, wFres);
  #endif
  // 반사가 센 곳은 덜 비친다
  diffuseColor.a = mix(diffuseColor.a, 1.0, wFres * 0.8);
  if (uWaterLook > 1.5) outgoingLight += waterCaustic(vWaterXZ, uWaterTime) * ${CAUSTIC.toFixed(3)} * uWaterSun * (1.0 - diffuseColor.a);
}
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'water-real';
  return m;
}

export function createWater(scene: THREE.Scene, clipPlanes: THREE.Plane[]): WaterLayer {
  const rings = Array.from({ length: RINGS.max }, () => new THREE.Vector4(0, 0, -1e6, 0));
  const uniforms: RealUniforms = { time: { value: 0 }, look: { value: 1 }, sky: { value: SKY_DAY.clone() }, sun: { value: 1 }, rings: { value: rings } };
  const time = uniforms.time;
  const material = rippleMaterial(clipPlanes, uniforms);
  const realMat = realMaterial(clipPlanes, uniforms);
  let realistic = false;
  let groundAt: ((x: number, z: number) => number) | null = null;
  let cut: WaterCut | null = null;
  let ringNext = 0;
  const geometry = new THREE.BufferGeometry();
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, material);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const cols = W * W;
  /** 목표 수면과 바닥 (장면 y), 목표에 물이 있는지 */
  const top = new Float32Array(cols);
  const bed = new Float32Array(cols);
  const has = new Uint8Array(cols);
  /** 지금 그리는 수면, 그리는 중인 열 */
  const cur = new Float32Array(cols);
  const active = new Uint8Array(cols);
  /** 옆면 아래 끝 (장면 y). 그쪽이 막혔으면(땅) NaN */
  const skirt = new Float32Array(cols * 4).fill(NaN);
  /** 스냅샷 칸에서 고른 덩어리의 윗칸·아랫칸 y (없으면 −1) */
  const rawTop = new Int16Array(cols);
  const rawBot = new Int16Array(cols);
  /** 열마다 수면 위에서 떨어지는 가장 낮은 빗방울 y (없으면 0). 다음 스냅샷에 사라졌으면 수면에 떨어진 것이다 */
  const fall = new Int16Array(cols);
  /** 실사풍: 열의 매끄러운 지표 높이, 물가 열 (물 열에 맞닿은 마른 열)인지 */
  const gnd = new Float32Array(cols);
  /** 그리는 수면 높이: cur에 실사풍이면 얕은 물을 매끄러운 바닥만큼 내린 것 */
  const lv = new Float32Array(cols);
  const shore = new Uint8Array(cols);
  let dirty = false;
  let last = 0;

  // 정점 버퍼: 모자라면 두 배로
  let cap = 0;
  let pos = new Float32Array(0);
  let nor = new Float32Array(0);
  let col = new Float32Array(0);
  let index = new Uint32Array(0);
  function reserve(quads: number): void {
    if (quads <= cap) return;
    // 바꿔 끼우는 버퍼의 GPU 쪽을 놓아준다 (다음 그리기 때 새 버퍼로 다시 올라간다)
    if (cap > 0) geometry.dispose();
    cap = Math.max(256, cap * 2, quads);
    pos = new Float32Array(cap * 12);
    nor = new Float32Array(cap * 12);
    col = new Float32Array(cap * 16);
    index = new Uint32Array(cap * 6);
    for (let q = 0; q < cap; q++) index.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
  }

  const colOf = (x: number, z: number) => (z - 1) * W + (x - 1);
  const inside = (x: number, z: number) => x >= 1 && x <= W && z >= 1 && z <= W;

  /** 열 c 둘레(꼭짓점 (cx, cz) 를 공유하는 네 열) 중 c와 높이가 비슷한 열의 평균 수면과 깊이 */
  const corner = { h: 0, d: 0, g: 0 };
  const smoothStep = (): number => (realistic ? SMOOTH_STEP_REAL : SMOOTH_STEP);

  function cornerAt(c: number, cx: number, cz: number, h0 = lv[c]): void {
    let h = 0;
    let d = 0;
    let n = 0;
    for (let dz = -1; dz <= 0; dz++)
      for (let dx = -1; dx <= 0; dx++) {
        const x = cx + dx;
        const z = cz + dz;
        if (!inside(x, z)) continue;
        const k = colOf(x, z);
        if (!active[k] || Math.abs(lv[k] - h0) >= smoothStep()) continue;
        h += lv[k];
        d += lv[k] - bed[k];
        n++;
      }
    corner.h = n ? h / n : h0;
    corner.d = n ? d / n : 0;
    if (realistic) {
      // 깊이는 꼭짓점 둘레 열의 매끄러운 지표로 잰다 (물가에서 0이 되게)
      let g = 0;
      let m = 0;
      for (let dz = -1; dz <= 0; dz++)
        for (let dx = -1; dx <= 0; dx++) {
          if (!inside(cx + dx, cz + dz)) continue;
          g += gnd[colOf(cx + dx, cz + dz)];
          m++;
        }
      corner.g = g / m;
      corner.d = corner.h - corner.g;
    }
  }

  let quads = 0;
  const tint = new THREE.Color();
  function vertex(v: number, x: number, y: number, z: number, nx: number, nz: number, depth: number): void {
    const o = v * 3;
    pos[o] = x;
    pos[o + 1] = y;
    pos[o + 2] = z;
    nor[o] = nx;
    nor[o + 1] = nx === 0 && nz === 0 ? 1 : 0;
    nor[o + 2] = nz;
    const c = v * 4;
    if (realistic) {
      // 얕으면 거의 투명(바닥 흙이 비친다), 깊을수록 어둡고 불투명하다. 물가(깊이 0 이하)는 완전히 투명
      const d = Math.max(0, depth);
      tint.copy(REAL.shallow).lerp(REAL.deep, Math.min(1, d / REAL.deepAt));
      col[c] = tint.r;
      col[c + 1] = tint.g;
      col[c + 2] = tint.b;
      col[c + 3] = REAL.alpha * (1 - Math.exp(-d / REAL.depth));
      return;
    }
    const k = Math.min(1, Math.max(0, depth / DEEP_AT));
    tint.copy(SHALLOW.color).lerp(DEEP.color, k);
    col[c] = tint.r;
    col[c + 1] = tint.g;
    col[c + 2] = tint.b;
    col[c + 3] = SHALLOW.alpha + (DEEP.alpha - SHALLOW.alpha) * k;
  }

  /** 단면에 붙어 남는 열 줄과 그 열들의 단면 쪽 옆면 번호. x, z 중 하나는 −1 (그 축 전체) */
  function cutSide(): { x: number; z: number; side: number } | null {
    if (!cut) return null;
    const mid = Math.round(CENTER + 0.5);
    if (cut.nx > 0) return { x: mid, z: -1, side: 1 };
    if (cut.nx < 0) return { x: mid - 1, z: -1, side: 0 };
    if (cut.nz > 0) return { x: -1, z: mid, side: 3 };
    if (cut.nz < 0) return { x: -1, z: mid - 1, side: 2 };
    return null;
  }

  /** 물가 열: 물이 없고 둘레 8칸에 물 열이 있는 열 */
  function markShore(): void {
    shore.fill(0);
    for (let z = 1; z <= W; z++)
      for (let x = 1; x <= W; x++) {
        if (!active[colOf(x, z)]) continue;
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!inside(x + dx, z + dz)) continue;
            const n = colOf(x + dx, z + dz);
            if (!active[n]) shore[n] = 1;
          }
      }
  }

  /** 열 (x, z)의 네 옆 중 물 열 수 */
  function wetSides(x: number, z: number): number {
    let n = 0;
    for (let s = 0; s < 4; s++) {
      const nx = x + SIDE_DX[s];
      const nz = z + SIDE_DZ[s];
      if (inside(nx, nz) && active[colOf(nx, nz)]) n++;
    }
    return n;
  }

  /** 물가 열의 수면: 맞닿은 물 열 중 가장 높은 수면으로 늘이고, 꼭짓점은 물 열과 같은 규칙으로 평균한다 */
  function shoreQuad(c: number, x: number, z: number, x0: number, z0: number): void {
    let h0 = -Infinity;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!inside(x + dx, z + dz)) continue;
        const n = colOf(x + dx, z + dz);
        if (active[n] && lv[n] > h0) h0 = lv[n];
      }
    // 맞닿은 물보다 높은 땅이면(늘 그렇다) 깊이 시험이 가린다. 둘레보다 낮은 마른 열이면 늘이지 않는다 (물이 떠 보인다).
    // 다만 물에 둘러싸인 열은 웅덩이 안이라 덮는다 (ENCLOSED_SIDES)
    if (gnd[c] < h0 - SMOOTH_STEP && wetSides(x, z) < ENCLOSED_SIDES) return;
    const v = quads * 4;
    for (let k = 0; k < 4; k++) {
      cornerAt(c, x + (k & 1), z + (k >> 1), h0);
      vertex(v + k, x0 + (k & 1), corner.h, z0 + (k >> 1), 0, 0, corner.d);
    }
    quads++;
  }

  function build(): void {
    let need = 0;
    for (let c = 0; c < cols; c++) {
      lv[c] = cur[c];
      if (!realistic || !active[c]) continue;
      // 매끄러운 지형은 물 밑 칸 윗면보다 낮게 깎인다. 얕은 물은 그만큼 같이 내려 지형 위에 떠 보이지 않게 한다
      const k = Math.min(1, Math.max(0, (SINK.deep - (cur[c] - bed[c])) / SINK.span));
      lv[c] += Math.min(0, gnd[c] - bed[c]) * k;
    }
    if (realistic) {
      for (let pass = 0; pass < RELAX.passes; pass++)
        for (let z = 1; z <= W; z++)
          for (let x = 1; x <= W; x++) {
            const c = colOf(x, z);
            if (!active[c] || lv[c] >= cur[c]) continue;
            for (let s = 0; s < 4; s++) {
              const nx = x + SIDE_DX[s];
              const nz = z + SIDE_DZ[s];
              if (!inside(nx, nz)) continue;
              const n = colOf(nx, nz);
              if (active[n]) lv[c] = Math.max(lv[c], Math.min(cur[c], lv[n] - RELAX.step));
            }
          }
      markShore();
    }
    for (let c = 0; c < cols; c++) if (active[c]) need += 5;
    else if (shore[c]) need++;
    reserve(need);
    const cs = cutSide();
    quads = 0;
    // 윗면 꼭짓점 높이·깊이: 순서 (x0,z0) (x1,z0) (x0,z1) (x1,z1)
    const ch = [0, 0, 0, 0];
    const cd = [0, 0, 0, 0];
    for (let z = 1; z <= W; z++)
      for (let x = 1; x <= W; x++) {
        const c = colOf(x, z);
        const x0 = x - 0.5 - CENTER;
        const z0 = z - 0.5 - CENTER;
        if (!active[c]) {
          if (shore[c]) shoreQuad(c, x, z, x0, z0);
          continue;
        }
        for (let k = 0; k < 4; k++) {
          cornerAt(c, x + (k & 1), z + (k >> 1));
          ch[k] = corner.h;
          cd[k] = corner.d;
        }
        let v = quads * 4;
        vertex(v, x0, ch[0], z0, 0, 0, cd[0]);
        vertex(v + 1, x0 + 1, ch[1], z0, 0, 0, cd[1]);
        vertex(v + 2, x0, ch[2], z0 + 1, 0, 0, cd[2]);
        vertex(v + 3, x0 + 1, ch[3], z0 + 1, 0, 0, cd[3]);
        quads++;
        // 옆면: 드러난 쪽만. 위 끝은 윗면 꼭짓점과 같은 높이라 틈이 없다
        for (let s = 0; s < 4; s++) {
          let bottom = skirt[c * 4 + s];
          // 단면에 붙은 쪽: 잘려 나간 이웃과 상관없이 바닥까지 세운다 (실사풍은 매끄러운 바닥보다 조금 더 아래까지, 넘친 곳은 지형이 가린다)
          const onCut = cs !== null && cs.side === s && (cs.x < 0 ? z === cs.z : x === cs.x);
          if (onCut) bottom = realistic ? Math.min(bed[c], gnd[c]) - 0.3 : bed[c];
          else if (Number.isNaN(bottom)) continue;
          const nx = x + SIDE_DX[s];
          const nz = z + SIDE_DZ[s];
          // 실사풍 유리벽 쪽: 매끄러운 지형의 벽 면과 같은 면이라 단면처럼 안으로 들이고 바닥 아래까지 세운다
          const wall = realistic && !inside(nx, nz);
          if (wall) bottom = Math.min(bottom, gnd[c]) - 0.3;
          if (!onCut && inside(nx, nz)) {
            const n = colOf(nx, nz);
            // 실사풍: 마른 비탈 쪽으로는 옆면을 세우지 않는다 (매끄러운 지형이 대신 보인다)
            if (realistic && !active[n]) continue;
            if (active[n]) {
              // 매끄럽게 이어진 이웃(꼭짓점을 같이 평균하는 높이 차)과 더 높은 이웃 쪽은 세우지 않는다
              if (lv[c] - lv[n] < smoothStep()) continue;
              bottom = Math.max(bottom, lv[n]);
            }
          }
          bottom = Math.min(bottom, lv[c]);
          // 그 옆의 두 꼭짓점 (바깥에서 볼 때 반시계가 되게 순서를 맞춘다)
          const [a, b] = s === 0 ? [3, 1] : s === 1 ? [0, 2] : s === 2 ? [2, 3] : [1, 0];
          const inset = onCut || wall ? CUT_INSET : 0;
          const ax = x0 + (a & 1) - SIDE_DX[s] * inset;
          const az = z0 + (a >> 1) - SIDE_DZ[s] * inset;
          const bx = x0 + (b & 1) - SIDE_DX[s] * inset;
          const bz = z0 + (b >> 1) - SIDE_DZ[s] * inset;
          // 실사풍 얕은 물은 칸 바닥보다 내려 그려 lv − bed가 0 이하일 수 있다. 단면·벽 면은 그래도 물로 보여야 한다
          const depth = realistic && (onCut || wall) ? CUT_LOOK_DEPTH : lv[c] - bed[c];
          v = quads * 4;
          const sx = SIDE_DX[s];
          const sz = SIDE_DZ[s];
          vertex(v, ax, ch[a], az, sx, sz, depth);
          vertex(v + 1, bx, ch[b], bz, sx, sz, depth);
          vertex(v + 2, ax, bottom, az, sx, sz, depth);
          vertex(v + 3, bx, bottom, bz, sx, sz, depth);
          quads++;
        }
      }
    geometry.setDrawRange(0, quads * 6);
    for (const name of ['position', 'normal', 'color'] as const) {
      const a = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!a) continue;
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, quads * 4) * a.itemSize);
      a.needsUpdate = true;
    }
  }

  return {
    material,
    materials: [material, realMat],
    mesh,
    setLook(look) {
      uniforms.look.value = look;
      const sp = SPECULAR[look === 2 ? 2 : 1];
      material.shininess = sp.shininess;
      material.specular.copy(sp.color);
    },
    setDaylight(dl) {
      uniforms.sun.value = dl;
      uniforms.sky.value.copy(SKY_NIGHT).lerp(SKY_DAY, dl);
    },
    setRealistic(on, ground) {
      groundAt = ground;
      if (on === realistic) return;
      realistic = on;
      mesh.material = on ? realMat : material;
      dirty = true;
    },
    setCells(T, V, onLoose, cutNow = null) {
      if ((cutNow?.nx ?? 0) !== (cut?.nx ?? 0) || (cutNow?.nz ?? 0) !== (cut?.nz ?? 0)) {
        cut = cutNow ? { nx: cutNow.nx, nz: cutNow.nz } : null;
        dirty = true;
      }
      if (realistic && groundAt) for (let z = 1; z <= W; z++) for (let x = 1; x <= W; x++) gnd[colOf(x, z)] = groundAt(x, z);
      for (let z = 1; z <= W; z++)
        for (let x = 1; x <= W; x++) {
          const c = colOf(x, z);
          // 아래에서 위로 고인 물 덩어리를 훑어 가장 긴 것을 고른다 (같으면 아래 것)
          let bestBot = 0;
          let bestTop = -1;
          let runBot = 0;
          let runs = 0;
          let inRun = false;
          for (let y = 1; y <= TOP; y++) {
            const i = idx(x, y, z);
            const pooled = T[i] === Cell.WATER && V[i] !== 255;
            if (pooled && !inRun) {
              runBot = y;
              runs++;
            }
            inRun = pooled;
            if (pooled && y - runBot > bestTop - bestBot) {
              bestBot = runBot;
              bestTop = y;
            }
          }
          if (runs > 1)
            for (let y = 1; y <= TOP; y++) {
              const i = idx(x, y, z);
              if (T[i] === Cell.WATER && V[i] !== 255 && (y < bestBot || y > bestTop)) onLoose(x, y, z);
            }
          rawTop[c] = bestTop;
          rawBot[c] = bestBot;
          // 빗방울이 수면에 떨어졌으면 (지난번 수면 위에 있던 가장 낮은 방울이 사라졌으면) 파문을 남긴다
          let f = 0;
          if (bestTop >= 0)
            for (let y = bestTop + 1; y <= TOP; y++) {
              const i = idx(x, y, z);
              if (T[i] === Cell.WATER && V[i] === 255) {
                f = y;
                break;
              }
            }
          if (realistic && fall[c] > 0 && active[c] && (f === 0 || f > fall[c])) {
            rings[ringNext].set(x - CENTER, z - CENTER, last / 1000, 0.7 + Math.random() * 0.3);
            ringNext = (ringNext + 1) % RINGS.max;
          }
          fall[c] = f;
        }
      for (let z = 1; z <= W; z++)
        for (let x = 1; x <= W; x++) {
          const c = colOf(x, z);
          const bestTop = rawTop[c];
          const bestBot = rawBot[c];
          if (bestTop < 0) {
            if (has[c]) {
              has[c] = 0;
              dirty = true;
            }
            continue;
          }
          // 목표 수면: 둘레 SPREAD 안, 윗면 차이가 한 칸 이하인 물 열의 평균. 웅덩이 윗겹 물 칸이 틱마다 옆으로
          // 옮겨 다녀 열마다 한 칸씩 들쭉날쭉한 것을 평평한 수면 하나로 편다 (차이가 더 큰 단은 그대로 둔다)
          let sum = 0;
          let n = 0;
          for (let dz = -SPREAD; dz <= SPREAD; dz++)
            for (let dx = -SPREAD; dx <= SPREAD; dx++) {
              if (!inside(x + dx, z + dz)) continue;
              const r = rawTop[colOf(x + dx, z + dz)];
              if (r >= 0 && Math.abs(r - bestTop) <= 1) {
                sum += r;
                n++;
              }
            }
          const b = bestBot - 0.5;
          const t = Math.max(b + MIN_DEPTH, sum / n + 0.5);
          if (!active[c] || b > cur[c] + 0.5 || t < bed[c] - 0.5) {
            // 새로 생겼거나 전혀 다른 높이의 덩어리로 바뀌었으면 바닥에서 차오른다
            active[c] = 1;
            cur[c] = b;
          }
          has[c] = 1;
          top[c] = t;
          bed[c] = b;
          dirty = true;
          // 옆면 아래 끝: 유리벽이면 바닥까지, 옆 칸이 땅이면 막힘, 아니면 옆 열을 내려가 처음 만나는 땅·물 윗면까지
          for (let s = 0; s < 4; s++) {
            const nx = x + SIDE_DX[s];
            const nz = z + SIDE_DZ[s];
            let bottom = b;
            if (inside(nx, nz)) {
              if (isGround(T[idx(nx, bestTop, nz)])) bottom = NaN;
              else
                for (let y = bestTop - 1; y >= bestBot; y--) {
                  const t2 = T[idx(nx, y, nz)];
                  if (isGround(t2) || t2 === Cell.WATER) {
                    bottom = y + 0.5;
                    break;
                  }
                }
            }
            skirt[c * 4 + s] = bottom;
          }
        }
    },
    update(now) {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      time.value = now / 1000;
      const k = 1 - Math.exp(-dt / LEVEL_TAU);
      for (let c = 0; c < cols; c++) {
        if (!active[c]) continue;
        const goal = has[c] ? top[c] : bed[c];
        const d = goal - cur[c];
        if (Math.abs(d) > 1e-4) {
          cur[c] += d * k;
          dirty = true;
        } else cur[c] = goal;
        if (!has[c] && cur[c] - bed[c] < GONE) {
          active[c] = 0;
          dirty = true;
        }
      }
      if (dirty) {
        build();
        dirty = false;
      }
    },
    level(x, z) {
      if (!inside(x, z)) return NaN;
      const c = colOf(x, z);
      return active[c] ? lv[c] : NaN;
    },
  };
}
