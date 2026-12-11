/**
 * 실사풍(품질 보통·높음) 식물·버섯·낙엽 모델. 복셀 화면(낮음)은 models.ts의 미니 복셀 모델을 그대로 쓴다.
 * 모양은 docs/prototypes/realistic-sample.html의 이끼 쿠션·풀잎·고사리·버섯을 칸 크기에 맞춰 옮겼다.
 * 좌표는 칸 단위이고 원점은 칸 바닥 가운데다 (models.ts와 같다). 색은 정점 색(선형)으로 굽는다.
 * 바람에 흔들리는 모델은 정점마다 흔들림 무게(swayW)를 갖는다: 그 정점이 뿌리(또는 붙은 줄기 자리)에서 얼마나 먼지.
 */
import * as THREE from 'three';
import { FLOWER_COLORS, LEAF_LITTER } from './models';
import { hash } from './textures';

const TAU = Math.PI * 2;
const V = THREE.Vector3;

export type ColorFn = (local: THREE.Vector3) => THREE.Color;
type SwayFn = (local: THREE.Vector3) => number;
/** 정점 셰이더로 움직이는 부분의 정보 (rig.ts): [부분 종류, 위상, 쪽, 무게]. 조각 자신의 좌표로 정한다 */
export type Rig = readonly [number, number, number, number];
export type RigFn = (local: THREE.Vector3) => Rig;

/** 정점 색 계산용 임시 색 (함수가 돌려준 색은 곧바로 복사하므로 다시 써도 된다) */
const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
/** sRGB 색 a → b를 t만큼 섞은 색 (선형으로 섞는다) */
export const mix = (a: string, b: string, t: number): THREE.Color => tmpA.set(a).lerp(tmpB.set(b), Math.min(1, Math.max(0, t)));
/** 색 c의 밝기를 k배 */
export const shade = (c: THREE.Color, k: number): THREE.Color => c.multiplyScalar(k);

/**
 * 여러 조각을 하나의 지오메트리(위치·법선·정점 색·흔들림 무게)로 합친다.
 * 생물 모델(critter-models.ts)은 흔들림 대신 정점마다 rig(vec4)를 단다: 한 번이라도 rig를 주면 build가 rig 속성을 만든다
 */
export class Mesher {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private sway: number[] = [];
  private rig: number[] = [];
  private rigged = false;
  private index: number[] = [];
  private readonly p = new V();
  private readonly n = new V();
  private readonly nm = new THREE.Matrix3();

  /** src를 m만큼 옮겨 더한다. color·sway는 옮기기 전(조각 자신의) 좌표로 정한다. color가 없으면 src의 정점 색 */
  add(src: THREE.BufferGeometry, m: THREE.Matrix4, color?: ColorFn | string, sway: SwayFn | number = 0, rig?: RigFn | Rig): this {
    if (rig) this.rigged = true;
    const P = src.getAttribute('position');
    if (!src.getAttribute('normal')) src.computeVertexNormals();
    const N = src.getAttribute('normal');
    const C = src.getAttribute('color');
    this.nm.getNormalMatrix(m);
    const base = this.pos.length / 3;
    const fixed = typeof color === 'string' ? new THREE.Color(color) : null;
    for (let v = 0; v < P.count; v++) {
      this.p.fromBufferAttribute(P, v);
      const c = fixed ?? (typeof color === 'function' ? color(this.p) : tmpA.fromBufferAttribute(C, v));
      this.col.push(c.r, c.g, c.b);
      this.sway.push(typeof sway === 'number' ? sway : sway(this.p));
      const r = rig === undefined ? RIG_NONE : typeof rig === 'function' ? rig(this.p) : rig;
      this.rig.push(r[0], r[1], r[2], r[3]);
      this.p.applyMatrix4(m);
      this.pos.push(this.p.x, this.p.y, this.p.z);
      this.n.fromBufferAttribute(N, v).applyMatrix3(this.nm).normalize();
      this.nor.push(this.n.x, this.n.y, this.n.z);
    }
    const I = src.getIndex();
    if (I) for (let k = 0; k < I.count; k++) this.index.push(base + I.getX(k));
    else for (let k = 0; k < P.count; k++) this.index.push(base + k);
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('swayW', new THREE.Float32BufferAttribute(this.sway, 1));
    if (this.rigged) g.setAttribute('rig', new THREE.Float32BufferAttribute(this.rig, 4));
    g.setIndex(this.index);
    return g;
  }
}

const RIG_NONE: Rig = [0, 0, 0, 0];

const M = () => new THREE.Matrix4();
/** 자리 (x, y, z), y축 회전 yaw, x축으로 숙이기 pitch, 크기 (sx, sy, sz) */
export function place(x: number, y: number, z: number, yaw = 0, pitch = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  return M().compose(new V(x, y, z), q, new V(sx, sy, sz));
}

/**
 * u(0~1, nu칸) × v(0~1, nv칸) 격자 판. at(u, v)가 자리, col(u, v)가 색을 정한다. 휘어진 잎·꽃잎·낙엽에 쓴다.
 * 매끄러운 법선은 computeVertexNormals로 구한다
 */
export function sheet(nu: number, nv: number, at: (u: number, v: number) => [number, number, number], col: (u: number, v: number) => THREE.Color): THREE.BufferGeometry {
  const pos: number[] = [];
  const c: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const u = i / nu;
      const v = j / nv;
      pos.push(...at(u, v));
      const k = col(u, v);
      c.push(k.r, k.g, k.b);
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j;
        const b = a + nv + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 돌림판(Lathe) 윤곽 [반지름, 높이] 목록 → 지오메트리 */
export const lathe = (pts: ReadonlyArray<readonly [number, number]>, seg: number, k = 1) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r * k, y * k)),
    seg,
  );

// ---------- 이끼·클로버 (가까이서만, 멀리서는 지형 색) ----------

/**
 * 반구 하나: 이끼 쿠션 조각. 둘레 7, 높이 2칸으로 성기게 (쿠션 다섯이면 칸마다 삼각형 약 100).
 * 이끼는 수천 칸까지 늘고 눈높이(피사계 심도)·그림자에서 여러 번 그려져서, 8×3 반구 여덟 개(약 320)는
 * 품질 높음 눈높이에서 GPU 시간을 5ms 가까이 늘렸다. 가까이서 봐도 모양 차이는 거의 없었다
 */
const DOME = new THREE.SphereGeometry(1, 7, 2, 0, TAU, 0, Math.PI / 2);

/**
 * 이끼 쿠션: 납작한 반구 여섯 개가 칸을 덮고 가장자리로 조금 넘친다(옆 칸 쿠션과 겹쳐 틈이 안 보이게).
 * 꼭대기가 밝고 밑동이 어둡다. 표면을 조금 울퉁불퉁하게 해 매끈한 공처럼 보이지 않게 한다.
 * 에너지 색은 인스턴스 색으로 곱한다.
 */
export function mossCushions(): THREE.BufferGeometry {
  const out = new Mesher();
  const spots: Array<[number, number, number]> = [
    [-0.28, -0.26, 0.28],
    [0.2, -0.3, 0.25],
    [-0.3, 0.22, 0.26],
    [0.24, 0.26, 0.29],
    [-0.02, 0.0, 0.28],
  ];
  const greens = ['#3a6424', '#4a7a2c', '#2f5a1f', '#42702a'];
  spots.forEach(([x, z, r], k) => {
    const h = 0.45 + 0.25 * hash(k, 3, 1);
    const dome = DOME.clone();
    // 표면 울퉁불퉁: 위치 해시라 이음매 정점도 같은 만큼 움직인다
    const P = dome.getAttribute('position');
    for (let v = 0; v < P.count; v++) {
      const px = P.getX(v);
      const py = P.getY(v);
      const pz = P.getZ(v);
      const b = 1 + 0.14 * (hash(Math.round(px * 40) + k * 7, Math.round(py * 40), Math.round(pz * 40)) - 0.5);
      P.setXYZ(v, px * b, py > 0.01 ? py * b : 0, pz * b);
    }
    dome.computeVertexNormals();
    const base = greens[k % greens.length];
    out.add(dome, place(x, -0.03, z, hash(k, 5, 2) * TAU, 0, r, r * h, r * (0.85 + 0.3 * hash(k, 6, 3))), (p) => {
      const top = p.y;
      const c = top > 0.8 ? mix(base, '#6f9a3c', (top - 0.8) * 3) : top < 0.35 ? mix('#1f3d14', base, top / 0.35) : tmpA.set(base);
      // 잔털 같은 얼룩: 정점마다 밝기를 크게 흔든다
      return shade(c, 0.8 + 0.4 * hash(Math.round(p.x * 30), Math.round(p.y * 30) + k, Math.round(p.z * 30)));
    });
    dome.dispose();
  });
  return out.build();
}

/** 세 잎 하나의 잎 한 장: 둥근 하트 꼴 (원판을 앞뒤로 늘리고 안쪽을 오목하게) */
const LEAFLET = new THREE.CircleGeometry(1, 8).rotateX(-Math.PI / 2);

/**
 * 클로버 덮개: 짧은 잎자루 위 세 잎이 칸에 일곱 개. 잎 가운데가 옅다(흰 무늬).
 * 이끼(누런 초록)보다 푸르고 밝다 (models.ts cloverPatch와 같은 계열)
 */
export function cloverPatch3d(): THREE.BufferGeometry {
  const out = new Mesher();
  const stalk = new THREE.CylinderGeometry(0.008, 0.01, 1, 3, 1, true).translate(0, 0.5, 0);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * TAU + hash(k, 1, 9);
    const d = k === 0 ? 0 : 0.3 + 0.08 * hash(k, 2, 9);
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    const h = 0.07 + 0.12 * hash(k, 3, 9);
    const s = 1.3 + 0.5 * hash(k, 4, 9);
    out.add(stalk, place(x, 0, z, 0, 0, 1, h, 1), '#3b7a37');
    const turn = hash(k, 5, 9) * TAU;
    for (let q = 0; q < 3; q++) {
      const yaw = turn + (q * TAU) / 3;
      out.add(LEAFLET, place(x + Math.sin(yaw) * 0.065 * s, h, z + Math.cos(yaw) * 0.065 * s, yaw, -0.18, 0.07 * s, 0.07 * s, 0.085 * s), (p) => {
        // p는 반지름 1 원판: 가운데가 옅고 가장자리가 짙다
        const r = Math.hypot(p.x, p.z);
        return r < 0.45 ? mix('#8cc47e', '#4c9a50', r / 0.45) : mix('#4c9a50', '#2f6e36', (r - 0.45) / 0.55);
      });
    }
  }
  stalk.dispose();
  return out.build();
}

// ---------- 풀 (줄기·잎) ----------

/**
 * 줄기 한 칸: 높이 1, 반지름 1인 가는 원통 (인스턴스 행렬로 굵기와 기울기를 준다).
 * 칸마다 아래·위 끝을 휘어진 줄기 선 위 두 점에 맞춰 이어 붙이면 휜 줄기가 된다 (flora.ts).
 * 흔들림 무게는 칸 안 높이(0~1): 인스턴스의 줄기 밑동부터 높이에 더해진다
 */
export function stemSegment(): THREE.BufferGeometry {
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0);
  const g = new Mesher().add(cyl, M(), (p) => mix('#365d24', '#467a2e', p.y), (p) => p.y).build();
  cyl.dispose();
  return g;
}

/**
 * 풀잎: 원점(줄기)에서 +z로 길이 1만큼 뻗는 길쭉한 잎. 처음엔 살짝 솟았다가 끝으로 처지고, 가운데 잎맥을 따라
 * 가장자리가 조금 들려 V자로 접힌다. 끝이 밝다. 흔들림 무게는 줄기에서 먼 만큼
 */
export function grassBlade(): THREE.BufferGeometry {
  const g = sheet(
    8,
    2,
    (u, v) => {
      const w = 0.085 * Math.sin(Math.PI * Math.min(1, 0.12 + Math.pow(u, 0.75) * 0.88));
      const x = (v * 2 - 1) * w;
      return [x, 0.34 * u - 0.66 * u * u + Math.abs(x) * 0.6, u];
    },
    (u, v) => {
      const c = u < 0.5 ? mix('#4a9a30', '#5fae3a', u * 2) : mix('#5fae3a', '#7cc24e', (u - 0.5) * 2);
      return v === 0.5 ? shade(c, 1.12) : c;
    },
  );
  const out = new Mesher().add(g, M(), undefined, (p) => p.z * 1.3).build();
  g.dispose();
  return out;
}

// ---------- 고사리·다육 ----------

/**
 * 고사리: 가운데에서 일곱 잎이 사방으로 솟았다가 휘어 처진다. 잎자루 양옆으로 작은 잎(마름모)이 짝지어 붙고,
 * 가운데쯤이 가장 길다. 풀잎보다 푸른 초록. 흔들림 무게는 잎 끝으로 갈수록 크다
 */
export function fernBundle3d(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const sw: number[] = [];
  const quad = (pts: THREE.Vector3[], c: THREE.Color, w: number[]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(pts[k].x, pts[k].y, pts[k].z);
      col.push(c.r, c.g, c.b);
      sw.push(w[k]);
    }
  };
  const FRONDS = 7;
  const PAIRS = 10;
  for (let f = 0; f < FRONDS; f++) {
    const a = (f / FRONDS) * TAU + 0.4 * hash(f, 1, 7);
    const len = 0.58 + 0.16 * hash(f, 2, 7);
    const rise = 0.42 + 0.12 * hash(f, 3, 7);
    const dir = new V(Math.sin(a), 0, Math.cos(a));
    const side = new V(dir.z, 0, -dir.x);
    const at = (t: number) => dir.clone().multiplyScalar(t * len).setY(0.03 + Math.sin(t * Math.PI * 0.9) * rise * len);
    const tint = 0.92 + 0.16 * hash(f, 4, 7);
    // 잎자루: 가는 띠
    for (let s = 0; s < PAIRS + 1; s++) {
      const t0 = s / (PAIRS + 1);
      const t1 = (s + 1) / (PAIRS + 1);
      const p0 = at(t0);
      const p1 = at(t1);
      const w = 0.012 * (1 - t0 * 0.6);
      quad([p0.clone().addScaledVector(side, w), p1.clone().addScaledVector(side, w), p1.clone().addScaledVector(side, -w), p0.clone().addScaledVector(side, -w)], shade(tmpA.set('#2f7a4c'), tint), [t0 * 4, t1 * 4, t1 * 4, t0 * 4]);
    }
    // 작은 잎 짝
    for (let k = 1; k <= PAIRS; k++) {
      const t = k / (PAIRS + 1);
      const b = at(t);
      const fwd = at(Math.min(1, t + 0.02)).sub(at(Math.max(0, t - 0.02))).normalize();
      const size = 0.04 + 0.13 * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.95));
      const c = t > 0.75 ? mix('#3f9461', '#6fbf86', (t - 0.75) * 4) : tmpA.set('#3f9461');
      shade(c, tint * (0.95 + 0.1 * hash(f, k, 8)));
      for (const sgn of [1, -1]) {
        // 옆으로 뻗되 잎 끝 쪽으로 조금 젖히고 아래로 처진다
        const out = side.clone().multiplyScalar(sgn).addScaledVector(fwd, 0.45).normalize();
        const tip = b.clone().addScaledVector(out, size).add(new V(0, -0.3 * size, 0));
        const mid = b.clone().addScaledVector(out, size * 0.45);
        const wv = fwd.clone().multiplyScalar(size * 0.2);
        const w0 = t * 4;
        const w1 = w0 + size * 3;
        quad([b, mid.clone().add(wv), tip, mid.clone().sub(wv)], c, [w0, w1 * 0.7 + w0 * 0.3, w1, w1 * 0.7 + w0 * 0.3]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('swayW', new THREE.Float32BufferAttribute(sw, 1));
  g.computeVertexNormals();
  return g;
}

/** 다육 잎 하나: 원점에서 +z로 뻗는 통통한 타원체 (뿌리 쪽이 원점) */
const SUCC_LEAF = new THREE.SphereGeometry(1, 7, 5).translate(0, 0, 1);

/**
 * 다육: 통통한 잎이 세 겹 돌려나는 로제트. 안쪽은 곧게 서고 바깥은 눕는다. 겹마다 반 칸씩 엇갈린다.
 * 푸른 초록에 바깥 잎 끝은 분홍빛 (models.ts succRosette와 같은 계열)
 */
export function succRosette3d(): THREE.BufferGeometry {
  const out = new Mesher();
  const rings = [
    { n: 5, r: 0.03, len: 0.15, tilt: 1.15, c: '#a6d4b4', tip: '#c5e6cc' },
    { n: 8, r: 0.07, len: 0.22, tilt: 0.75, c: '#7cb597', tip: '#a8cfae' },
    { n: 11, r: 0.11, len: 0.28, tilt: 0.3, c: '#5f9a80', tip: '#c98a96' },
  ];
  rings.forEach(({ n, r, len, tilt, c, tip }, ring) => {
    for (let k = 0; k < n; k++) {
      const yaw = ((k + ring * 0.5) / n) * TAU + 0.15 * hash(k, ring, 4);
      const l = len * (0.9 + 0.2 * hash(k, ring, 5));
      out.add(SUCC_LEAF, place(Math.sin(yaw) * r, 0.03 + (2 - ring) * 0.03, Math.cos(yaw) * r, yaw, -tilt, l * 0.36, l * 0.2, l * 0.5), (p) => mix(c, tip, (p.z - 1.2) * 1.3));
    }
  });
  out.add(new THREE.SphereGeometry(0.05, 6, 4), place(0, 0.14, 0, 0, 0, 1, 1.3, 1), '#c5e6cc');
  return out.build();
}

// ---------- 꽃 ----------

/** 꽃이 피고 지는 단계 수: 꽃봉오리, 벌어짐, 활짝, 시듦, 마름 */
export const FLOWER_STAGES = 5;
/**
 * 단계마다: open 꽃잎이 벌어진 정도(1이면 거의 수평, 1을 넘으면 아래로 처진다), size 꽃잎 크기,
 * brown 시든 색으로 바랜 정도, keep 남은 꽃잎 비율
 */
const STAGE = [
  { open: 0.12, size: 0.55, brown: 0, keep: 1 },
  { open: 0.5, size: 0.8, brown: 0, keep: 1 },
  { open: 0.95, size: 1, brown: 0, keep: 1 },
  { open: 1.2, size: 0.95, brown: 0.45, keep: 1 },
  { open: 1.45, size: 0.8, brown: 0.85, keep: 0.6 },
] as const;
/** 꽃 색마다 꽃잎 수와 꽃잎 폭: 노랑 8, 하양 12(가늘게), 분홍 6(넓게), 푸른 꽃 5(넓게) */
const PETALS = [
  { n: 8, w: 0.12, l: 0.28 },
  { n: 12, w: 0.07, l: 0.3 },
  { n: 6, w: 0.15, l: 0.27 },
  { n: 5, w: 0.16, l: 0.25 },
] as const;
/** 꽃받침 높이: 꽃 칸 바닥에서 꽃이 달리는 곳 */
export const FLOWER_TOP = 0.55;

/**
 * 꽃: 줄기 끝 칸에 짧은 꽃대와 꽃잎(가운데가 오목한 타원), 가운데 꽃술. stage(0~4)에 따라 봉오리에서 활짝 폈다가
 * 처지며 갈색으로 마른다. 흔들림 무게는 꽃 칸 안 높이 (인스턴스의 줄기 높이에 더해진다)
 */
export function flowerHead3d(palette: number, stage: number): THREE.BufferGeometry {
  const [petalC, tipC, centerC] = FLOWER_COLORS[palette];
  const { n, w, l } = PETALS[palette];
  const st = STAGE[stage];
  const out = new Mesher();
  const stalk = new THREE.CylinderGeometry(0.022, 0.03, FLOWER_TOP, 5, 1, true).translate(0, FLOWER_TOP / 2, 0);
  out.add(stalk, M(), '#3f6b2a', (p) => p.y);
  // 꽃받침: 작은 초록 잎 다섯
  const sepal = sheet(2, 2, (u, v) => [(v * 2 - 1) * 0.03 * Math.sin(Math.PI * (0.2 + u * 0.8)), u * u * 0.03, u * 0.08], (u) => mix('#3f6b2a', '#5a8a3a', u));
  for (let k = 0; k < 5; k++) out.add(sepal, place(0, FLOWER_TOP - 0.02, 0, (k / 5) * TAU, -0.9 + st.open * 0.3), undefined, FLOWER_TOP);
  const brown = (c: THREE.Color) => c.lerp(tmpB.set('#7a5a32'), st.brown);
  const petal = sheet(
    4,
    2,
    (u, v) => {
      const half = w * Math.sin(Math.PI * Math.min(1, 0.15 + u * 0.95));
      const x = (v * 2 - 1) * half;
      // 가운데가 오목하고, 마를수록 가장자리가 말린다
      return [x * (1 - st.brown * 0.4), u * u * 0.06 + Math.abs(x) * (0.4 + st.brown), u * l];
    },
    (u) => brown(mix(petalC, tipC, u)),
  );
  const kept = Math.max(3, Math.round(n * st.keep));
  const turn = 0.3;
  for (let k = 0; k < kept; k++) {
    const yaw = turn + (Math.floor((k * n) / kept) / n) * TAU;
    // pitch: 0이면 꽃잎이 수평(+z), 음수면 위로 선다. open 1 근처가 거의 수평
    const pitch = -(Math.PI / 2) * (1 - st.open) - 0.08;
    out.add(petal, place(Math.sin(yaw) * 0.04, FLOWER_TOP + 0.01, Math.cos(yaw) * 0.04, yaw, pitch, st.size), undefined, (p) => FLOWER_TOP + p.z);
  }
  // 꽃술: 납작한 반구
  const disc = new THREE.SphereGeometry(0.08, 8, 3, 0, TAU, 0, Math.PI / 2);
  out.add(disc, place(0, FLOWER_TOP + 0.005, 0, 0, 0, 0.6 + 0.4 * Math.min(1, st.open), 0.7, 0.6 + 0.4 * Math.min(1, st.open)), (p) => brown(mix(centerC, '#8a5a1a', 1 - p.y / 0.08).clone()), FLOWER_TOP);
  stalk.dispose();
  sepal.dispose();
  petal.dispose();
  disc.dispose();
  return out.build();
}

// ---------- 버섯 ----------

/** 갓 윗면 윤곽 위 반지름 r 자리의 높이 (윤곽은 가운데에서 바깥으로) */
function capHeight(top: ReadonlyArray<readonly [number, number]>, r: number): number {
  for (let k = 1; k < top.length; k++) {
    const [r0, y0] = top[k - 1];
    const [r1, y1] = top[k];
    if (r <= r1) return y0 + ((y1 - y0) * (r - r0)) / (r1 - r0);
  }
  return top[top.length - 1][1];
}

interface Shroom {
  stem: ReadonlyArray<readonly [number, number]>;
  top: ReadonlyArray<readonly [number, number]>;
  under: ReadonlyArray<readonly [number, number]>;
  stemC: [string, string];
  /** 갓 가운데, 가장자리 */
  capC: [string, string];
  gillC: string;
  spots: number;
  spotR: number;
  seg: number;
}

/** 기둥과 갓(윗면·주름 아랫면)을 돌림판으로 만들고, 갓 위에 흰 점(납작한 공)을 얹는다 */
function shroom(out: Mesher, s: Shroom, m: THREE.Matrix4, seed: number): void {
  const capR = s.top[s.top.length - 1][0];
  const stemTop = s.stem[s.stem.length - 1][1];
  const stem = lathe(s.stem, s.seg);
  out.add(stem, m, (p) => mix(s.stemC[0], s.stemC[1], p.y / stemTop));
  const top = lathe(s.top, s.seg);
  out.add(top, m, (p) => mix(s.capC[0], s.capC[1], Math.hypot(p.x, p.z) / capR));
  const under = lathe(s.under, s.seg);
  out.add(under, m, (p) => shade(tmpA.set(s.gillC), 0.85 + 0.15 * Math.abs(Math.sin(Math.atan2(p.x, p.z) * 18))));
  const dot = new THREE.SphereGeometry(1, 5, 3);
  for (let k = 0; k < s.spots; k++) {
    const a = hash(k, seed, 1) * TAU;
    const r = capR * (0.15 + 0.7 * Math.sqrt(hash(k, seed, 2)));
    const y = capHeight(s.top, r);
    const sr = s.spotR * (0.7 + 0.6 * hash(k, seed, 3));
    const local = place(Math.sin(a) * r, y, Math.cos(a) * r, a, 0, sr, sr * 0.45, sr);
    out.add(dot, m.clone().multiply(local), '#f6eee0');
  }
  stem.dispose();
  top.dispose();
  under.dispose();
  dot.dispose();
}

const RED: Shroom = {
  stem: [
    [0.11, 0],
    [0.12, 0.05],
    [0.09, 0.14],
    [0.08, 0.45],
    [0.075, 0.6],
  ],
  top: [
    [0.001, 0.9],
    [0.2, 0.88],
    [0.35, 0.79],
    [0.46, 0.66],
    [0.5, 0.57],
  ],
  under: [
    [0.5, 0.57],
    [0.42, 0.55],
    [0.22, 0.58],
    [0.075, 0.6],
  ],
  stemC: ['#e3d6bd', '#efe3cf'],
  capC: ['#cf6a4a', '#a9472f'],
  gillC: '#efe3cf',
  spots: 9,
  spotR: 0.045,
  seg: 14,
};

/** 붉은 버섯: 흰 기둥에 붉은 둥근 갓과 흰 점 (복셀 모델과 같은 색) */
export function redMushroom3d(): THREE.BufferGeometry {
  const out = new Mesher();
  shroom(out, RED, M(), 1);
  return out.build();
}

/** 작은 갈색 버섯: 가는 기둥에 고깔 갓 */
export function brownMushroom3d(): THREE.BufferGeometry {
  const out = new Mesher();
  shroom(
    out,
    {
      stem: [
        [0.045, 0],
        [0.04, 0.2],
        [0.035, 0.32],
      ],
      top: [
        [0.001, 0.5],
        [0.08, 0.47],
        [0.16, 0.4],
        [0.22, 0.31],
      ],
      under: [
        [0.22, 0.31],
        [0.12, 0.32],
        [0.035, 0.33],
      ],
      stemC: ['#d8c9ac', '#e8dcc4'],
      capC: ['#8a5a32', '#c9a26b'],
      gillC: '#e8dcc4',
      spots: 0,
      spotR: 0,
      seg: 12,
    },
    M(),
    2,
  );
  return out.build();
}

/**
 * 빛나는 버섯: 가는 기둥에 종 모양 갓이 셋 모여 난다 (애주름버섯 꼴). 옅은 청록이고, 재질이 스스로 빛을 더한다
 */
export function glowMushroom3d(): THREE.BufferGeometry {
  const out = new Mesher();
  const bell: Shroom = {
    stem: [
      [0.035, 0],
      [0.028, 0.45],
      [0.024, 0.62],
    ],
    top: [
      [0.001, 0.84],
      [0.07, 0.82],
      [0.13, 0.74],
      [0.16, 0.64],
      [0.175, 0.57],
    ],
    under: [
      [0.175, 0.57],
      [0.1, 0.6],
      [0.024, 0.62],
    ],
    stemC: ['#d6f5e8', '#ecfff6'],
    capC: ['#d9fbe9', '#8fe0c0'],
    gillC: '#c8f2df',
    spots: 0,
    spotR: 0,
    seg: 12,
  };
  for (const [x, z, s, lean] of [
    [0, 0, 1, 0.05],
    [0.2, 0.1, 0.75, 0.22],
    [-0.12, 0.18, 0.55, -0.25],
  ] as const) {
    const m = place(x, 0, z, Math.atan2(x, z), 0, s);
    m.multiply(M().makeRotationZ(lean));
    shroom(out, bell, m, 3);
  }
  return out.build();
}

/** 거대 버섯 (도감 장식): 굵은 기둥 위로 칸 세 개 너비의 주황 갓과 흰 점 */
export function giantMushroom3d(): THREE.BufferGeometry {
  const out = new Mesher();
  shroom(
    out,
    {
      stem: [
        [0.55, 0],
        [0.6, 0.15],
        [0.48, 0.4],
        [0.42, 1.5],
        [0.4, 2.5],
      ],
      top: [
        [0.001, 3.35],
        [0.7, 3.26],
        [1.2, 3.0],
        [1.55, 2.66],
        [1.68, 2.45],
      ],
      under: [
        [1.68, 2.45],
        [1.3, 2.38],
        [0.8, 2.44],
        [0.4, 2.5],
      ],
      stemC: ['#e6d8bd', '#f0e5cf'],
      capC: ['#d9773f', '#b8562a'],
      gillC: '#f0e2c8',
      spots: 22,
      spotR: 0.14,
      seg: 24,
    },
    M(),
    4,
  );
  return out.build();
}

// ---------- 낙엽·씨앗 ----------

/**
 * 낙엽 한 장: 끝이 뾰족한 달걀꼴 얇은 판. 가장자리와 끝이 조금 말려 들리고, 가운데 잎맥이 밝다.
 * 칸보다 조금 작아 여러 장이 쌓이면 서로 겹쳐 보인다. 잎자루가 짧게 붙는다
 */
export function deadLeaf3d(palette: number): THREE.BufferGeometry {
  const [base, vein, edge] = LEAF_LITTER[palette];
  const L = 0.66;
  const curl = 0.5 + 0.4 * hash(palette, 1, 1);
  const leaf = sheet(
    8,
    4,
    (u, v) => {
      const half = 0.21 * Math.sin(Math.PI * Math.pow(u, 0.8));
      const s = v * 2 - 1;
      const x = s * half;
      return [x, 0.025 + curl * x * x * 1.6 + 0.07 * u * u * u + 0.012 * Math.sin(u * 9 + s), (u - 0.45) * L];
    },
    (u, v) => {
      const s = Math.abs(v * 2 - 1);
      const c = s < 0.01 ? tmpA.set(vein) : s > 0.99 ? tmpA.set(edge) : mix(base, edge, hash(Math.round(u * 8), palette, Math.round(v * 4)) > 0.65 ? 0.6 : 0.1);
      return c;
    },
  );
  const out = new Mesher().add(leaf, M());
  const stalk = new THREE.CylinderGeometry(0.008, 0.01, 0.12, 3, 1, true).rotateX(Math.PI / 2).translate(0, 0.03, -0.45 * L - 0.05);
  out.add(stalk, M(), vein);
  leaf.dispose();
  stalk.dispose();
  return out.build();
}

/** 씨앗: 크림색 물방울꼴이 옆으로 누웠고 끝이 짙다 */
export function seed3d(): THREE.BufferGeometry {
  const g = lathe(
    [
      [0.001, 0],
      [0.04, 0.03],
      [0.06, 0.1],
      [0.05, 0.19],
      [0.02, 0.25],
      [0.001, 0.27],
    ],
    8,
  );
  const out = new Mesher().add(g, place(0, 0.05, -0.13, 0, Math.PI / 2, 1, 1, 0.8), (p) => (p.y > 0.2 ? tmpA.set('#4a3424') : mix('#cdb987', '#e0cfa2', p.y / 0.2))).build();
  g.dispose();
  return out;
}

// ---------- 도감 미리보기 ----------

/**
 * 도감 미리보기용 풀 한 포기: 휜 줄기 세 칸에 잎 다섯.
 * 화면(flora.ts)과 같은 토막·잎 모델을 같은 방법(줄기 선 위 두 점 잇기)으로 붙인다
 */
export function grassTuft(): THREE.BufferGeometry {
  const out = new Mesher();
  const seg = stemSegment();
  const blade = grassBlade();
  const off = (h: number) => 0.035 * h * h;
  for (let h = 0; h < 3; h++) {
    const r = 0.07 - 0.008 * h;
    out.add(seg, M().set(r, off(h + 1) - off(h), 0, off(h), 0, 1, 0, h, 0, 0, r, 0, 0, 0, 0, 1));
  }
  for (const [h, yaw, s] of [
    [0.5, 0.6, 1.4],
    [1.0, 3.4, 1.4],
    [1.6, 1.9, 1.3],
    [2.1, 5.0, 1.2],
    [2.7, 3.0, 1],
  ] as const)
    out.add(blade, place(off(h), h, 0, yaw, 0, s));
  seg.dispose();
  blade.dispose();
  return out.build();
}

/** 도감 미리보기용 꽃: 줄기 한 칸 위에 활짝 핀 꽃 (꽃이 카드를 채우게 줄기는 짧게) */
export function flowerSprig(palette: number): THREE.BufferGeometry {
  const out = new Mesher();
  const seg = stemSegment();
  const head = flowerHead3d(palette, 2);
  out.add(seg, M().makeScale(0.05, 0.6, 0.05));
  out.add(head, place(0, 0.6, 0));
  seg.dispose();
  head.dispose();
  return out.build();
}
