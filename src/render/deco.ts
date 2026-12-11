/**
 * 도감 장식 개체 (SPEC-v2 2절): 시뮬레이션은 자리만 정하고, 날갯짓·맴돌기·깜빡임은 여기서 시간으로 그린다.
 * 먹이사슬 밖이라 보간할 이동이 없다. 생물 층(critters.ts)이 이 그리기를 불러 고르기·따라가기를 같이 쓴다.
 * 실사풍(품질 보통·높음)은 반딧불이·나비·개구리를 critter-models.ts 모델로 그린다. 반딧불이는 짧게 번쩍이고 꺼지기를 되풀이한다.
 */
import * as THREE from 'three';
import { DecoKind, TOP } from '../sim/world';
import { DECO_STRIDE } from '../worker/protocol';
import { Instances } from './instances';
import type { QualityProfile } from './quality';
import { BUTTERFLY_BODY, FIREFLY_BODY, FIREFLY_GLOW, butterflyWing, fossilPlate, frogBody, giantMushroom, rainbowArc, voxGeometry } from './models';
import { butterflyBody, butterflyWing as butterflyWing3d, firefly, fireflyLamp, frog as frog3d } from './critter-models';
import { giantMushroom3d } from './plant-models';
import { CENTER } from './scene';
import type { LiftFn } from './terrain';
import { hash } from './textures';

/** 모델 크기 배율 */
const FIREFLY_SCALE = 0.35;
const BUTTERFLY_SCALE = 0.45;
const FROG_SCALE = 0.5;
const FOSSIL_SCALE = 0.55;
/** 무지개: 작은 칸 하나가 이만큼 (칸). 반지름 작은 칸 12개 → 약 11칸 */
const RAINBOW_SCALE = 3.6;
/** 반딧불이가 자리 둘레를 맴도는 폭 (칸) */
const FIREFLY_WANDER = 1.4;
/** 반딧불이 빛 (품질 높음): 한밤에 빛 색을 이만큼 더 밝히고(1을 넘겨 블룸 문턱을 넘게) 둘레 빛무리를 더 짙게 */
const FIREFLY_NIGHT = { glow: 1.2, halo: 0.25 };
const HALO_OPACITY = 0.32;
/** 실사풍 반딧불이 깜빡임: 주기(초), 한 주기 중 켜진 몫, 꺼졌을 때 남는 밝기 */
const BLINK = { period: 1.9, on: 0.16, rest: 0.06 };
/** 나비가 꽃 둘레를 도는 반지름과 높이 */
const BUTTERFLY_ORBIT = 1.3;

interface Item {
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
  phase: number;
}

export interface DecoDrawer {
  set(deco: Int32Array): void;
  /** 그리고, 보인 개체마다 mark(id, 위치)를 부른다 */
  draw(time: number, cut: THREE.Plane | undefined, mark: (id: number, p: THREE.Vector3) => void): void;
  locate(id: number, time: number, out: THREE.Vector3): boolean;
  /** id의 장식 종류. 없으면 null */
  kind(id: number): number | null;
  setQuality(q: QualityProfile): void;
  /** 밤인 정도 (0 낮, 1 한밤) */
  setNight(night: number): void;
  /** 실사풍 모델로 그릴지 */
  setRealistic(on: boolean): void;
}

/** lift: 실사풍에서 땅에 놓이는 개체(큰 버섯·개구리·화석)를 매끄러운 지표에 붙이는 높이 차 */
export function createDeco(scene: THREE.Scene, clipPlanes: readonly THREE.Plane[], lift: LiftFn = () => 0): DecoDrawer {
  const lit = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipPlanes as THREE.Plane[] });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const haloMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: HALO_OPACITY,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glassMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
  const fossilMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const rainbowMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false });

  const geo = (list: Parameters<typeof voxGeometry>[0], k: number) => voxGeometry(list).scale(k, k, k);
  const fireflyBody = new Instances(scene, geo(FIREFLY_BODY, FIREFLY_SCALE), lit, false);
  const fireflyGlow = new Instances(scene, geo(FIREFLY_GLOW, FIREFLY_SCALE), glowMat, true);
  const halo = new Instances(scene, new THREE.IcosahedronGeometry(0.22, 1), haloMat, true);
  halo.mesh.renderOrder = 2;
  const bflyBody = new Instances(scene, geo(BUTTERFLY_BODY, BUTTERFLY_SCALE), lit, false);
  const bflyWing = new Instances(scene, geo(butterflyWing(false), BUTTERFLY_SCALE), lit, false);
  const glassWing = new Instances(scene, geo(butterflyWing(true), BUTTERFLY_SCALE), glassMat, false);
  glassWing.mesh.renderOrder = 2;
  const giantVox = new Instances(scene, voxGeometry(giantMushroom()), lit, false);
  // 실사풍(보통·높음): 돌림판 기둥과 갓. 돌림판 면은 한쪽만 있어 양면으로 그린다
  const giantReal = new Instances(scene, giantMushroom3d(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clipPlanes as THREE.Plane[] }), false);
  let giant = giantVox;
  const frog = new Instances(scene, geo(frogBody(), FROG_SCALE), lit, false);
  const fossil = new Instances(scene, voxGeometry(fossilPlate()).scale(FOSSIL_SCALE, 0.12, FOSSIL_SCALE), fossilMat, false);
  const rainbow = new Instances(scene, geo(rainbowArc(), RAINBOW_SCALE), rainbowMat, false);
  rainbow.mesh.renderOrder = 2;
  // 실사풍: 양면(날개·얇은 판)으로 그린다
  const litReal = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clipPlanes as THREE.Plane[] });
  const glassReal = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  const fireflyReal = new Instances(scene, firefly(), litReal, false);
  const lampReal = new Instances(scene, fireflyLamp(), glowMat, true);
  const bflyBodyReal = new Instances(scene, butterflyBody(), litReal, false);
  const bflyWingReal = new Instances(scene, butterflyWing3d(false), litReal, false);
  const glassWingReal = new Instances(scene, butterflyWing3d(true), glassReal, false);
  glassWingReal.mesh.renderOrder = 2;
  const frogReal = new Instances(scene, frog3d(), litReal, false);
  let realistic = false;
  const all = [
    fireflyBody,
    fireflyGlow,
    halo,
    bflyBody,
    bflyWing,
    glassWing,
    giantVox,
    giantReal,
    frog,
    fossil,
    rainbow,
    fireflyReal,
    lampReal,
    bflyBodyReal,
    bflyWingReal,
    glassWingReal,
    frogReal,
  ];

  let items = new Map<number, Item>();
  const pos = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const r = new THREE.Matrix4();
  const color = new THREE.Color();

  /** 시간 time에 장식 개체가 있는 자리 (모델 원점)와 몸 방향 */
  function place(it: Item, time: number, out: THREE.Vector3): number {
    const bx = it.x - CENTER;
    const bz = it.z - CENTER;
    const ph = it.phase;
    switch (it.kind) {
      case DecoKind.FIREFLY:
      case DecoKind.AURORA: {
        const t = time * 0.45 + ph;
        out.set(bx + Math.sin(t) * FIREFLY_WANDER, it.y + Math.sin(t * 1.9) * 0.4, bz + Math.cos(t * 0.73 + ph) * FIREFLY_WANDER);
        return t + Math.PI / 2;
      }
      case DecoKind.BUTTERFLY:
      case DecoKind.GLASSWING: {
        const t = time * 0.8 + ph;
        out.set(bx + Math.cos(t) * BUTTERFLY_ORBIT, it.y + 0.3 + Math.abs(Math.sin(t * 2.3)) * 0.5, bz + Math.sin(t) * BUTTERFLY_ORBIT);
        // 원을 따라 도는 방향
        return Math.atan2(-Math.sin(t), Math.cos(t));
      }
      case DecoKind.FROG: {
        // 몇 초마다 제자리에서 한 번 폴짝
        const cycle = (time * 0.18 + ph) % 1;
        const hop = cycle < 0.08 ? Math.sin((cycle / 0.08) * Math.PI) * 0.35 : 0;
        out.set(bx, it.y - 0.5 + hop, bz);
        return ph * 4;
      }
      case DecoKind.FOSSIL:
        out.set(bx, it.y + 0.5, bz);
        return ph * 4;
      case DecoKind.RAINBOW:
        out.set(0, TOP + 2, 0);
        return 0;
      default:
        out.set(bx, it.y - 0.5, bz);
        return ph * 4;
    }
  }

  let nightGlow = false;
  const glowNight = (night: number) => {
    glowMat.color.setScalar(1 + FIREFLY_NIGHT.glow * night);
    haloMat.opacity = HALO_OPACITY + FIREFLY_NIGHT.halo * night;
  };
  // 그림자 맵 (품질 높음): 몸이 있는 것만 드리운다 (빛·빛무리·무지개·화석 판은 빼고)
  for (const l of [fireflyBody, bflyBody, bflyWing, giantVox, giantReal, frog, fireflyReal, bflyBodyReal, bflyWingReal, frogReal]) l.shadow(true, true);

  return {
    setQuality(q) {
      nightGlow = q.nightGlow;
      giant = q.realistic ? giantReal : giantVox;
      if (!nightGlow) glowNight(0);
    },
    setNight(night) {
      if (nightGlow) glowNight(night);
    },
    setRealistic(on) {
      realistic = on;
    },
    set(deco) {
      const next = new Map<number, Item>();
      for (let o = 0; o < deco.length; o += DECO_STRIDE) {
        const id = deco[o];
        const [kind, x, y, z] = [deco[o + 1], deco[o + 2], deco[o + 3], deco[o + 4]];
        // 화석은 드러난 돌 칸 자체에 붙으므로 그 위 칸의 높이 차를 쓴다
        const dy = lift(x, kind === DecoKind.FOSSIL ? y + 1 : y, z);
        next.set(id, { id, kind, x, y: y + dy, z, phase: hash(id, 0.3, 7.1) * Math.PI * 2 });
      }
      items = next;
    },
    draw(time, cut, mark) {
      for (const l of all) l.begin();
      for (const it of items.values()) {
        const yaw = place(it, time, pos);
        if (it.kind !== DecoKind.RAINBOW && cut && cut.distanceToPoint(pos) < 0) continue;
        mark(it.id, pos);
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        switch (it.kind) {
          case DecoKind.FIREFLY:
          case DecoKind.AURORA: {
            (realistic ? fireflyReal : fireflyBody).pushSinCos(pos.x, pos.y, pos.z, sin, cos);
            // 실사풍은 짧게 번쩍이고 오래 꺼진다 (개체마다 박자가 다르다). 복셀은 천천히 밝아졌다 어두워진다
            const cyc = (((time / BLINK.period + it.phase) % 1) + 1) % 1;
            const flash = cyc < BLINK.on ? Math.sin((cyc / BLINK.on) * Math.PI) : 0;
            const pulse = realistic ? BLINK.rest + (1 - BLINK.rest) * flash : 0.55 + 0.45 * Math.sin(time * 3.1 + it.phase * 3);
            if (it.kind === DecoKind.AURORA) color.setHSL((time * 0.12 + it.phase) % 1, 0.9, 0.45 + pulse * 0.25);
            else color.setRGB(0.85 * pulse + 0.15, 1 * pulse + 0.1, 0.35 * pulse);
            const lamp = realistic ? lampReal : fireflyGlow;
            lamp.pushSinCos(pos.x, pos.y, pos.z, sin, cos);
            lamp.color(color.r, color.g, color.b);
            const size = (it.kind === DecoKind.AURORA ? 1.6 : 1) * (realistic ? 0.25 + pulse * 0.9 : 0.7 + pulse * 0.5);
            halo.push(pos.x - sin * 0.1, pos.y + 0.05, pos.z - cos * 0.1, 0, size);
            halo.color(color.r, color.g, color.b);
            continue;
          }
          case DecoKind.BUTTERFLY:
          case DecoKind.GLASSWING: {
            (realistic ? bflyBodyReal : bflyBody).pushSinCos(pos.x, pos.y, pos.z, sin, cos);
            const flap = Math.sin(time * 11 + it.phase) * 0.9;
            const glass = it.kind === DecoKind.GLASSWING;
            const wing = realistic ? (glass ? glassWingReal : bflyWingReal) : glass ? glassWing : bflyWing;
            for (const side of [1, -1]) {
              m.makeRotationY(yaw).setPosition(pos);
              r.makeRotationZ(side > 0 ? flap : Math.PI - flap);
              wing.pushMatrix(m.multiply(r));
            }
            continue;
          }
          case DecoKind.GIANT_MUSHROOM:
            giant.pushSinCos(pos.x, pos.y, pos.z, sin, cos);
            continue;
          case DecoKind.FROG:
            (realistic ? frogReal : frog).pushSinCos(pos.x, pos.y, pos.z, sin, cos);
            continue;
          case DecoKind.FOSSIL:
            fossil.pushSinCos(pos.x, pos.y, pos.z, sin, cos);
            continue;
          case DecoKind.RAINBOW:
            rainbowMat.opacity = 0.55 + 0.15 * Math.sin(time * 0.7);
            rainbow.pushSinCos(pos.x, pos.y, pos.z, 0, 1);
            continue;
        }
      }
      for (const l of all) l.end();
    },
    locate(id, time, out) {
      const it = items.get(id);
      if (!it) return false;
      place(it, time, out);
      return true;
    },
    kind(id) {
      return items.get(id)?.kind ?? null;
    },
  };
}
