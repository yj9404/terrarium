/**
 * 실사풍(품질 보통·높음) 식물·버섯·낙엽 그리기. voxels.ts가 칸을 훑으며 실사풍일 때만 여기 레이어에 넣는다.
 * - 이끼·클로버: 가까이(칸이 화면에서 충분히 클 때, 눈높이 포함)만 쿠션·세 잎 모델. 멀리서는 지형 메시의 색만 보인다.
 * - 줄기: 칸마다 원통 한 토막. 열마다 정한 방향으로 높이에 따라 휘는 선 위 두 점(칸 아래·위)에 끝을 맞춰 이으면
 *   휜 줄기가 된다. 잎은 그 휜 줄기 자리에서 잎 칸 쪽으로 뻗는다.
 * - 바람: 정점 셰이더가 시간과 (줄기 밑동부터의 높이)로 흔든다. 인스턴스는 스냅샷 때만 다시 채우고 프레임마다 건드리지 않는다.
 *   같은 줄기의 토막·잎·꽃은 같은 위상과 이어지는 높이를 받아 마디가 벌어지지 않는다.
 * - 꽃: 처음 보인 뒤 흐른 틱으로 봉오리 → 활짝, 남은 개화 일수(표시값, 마지막 하루만 줄어든다)로 시듦 → 마름.
 */
import * as THREE from 'three';
import { Cell, idx } from '../sim/world';
import { Instances } from './instances';
import { FLOWER_COLORS } from './models';
import {
  FLOWER_STAGES,
  brownMushroom3d,
  cloverPatch3d,
  deadLeaf3d,
  fernBundle3d,
  flowerHead3d,
  glowMushroom3d,
  grassBlade,
  mossCushions,
  redMushroom3d,
  seed3d,
  stemSegment,
  succRosette3d,
} from './plant-models';
import { CENTER } from './scene';
import { hash } from './textures';

const TAU = Math.PI * 2;
/**
 * 바람: 흔들림 폭 = amp × h^1.5 (h는 줄기 밑동부터의 높이, 칸). 열 칸짜리 풀 꼭대기가 약 0.2칸 흔들린다.
 * speed는 주된 흔들림의 각속도 (rad/s)
 */
const WIND = { amp: 0.0065, speed: 1.3 };
/** 줄기 휨: 높이 h에서 옆으로 비킨 거리 = per × (min + 해시) × h^pow (칸). 열 칸이면 0.1~0.4칸 */
const BEND = { per: 0.006, min: 0.4, pow: 1.6 };
/** 줄기 굵기 (반지름, 칸): 밑동 base에서 높이마다 taper씩 가늘어지되 tip 아래로는 안 내려간다 */
const STEM_R = { base: 0.07, taper: 0.0028, tip: 0.035 };
/** 꽃이 처음 보인 뒤 이 틱까지 봉오리, half까지 벌어지는 중, 그 뒤 활짝 (하루 600틱) */
const BLOOM = { bud: 60, half: 150 };
/** 남은 개화 일수(마지막 하루만 1 아래로 내려온다)가 wilt 아래면 시듦, dry 아래면 마름 */
const WILT = { wilt: 0.6, dry: 0.25 };
/** 낙엽 더미 칸에 쌓는 잎 높이 (칸 바닥에서) */
const PILE = [0.15, 0.45, 0.75];
/** 단계 순서: flowerHead3d와 같다 */
const STAGE = { bud: 0, opening: 1, open: 2, wilting: 3, dry: 4 } as const;

export interface Flora {
  /** 바람 셰이더·버섯 빛을 포함한 재질 (단면 자르기 면을 같이 쓴다) */
  materials: THREE.Material[];
  /** 빛나는 버섯 재질: voxels.ts가 밤 밝기를 같이 맞춘다 */
  glow: THREE.MeshLambertMaterial;
  moss: Instances;
  clover: Instances;
  fern: Instances;
  succ: Instances;
  leaf: Instances;
  /** 스냅샷마다: 처음부터 채운다 (tick은 꽃 피는 단계용) */
  begin(tick: number): void;
  end(): void;
  /** 이끼·클로버 모델을 보일지 (가까이서만) */
  showDetail(on: boolean): void;
  /** 매 프레임: 바람 시간 */
  update(now: number): void;
  /** 꽃 칸 i가 지금 어느 단계인지 기록한다. 복셀 화면에서도 불러 처음 보인 때를 이어 둔다 */
  flowerStage(i: number, v: number): number;
  stem(T: Uint8Array, x: number, y: number, z: number, yb: number): void;
  /** 잎: (sx, sy, sz)는 붙은 줄기 칸 (없으면 sx < 0), y0은 잎이 붙는 높이 (장면 y) */
  pushLeaf(T: Uint8Array, x: number, y: number, z: number, y0: number, sx: number, sy: number, sz: number): void;
  flower(T: Uint8Array, x: number, y: number, z: number, yb: number, palette: number, stage: number): void;
  litter(x: number, y: number, z: number, yb: number, buried: boolean): void;
  seed(x: number, y: number, z: number, yb: number): void;
  fung(x: number, y: number, z: number, yb: number): void;
  glowShroom(x: number, y: number, z: number, yb: number): void;
}

/** 줄기 열 (x, z)의 흔들림 위상 */
const phase = (x: number, z: number) => hash(x, 2.5, z) * TAU;

/** 줄기 열 (x, z)가 높이 h(줄기 밑동부터, 칸)에서 옆으로 비킨 거리 → out [dx, dz] */
function lean(x: number, z: number, h: number, out: number[]): void {
  const a = hash(x, 0.5, z) * TAU;
  const c = BEND.per * (BEND.min + hash(x, 1.5, z)) * Math.pow(Math.max(0, h), BEND.pow);
  out[0] = Math.sin(a) * c;
  out[1] = Math.cos(a) * c;
}

/** 줄기 칸 (x, y, z)가 속한 줄기 기둥의 맨 아래 칸 y */
function stemBase(T: Uint8Array, x: number, y: number, z: number): number {
  let b = y;
  while (b > 1 && T[idx(x, b - 1, z)] === Cell.STEM) b--;
  return b;
}

/** 바람에 흔들리게 셰이더를 고친다: 정점의 흔들림 높이 = 인스턴스 줄기 높이(aSway.x) + 모델 안 무게(swayW) */
function addWind(mat: THREE.Material, uniforms: { uTime: { value: number }; uWind: { value: number } }): void {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float swayW;
attribute vec2 aSway;
uniform float uTime;
uniform float uWind;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float hh = max(aSway.x + swayW, 0.0);
  float ph = aSway.y;
  float amp = uWind * hh * sqrt(hh);
  vec2 sw = amp * vec2(sin(uTime * ${WIND.speed.toFixed(2)} + ph) + 0.35 * sin(uTime * 3.1 + ph * 1.7), 0.6 * sin(uTime * 1.05 + ph * 2.3));
#ifdef USE_INSTANCING
  // 장면(인스턴스 밖) 기준으로 옆으로 민다: 인스턴스의 회전·크기·기울기를 되돌려 모델 좌표에 더한다
  transformed += inverse(mat3(instanceMatrix)) * vec3(sw.x, 0.0, sw.y);
#endif
}`,
      );
  };
  // 바람 셰이더를 쓰는 재질끼리만 프로그램을 같이 쓰게
  mat.customProgramCacheKey = () => 'wind';
}

export function createFlora(scene: THREE.Scene, clipPlanes: THREE.Plane[]): Flora {
  const uniforms = { uTime: { value: 0 }, uWind: { value: WIND.amp } };
  // 잎·꽃잎·낙엽은 한 겹 판이라 양면으로 그린다 (Lambert는 뒷면 법선을 뒤집어 비춘다)
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clipPlanes });
  const wind = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clipPlanes });
  addWind(wind, uniforms);
  const windDepth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, clippingPlanes: clipPlanes });
  addWind(windDepth, uniforms);
  const glow = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clipPlanes, emissive: '#3fcf9a' });

  /** 바람에 흔들리는 레이어: 인스턴스마다 [줄기 높이, 위상] */
  const swaying = (geo: THREE.BufferGeometry, colored: boolean) => new Instances(scene, geo, wind, colored).attribute('aSway', 2).depth(windDepth);
  const moss = new Instances(scene, mossCushions(), solid, true);
  const clover = new Instances(scene, cloverPatch3d(), solid, true);
  const stem = swaying(stemSegment(), false);
  const leaf = swaying(grassBlade(), true);
  const fern = swaying(fernBundle3d(), true);
  const succ = new Instances(scene, succRosette3d(), solid, true);
  const flowers: Instances[] = [];
  for (let p = 0; p < FLOWER_COLORS.length; p++) for (let s = 0; s < FLOWER_STAGES; s++) flowers.push(swaying(flowerHead3d(p, s), false));
  const red = new Instances(scene, redMushroom3d(), solid, false);
  const brown = new Instances(scene, brownMushroom3d(), solid, false);
  const glowing = new Instances(scene, glowMushroom3d(), glow, false);
  const dead = [0, 1, 2].map((p) => new Instances(scene, deadLeaf3d(p), solid, false));
  const seeds = new Instances(scene, seed3d(), solid, false);
  const all = [moss, clover, stem, leaf, fern, succ, ...flowers, red, brown, glowing, ...dead, seeds];
  // 그림자 맵 (품질 높음): 서 있는 것은 드리우고 받는다. 바닥에 깔린 것(이끼·클로버·낙엽·씨앗)은 받기만
  for (const l of all) l.shadow(false, true);
  for (const l of [stem, leaf, fern, succ, ...flowers, red, brown, glowing]) l.shadow(true, true);

  /** 꽃 칸 → 처음 보인 틱. 처음 그릴 때 이미 핀 꽃은 활짝 핀 것으로 둔다 */
  let seen = new Map<number, number>();
  let next = new Map<number, number>();
  let first = true;
  let tick = 0;
  const o0 = [0, 0];
  const o1 = [0, 0];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  return {
    materials: [solid, wind, windDepth, glow],
    glow,
    moss,
    clover,
    fern,
    succ,
    leaf,
    begin(t) {
      tick = t;
      next.clear();
      for (const l of all) l.begin();
    },
    end() {
      for (const l of all) l.end();
      [seen, next] = [next, seen];
      first = false;
    },
    showDetail(on) {
      moss.visible = on;
      clover.visible = on;
    },
    update(now) {
      uniforms.uTime.value = now / 1000;
    },
    flowerStage(i, v) {
      let t0 = seen.get(i);
      if (t0 === undefined) t0 = first ? -Infinity : tick;
      next.set(i, t0);
      if (v < WILT.dry) return STAGE.dry;
      if (v < WILT.wilt) return STAGE.wilting;
      const age = tick - t0;
      return age < BLOOM.bud ? STAGE.bud : age < BLOOM.half ? STAGE.opening : STAGE.open;
    },
    stem(T, x, y, z, yb) {
      const h0 = y - stemBase(T, x, y, z);
      lean(x, z, h0, o0);
      lean(x, z, h0 + 1, o1);
      const r = Math.max(STEM_R.tip, STEM_R.base - STEM_R.taper * (h0 + 0.5));
      // 아래 끝은 (o0, yb), 위 끝은 (o1, yb + 1): y축 열을 기울여 두 점을 잇는다
      m.set(r, o1[0] - o0[0], 0, x - CENTER + o0[0], 0, 1, 0, yb, 0, o1[1] - o0[1], r, z - CENTER + o0[1], 0, 0, 0, 1);
      stem.pushMatrix(m);
      stem.set('aSway', h0, phase(x, z));
    },
    pushLeaf(T, x, y, z, y0, sx, sy, sz) {
      const wx = x - CENTER;
      const wz = z - CENTER;
      if (sx < 0) {
        leaf.push(wx, y0, wz, hash(x, y, z + 1.9) * TAU, 1.1);
        leaf.set('aSway', 0.5, hash(x, y + 0.7, z) * TAU);
        return;
      }
      // 줄기 밑동 칸 바닥에서 잎이 붙는 높이까지 (줄기 열의 높이 차 lift는 y0에 이미 들어 있어 칸 수로 센다)
      const h = y - stemBase(T, sx, sy, sz) + 0.45;
      lean(sx, sz, h, o0);
      const px = sx - CENTER + o0[0];
      const pz = sz - CENTER + o0[1];
      const dx = wx - px;
      const dz = wz - pz;
      const d = Math.hypot(dx, dz);
      // 잎마다 방향·길이를 조금씩 흐트러 줄기마다 같은 꼴로 반복돼 보이지 않게
      const yaw = (d > 1e-3 ? Math.atan2(dx, dz) : hash(x, y, z + 1.9) * TAU) + (hash(x + 4.1, y, z) - 0.5) * 0.6;
      const len = Math.min(1.7, Math.max(0.9, 0.75 + 0.6 * d)) * (0.85 + 0.3 * hash(x, y + 6.3, z));
      leaf.push(px, y0, pz, yaw, len);
      leaf.set('aSway', h, phase(sx, sz));
    },
    flower(T, x, y, z, yb, palette, stage) {
      const below = T[idx(x, y - 1, z)] === Cell.STEM;
      const h0 = below ? y - stemBase(T, x, y - 1, z) : 0;
      lean(x, z, h0, o0);
      const l = flowers[palette * FLOWER_STAGES + stage];
      l.push(x - CENTER + o0[0], yb, z - CENTER + o0[1], hash(x + 1.7, y, z) * TAU, 1);
      l.set('aSway', h0, phase(x, z));
    },
    litter(x, y, z, yb, buried) {
      // 더미 칸은 높이를 달리한 잎 석 장, 맨 위 낙엽은 한두 장. 조금씩 기울여 겹친 틈이 보이게
      const n = buried ? PILE.length : hash(x, y + 9.1, z) > 0.5 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const h = (a: number) => hash(x + k * 3.7 + a, y, z + k * 1.3);
        const lay = dead[Math.floor(h(5.3) * 3)];
        const dy = buried ? PILE[k] : 0.02 + k * 0.05;
        p.set(x - CENTER + (h(1.1) - 0.5) * 0.4, yb + dy, z - CENTER + (h(2.2) - 0.5) * 0.4);
        e.set((h(3.3) - 0.5) * 0.5, h(4.4) * TAU, (h(6.6) - 0.5) * 0.5, 'YXZ');
        const sc = 0.85 + 0.35 * h(7.7);
        lay.pushMatrix(m.compose(p, q.setFromEuler(e), s.set(sc, sc, sc)));
      }
    },
    seed(x, y, z, yb) {
      seeds.push(x - CENTER, yb, z - CENTER, hash(x, y + 3.7, z) * TAU);
    },
    fung(x, y, z, yb) {
      // 복셀 화면과 같은 세 가지: 붉은 버섯 / 붉은 버섯 + 작은 갈색 버섯 / 갈색 버섯 두 개
      const wx = x - CENTER;
      const wz = z - CENTER;
      const h = hash(x + 0.7, y, z + 4.1);
      const yaw = hash(x, y + 2.9, z) * TAU;
      if (h < 0.6) {
        red.push(wx, yb, wz, yaw, 0.85 + 0.35 * hash(x + 8.3, y, z));
        if (h < 0.25) brown.push(wx + Math.sin(yaw) * 0.42, yb, wz + Math.cos(yaw) * 0.42, -yaw, 0.9);
      } else {
        brown.push(wx - Math.sin(yaw) * 0.15, yb, wz - Math.cos(yaw) * 0.15, yaw, 1.15);
        brown.push(wx + Math.sin(yaw) * 0.25, yb, wz + Math.cos(yaw) * 0.25, yaw + 2, 0.85);
      }
    },
    glowShroom(x, y, z, yb) {
      glowing.push(x - CENTER, yb, z - CENTER, hash(x, y + 2.9, z) * TAU, 0.9 + 0.3 * hash(x + 8.3, y, z));
    },
  };
}
