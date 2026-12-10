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
/** 옆면 방향 (+x, −x, +z, −z) */
const SIDE_DX = [1, -1, 0, 0];
const SIDE_DZ = [0, 0, 1, -1];

export interface WaterLayer {
  material: THREE.Material;
  mesh: THREE.Mesh;
  /** 스냅샷 칸으로 열마다 목표 수면을 다시 정한다. 열의 덩어리에 들지 못한 고인 물 칸은 onLoose로 알린다 */
  setCells(T: Uint8Array, V: Uint8Array, onLoose: (x: number, y: number, z: number) => void): void;
  /** 매 프레임: 수면 높이를 목표 쪽으로 옮기고 잔물결 시간을 넘긴다 */
  update(now: number): void;
  /** 격자 열 (x, z)의 지금 그리는 수면 높이 (장면 y). 물이 없으면 NaN */
  level(x: number, z: number): number;
  /** 수면 모양 (품질) */
  setLook(look: WaterLook): void;
  /** 햇빛: 반사되는 하늘색과 빛무늬 밝기 */
  setDaylight(dl: number): void;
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

export function createWater(scene: THREE.Scene, clipPlanes: THREE.Plane[]): WaterLayer {
  const uniforms: WaterUniforms = { time: { value: 0 }, look: { value: 1 }, sky: { value: SKY_DAY.clone() }, sun: { value: 1 } };
  const time = uniforms.time;
  const material = rippleMaterial(clipPlanes, uniforms);
  const geometry = new THREE.BufferGeometry();
  const mesh = new THREE.Mesh(geometry, material);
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
  const corner = { h: 0, d: 0 };
  function cornerAt(c: number, cx: number, cz: number): void {
    const h0 = cur[c];
    let h = 0;
    let d = 0;
    let n = 0;
    for (let dz = -1; dz <= 0; dz++)
      for (let dx = -1; dx <= 0; dx++) {
        const x = cx + dx;
        const z = cz + dz;
        if (!inside(x, z)) continue;
        const k = colOf(x, z);
        if (!active[k] || Math.abs(cur[k] - h0) >= SMOOTH_STEP) continue;
        h += cur[k];
        d += cur[k] - bed[k];
        n++;
      }
    corner.h = h / n;
    corner.d = d / n;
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
    const k = Math.min(1, Math.max(0, depth / DEEP_AT));
    tint.copy(SHALLOW.color).lerp(DEEP.color, k);
    const c = v * 4;
    col[c] = tint.r;
    col[c + 1] = tint.g;
    col[c + 2] = tint.b;
    col[c + 3] = SHALLOW.alpha + (DEEP.alpha - SHALLOW.alpha) * k;
  }

  function build(): void {
    let need = 0;
    for (let c = 0; c < cols; c++) if (active[c]) need += 5;
    reserve(need);
    quads = 0;
    // 윗면 꼭짓점 높이·깊이: 순서 (x0,z0) (x1,z0) (x0,z1) (x1,z1)
    const ch = [0, 0, 0, 0];
    const cd = [0, 0, 0, 0];
    for (let z = 1; z <= W; z++)
      for (let x = 1; x <= W; x++) {
        const c = colOf(x, z);
        if (!active[c]) continue;
        const x0 = x - 0.5 - CENTER;
        const z0 = z - 0.5 - CENTER;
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
          if (Number.isNaN(bottom)) continue;
          const nx = x + SIDE_DX[s];
          const nz = z + SIDE_DZ[s];
          if (inside(nx, nz)) {
            const n = colOf(nx, nz);
            if (active[n]) {
              // 매끄럽게 이어진 이웃(꼭짓점을 같이 평균하는 높이 차)과 더 높은 이웃 쪽은 세우지 않는다
              if (cur[c] - cur[n] < SMOOTH_STEP) continue;
              bottom = Math.max(bottom, cur[n]);
            }
          }
          bottom = Math.min(bottom, cur[c]);
          // 그 옆의 두 꼭짓점 (바깥에서 볼 때 반시계가 되게 순서를 맞춘다)
          const [a, b] = s === 0 ? [3, 1] : s === 1 ? [0, 2] : s === 2 ? [2, 3] : [1, 0];
          const ax = x0 + (a & 1);
          const az = z0 + (a >> 1);
          const bx = x0 + (b & 1);
          const bz = z0 + (b >> 1);
          const depth = cur[c] - bed[c];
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
    setCells(T, V, onLoose) {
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
      return active[c] ? cur[c] : NaN;
    },
  };
}
