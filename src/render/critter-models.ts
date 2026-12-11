/**
 * 실사풍(품질 보통·높음) 생물·장식 개체 모델. 복셀 화면(낮음)은 models.ts의 미니 복셀 모델을 그대로 쓴다.
 * 좌표는 칸 단위, 머리가 +z, 원점은 몸 바닥 가운데(땅에 닿는 자리)다. 색은 정점 색(선형)으로 굽는다.
 * 다리·더듬이는 정점마다 rig(rig.ts)를 달아 정점 셰이더가 움직인다. 크기는 복셀 모델(CRITTER_SCALE을 곱한 뒤)과 비슷하게 맞췄다.
 * 멀리서 쓰는 단순한 몸(detail = false)은 다리·더듬이·눈 같은 작은 조각을 빼고 면을 줄인다.
 */
import * as THREE from 'three';
import { Mesher, type Rig, lathe, mix, place, sheet } from './plant-models';
import { PART } from './rig';
import { hash } from './textures';

const TAU = Math.PI * 2;
const V = THREE.Vector3;
const I = new THREE.Matrix4();
const tmp = new THREE.Color();
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * 점들을 지나는 관. 고리마다 굵기 r(t) (t는 0~1 길이 비). 앞 고리의 법선을 이어 받아 비틀리지 않게 한다.
 * 끝은 한 점으로 모아 닫는다
 */
export function tube(pts: readonly THREE.Vector3[], r: (t: number) => number, sides: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  const n = pts.length;
  const len: number[] = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = len[n - 1] || 1;
  const t = new V();
  const nrm = new V();
  const bin = new V();
  for (let i = 0; i < n; i++) {
    t.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    if (i === 0) {
      nrm.set(0, 1, 0);
      if (Math.abs(t.y) > 0.9) nrm.set(1, 0, 0);
    }
    nrm.addScaledVector(t, -nrm.dot(t)).normalize();
    bin.crossVectors(t, nrm);
    const rr = r(len[i] / total);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * TAU;
      const c = Math.cos(a) * rr;
      const si = Math.sin(a) * rr;
      pos.push(pts[i].x + nrm.x * c + bin.x * si, pts[i].y + nrm.y * c + bin.y * si, pts[i].z + nrm.z * c + bin.z * si);
      if (i < n - 1) {
        const a0 = i * sides + s;
        const b0 = i * sides + ((s + 1) % sides);
        index.push(a0, b0, a0 + sides, b0, b0 + sides, a0 + sides);
      }
    }
  }
  // 끝 마개
  const tip = pos.length / 3;
  const last = pts[n - 1];
  t.subVectors(last, pts[n - 2]).normalize();
  pos.push(last.x + t.x * r(1) * 0.8, last.y + t.y * r(1) * 0.8, last.z + t.z * r(1) * 0.8);
  for (let s = 0; s < sides; s++) index.push((n - 1) * sides + s, (n - 1) * sides + ((s + 1) % sides), tip);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 공 (세로 hs, 둘레 ws 칸) */
const ball = (ws: number, hs: number) => new THREE.SphereGeometry(1, ws, hs);
/** 바닥을 덮는 납작한 타원 (법선 아래) */
const belly = (seg: number) => new THREE.CircleGeometry(1, seg).rotateX(Math.PI / 2);

/** 다리 하나: hip에서 시작하는 점들. rig 무게는 hip에서 떨어진 거리 비 */
function leg(out: Mesher, pts: THREE.Vector3[], r0: number, r1: number, sides: number, color: string, phase: number, side: number): void {
  const hip = pts[0].clone();
  let reach = 0;
  for (const p of pts) reach = Math.max(reach, p.distanceTo(hip));
  const rig = (p: THREE.Vector3): Rig => [PART.LEG, phase, side, clamp01(p.distanceTo(hip) / reach)];
  out.add(tube(pts, (t) => r0 + (r1 - r0) * t, sides), I, color, 0, rig);
}

// ---------- 쥐며느리 ----------

/** 쥐며느리 몸길이 (머리 끝 ~ 꼬리 끝, 칸)와 등판 마디 */
export const BUG_LEN = 0.8;
const BUG_PLATES = 7;
const BUG_PLATE = { first: 0.27, gap: 0.083, len: 0.11, halfW: 0.22, h: 0.15, skirt: 0.045 };
/** 쥐며느리 등판 단면: 가장 넓은 반폭, 옆 가장자리 높이, 등 마루 높이 (rig.ts 말기가 공 표면에 옮길 때 쓴다) */
export const BUG_SECTION = { halfW: BUG_PLATE.halfW, skirt: BUG_PLATE.skirt, h: BUG_PLATE.h };

/**
 * 쥐며느리: 살짝 겹친 등판 7마디(뒤 가장자리가 들려 앞 마디 밑으로 들어간다), 머리와 눈, 더듬이, 꼬리 마디와 꼬리 돌기, 다리 7쌍.
 * 흰 쥐며느리는 같은 모양에 색만 다르다. 말기는 rig.ts의 RIG_CURL이 몸 전체를 굽혀서 한다
 */
export function pillBug(white: boolean, detail: boolean): THREE.BufferGeometry {
  const out = new Mesher();
  const C = white
    ? { plate: '#d9d4c8', rim: '#f4f1ea', head: '#c9c3b6', belly: '#b9b2a4', leg: '#e6e0d4', eye: '#3a3634' }
    : { plate: '#454a53', rim: '#7b818b', head: '#353940', belly: '#6b665f', leg: '#9b948a', eye: '#0d0e10' };
  const P = BUG_PLATE;
  const nu = detail ? 8 : 5;
  // 몸 폭: 가운데가 가장 넓은 타원
  const halfW = (z: number) => P.halfW * Math.pow(Math.max(0, 1 - (z / (BUG_LEN * 0.56)) ** 2), 0.45);
  const plate = (zc: number, wScale: number, hScale: number, seed: number) => {
    out.add(
      sheet(nu, 2, (u, v) => {
        const z = zc + P.len / 2 - v * P.len;
        // 앞 가장자리(v 0)는 앞 마디 밑으로 들어가게 조금 작게, 뒤 가장자리는 들어 올린다
        const k = (0.93 + 0.07 * v) * wScale;
        const a = Math.PI * u;
        const w = halfW(z) * k;
        const h = P.h * hScale * (0.93 + 0.07 * v);
        return [Math.cos(a) * w, P.skirt + Math.pow(Math.sin(a), 0.75) * h + v * 0.01, z];
      }, (u, v) => {
        const c = tmp.set(v > 0.7 ? C.rim : C.plate);
        // 등 마루는 조금 밝게, 옆 가장자리는 어둡게, 마디마다 얼룩
        const ridge = Math.sin(Math.PI * u);
        return c.multiplyScalar(0.8 + 0.25 * ridge + 0.08 * (hash(seed, u * 7, v * 3) - 0.5));
      }),
      I,
    );
  };
  for (let i = 0; i < BUG_PLATES; i++) plate(P.first - i * P.gap, 1, 1, i);
  // 꼬리 마디 두 개와 꼬리판
  const tail0 = P.first - BUG_PLATES * P.gap;
  plate(tail0 + 0.01, 0.95, 0.75, 8);
  plate(tail0 - 0.045, 0.75, 0.6, 9);
  // 머리: 앞으로 둥근 반 타원
  out.add(new THREE.SphereGeometry(1, nu + 2, 4, 0, TAU, 0, Math.PI / 2), place(0, P.skirt, P.first + 0.075, 0, 0, 0.14, 0.09, 0.075), C.head);
  // 배: 밑에서 보면 비치지 않게
  out.add(belly(detail ? 12 : 8), place(0, P.skirt * 0.9, -0.02, 0, 0, 0.2, 1, BUG_LEN * 0.5), C.belly);
  if (!detail) return out.build();
  // 눈
  for (const s of [1, -1]) out.add(ball(5, 3), place(s * 0.105, P.skirt + 0.04, P.first + 0.1, 0, 0, 0.022), C.eye);
  // 더듬이: 머리 앞 옆에서 앞·바깥으로 뻗어 끝이 처진다
  for (const s of [1, -1]) {
    const pts = [new V(s * 0.07, 0.06, 0.38), new V(s * 0.13, 0.08, 0.45), new V(s * 0.2, 0.07, 0.5), new V(s * 0.26, 0.035, 0.53)];
    const base = pts[0];
    out.add(tube(pts, (t) => 0.013 - 0.006 * t, 3), I, C.head, 0, (p) => [PART.ANTENNA, 0, s, clamp01(p.distanceTo(base) / 0.24)]);
  }
  // 꼬리 돌기
  for (const s of [1, -1]) out.add(tube([new V(s * 0.05, 0.05, tail0 - 0.07), new V(s * 0.1, 0.04, tail0 - 0.14)], (t) => 0.018 - 0.01 * t, 3), I, C.plate);
  // 다리 7쌍: 등판 밑 옆구리에서 나와 바깥 아래로. 앞다리는 앞으로, 뒷다리는 뒤로 조금 벌린다.
  // 물결 걸음: 뒤에서 앞으로 위상이 밀리고 좌우는 반대
  for (let i = 0; i < BUG_PLATES; i++) {
    const z = P.first - i * P.gap - 0.01;
    const spread = (z - 0.03) * 0.35;
    for (const s of [1, -1])
      leg(out, [new V(s * 0.12, 0.055, z), new V(s * 0.21, 0.075, z + spread * 0.5), new V(s * 0.27, 0.0, z + spread)], 0.014, 0.008, 3, C.leg, i * 0.9 + (s > 0 ? 0 : Math.PI), s);
  }
  return out.build();
}

// ---------- 거미 ----------

/** 거미 다리 붙은 자리(머리가슴 옆)와 뻗는 방향(+x에서 +z 쪽으로, 라디안), 길이 배율 */
const SPIDER_LEGS = [
  { z: 0.17, yaw: 1.0, k: 1.08 },
  { z: 0.12, yaw: 0.38, k: 1.0 },
  { z: 0.07, yaw: -0.25, k: 0.86 },
  { z: 0.02, yaw: -0.85, k: 1.1 },
];

/**
 * 거미: 머리가슴과 둥근 배(위에 붉은 무늬), 눈 무리, 위턱, 더듬이다리, 높은 무릎으로 꺾인 다리 8개.
 * 다리는 L1·R2·L3·R4와 R1·L2·R3·L4 두 묶음이 번갈아 딛는다. 백발 거미는 몸과 다리가 은빛이다
 */
export function spider(silver: boolean, detail: boolean): THREE.BufferGeometry {
  const out = new Mesher();
  const C = silver
    ? { ceph: '#b9bec7', abd: '#d4d8de', leg: '#c3c8d0', joint: '#8e949e', mark: '#d42a42', eye: '#1a1a1e' }
    : { ceph: '#2a2526', abd: '#352d2d', leg: '#231e1e', joint: '#4a3f3c', mark: '#d42a42', eye: '#050505' };
  const ws = detail ? 10 : 7;
  out.add(ball(ws, detail ? 6 : 4), place(0, 0.16, 0.1, 0, 0.12, 0.095, 0.065, 0.12), C.ceph);
  // 배: 위쪽 가운데 붉은 줄무늬(모래시계 꼴)
  out.add(ball(ws + 2, detail ? 8 : 5), place(0, 0.2, -0.17, 0, -0.25, 0.15, 0.13, 0.19), (p) => {
    const top = p.y > 0.35 && Math.abs(p.x) < 0.28 + 0.18 * Math.abs(Math.sin(p.z * 5));
    const c = tmp.set(top && p.z > -0.75 ? C.mark : C.abd);
    return c.multiplyScalar(0.85 + 0.25 * p.y);
  });
  if (!detail) return out.build();
  out.add(ball(5, 3), place(0, 0.17, -0.01, 0, 0, 0.04), C.ceph);
  // 눈 무리
  for (const [x, y, z, r] of [
    [0.025, 0.205, 0.205, 0.018],
    [-0.025, 0.205, 0.205, 0.018],
    [0.055, 0.195, 0.19, 0.012],
    [-0.055, 0.195, 0.19, 0.012],
    [0.03, 0.218, 0.17, 0.01],
    [-0.03, 0.218, 0.17, 0.01],
  ])
    out.add(ball(5, 3), place(x, y, z, 0, 0, r), C.eye);
  // 위턱과 더듬이다리
  for (const s of [1, -1]) {
    out.add(ball(5, 3), place(s * 0.03, 0.12, 0.215, 0, 0.5, 0.025, 0.04, 0.025), C.ceph);
    out.add(tube([new V(s * 0.05, 0.13, 0.2), new V(s * 0.08, 0.16, 0.27), new V(s * 0.09, 0.08, 0.32)], (t) => 0.016 - 0.005 * t, 4), I, C.leg, 0, [PART.ANTENNA, 1, s, 0.4]);
  }
  for (const s of [1, -1])
    SPIDER_LEGS.forEach((L, k) => {
      const dx = Math.cos(L.yaw) * s;
      const dz = Math.sin(L.yaw);
      const at = (rad: number, y: number) => new V(s * 0.07 + dx * rad * L.k, y, L.z + dz * rad * L.k);
      const pts = [at(0, 0.15), at(0.13, 0.27), at(0.26, 0.33), at(0.42, 0.2), at(0.53, 0.07), at(0.6, 0)];
      leg(out, pts, 0.02, 0.008, 4, C.leg, ((k + (s > 0 ? 0 : 1)) % 2) * Math.PI, s);
      // 무릎 마디
      out.add(ball(4, 3), place(pts[2].x, pts[2].y, pts[2].z, 0, 0, 0.02), C.joint, 0, [PART.LEG, ((k + (s > 0 ? 0 : 1)) % 2) * Math.PI, s, 0.45]);
    });
  return out.build();
}

// ---------- 달팽이 ----------

/** 달팽이 껍데기 변이: 0 보통, 1 금빛, 2 무지갯빛 */
export type ShellLook = 0 | 1 | 2;
/** 눈자루 회전축 (몸 기준, 머리 위) */
export const SNAIL_HEAD = new THREE.Vector3(0, 0.12, 0.34);
const SHELL = { center: new V(0, 0.29, -0.1), r: 0.18, turns: 3, tube: 0.45, spire: 0.09 };

function shellColor(look: ShellLook, theta: number, phi: number, s: number): THREE.Color {
  const growth = 0.88 + 0.12 * Math.sin(theta * 22);
  const f = ((phi / TAU) % 1 + 1) % 1;
  const band = (f > 0.18 && f < 0.26) || (f > 0.42 && f < 0.47) || (f > 0.6 && f < 0.68);
  if (look === 2) {
    const c = tmp.setHSL((((theta / TAU) * 0.35 + f * 0.15) % 1 + 1) % 1, 0.7, band ? 0.38 : 0.58);
    return c.multiplyScalar(growth);
  }
  const base = look === 1 ? (band ? '#c58f1c' : '#f2cb52') : band ? '#4f3220' : '#c8a258';
  // 꼭대기(안쪽 고리)는 조금 바래 있다
  return mix(base, look === 1 ? '#fff0b0' : '#d8c8a8', (1 - s) * 0.5).multiplyScalar(growth);
}

/**
 * 달팽이 껍데기: 로그 나선을 따라 굵어지는 관. 고리 사이가 맞닿게 관 굵기를 반지름에 비례시킨다
 * ((1 − k) / (1 + k) = e^(−2πb)). 감기는 면은 몸 옆에서 보이게 y·z 평면이고, 꼭대기는 한쪽(+x)으로 조금 솟는다
 */
function shell(out: Mesher, look: ShellLook, detail: boolean): void {
  const k = SHELL.tube;
  const b = -Math.log((1 - k) / (1 + k)) / TAU;
  const tMax = SHELL.turns * TAU;
  // 입구(s = 1)가 아래 앞(몸 쪽)을 보게
  const end = Math.atan2(-0.95, 0.3);
  const rings = detail ? SHELL.turns * 15 : SHELL.turns * 7;
  const sides = detail ? 9 : 6;
  const at = (s: number, phi: number): [number, number, number] => {
    const theta = tMax * s;
    const r = SHELL.r * Math.exp(b * (theta - tMax));
    const psi = end - (tMax - theta);
    const rho = k * r;
    const ry = Math.sin(psi);
    const rz = Math.cos(psi);
    const c = SHELL.center;
    const x = SHELL.spire * (1 - r / SHELL.r);
    return [c.x + x + Math.sin(phi) * rho, c.y + ry * (r + Math.cos(phi) * rho), c.z + rz * (r + Math.cos(phi) * rho)];
  };
  out.add(
    sheet(rings, sides, (u, v) => at(u, v * TAU), (u, v) => shellColor(look, tMax * u, v * TAU, u)),
    I,
  );
}

/**
 * 달팽이 몸: 꼬리로 뾰족해지고 머리 쪽이 들린 미끈한 몸과 배발(밑판), 그 위 껍데기.
 * 눈자루는 따로(snailStalks) 그려 움츠릴 수 있게 한다
 */
export function snail(look: ShellLook, detail: boolean): THREE.BufferGeometry {
  const out = new Mesher();
  const nu = detail ? 10 : 6;
  const nv = detail ? 16 : 8;
  const L0 = -0.42;
  const L1 = 0.4;
  const halfW = (v: number) => 0.115 * Math.pow(smooth(0, 0.55, v), 0.6) * (v > 0.86 ? Math.sqrt(Math.max(0, 1 - ((v - 0.86) / 0.14) ** 2)) : 1);
  const height = (v: number) => (0.06 + 0.07 * smooth(0.6, 0.95, v)) * Math.pow(smooth(0, 0.4, v), 0.5);
  out.add(
    sheet(nu, nv, (u, v) => {
      const a = Math.PI * u;
      const w = halfW(v) + 0.003;
      return [Math.cos(a) * w, Math.pow(Math.sin(a), 0.8) * height(v) + 0.004, L0 + v * (L1 - L0)];
    }, (u, v) => {
      // 등은 짙고 옆은 옅다. 잔 돌기 얼룩
      const c = mix('#a8987f', '#6f604e', Math.sin(Math.PI * u) * 0.8 + smooth(0.8, 1, v) * 0.3);
      return c.multiplyScalar(0.9 + 0.2 * hash(u * 9, v * 17, 3.3));
    }),
    I,
  );
  // 배발: 바닥 판 (가장자리 물결 무늬는 옅은 색으로)
  out.add(
    sheet(4, nv, (u, v) => [(1 - 2 * u) * (halfW(v) + 0.003), 0.003, L0 + v * (L1 - L0)], (_u, v) => mix('#c7b9a2', '#9e8f78', Math.abs(Math.sin(v * 40)) * 0.4)),
    I,
  );
  shell(out, look, detail);
  return out.build();
}

/** 눈자루 두 쌍 (원점은 SNAIL_HEAD). 위 긴 쌍 끝에 눈, 아래 짧은 쌍은 더듬이 */
export function snailStalks(): THREE.BufferGeometry {
  const out = new Mesher();
  for (const s of [1, -1]) {
    const tip = new V(s * 0.085, 0.17, 0.08);
    out.add(tube([new V(s * 0.03, 0, 0), new V(s * 0.06, 0.09, 0.04), tip], (t) => 0.017 - 0.006 * t, 5), I, (p) => mix('#8f7f6a', '#5c4e40', p.y / 0.17));
    out.add(ball(6, 4), place(tip.x, tip.y + 0.008, tip.z, 0, 0, 0.02), '#2a221c');
    out.add(tube([new V(s * 0.04, -0.04, 0.02), new V(s * 0.07, -0.02, 0.07), new V(s * 0.08, -0.04, 0.1)], (t) => 0.013 - 0.005 * t, 4), I, '#8f7f6a');
  }
  return out.build();
}

/** 점액 자국 한 조각: 바닥에 붙는 둥근 판 (지나간 길을 따라 늘어놓는다) */
export function slimeSpot(): THREE.BufferGeometry {
  return new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2).scale(0.075, 1, 0.1);
}

// ---------- 지렁이 ----------

/** 지렁이 마디 하나: 앞뒤로 홈이 진 짧은 고리 (축이 z). 색은 인스턴스 색이 정한다 */
export function wormRing(detail: boolean): THREE.BufferGeometry {
  const g = lathe(
    [
      [0, -0.036],
      [0.028, -0.032],
      [0.042, -0.016],
      [0.045, 0],
      [0.042, 0.016],
      [0.028, 0.032],
      [0, 0.036],
    ],
    detail ? 8 : 5,
  ).rotateX(Math.PI / 2);
  const out = new Mesher();
  // 홈(앞뒤 끝)은 조금 어둡고, 등(+y)은 짙다
  out.add(g, I, (p) => tmp.setScalar(0.75 + 0.25 * (1 - Math.abs(p.z) / 0.036)).multiplyScalar(1 - 0.15 * Math.max(0, p.y / 0.045)));
  g.dispose();
  return out.build();
}

/** 지렁이 마디 수와 간격 (칸), 환대(색이 옅고 굵은 띠)가 있는 마디 */
export const WORM_RINGS = 20;
export const WORM_GAP = 0.048;
export const CLITELLUM = [4, 5, 6] as const;
export const WORM_SKIN = '#c47a76';
export const WORM_BAND = '#d89a80';

// ---------- 장식 개체 ----------

/** 반딧불이 몸: 검은 딱지날개, 주황 앞가슴(가운데 검은 점), 검은 머리와 더듬이. 빛나는 꽁무니는 fireflyLamp */
export function firefly(): THREE.BufferGeometry {
  const out = new Mesher();
  out.add(ball(8, 5), place(0, 0.035, -0.02, 0, 0, 0.045, 0.03, 0.1), (p) => tmp.set(Math.abs(p.x) < 0.08 ? '#1d1a16' : '#2a251f'));
  out.add(ball(8, 4), place(0, 0.04, 0.08, 0, 0, 0.045, 0.022, 0.035), (p) => tmp.set(Math.abs(p.x) < 0.35 && p.z < 0.3 ? '#1e1a18' : '#d4643a'));
  out.add(ball(6, 4), place(0, 0.035, 0.115, 0, 0, 0.022), '#141210');
  for (const s of [1, -1]) out.add(tube([new V(s * 0.012, 0.04, 0.125), new V(s * 0.03, 0.06, 0.16), new V(s * 0.045, 0.065, 0.19)], () => 0.004, 3), I, '#141210');
  return out.build();
}
/** 반딧불이 꽁무니 발광 마디 (빛 재질로 따로 그린다) */
export function fireflyLamp(): THREE.BufferGeometry {
  const out = new Mesher();
  out.add(ball(8, 5), place(0, 0.03, -0.11, 0, 0, 0.038, 0.026, 0.045), '#ffffff');
  return out.build();
}

/** 나비 몸통: 털 난 가슴, 가는 배, 머리, 끝이 뭉툭한 더듬이 */
export function butterflyBody(): THREE.BufferGeometry {
  const out = new Mesher();
  out.add(ball(8, 5), place(0, 0, 0.03, 0, 0, 0.035, 0.035, 0.07), '#3a2f26');
  out.add(ball(8, 5), place(0, -0.005, -0.12, 0, 0.1, 0.025, 0.025, 0.11), '#2a221c');
  out.add(ball(6, 4), place(0, 0.005, 0.11, 0, 0, 0.026), '#221b16');
  for (const s of [1, -1]) {
    out.add(tube([new V(s * 0.01, 0.02, 0.125), new V(s * 0.05, 0.07, 0.22), new V(s * 0.07, 0.09, 0.28)], () => 0.004, 3), I, '#221b16');
    out.add(ball(4, 3), place(s * 0.072, 0.092, 0.285, 0, 0, 0.012), '#221b16');
  }
  return out.build();
}

/**
 * 나비 오른쪽 날개(+x로 펼침, 회전축 원점): 앞날개와 뒷날개. 뿌리에서 부채꼴로 퍼지는 격자라 날개맥과 가장자리 무늬를
 * 정점 색으로 그린다. 보통 나비는 주황 바탕·검은 맥과 테두리·흰 점, 유리날개나비는 맑은 판·검은 테두리
 */
export function butterflyWing(glass: boolean): THREE.BufferGeometry {
  const out = new Mesher();
  const wing = (a0: number, a1: number, reach: (u: number) => number, veins: number) =>
    sheet(12, 6, (u, v) => {
      const a = a0 + (a1 - a0) * u;
      const r = reach(u) * v;
      return [Math.cos(a) * r, Math.sin(v * Math.PI) * 0.015, Math.sin(a) * r];
    }, (u, v) => {
      const vein = Math.abs(((u * veins) % 1) - 0.5) > 0.42 && v > 0.15;
      const edge = v > 0.82;
      const spot = edge && v < 0.95 && Math.abs(((u * veins * 2) % 1) - 0.5) < 0.18;
      if (glass) return tmp.set(edge || vein ? '#2c2a34' : '#dff4ff');
      if (spot) return tmp.set('#f6f0e0');
      if (edge || vein) return tmp.set('#1e1814');
      return mix('#f0a03a', '#d8661e', v);
    });
  // 앞날개: 앞·바깥으로 길게, 뒷날개: 뒤로 둥글게
  out.add(wing(0.15, 1.35, (u) => 0.3 + 0.12 * Math.sin(u * Math.PI) - 0.06 * u, 6), I);
  out.add(wing(-1.3, 0.1, (u) => 0.22 + 0.06 * Math.sin(u * Math.PI), 5), I);
  return out.build();
}

/**
 * 웅덩이 개구리: 둥근 몸과 넓은 머리, 위로 솟은 금빛 눈, 접은 뒷다리, 앞다리. 등은 초록에 짙은 점, 배는 옅다.
 * 크기는 복셀 개구리(FROG_SCALE을 곱한 뒤)와 비슷하다
 */
export function frog(): THREE.BufferGeometry {
  const out = new Mesher();
  const skin = (p: THREE.Vector3) => {
    const spot = hash(Math.round(p.x * 4), Math.round(p.z * 4), 5.5) > 0.7 && p.y > 0.2;
    return p.y < -0.2 ? tmp.set('#d6dfa8') : tmp.set(spot ? '#2f5a26' : '#4f8c3e').multiplyScalar(0.85 + 0.25 * p.y);
  };
  out.add(ball(12, 8), place(0, 0.13, -0.04, 0, -0.25, 0.2, 0.13, 0.24), skin);
  out.add(ball(10, 6), place(0, 0.15, 0.17, 0, 0.1, 0.17, 0.09, 0.13), skin);
  for (const s of [1, -1]) {
    out.add(ball(8, 6), place(s * 0.095, 0.235, 0.19, 0, 0, 0.05), (p) => tmp.set(p.y > 0.3 && p.z > 0.3 ? (p.z > 0.75 ? '#101010' : '#d6b040') : '#4f8c3e'));
    // 접은 뒷다리: 허벅지와 정강이, 발
    out.add(ball(8, 5), place(s * 0.19, 0.08, -0.14, s * 0.5, 0, 0.07, 0.06, 0.15), skin);
    out.add(ball(6, 4), place(s * 0.24, 0.04, -0.02, -s * 0.3, 0, 0.05, 0.035, 0.12), skin);
    out.add(ball(6, 3), place(s * 0.27, 0.008, -0.2, s * 0.4, 0, 0.07, 0.01, 0.09), '#5f9a48');
    // 앞다리
    out.add(tube([new V(s * 0.13, 0.1, 0.12), new V(s * 0.17, 0.05, 0.2), new V(s * 0.18, 0.01, 0.24)], () => 0.022, 5), I, '#5f9a48');
  }
  return out.build();
}
