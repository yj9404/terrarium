/**
 * 생물: 미니 복셀 모델 (SPEC 8절, 모양은 docs/prototypes/creature-models.html).
 * 스냅샷은 140ms마다 오므로 그 사이를 보간해 칸에서 칸으로 미끄러지듯 움직이게 하고,
 * 이동 방향으로 몸을 돌리며 걷는 동안 다리(쥐며느리·거미)와 눈자루(달팽이)를 움직인다.
 * 몸통과 따로 움직이는 부분은 각각 하나의 InstancedMesh다.
 * 단면은 재질의 clipping 대신 개체마다 처리한다: 잘린 쪽 생물은 숨기고,
 * 흙 속 지렁이는 단면 뒤 몇 칸까지 단면 앞으로 끌어내 개미 관찰통처럼 보이게 한다.
 * 모델은 CRITTER_SCALE로 줄여 그리고, 걷는 생물 발밑에는 반투명한 둥근 그림자를 깐다.
 * 따라가기(SPEC-v2 3절)를 위해 개체 id로 지금 위치와 이름표 정보를 찾고, 화면에서 누른 곳의 개체를 고를 수 있다.
 */
import * as THREE from 'three';
import { Cell, Kind, TOP, Variant, XZ, idx } from '../sim/world';
import { CRITTER_STRIDE, SNAPSHOT_INTERVAL, type Snapshot } from '../worker/protocol';
import { Instances } from './instances';
import {
  BUG_LEGS_A,
  BUG_LEGS_B,
  S,
  SNAIL_EYES,
  SNAIL_EYES_PIVOT,
  SPIDER_LEG_X,
  SPIDER_LEG_Y,
  WORM_HEAD,
  WORM_SEGMENT,
  bugBody,
  goldSnail,
  rainbowSnail,
  silverSpider,
  snailBody,
  spiderBody,
  spiderLeg,
  voxGeometry,
  whiteBug,
  wormSegmentColor,
} from './models';
import { createDeco } from './deco';
import { CENTER } from './scene';
import { isBuriedLitter, MOSS_PLATE } from './voxels';

/**
 * 모델 크기 배율. 쥐며느리 몸길이(더듬이 빼고 작은 칸 6개 = 1.5칸)가 칸의 약 60%가 되게 하고,
 * 다른 생물도 같은 배율로 줄여 서로의 크기 비는 그대로 둔다
 */
const CRITTER_SCALE = 0.4;
const K = CRITTER_SCALE;
/** 줄인 뒤 작은 칸 한 변 */
const SK = S * K;
/** 발밑 그림자 반지름 (칸): 줄인 몸 바닥을 조금 넘게 */
const SHADOW_R = { [Kind.BUG]: 0.34, [Kind.SNAIL]: 0.38, [Kind.SPIDER]: 0.46 } as Record<number, number>;
const SHADOW_OPACITY = 0.35;
/** 그림자를 바닥보다 이만큼 띄운다 (깊이 겹침 방지는 polygonOffset이 주로 맡는다) */
const SHADOW_LIFT = 0.01;

/** 이보다 멀리 옮겨 간 개체(갓 태어났거나 크게 떨어짐)는 보간하지 않고 바로 옮긴다 */
const TELEPORT = 2.5;
/** 단면 뒤 이 깊이(칸)까지의 지렁이를 단면에 보인다 */
const WORM_SECTION_DEPTH = 3;
/** 지렁이: 마디 수, 마디 간격(칸), 기억해 두는 지난 칸 수 */
const WORM_SEGMENTS = 12;
const WORM_SPACING = 0.13 * K;
const WORM_TRAIL = 6;
/** 몸을 돌리는 빠르기: 1ms마다 남은 각도의 이 비율 */
const TURN_RATE = 0.012;
/** 낙엽 한 장 위에 설 때 높이 */
const LEAF_TOP = 0.08;
/** 진행 방향(0 +x, 1 −x, 2 +z, 3 −z) → 모델(+z가 머리)의 y축 회전 */
const DIR_YAW = [Math.PI / 2, -Math.PI / 2, 0, Math.PI];
/** 거미 다리: 오른쪽(+x), 왼쪽 */
const SIDES = [1, -1] as const;

interface Track {
  id: number;
  fx: number;
  fy: number;
  fz: number;
  tx: number;
  ty: number;
  tz: number;
  kind: number;
  /** 지금 보이는 방향과 향하려는 방향 */
  yaw: number;
  goal: number;
  /** 개체마다 다른 걸음 위상 */
  phase: number;
  /** 지렁이: 지나온 자리 [x, y, z, …], 최근 것부터 */
  trail: number[];
  /** 이름표: 배부름(0~100 %)과 산 날 */
  fullness: number;
  days: number;
  /** 겉모습 변이 (Variant) */
  variant: number;
}

/** 이름표에 쓰는 개체 정보. 장식 개체면 deco에 그 종류(DecoKind)가 있고 나머지는 쓰지 않는다 */
export interface CritterInfo {
  kind: number;
  fullness: number;
  days: number;
  variant: number;
  deco?: number;
}

/** 화면에서 누른 곳과 개체 사이가 이 거리(CSS px) 안이면 그 개체를 고른다 */
const PICK_RADIUS = 44;

export interface CritterLayer {
  setSnapshot(snap: Snapshot, now: number): void;
  update(now: number): void;
  /** 개체 id의 지금 그리는 위치(장면 좌표, 몸 바닥)를 out에 넣는다. 그런 개체가 없으면 false */
  locate(id: number, out: THREE.Vector3): boolean;
  info(id: number): CritterInfo | null;
  /** 화면 좌표(client px)에서 가장 가까운, 지난 프레임에 보인 개체 id. 없으면 null */
  pick(camera: THREE.Camera, canvas: HTMLCanvasElement, clientX: number, clientY: number): number | null;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * 걷는 생물을 세울 높이. 시뮬레이션에서 생물은 이끼·낙엽·잎·씨앗 칸 안에도 설 수 있으므로
 * 화면에서는 그 칸에 그려진 것 위에 올린다: 낙엽 더미(상자)는 그 위로, 이끼 판·낙엽 한 장은 그 윗면에.
 */
function standY(cells: Uint8Array, x: number, y: number, z: number): number {
  let yy = y;
  let i = idx(x, yy, z);
  while (yy < TOP && (cells[i] === Cell.SOIL || cells[i] === Cell.ROCK || cells[i] === Cell.CLAY || isBuriedLitter(cells, i))) {
    yy++;
    i += XZ;
  }
  const t = cells[i];
  return yy - 0.5 + (t === Cell.MOSS || t === Cell.CLOVER ? MOSS_PLATE : t === Cell.DEAD ? LEAF_TOP : 0);
}

/** clipPlanes는 controls가 단면을 켜고 끌 때 채우고 비우는 배열 (비었으면 단면 없음) */
export function createCritters(scene: THREE.Scene, clipPlanes: readonly THREE.Plane[]): CritterLayer {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const layer = (list: Parameters<typeof voxGeometry>[0], colored = false) =>
    new Instances(scene, voxGeometry(list).scale(K, K, K), mat, colored);
  // 그림자: 반지름 1인 바닥 원을 개체마다 SHADOW_R배로 키워 놓는다. 생물보다 먼저(불투명 다음, 물보다 앞) 그린다
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: SHADOW_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const shadow = new Instances(scene, new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), shadowMat, false);
  const snailEyesPivot = SNAIL_EYES_PIVOT.clone().multiplyScalar(K);
  const bug = layer(bugBody());
  const bugWhite = layer(whiteBug(bugBody()));
  const bugLegsA = layer(BUG_LEGS_A);
  const bugLegsB = layer(BUG_LEGS_B);
  const snail = layer(snailBody());
  const snailGold = layer(goldSnail(snailBody()));
  const snailRainbow = layer(rainbowSnail(snailBody()));
  const snailEyes = layer(SNAIL_EYES);
  const spider = layer(spiderBody());
  const legFwd = layer(spiderLeg(1));
  const legBack = layer(spiderLeg(-1));
  const spiderSilver = layer(silverSpider(spiderBody()));
  const legFwdSilver = layer(silverSpider(spiderLeg(1)));
  const legBackSilver = layer(silverSpider(spiderLeg(-1)));
  const wormHead = layer(WORM_HEAD);
  const wormBody = layer(WORM_SEGMENT, true);
  const all = [
    shadow,
    bug,
    bugWhite,
    bugLegsA,
    bugLegsB,
    snail,
    snailGold,
    snailRainbow,
    snailEyes,
    spider,
    legFwd,
    legBack,
    spiderSilver,
    legFwdSilver,
    legBackSilver,
    wormHead,
    wormBody,
  ];
  const deco = createDeco(scene, clipPlanes);
  const wormColors = Array.from({ length: WORM_SEGMENTS }, (_, k) => new THREE.Color(wormSegmentColor(k)));

  let tracks = new Map<number, Track>();
  let order: Track[] = [];
  /** 지난 프레임에 그린 개체와 그 위치 (단면에 가려진 개체는 없다). 고르기에 쓴다 */
  const shown = new Map<number, THREE.Vector3>();
  const pool: THREE.Vector3[] = [];
  let poolUsed = 0;
  const markShown = (id: number, p: THREE.Vector3) => {
    const v = pool[poolUsed] ?? (pool[poolUsed] = new THREE.Vector3());
    poolUsed++;
    shown.set(id, v.copy(p));
  };
  const projected = new THREE.Vector3();
  let since = 0;
  let lastUpdate = 0;
  const m1 = new THREE.Matrix4();
  const m2 = new THREE.Matrix4();
  const pos = new THREE.Vector3();

  /** 지금 보간 중인 위치 */
  const current = (t: Track, a: number, out: THREE.Vector3) =>
    out.set(t.fx + (t.tx - t.fx) * a, t.fy + (t.ty - t.fy) * a, t.fz + (t.tz - t.fz) * a);

  /** 몸 기준 (회전축 위치 pivot, 그 축 둘레 회전 rot) 부분의 행렬: 몸 위치 · 몸 회전 · 축 이동 · 부분 회전 */
  function part(yaw: number, pivot: THREE.Vector3, rot: THREE.Matrix4): THREE.Matrix4 {
    m1.makeRotationY(yaw).setPosition(pos);
    rot.setPosition(pivot);
    return m1.multiply(rot);
  }
  const legPivot = new THREE.Vector3();

  /** 지렁이 마디 위치 (단면 위로 옮긴 것) */
  const segs = Array.from({ length: WORM_SEGMENTS }, () => new THREE.Vector3());
  const path: THREE.Vector3[] = Array.from({ length: WORM_TRAIL + 1 }, () => new THREE.Vector3());
  const along = new THREE.Vector3();

  /**
   * 단면 앞의 지렁이. 머리와 지나온 자리를 먼저 단면 위로 옮긴 뒤 그 경로를 따라 마디를 놓는다.
   * 그냥 마디마다 단면으로 밀면 단면에 수직으로 움직이는 지렁이는 한 점으로 겹친다.
   * 경로가 모자라면 단면을 따라 곧게 잇는다.
   */
  function drawWorm(t: Track, cut: THREE.Plane, time: number): void {
    const dHead = cut.distanceToPoint(pos);
    if (dHead < 0 || dHead >= WORM_SECTION_DEPTH) return;
    const n = cut.normal;
    // 단면(d = 0) 바로 앞으로
    const flat = (v: THREE.Vector3) => v.addScaledVector(n, -cut.distanceToPoint(v) - SK / 2 - 0.02);
    let count = 0;
    flat(path[count++].copy(pos));
    for (let p = 0; p < t.trail.length && count < path.length; p += 3) {
      flat(path[count].set(t.trail[p], t.trail[p + 1], t.trail[p + 2]));
      if (path[count].distanceToSquared(path[count - 1]) > 1e-6) count++;
    }
    // 남은 몸은 단면 위 수평 방향으로: 몸 방향을 단면에 비춘 쪽, 수직이면 개체마다 정한 쪽
    along.set(Math.sin(t.yaw), 0, Math.cos(t.yaw));
    along.addScaledVector(n, -n.dot(along));
    if (along.lengthSq() < 0.09) along.set(-n.z, 0, n.x).multiplyScalar(t.phase > Math.PI ? 1 : -1);
    along.normalize();
    let p = 0;
    for (let k = 0; k < WORM_SEGMENTS; k++) {
      // 앞 마디에서 WORM_SPACING만큼 경로를 따라 뒤로
      let need = k === 0 ? 0 : WORM_SPACING;
      const out = segs[k];
      if (k === 0) out.copy(path[0]);
      else out.copy(segs[k - 1]);
      while (need > 0) {
        if (p + 1 < count) {
          const seg = path[p + 1];
          const rest = out.distanceTo(seg);
          if (rest <= need) {
            out.copy(seg);
            need -= rest;
            p++;
            continue;
          }
          out.lerp(seg, need / rest);
          need = 0;
        } else {
          out.addScaledVector(along, -need);
          need = 0;
        }
      }
    }
    for (let k = 0; k < WORM_SEGMENTS; k++) {
      // 진행 방향: 앞 마디 쪽 (머리는 다음 마디에서 머리 쪽). 위아래로만 움직이면 단면을 따른 방향
      const a = k === 0 ? segs[0] : segs[k - 1];
      const b = k === 0 ? segs[1] : segs[k];
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const yaw = Math.abs(dx) + Math.abs(dz) > 1e-4 ? Math.atan2(dx, dz) : Math.atan2(along.x, along.z);
      m1.makeRotationY(yaw);
      // 꿈틀거림: 마디마다 위상이 밀린 세로 늘임
      const sy = 1 + 0.15 * Math.sin(time * 6 - k * 0.8);
      m1.elements[4] *= sy;
      m1.elements[5] *= sy;
      m1.elements[6] *= sy;
      m1.setPosition(segs[k]);
      if (k === 0) wormHead.pushMatrix(m1);
      else {
        wormBody.pushMatrix(m1);
        const c = wormColors[k];
        wormBody.color(c.r, c.g, c.b);
      }
    }
  }

  return {
    setSnapshot(snap, now) {
      const a = Math.min(1, (now - since) / SNAPSHOT_INTERVAL);
      const next = new Map<number, Track>();
      order = [];
      const C = snap.critters;
      for (let o = 0; o < C.length; o += CRITTER_STRIDE) {
        const id = C[o];
        const kind = C[o + 4];
        const cx = C[o + 1];
        const cy = C[o + 2];
        const cz = C[o + 3];
        const tx = cx - CENTER;
        const tz = cz - CENTER;
        // 지렁이는 흙 속 칸 가운데쯤, 걷는 생물은 그 칸에 그려진 것 위에
        const ty = kind === Kind.WORM ? cy - SK / 2 : standY(snap.cells, cx, cy, cz);
        const prev = tracks.get(id);
        let fx = tx;
        let fy = ty;
        let fz = tz;
        let trail: number[] = [];
        if (prev) {
          current(prev, a, pos);
          if (Math.abs(pos.x - tx) + Math.abs(pos.y - ty) + Math.abs(pos.z - tz) <= TELEPORT) {
            [fx, fy, fz] = [pos.x, pos.y, pos.z];
            trail = prev.trail;
            if (kind === Kind.WORM && (prev.tx !== tx || prev.ty !== ty || prev.tz !== tz)) {
              trail.unshift(prev.tx, prev.ty, prev.tz);
              trail.length = Math.min(trail.length, WORM_TRAIL * 3);
            }
          }
        }
        const dx = tx - fx;
        const dz = tz - fz;
        const goal = Math.abs(dx) + Math.abs(dz) > 1e-3 ? Math.atan2(dx, dz) : (prev?.goal ?? DIR_YAW[C[o + 5]]);
        const t: Track = {
          id,
          fx,
          fy,
          fz,
          tx,
          ty,
          tz,
          kind,
          yaw: prev?.yaw ?? goal,
          goal,
          phase: prev?.phase ?? ((id * 0.618) % 1) * Math.PI * 2,
          trail,
          fullness: C[o + 6],
          days: C[o + 7],
          variant: C[o + 8],
        };
        next.set(id, t);
        order.push(t);
      }
      tracks = next;
      since = now;
      deco.set(snap.deco);
    },
    update(now) {
      const a = Math.min(1, (now - since) / SNAPSHOT_INTERVAL);
      const turn = Math.min(1, Math.max(0, now - lastUpdate) * TURN_RATE);
      lastUpdate = now;
      const time = now / 1000;
      const cut = clipPlanes[0];
      for (const l of all) l.begin();
      shown.clear();
      poolUsed = 0;
      for (const t of order) {
        current(t, a, pos);
        if (t.yaw !== t.goal) t.yaw = Math.abs(t.goal - t.yaw) < 1e-3 ? t.goal : t.yaw + wrap(t.goal - t.yaw) * turn;
        const yaw = t.yaw;
        if (t.kind === Kind.WORM) {
          // 흙 속이라 단면이 없으면 어차피 안 보인다
          if (cut) {
            const before = wormHead.n;
            drawWorm(t, cut, time);
            if (wormHead.n > before) markShown(t.id, segs[0]);
          }
          continue;
        }
        if (cut && cut.distanceToPoint(pos) < 0) continue;
        markShown(t.id, pos);
        const moving = a < 1 && Math.abs(t.tx - t.fx) + Math.abs(t.tz - t.fz) + Math.abs(t.ty - t.fy) > 0.01;
        const ph = t.phase;
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        shadow.push(pos.x, pos.y + SHADOW_LIFT, pos.z, 0, SHADOW_R[t.kind]);
        if (t.kind === Kind.BUG) {
          // 걷는 동안 몸이 살짝 들썩이고 다리 두 묶음이 번갈아 앞뒤로
          const bob = moving ? Math.abs(Math.sin(time * 9 + ph)) * 0.02 * K : 0;
          const w = moving ? Math.sin(time * 14 + ph) * 0.06 * K : 0;
          (t.variant === Variant.WHITE ? bugWhite : bug).pushSinCos(pos.x, pos.y + bob, pos.z, sin, cos);
          bugLegsA.pushSinCos(pos.x + sin * w, pos.y + bob, pos.z + cos * w, sin, cos);
          bugLegsB.pushSinCos(pos.x - sin * w, pos.y + bob, pos.z - cos * w, sin, cos);
        } else if (t.kind === Kind.SNAIL) {
          (t.variant === Variant.GOLD ? snailGold : t.variant === Variant.RAINBOW ? snailRainbow : snail).pushSinCos(pos.x, pos.y, pos.z, sin, cos);
          // 눈자루: 기어가는 동안 크게, 멈춰 있으면 살짝 흔들린다
          const swing = Math.sin(time * 1.7 + ph) * (moving ? 0.25 : 0.08);
          snailEyes.pushMatrix(part(yaw, snailEyesPivot, m2.makeRotationX(swing)));
        } else {
          const silver = t.variant === Variant.SILVER;
          (silver ? spiderSilver : spider).pushSinCos(pos.x, pos.y, pos.z, sin, cos);
          // 다리 8개: 오른쪽은 +x로 뻗은 다리, 왼쪽은 반대로 꺾인 다리를 반 바퀴 돌려 쓴다.
          // 이웃한 다리끼리 위상이 반대라 번갈아 움직인다
          for (const side of SIDES)
            for (let k = 0; k < 4; k++) {
              const legPh = (k + (side > 0 ? 0 : 1)) % 2;
              const swing = moving ? Math.sin(time * 16 + ph + legPh * Math.PI) * 0.35 : 0;
              legPivot.set(side * SPIDER_LEG_X * K, SPIDER_LEG_Y * K, (2 - k + 0.5) * SK);
              const fwd = side > 0 === k < 2;
              const mesh = silver ? (fwd ? legFwdSilver : legBackSilver) : fwd ? legFwd : legBack;
              mesh.pushMatrix(part(yaw, legPivot, m2.makeRotationY((side > 0 ? 0 : Math.PI) + swing)));
            }
        }
      }
      for (const l of all) l.end();
      deco.draw(time, cut, markShown);
    },
    locate(id, out) {
      const t = tracks.get(id);
      if (!t) return deco.locate(id, lastUpdate / 1000, out);
      // 단면 앞으로 끌어낸 지렁이는 그린 자리를 따른다
      const drawn = shown.get(id);
      if (drawn) out.copy(drawn);
      else current(t, Math.min(1, (lastUpdate - since) / SNAPSHOT_INTERVAL), out);
      return true;
    },
    info(id) {
      const t = tracks.get(id);
      if (t) return { kind: t.kind, fullness: t.fullness, days: t.days, variant: t.variant };
      const d = deco.kind(id);
      return d === null ? null : { kind: -1, fullness: 0, days: 0, variant: 0, deco: d };
    },
    pick(camera, canvas, clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      let best: number | null = null;
      let bestD = PICK_RADIUS * PICK_RADIUS;
      for (const [id, p] of shown) {
        projected.copy(p).project(camera);
        if (projected.z < -1 || projected.z > 1) continue;
        const sx = r.left + ((projected.x + 1) / 2) * r.width;
        const sy = r.top + ((1 - projected.y) / 2) * r.height;
        const d = (sx - clientX) ** 2 + (sy - clientY) ** 2;
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
      return best;
    },
  };
}
