/**
 * 미니 복셀 모델: 칸 하나를 4×4×4로 쪼갠 작은 상자들을 종류별로 하나의 지오메트리로 합친다 (정점 색).
 * 모양과 색은 docs/prototypes/creature-models.html을 그대로 옮겼다.
 * 좌표는 작은 칸 단위의 최소 모서리 [x, y, z]이고, 원점은 칸 바닥 가운데다.
 * 따로 움직이는 부분(다리, 눈자루)은 각자의 회전축이 원점에 오도록 따로 만든다.
 */
import * as THREE from 'three';
import { hash } from './textures';

/** 작은 칸 한 변 (칸의 1/4) */
export const S = 0.25;

export type Vox = [number, number, number, string];

const FACES = [
  { n: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], c: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], c: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]] },
  { n: [0, 0, -1], c: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
] as const;

/**
 * 작은 상자들 → 하나의 지오메트리. 같은 모델 안에서 맞닿은 면은 어차피 안 보이므로 빼서
 * 삼각형 수를 줄인다 (쥐며느리 700마리면 이 차이가 크다).
 */
export function voxGeometry(list: readonly Vox[]): THREE.BufferGeometry {
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const filled = new Set(list.map(([x, y, z]) => key(x, y, z)));
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (const [x, y, z, hex] of list) {
    c.set(hex);
    for (const f of FACES) {
      if (filled.has(key(x + f.n[0], y + f.n[1], z + f.n[2]))) continue;
      const base = pos.length / 3;
      for (const [a, b, d] of f.c) {
        pos.push((x + a) * S, (y + b) * S, (z + d) * S);
        nor.push(...f.n);
        col.push(c.r, c.g, c.b);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

// ---------- 생물 (머리가 +z) ----------

/**
 * 쥐며느리: 마디 5개짜리 납작한 몸과 더듬이. 돌(밝은 회색)·점토(중간 회청색)보다 훨씬 짙은 청흑색이고,
 * 등 마루만 밝게 해서 작게 보여도 바탕과 갈린다.
 */
export function bugBody(): Vox[] {
  const L: Vox[] = [];
  const seg = ['#262d40', '#2e364c'];
  const back = ['#8196c0', '#6a7fa8'];
  for (let z = -2; z <= 1; z++) {
    const k = (z + 2) % 2;
    for (let x = -2; x <= 1; x++) L.push([x, 0, z, x === -2 || x === 1 ? '#1c2131' : seg[k]]);
    for (let x = -1; x <= 0; x++) L.push([x, 1, z, back[k]]);
  }
  L.push(
    [-1, 0, 2, '#1a1e2b'],
    [0, 0, 2, '#1a1e2b'],
    [-1, 0, -3, '#262d40'],
    [0, 0, -3, '#262d40'],
    [-2, 0, 3, '#141824'],
    [1, 0, 3, '#141824'],
    [-1, 1, -3, '#5a6e96'],
    [0, 1, -3, '#5a6e96'],
  );
  return L;
}
/** 번갈아 앞뒤로 움직이는 다리 두 묶음 */
export const BUG_LEGS_A: Vox[] = [
  [-3, 0, 1, '#141824'],
  [2, 0, 0, '#141824'],
  [-3, 0, -1, '#141824'],
];
export const BUG_LEGS_B: Vox[] = [
  [2, 0, 1, '#141824'],
  [-3, 0, 0, '#141824'],
  [2, 0, -1, '#141824'],
];

/**
 * 달팽이: 나선 줄무늬 껍데기와 배발 (눈자루는 따로).
 * 껍데기는 노란 바탕에 짙은 갈색 띠. 예전 갈색·주황 껍데기는 낙엽 색과 거의 같아 낙엽 더미에 묻혔다.
 */
export function snailBody(): Vox[] {
  const L: Vox[] = [];
  for (let z = -3; z <= 2; z++) for (let x = -1; x <= 0; x++) L.push([x, 0, z, z === 2 ? '#b9a284' : '#c9b49a']);
  for (let x = -2; x <= 1; x++)
    for (let y = 1; y <= 4; y++)
      for (let z = -3; z <= 0; z++) {
        const dy = y - 2.5;
        const dz = z + 1.5;
        const dx = x + 0.5;
        const r = Math.hypot(dy, dz);
        if (r * r + dx * dx * 0.8 > 4.4) continue;
        const st = Math.floor((Math.atan2(dy, dz) / Math.PI) * 2 + r * 1.3) & 1;
        L.push([x, y, z, Math.abs(dx) > 1 ? (st ? '#4f3220' : '#cfae3a') : st ? '#5e3c24' : '#e8c84e']);
      }
  L.push([-1, 1, 2, '#c9b49a'], [0, 1, 2, '#c9b49a'], [-1, 0, 3, '#bfa88c'], [0, 0, 3, '#bfa88c']);
  return L;
}
/** 눈자루 두 개. 회전축(원점)은 몸 기준 (0, 2S, 2.5S) */
export const SNAIL_EYES_PIVOT = new THREE.Vector3(0, 2 * S, 2.5 * S);
export const SNAIL_EYES: Vox[] = (
  [
    [-1, 0, 0, '#b9a284'],
    [-1, 1, 0, '#b9a284'],
    [-1, 2, 0, '#3a3028'],
    [0, 0, 0, '#b9a284'],
    [0, 1, 0, '#b9a284'],
    [0, 2, 0, '#3a3028'],
  ] as Vox[]
).map(([x, y, z, c]) => [x, y, z - 0.5, c]);

/** 거미: 검은 몸통과 배, 배 위 붉은 무늬 (다리는 따로). 지형에 없는 붉은 무늬가 위에서 잘 보이게 배 윗면을 덮는다 */
export function spiderBody(): Vox[] {
  const L: Vox[] = [];
  for (let x = -1; x <= 0; x++) for (let z = 1; z <= 2; z++) L.push([x, 1, z, '#2a2526']);
  L.push([-1, 1, 3, '#1f1b1c'], [0, 1, 3, '#1f1b1c']);
  for (let x = -2; x <= 1; x++)
    for (let y = 1; y <= 2; y++)
      for (let z = -3; z <= 0; z++) {
        if ((x === -2 || x === 1) && (z === -3 || z === 0)) continue;
        if (y === 2 && (x === -2 || x === 1)) continue;
        L.push([x, y, z, '#3b3233']);
      }
  L.push([-1, 3, -2, '#d42a42'], [0, 3, -2, '#d42a42'], [-1, 3, -1, '#e8384f'], [0, 3, -1, '#e8384f'], [-1, 2, 0, '#d42a42']);
  return L;
}
/**
 * 거미 다리 하나. 회전축(원점)에서 +x로 뻗고, 끝이 bend(+1 앞, −1 뒤) 쪽으로 꺾인다.
 * 왼쪽 다리는 반대로 꺾인 다리를 y축으로 반 바퀴 돌려 쓴다 (인스턴스는 거울상을 못 만든다).
 */
export function spiderLeg(bend: 1 | -1): Vox[] {
  return (
    [
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 1],
      [4, 0],
      [5, -1],
    ] as const
  ).map(([d, y]) => [d - 0.5, y - 1.5, bend * (d > 2 ? 1 : 0) - 0.5, '#1f1b1c']);
}
/** 다리 회전축: 몸 중심에서 옆으로 이만큼 (작은 칸 0.75개) */
export const SPIDER_LEG_X = 0.75 * S;
export const SPIDER_LEG_Y = 1.5 * S;

/** 지렁이 마디: 작은 칸 하나. 머리 마디는 앞에 하나 더 붙는다 */
export const WORM_SEGMENT: Vox[] = [[-0.5, 0, -0.5, '#ffffff']];
export const WORM_HEAD: Vox[] = [
  [-0.5, 0, -0.5, '#e3929f'],
  [-0.5, 0, 0.5, '#cf7484'],
];
/** 마디 색: 3~4번째는 짙은 띠(환대) */
export const wormSegmentColor = (k: number): string => (k >= 3 && k <= 4 ? '#b85f70' : k % 2 ? '#d9808f' : '#e3929f');

// ---------- 칸 종류 ----------

/** 버섯: 흰 기둥에 붉은 갓과 흰 점. 칸보다 갓이 조금 넓다 */
export function redMushroom(): Vox[] {
  const L: Vox[] = [];
  for (let y = 0; y <= 2; y++) for (let x = -1; x <= 0; x++) for (let z = -1; z <= 0; z++) L.push([x, y, z, '#efe3cf']);
  for (let x = -3; x <= 2; x++)
    for (let z = -3; z <= 2; z++) {
      if ((x === -3 || x === 2) && (z === -3 || z === 2)) continue;
      L.push([x, 3, z, x === -3 || x === 2 || z === -3 || z === 2 ? '#a9472f' : '#c0583c']);
    }
  for (let x = -2; x <= 1; x++)
    for (let z = -2; z <= 1; z++) {
      const spot = (x === -2 && z === 0) || (x === 1 && z === -1) || (x === 0 && z === 1) || (x === -1 && z === -2);
      L.push([x, 4, z, spot ? '#f6eee0' : '#c86244']);
    }
  L.push([-1, 5, -1, '#cf6a4a'], [0, 5, 0, '#f6eee0'], [-1, 5, 0, '#cf6a4a'], [0, 5, -1, '#cf6a4a'], [2, 3, 0, '#f6eee0']);
  return L;
}
/** 작은 갈색 버섯 */
export const BROWN_MUSHROOM: Vox[] = [
  [0, 0, 0, '#e8dcc4'],
  [0, 1, 0, '#e8dcc4'],
  [-1, 2, -1, '#b9894f'],
  [0, 2, -1, '#c9a26b'],
  [-1, 2, 0, '#c9a26b'],
  [0, 2, 0, '#b9894f'],
  [0, 3, 0, '#c9a26b'],
  [-1, 3, -1, '#c9a26b'],
  [1, 2, 0, '#b9894f'],
  [0, 2, 1, '#b9894f'],
];

/** 이끼 덩어리: 높이 1~3의 작은 기둥 4×4가 칸을 덮는다. 초록 세 가지에 연둣빛 끝 */
export function mossClumps(): Vox[] {
  const L: Vox[] = [];
  const greens = ['#4e8a2e', '#6aa33c', '#3e7326'];
  for (let x = -2; x < 2; x++)
    for (let z = -2; z < 2; z++) {
      const v = hash(x, 1, z);
      const h = 1 + (v > 0.55 ? 1 : 0) + (v > 0.88 ? 1 : 0);
      for (let y = 0; y < h; y++)
        L.push([x, y, z, y === h - 1 && hash(x, y, z) > 0.7 ? '#9bc45a' : greens[Math.floor(hash(z, y, x) * 3)]]);
    }
  return L;
}

/** 줄기: 칸 높이만큼의 가는 기둥. 아래 한 칸은 짙은 마디 */
export const STEM: Vox[] = [0, 1, 2, 3].map((y) => [-0.5, y, -0.5, y === 0 ? '#365d24' : '#3f6b2a']);

/**
 * 잎: 원점(줄기 쪽)에서 +z로 뻗으며 끝으로 갈수록 처지는 얇은 판.
 * 가운데가 넓고 끝이 밝다. 색은 프로토타입 풀 잎과 같다.
 */
export function leafPlate(): Vox[] {
  const L: Vox[] = [];
  for (let k = 1; k <= 6; k++) {
    const y = -Math.floor((k * k) / 14) - 0.5;
    const c = k > 4 ? '#7cc24e' : '#5fae3a';
    L.push([-0.5, y, k - 0.5, c]);
    if (k >= 2 && k <= 4) L.push([-1.5, y, k - 0.5, '#4a9a30'], [0.5, y, k - 0.5, '#4a9a30']);
    else if (k === 5) L.push([0.5, y, k - 0.5, c]);
  }
  return L;
}
/** 잎 판이 시작하는 곳: 잎 칸 중심에서 줄기 쪽으로 이만큼 */
export const LEAF_BACK = 0.75;

/** 시든 잎 세 가지 (바탕, 잎맥, 가장자리): 주황, 황토, 적갈색 */
export const LEAF_LITTER = [
  ['#8f5a2e', '#a9743f', '#6e4222'],
  ['#8a6d34', '#a3864a', '#6a5226'],
  ['#7c3f2a', '#95573a', '#5e2e1f'],
] as const;
/** 낙엽 한 장: 길이 5, 폭 3, 밝은 잎맥, 끝이 살짝 말려 올라간다 */
export function deadLeaf(palette: number): Vox[] {
  const [base, vein, edge] = LEAF_LITTER[palette];
  const L: Vox[] = [];
  for (let a = -2; a <= 2; a++)
    for (let b = -1; b <= 1; b++) {
      if (Math.abs(a) === 2 && b !== 0) continue;
      const y = Math.abs(a) === 2 && hash(palette, 3, a) > 0.4 ? 1 : 0;
      const c = b === 0 ? vein : Math.abs(a) >= 1 && hash(a, b, palette) > 0.6 ? edge : base;
      L.push([b - 0.5, y, a - 0.5, c]);
    }
  return L;
}
/** 씨앗: 크림색 몸에 짙은 끝 */
export const SEED: Vox[] = [
  [-1.5, 0, -0.5, '#d6c393'],
  [-0.5, 0, -0.5, '#d6c393'],
  [0.5, 0, -0.5, '#4a3424'],
];

// ---------- 새 식물 (SPEC-v2 1절) ----------

/** 칸 가운데 기준 작은 칸 중심 (a, y, d)를 수평으로 q번 90° 돌린 Vox (최소 모서리 = 중심 − 0.5) */
function turned(a: number, y: number, d: number, q: number, color: string): Vox {
  let x = a;
  let z = d;
  for (let k = 0; k < q; k++) [x, z] = [z, -x];
  return [x - 0.5, y, z - 0.5, color];
}

/**
 * 고사리: 가운데 순에서 네 방향으로 솟았다가 휘어 처지는 잎 다발. 잎자루 양옆에 작은 잎.
 * 풀 잎(#5fae3a)보다 푸른 초록이라 풀숲 아래에서도 갈린다.
 */
export function fernBundle(): Vox[] {
  const L: Vox[] = [];
  const rib = '#2f7a4c';
  const leaflet = '#3f9461';
  const tip = '#6fbf86';
  L.push([-0.5, 0, -0.5, '#2a5e3c'], [-0.5, 1, -0.5, rib]);
  // 잎자루: (앞으로 d, 높이 y). 끝은 처진다
  const path = [
    [1, 2],
    [2, 2],
    [3, 2],
    [4, 1],
  ] as const;
  for (let q = 0; q < 4; q++) {
    // 잎마다 길이를 조금 달리한다
    const len = q % 2 ? 3 : 4;
    for (let k = 0; k < len; k++) {
      const [d, y] = path[k];
      L.push(turned(0, y, d, q, k === len - 1 ? tip : rib));
      if (k >= 1 && k < len - 1) L.push(turned(-1, y, d, q, leaflet), turned(1, y, d, q, leaflet));
    }
  }
  return L;
}

/** 다육: 아래가 넓고 위로 좁아지는 통통한 로제트. 바깥 잎 끝 몇 개는 분홍빛 */
export function succRosette(): Vox[] {
  const L: Vox[] = [];
  const layers = [
    { r: 3, c: '#5f9a80' },
    { r: 2, c: '#7cb597' },
    { r: 1, c: '#a6d4b4' },
  ];
  layers.forEach(({ r, c }, y) => {
    for (let x = -3; x <= 2; x++)
      for (let z = -3; z <= 2; z++) {
        const d = Math.abs(x + 0.5) + Math.abs(z + 0.5);
        if (d > r) continue;
        const edge = d > r - 1;
        L.push([x, y, z, y === 0 && edge && hash(x, 7, z) > 0.6 ? '#c98a96' : edge ? c : layers[Math.min(2, y + 1)].c]);
      }
  });
  return L;
}

/**
 * 클로버(가까이서): 짙은 바닥 위에 사분면마다 세 잎(ㄱ자 세 칸)이 하나씩. 잎 하나엔 옅은 무늬.
 * 이끼(#4e8a2e 누런 초록)보다 푸르고 밝다.
 */
export function cloverPatch(): Vox[] {
  const L: Vox[] = [];
  for (let x = -2; x < 2; x++) for (let z = -2; z < 2; z++) L.push([x, 0, z, hash(x, 0, z) > 0.5 ? '#2f7037' : '#367c3e']);
  for (const [qx, qz] of [
    [-2, -2],
    [0, -2],
    [-2, 0],
    [0, 0],
  ] as const) {
    // 빈 칸 하나를 뺀 세 칸이 세 잎. 사분면마다 빠지는 칸을 바꿔 무늬가 반복돼 보이지 않게 한다
    const skip = Math.floor(hash(qx, 3, qz) * 4);
    let k = 0;
    for (const [dx, dz] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      if (k++ === skip) continue;
      L.push([qx + dx, 1, qz + dz, k === ((skip + 2) & 3) + 1 ? '#a3d695' : '#58ad5c']);
    }
  }
  return L;
}

/** 꽃 색 세 가지 (꽃잎, 꽃잎 끝, 가운데): 노랑, 하양, 분홍 */
export const FLOWER_COLORS = [
  ['#f2c838', '#f7dc6a', '#b8661c'],
  ['#f3efe3', '#ffffff', '#f2c230'],
  ['#ee8fb0', '#f6b6cc', '#f2c230'],
] as const;

/** 꽃: 줄기 끝 칸에 짧은 줄기와 십자 꽃잎, 가운데 꽃술 */
export function flowerHead(palette: number): Vox[] {
  const [petal, tipC, center] = FLOWER_COLORS[palette];
  const L: Vox[] = [[-0.5, 0, -0.5, '#3f6b2a'], [-0.5, 1, -0.5, '#3f6b2a'], [-0.5, 2, -0.5, center], [-0.5, 3, -0.5, center]];
  for (let q = 0; q < 4; q++) {
    L.push(turned(0, 2, 1, q, petal), turned(1, 2, 1, q, petal), turned(0, 2, 2, q, tipC));
  }
  return L;
}
