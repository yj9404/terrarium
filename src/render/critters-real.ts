/**
 * 실사풍 생물 레이어 (품질 보통·높음). critters.ts가 개체마다 몸 행렬과 걸음 상태를 정해 여기에 넘긴다.
 * - 쥐며느리·거미: 다리·더듬이·말기는 정점 셰이더(rig.ts). CPU는 개체마다 행렬 하나와 aRig 하나만 쓴다
 * - 가까운 개체(화면에서 칸이 DETAIL_PX 이상)는 다리·세부가 있는 모델, 먼 개체는 단순한 몸 (LOD)
 * - 달팽이 눈자루는 따로 그려 움츠리고, 지나간 자리에 은빛 점액 자국을 남겨 SLIME.life초 동안 옅어지게 한다
 * - 지렁이는 고리 마디를 경로를 따라 늘어놓는다 (critters.ts가 마디 자리를 정한다)
 */
import * as THREE from 'three';
import { BUG_LEN, BUG_SECTION, CLITELLUM, WORM_BAND, WORM_RINGS, WORM_SKIN, pillBug, slimeSpot, snail, SNAIL_HEAD, snailStalks, spider, wormRing, type ShellLook } from './critter-models';
import { Instances } from './instances';
import { rigMaterials, rigTime } from './rig';

/** 걸음 한 주기에 몸이 가는 거리 (칸). 발끝이 쓸고 가는 길이는 duty × 이 값이라 디딘 발이 땅에 붙어 보인다 */
export const RIG_STRIDE = { bug: 0.12, spider: 0.34 };
const BUG_GAIT = { duty: 0.65, lift: 0.035 };
const SPIDER_GAIT = { duty: 0.5, lift: 0.08 };
/**
 * 쥐며느리 말기: 굽히는 축 높이와 공이 됐을 때 더 올리는(음수면 내리는) 높이.
 * 축을 등 위쪽에 두어야 바깥 등판이 늘어나 마디 사이가 벌어지지 않는다 (배 쪽이 안에서 겹친다)
 */
const BUG_CURL = { y: 0.18, rise: -0.15, ball: 0.15 };
/** 달팽이 눈자루: 움츠리면 이만큼 줄인다 */
const STALK_SHRINK = 0.8;
/** 점액 자국: 남는 시간(초), 한꺼번에 남는 수, 바닥에서 띄우는 높이 */
const SLIME = { life: 9, max: 1500, lift: 0.006, opacity: 0.5 };
/** 점액 자국을 놓는 간격 (칸) */
export const SLIME_GAP = 0.07;

/**
 * 몸 자세: 흔한 경우는 자리와 y축 회전(sy, cy)·x축 기울기(sa, ca)만으로 (m = null),
 * 거미줄에 앉는 동안처럼 임의 회전이 필요하면 m에 행렬을 준다
 */
export interface Pose {
  m: THREE.Matrix4 | null;
  x: number;
  y: number;
  z: number;
  sy: number;
  cy: number;
  sa: number;
  ca: number;
}

interface Spot {
  x: number;
  y: number;
  z: number;
  sin: number;
  cos: number;
  born: number;
}

export interface RealCritters {
  begin(): void;
  end(now: number): void;
  setVisible(on: boolean): void;
  /** gait: 걸음 위상(라디안), walk: 걷는 정도 0~1, curl: 말린 정도 0~1 */
  bug(p: Pose, white: boolean, near: boolean, gait: number, walk: number, curl: number, phase: number): void;
  spider(p: Pose, silver: boolean, near: boolean, gait: number, walk: number, phase: number): void;
  /** swing: 눈자루 앞뒤 흔들림(라디안), retract: 움츠린 정도 0~1 */
  snail(p: Pose, look: ShellLook, near: boolean, swing: number, retract: number): void;
  /** 점액 한 점 (지금 시각 now초) */
  slime(x: number, y: number, z: number, yaw: number, now: number): void;
  /** 지렁이 마디 하나: 행렬(크기 포함)과 몇 번째 마디인지 */
  worm(m: THREE.Matrix4, k: number, near: boolean): void;
  materials: THREE.Material[];
  /** 그림자 맵 (품질 높음)에 드리우는 레이어 */
  shadow(on: boolean): void;
}

export function createRealCritters(scene: THREE.Scene): RealCritters {
  // 등판·껍데기의 은은한 광택은 Phong 반사로. 면이 한쪽만 있는 판(등판·날개)이 있어 양면으로 그린다
  const phong = (shininess: number, specular: string) =>
    new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, shininess, specular: new THREE.Color(specular) });
  const bugRig = rigMaterials(phong(38, '#3a3d44'), {
    name: 'bug',
    sweep: RIG_STRIDE.bug * BUG_GAIT.duty,
    lift: BUG_GAIT.lift,
    duty: BUG_GAIT.duty,
    curl: { len: BUG_LEN, y: BUG_CURL.y, rise: BUG_CURL.rise, ...BUG_SECTION, ball: BUG_CURL.ball },
  });
  const spiderRig = rigMaterials(phong(20, '#202020'), { name: 'spider', sweep: RIG_STRIDE.spider * SPIDER_GAIT.duty, lift: SPIDER_GAIT.lift, duty: SPIDER_GAIT.duty });
  const snailMat = phong(70, '#4a4a46');
  const wormMat = phong(45, '#3a3030');
  const slimeMat = new THREE.MeshPhongMaterial({
    color: '#c9d3d8',
    specular: new THREE.Color('#ffffff'),
    shininess: 110,
    transparent: true,
    opacity: SLIME.opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  slimeMat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aFade;\nvarying float vFade;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
    sh.fragmentShader = 'varying float vFade;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\ndiffuseColor.a *= vFade;');
  };
  slimeMat.customProgramCacheKey = () => 'slime';

  const rigged = (geo: THREE.BufferGeometry, r: { mat: THREE.Material; depth: THREE.Material }) =>
    new Instances(scene, geo, r.mat, false).attribute('aRig', 4).depth(r.depth);
  const bugs = [
    [rigged(pillBug(false, false), bugRig), rigged(pillBug(false, true), bugRig)],
    [rigged(pillBug(true, false), bugRig), rigged(pillBug(true, true), bugRig)],
  ];
  const spiders = [
    [rigged(spider(false, false), spiderRig), rigged(spider(false, true), spiderRig)],
    [rigged(spider(true, false), spiderRig), rigged(spider(true, true), spiderRig)],
  ];
  const snails = ([0, 1, 2] as const).map((look) => [new Instances(scene, snail(look, false), snailMat, false), new Instances(scene, snail(look, true), snailMat, false)]);
  const stalks = new Instances(scene, snailStalks(), snailMat, false);
  const rings = [new Instances(scene, wormRing(false), wormMat, true), new Instances(scene, wormRing(true), wormMat, true)];
  const slime = new Instances(scene, slimeSpot(), slimeMat, false).attribute('aFade', 1);
  slime.mesh.renderOrder = 1;
  const solid = [...bugs.flat(), ...spiders.flat(), ...snails.flat(), stalks, ...rings];
  const all = [...solid, slime];

  const skin = new THREE.Color(WORM_SKIN);
  const band = new THREE.Color(WORM_BAND);
  const head = new THREE.Color(WORM_SKIN).multiplyScalar(0.85);
  const spots: Spot[] = [];
  const m2 = new THREE.Matrix4();
  const m1 = new THREE.Matrix4();
  const push = (l: Instances, p: Pose) => (p.m ? l.pushMatrix(p.m) : l.pushYawPitch(p.x, p.y, p.z, p.sy, p.cy, p.sa, p.ca));
  /** 자세의 행렬 (눈자루처럼 몸 위에 다시 얹을 때) */
  const matrixOf = (p: Pose) => p.m ?? m1.set(p.cy, p.sy * p.sa, p.sy * p.ca, p.x, 0, p.ca, -p.sa, p.y, -p.sy, p.cy * p.sa, p.cy * p.ca, p.z, 0, 0, 0, 1);
  const m3 = new THREE.Matrix4();
  const TAU = Math.PI * 2;
  const wrap = (a: number) => ((a % TAU) + TAU) % TAU;

  return {
    materials: [bugRig.mat, spiderRig.mat, snailMat, wormMat, slimeMat],
    begin() {
      for (const l of all) l.begin();
    },
    end(now) {
      // 점액: 오래된 것부터 지운다. 남은 시간에 따라 옅어진다
      let drop = 0;
      while (drop < spots.length && now - spots[drop].born > SLIME.life) drop++;
      if (drop) spots.splice(0, drop);
      for (const s of spots) {
        slime.pushSinCos(s.x, s.y, s.z, s.sin, s.cos);
        const age = (now - s.born) / SLIME.life;
        slime.set('aFade', Math.min(1, (1 - age) * 1.6) * Math.min(1, (now - s.born) * 4));
      }
      rigTime.value = now;
      for (const l of all) l.end();
    },
    setVisible(on) {
      for (const l of all) l.visible = on;
      if (!on) spots.length = 0;
    },
    shadow(on) {
      for (const l of solid) l.shadow(on, on);
    },
    bug(p, white, near, gait, walk, curl, phase) {
      const l = bugs[white ? 1 : 0][near ? 1 : 0];
      push(l, p);
      l.set('aRig', wrap(gait), walk, curl, phase);
    },
    spider(p, silver, near, gait, walk, phase) {
      const l = spiders[silver ? 1 : 0][near ? 1 : 0];
      push(l, p);
      l.set('aRig', wrap(gait), walk, 0, phase);
    },
    snail(p, look, near, swing, retract) {
      push(snails[look][near ? 1 : 0], p);
      if (!near) return;
      const s = 1 - STALK_SHRINK * retract;
      m2.makeRotationX(swing * (1 - retract) - 0.5 * retract).scale(new THREE.Vector3(s, s, s)).setPosition(SNAIL_HEAD.x, SNAIL_HEAD.y - 0.03 * retract, SNAIL_HEAD.z);
      stalks.pushMatrix(m3.multiplyMatrices(matrixOf(p), m2));
    },
    slime(x, y, z, yaw, now) {
      if (spots.length >= SLIME.max) spots.shift();
      spots.push({ x, y: y + SLIME.lift, z, sin: Math.sin(yaw), cos: Math.cos(yaw), born: now });
    },
    worm(m, k, near) {
      const l = rings[near ? 1 : 0];
      l.pushMatrix(m);
      const c = (CLITELLUM as readonly number[]).includes(k) ? band : k === 0 ? head : skin;
      // 꼬리 쪽으로 조금 옅게
      const f = 1 - 0.12 * (k / WORM_RINGS);
      l.color(c.r * f, c.g * f, c.b * f);
    },
  };
}

