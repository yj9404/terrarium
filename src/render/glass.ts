/**
 * 실사풍 유리 결로 (품질 보통·높음). 유리 상자 안쪽에 김과 물방울을 한 장의 셰이더로 그린다.
 * - 김 세기는 dew.ts가 시뮬레이션 습도와 유리 온도로 정한다. 위쪽(천장 가까이)이 더 뿌옇고, 넓은 얼룩으로 고르지 않게 낀다.
 * - 맺힌 물방울은 격자 칸마다 하나씩 해시로 자리·크기를 정한다 (두 겹). 김이 짙을수록 많고 크다. 물방울 안은 김이 걷혀 맑다.
 * - 김이 짙으면 가끔 물방울이 벽을 타고 흘러내린다 (멈칫거리며). 지나간 자리는 닦인 자국(벽마다 한 장의 텍스처)으로 남고
 *   시간이 지나면 다시 흐려진다. 흘러내리는 방울은 땅이나 수면에 닿으면 사라진다.
 * - 천장: 시뮬레이션이 맨 윗줄에 결로 비를 만든 열(스냅샷 rain)마다 그 자리 물방울이 떨어져 없어지고, 다시 천천히 맺힌다.
 * 좌표: 벽은 (가로, 높이), 천장은 (x, z)를 격자 칸 단위로 쓴다 (칸 경계가 정수, 가로·x·z는 0~64).
 * 색 주의: 김 색은 sRGB로 정해 선형으로 바꾼다. 톤 매핑은 하지 않는다 (흰 김이 회색으로 눌리지 않게).
 */
import * as THREE from 'three';
import { Cell, TOP, X, Z, idx, isGround } from '../sim/world';
import type { Snapshot } from '../worker/protocol';
import { fogLevel, humidityLevel, startWarmth, warmGlass } from './dew';
import { CENTER } from './scene';

/** 유리 안쪽 면: 벽은 상자 유리(scene.ts)보다 아주 조금 안쪽 */
const HALF = (X - 1.8) / 2 - 0.01;
const BOTTOM = 0.5;
const HEIGHT = TOP + 0.4;
/** 벽 가로 좌표 범위 (칸 단위, 텍스처를 이 폭에 펼친다) */
const SPAN = X;
/** 닦인 자국 텍스처: 벽 하나에 가로 × 세로 텍셀. 네 벽을 세로로 쌓는다 */
const TRAIL = { w: 256, h: 128 };
/** 닦인 자국이 다시 흐려지는 시간 상수 (초, 김이 1일 때. 김이 옅으면 더 느리다) 와 텍스처를 고치는 간격 (ms) */
const REFOG = { tau: 9, interval: 100 };
/** 흘러내리는 물방울: 동시에 최대 수, 김이 이보다 짙을 때 생긴다, 초당 생기는 수(김 1에서), 반지름·빠르기 범위 */
const RUN = { max: 8, from: 0.45, rate: 0.9, rMin: 0.16, rMax: 0.3, vMin: 0.7, vMax: 2.2 };
/** 천장 물방울: 다 맺히는 데 걸리는 틱, 가장 큰 반지름 (칸), 물방울이 보이는 칸 비율 (나머지 칸은 떨어진 뒤에만 잠깐 보인다) */
const BEAD = { growTicks: 300, radius: 0.34, share: 0.3 };
/**
 * 천장은 위에서 내려다보면 장면 전체를 덮으므로 김을 벽 위쪽의 이 비율만큼만 낀다.
 * 맺힌 물방울도 벽의 이 비율만큼만 (천장은 결로 비 물방울이 따로 있다)
 */
const CEILING = { fog: 0.22, beads: 0.35 };
/** 김 색 (sRGB)과 밤 색조 */
const FOG_COLOR = new THREE.Color('#ebf5f7');
const NIGHT_TINT = new THREE.Color('#5d7099');
/** 보이는 김이 목표를 따라가는 시간 상수 (초) */
const FOG_EASE = 1.2;
/**
 * 뚜껑이 열려 있을 때 (시뮬레이션은 습도를 조금씩 내보내지만 낮에는 증발이 따라와 김이 거의 그대로라 화면에서 더 걷는다):
 * - clear: 김 목표를 이만큼 덜어 낸다. top: 위쪽(입구 가까이)은 이만큼 더 걷힌다
 * - ease: 열린 정도가 따라가는 시간 상수(초). fogEase: 열린 동안 김이 걷히는 쪽으로 따라가는 시간 상수(초, 평소보다 빠르다)
 * - beads: 맺힌 물방울 크기를 이만큼 줄인다. refog: 닦인 자국이 다시 흐려지는 빠르기 배율
 */
const LID = { clear: 0.55, top: 0.5, ease: 3, fogEase: 0.45, beads: 0.45, refog: 0.35 };

const VERT = /* glsl */ `
attribute vec2 aUV;
attribute float aFace;
varying vec2 vUV;
varying float vFace;
#include <clipping_planes_pars_vertex>
void main() {
  vUV = aUV;
  vFace = aFace;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <clipping_planes_vertex>
}
`;

const FRAG = /* glsl */ `
#define DROPS ${RUN.max}
uniform float uFog;
uniform float uBeadScale;
uniform float uLid;
uniform float uLidGap;
uniform vec3 uLight;
uniform sampler2D uTrail;
uniform sampler2D uBeads;
uniform vec4 uDrops[DROPS];
varying vec2 vUV;
varying float vFace;
#include <clipping_planes_pars_fragment>

float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float gNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// 맺힌 물방울 한 겹: 칸(cell)마다 dens 확률로 하나. x = 방울 안(가장자리 부드럽게), yz = 중심에서의 자리(반지름 1)
vec3 gBeads(vec2 p, float cell, float dens, float rad, float seed) {
  vec2 g = p / cell;
  vec2 id = floor(g);
  if (gHash(id + seed) > dens) return vec3(0.0);
  vec2 c = vec2(gHash(id + seed + 7.1), gHash(id + seed + 3.7)) * 0.5 + 0.25;
  float r = (0.09 + 0.16 * pow(gHash(id + seed + 1.3), 2.0)) * rad;
  vec2 d = (fract(g) - c) / r;
  return vec3(1.0 - smoothstep(0.75, 1.0, length(d)), d);
}

void main() {
  #include <clipping_planes_fragment>
  bool ceil = vFace > 3.5;
  // 천장(뚜껑 안쪽)은 뚜껑이 미끄러져 열린 −x 쪽에는 없다
  if (ceil && vUV.x < ${(CENTER + 0.5 - HALF).toFixed(3)} + uLidGap) discard;
  float h = ceil ? 1.0 : clamp(vUV.y / ${HEIGHT.toFixed(2)}, 0.0, 1.0);
  // 위쪽이 더 뿌옇다
  float prof = ceil ? ${CEILING.fog.toFixed(2)} : mix(0.06, 1.0, smoothstep(0.15, 1.0, h));
  float blot = gNoise(vUV * 0.16 + vFace * 13.0) * 0.7 + gNoise(vUV * 0.6 - vFace * 7.0) * 0.3;
  float fog = clamp(uFog * prof * (0.55 + 0.9 * blot), 0.0, 1.0);
  // 뚜껑이 열려 있으면 입구 가까운 위쪽부터 더 걷힌다
  fog *= 1.0 - uLid * ${LID.top.toFixed(2)} * smoothstep(0.35, 1.0, h);
  if (!ceil) {
    float v = (vFace + clamp(h, 0.004, 0.996)) / 4.0;
    fog *= 1.0 - texture2D(uTrail, vec2(vUV.x / ${SPAN.toFixed(1)}, v)).r;
  }
  // 맺힌 물방울: 김이 짙을수록 많고 크다 (닦인 자국에는 없다)
  float dens = smoothstep(0.06, 0.65, fog / prof * (ceil ? 1.0 : prof)) * (ceil ? ${CEILING.beads.toFixed(2)} : 1.0);
  vec3 b = gBeads(vUV, 0.45, dens * 0.6, 0.7 + 0.8 * fog, vFace * 31.0);
  vec3 b2 = gBeads(vUV + 17.0, 1.2, dens * 0.4, 0.6 + 0.9 * fog, vFace * 17.0 + 5.0);
  if (b2.x > b.x) b = b2;
  // 흘러내리는 물방울: 세로로 조금 길다
  for (int k = 0; k < DROPS; k++) {
    vec4 d = uDrops[k];
    if (abs(d.x - vFace) > 0.5) continue;
    vec2 q = (vUV - d.yz) / vec2(d.w, d.w * 1.3);
    float m = 1.0 - smoothstep(0.75, 1.0, length(q));
    if (m > b.x) b = vec3(m, q);
  }
  // 천장: 칸마다 한 방울. 결로 비가 떨어진 칸은 작아졌다가 다시 맺힌다
  if (ceil) {
    vec2 id = floor(vUV);
    float s = texture2D(uBeads, (id + 0.5) / vec2(${X.toFixed(1)}, ${Z.toFixed(1)})).r * uBeadScale;
    if (s > 0.02) {
      vec2 c = 0.5 + (vec2(gHash(id + 2.3), gHash(id + 9.1)) - 0.5) * 0.3;
      vec2 q = (fract(vUV) - c) / (${BEAD.radius.toFixed(2)} * s);
      float m = 1.0 - smoothstep(0.75, 1.0, length(q));
      if (m > b.x) b = vec3(m, q);
    }
  }
  float inDrop = b.x;
  float rim = smoothstep(0.5, 0.95, length(b.yz)) * inDrop;
  float hl = (1.0 - smoothstep(0.0, 0.32, length(b.yz - vec2(-0.3, 0.38)))) * inDrop;
  vec3 col = uLight;
  float a = fog * 0.42;
  // 방울 안은 김이 걷혀 맑고, 가장자리는 어둡게 굴절되며, 위쪽에 하이라이트가 맺힌다
  a = mix(a, 0.05, inDrop);
  col = mix(col, uLight * vec3(0.32, 0.4, 0.44), rim * 0.85);
  a += rim * 0.3;
  col = mix(col, uLight * 1.25, hl);
  a += hl * 0.5;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}
`;

export interface Condensation {
  setVisible(on: boolean): void;
  /** 스냅샷마다: 습도·시각으로 김 세기를, 결로 비로 천장 물방울을, 땅 높이로 흘러내리는 방울이 멈출 곳을 정한다 */
  setSnapshot(snap: Snapshot): void;
  /** 햇빛 (0~1): 김과 물방울의 밝기 */
  setDaylight(dl: number): void;
  /** 매 프레임: 흘러내리는 물방울을 옮기고 닦인 자국을 다시 흐리게 한다 */
  update(now: number): void;
  /** 지금 보이는 김 세기 (개발용 표시) */
  fog(): number;
  /** 개발용(bench): 김 세기를 습도와 상관없이 고정한다. null이면 습도를 따른다 */
  forceFog(v: number | null): void;
  /** 뚜껑: 열려 있는지와 입구가 열린 폭 (칸, −x 쪽 벽부터) */
  setLid(open: boolean, gap: number): void;
}

interface RunDrop {
  face: number;
  u: number;
  v: number;
  r: number;
  speed: number;
  phase: number;
  stop: number;
}

/** 0~1 해시 (자리마다 고정) */
const hash = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export function createCondensation(scene: THREE.Scene, clipPlanes: THREE.Plane[]): Condensation {
  // ---------- 면: 벽 넷(+z, −z, +x, −x)과 천장 ----------
  const pos: number[] = [];
  const uv: number[] = [];
  const face: number[] = [];
  const index: number[] = [];
  const top = BOTTOM + HEIGHT;
  const quad = (f: number, corners: number[][], uvs: number[][]) => {
    const o = pos.length / 3;
    for (let k = 0; k < 4; k++) {
      pos.push(...corners[k]);
      uv.push(...uvs[k]);
      face.push(f);
    }
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const lo = CENTER + 0.5 - HALF;
  const hi = CENTER + 0.5 + HALF;
  const wallUv = [
    [lo, 0],
    [hi, 0],
    [hi, HEIGHT],
    [lo, HEIGHT],
  ];
  quad(0, [[-HALF, BOTTOM, HALF], [HALF, BOTTOM, HALF], [HALF, top, HALF], [-HALF, top, HALF]], wallUv);
  quad(1, [[-HALF, BOTTOM, -HALF], [HALF, BOTTOM, -HALF], [HALF, top, -HALF], [-HALF, top, -HALF]], wallUv);
  quad(2, [[HALF, BOTTOM, -HALF], [HALF, BOTTOM, HALF], [HALF, top, HALF], [HALF, top, -HALF]], wallUv);
  quad(3, [[-HALF, BOTTOM, -HALF], [-HALF, BOTTOM, HALF], [-HALF, top, HALF], [-HALF, top, -HALF]], wallUv);
  quad(4, [[-HALF, top, -HALF], [HALF, top, -HALF], [HALF, top, HALF], [-HALF, top, HALF]], [
    [lo, lo],
    [hi, lo],
    [hi, hi],
    [lo, hi],
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1));
  geo.setIndex(index);

  // ---------- 텍스처: 닦인 자국 (네 벽), 천장 물방울 크기 ----------
  const trailF = new Float32Array(TRAIL.w * TRAIL.h * 4);
  const trail = new THREE.DataTexture(new Uint8Array(trailF.length), TRAIL.w, TRAIL.h * 4, THREE.RedFormat);
  trail.magFilter = trail.minFilter = THREE.LinearFilter;
  trail.needsUpdate = true;
  const beadData = new Uint8Array(X * Z);
  const beads = new THREE.DataTexture(beadData, X, Z, THREE.RedFormat);
  beads.magFilter = beads.minFilter = THREE.NearestFilter;
  beads.needsUpdate = true;

  const light = FOG_COLOR.clone();
  const drops = Array.from({ length: RUN.max }, () => new THREE.Vector4(-10, 0, 0, 1));
  const uniforms = {
    uFog: { value: 0 },
    uBeadScale: { value: 0 },
    uLid: { value: 0 },
    uLidGap: { value: 0 },
    uLight: { value: light },
    uTrail: { value: trail },
    uBeads: { value: beads },
    uDrops: { value: drops },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    clipping: true,
    toneMapped: false,
  });
  material.clippingPlanes = clipPlanes;
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);

  // ---------- 상태 ----------
  let warm = -1;
  let warmTick = 0;
  let target = 0;
  let shown = 0;
  let forced: number | null = null;
  let last = 0;
  let lastRefog = 0;
  let trailLive = false;
  let lidOpen = false;
  /** 뚜껑이 열린 정도 (0~1, 열면 LID.ease로 따라간다) */
  let lid = 0;
  /** 습도로 정한 물방울 크기 (뚜껑으로 줄이기 전) */
  let beadScale = 0;
  const running: RunDrop[] = [];
  /** 천장 칸마다 마지막으로 물방울이 떨어진 틱 (처음에는 제각각 맺히는 중) */
  const release = new Float64Array(X * Z);
  const beadMax = new Float32Array(X * Z);
  for (let c = 0; c < X * Z; c++) beadMax[c] = hash(c, 5) < BEAD.share ? 0.45 + 0.55 * hash(c, 3) : 0;
  let beadTick = NaN;
  /** 벽 가로 칸마다 흘러내리는 방울이 멈출 높이 (벽 v 좌표): 그 칸 열의 땅·물 윗면 */
  const stopAt = new Float32Array(4 * X);

  function wallColumn(f: number, u: number): number {
    const k = Math.min(X - 2, Math.max(1, Math.floor(u)));
    return f * X + k;
  }

  function measureGround(T: Uint8Array): void {
    for (let f = 0; f < 4; f++)
      for (let k = 1; k < X - 1; k++) {
        const x = f === 2 ? X - 2 : f === 3 ? 1 : k;
        const z = f === 0 ? Z - 2 : f === 1 ? 1 : k;
        let y = TOP;
        while (y > 0) {
          const t = T[idx(x, y, z)];
          if (isGround(t) || t === Cell.WATER) break;
          y--;
        }
        stopAt[f * X + k] = y + 0.5 - BOTTOM;
      }
  }

  /** 흘러내린 자리 (가로 u, 높이 v0 → v1)를 닦는다 */
  function wipe(f: number, u: number, v0: number, v1: number, r: number): void {
    const tu = (u / SPAN) * TRAIL.w;
    const half = Math.max(1, (r / SPAN) * TRAIL.w * 0.9);
    const a = Math.max(0, Math.floor((Math.min(v0, v1) / HEIGHT) * TRAIL.h));
    const b = Math.min(TRAIL.h - 1, Math.ceil((Math.max(v0, v1) / HEIGHT) * TRAIL.h));
    const c0 = Math.max(0, Math.floor(tu - half));
    const c1 = Math.min(TRAIL.w - 1, Math.ceil(tu + half));
    for (let row = a; row <= b; row++) {
      const o = (f * TRAIL.h + row) * TRAIL.w;
      for (let col = c0; col <= c1; col++) {
        const k = 1 - Math.abs(col + 0.5 - tu) / (half + 0.5);
        if (k > trailF[o + col]) trailF[o + col] = k;
      }
    }
    trailLive = true;
  }

  function refog(now: number): void {
    if (!trailLive || now - lastRefog < REFOG.interval) return;
    const dt = Math.min(1, (now - lastRefog) / 1000);
    lastRefog = now;
    const keep = Math.exp((-dt * (0.3 + shown) * (1 - LID.refog * lid)) / REFOG.tau);
    const out = trail.image.data as Uint8Array;
    let live = false;
    for (let i = 0; i < trailF.length; i++) {
      let v = trailF[i];
      if (v === 0) continue;
      v *= keep;
      if (v < 0.01) v = 0;
      else live = true;
      trailF[i] = v;
      out[i] = (v * 255) | 0;
    }
    trailLive = live;
    trail.needsUpdate = true;
  }

  function spawn(): void {
    const f = Math.floor(Math.random() * 4);
    const u = 2 + Math.random() * (SPAN - 4);
    const v = HEIGHT * (0.6 + Math.random() * 0.35);
    const stop = stopAt[wallColumn(f, u)] + 0.15;
    if (v - stop < 2) return;
    running.push({
      face: f,
      u,
      v,
      r: RUN.rMin + Math.random() * (RUN.rMax - RUN.rMin),
      speed: RUN.vMin + Math.random() * (RUN.vMax - RUN.vMin),
      phase: Math.random() * 6.28,
      stop,
    });
  }

  function moveDrops(now: number, dt: number): void {
    // 김이 짙을 때만 가끔 생긴다
    if (shown > RUN.from && running.length < RUN.max && Math.random() < (shown - RUN.from) * RUN.rate * dt * 2) spawn();
    const t = now / 1000;
    for (let k = running.length - 1; k >= 0; k--) {
      const d = running[k];
      // 멈칫거리며 내려간다: 빠를 때와 거의 멈춘 때가 번갈아 온다
      const go = 0.15 + 1.3 * Math.max(0, Math.sin(t * 2.1 + d.phase)) ** 2;
      const v1 = Math.max(d.stop, d.v - d.speed * go * dt);
      const u1 = d.u + Math.sin(d.v * 1.3 + d.phase) * 0.01;
      wipe(d.face, u1, d.v + d.r, v1, d.r);
      d.v = v1;
      d.u = u1;
      d.r = Math.max(RUN.rMin * 0.7, d.r * (1 - dt * 0.015));
      if (v1 <= d.stop) running.splice(k, 1);
    }
    for (let k = 0; k < RUN.max; k++) {
      const d = running[k];
      if (d) drops[k].set(d.face, d.u, d.v, d.r);
      else drops[k].x = -10;
    }
  }

  function updateBeads(tick: number, rain: Uint16Array): void {
    if (Number.isNaN(beadTick)) for (let c = 0; c < X * Z; c++) release[c] = tick - hash(c, 7) * BEAD.growTicks * 1.5;
    beadTick = tick;
    for (const c of rain) release[c] = tick;
    for (let c = 0; c < X * Z; c++) {
      const age = tick - release[c];
      const g = Math.min(1, Math.max(0, age / BEAD.growTicks));
      // 물방울이 없는 칸도 결로 비가 떨어지면 잠깐(다시 맺히기 시작하는 동안) 작은 물방울이 보인다
      const m = beadMax[c] || (age < BEAD.growTicks * 0.2 ? 0.5 * (1 - age / (BEAD.growTicks * 0.2)) : 0);
      beadData[c] = (Math.max(g * g, beadMax[c] ? 0 : 1) * m * 255) | 0;
    }
    beads.needsUpdate = true;
  }

  return {
    setVisible(on) {
      mesh.visible = on;
    },
    setSnapshot(snap) {
      warm = warm < 0 ? startWarmth(snap.tick) : warmGlass(warm, warmTick, snap.tick);
      warmTick = snap.tick;
      target = fogLevel(snap.humidity, warm);
      beadScale = Math.max(target, Math.min(1, Math.max(0, (humidityLevel(snap.humidity) - 0.3) / 0.6)));
      if (!mesh.visible) return;
      measureGround(snap.cells);
      updateBeads(snap.tick, snap.rain);
    },
    setDaylight(dl) {
      const lit = Math.min(1, Math.max(0, dl / 0.5));
      light.copy(FOG_COLOR).lerp(NIGHT_TINT, 1 - lit).multiplyScalar(0.16 + 0.84 * lit);
    },
    update(now) {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      lid += ((lidOpen ? 1 : 0) - lid) * (1 - Math.exp(-dt / LID.ease));
      const goal = target * (1 - LID.clear * lid);
      // 열린 동안 걷히는 쪽은 평소보다 빨리 따라간다
      const ease = lid > 0.05 && goal < shown ? FOG_EASE + (LID.fogEase - FOG_EASE) * lid : FOG_EASE;
      shown = forced ?? shown + (goal - shown) * (1 - Math.exp(-dt / ease));
      uniforms.uFog.value = shown;
      uniforms.uLid.value = lid;
      uniforms.uBeadScale.value = beadScale * (1 - LID.beads * lid);
      if (!mesh.visible) return;
      moveDrops(now, dt);
      refog(now);
    },
    fog: () => shown,
    forceFog(v) {
      forced = v;
    },
    setLid(open, gap) {
      lidOpen = open;
      uniforms.uLidGap.value = gap;
    },
  };
}
