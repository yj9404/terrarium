/** 집계: 화면 현황과 밸런스 스크립트가 같이 쓴다 */
import { WATER } from './params';
import { Cell, H4, N, X, XZ, Z, type World, daylight, idx, isPondColumn } from './world';

export interface Census {
  waterCells: number;
  /** 처음 웅덩이 자리(열)에 있는 물 칸 */
  pondWater: number;
  /** 웅덩이 밖에서 서로 이어진 물 덩어리 수 (흩어진 물웅덩이) */
  puddles: number;
  soilMoisture: number;
  humidity: number;
  /** 물 총량 = 물 칸 × 0.5 + 흙 수분 합 + 습도 */
  waterTotal: number;
  /** 지표 흙 평균 수분과 맨 아래층 흙 평균 수분 */
  topMoisture: number;
  bottomMoisture: number;
  moss: number;
  /** 줄기 + 잎 */
  plants: number;
  stems: number;
  fungi: number;
  seeds: number;
  litter: number;
  ferns: number;
  succulents: number;
  clover: number;
  flowers: number;
  /**
   * 사는 곳 (SPEC-v2 1절): 고사리·다육 칸이 받는 빛의 그늘 비율(L / 햇빛) 평균과 뿌리 흙 수분 평균.
   * 햇빛이 없을 때(밤)나 그 종이 없으면 NaN
   */
  fernLight: number;
  fernMoisture: number;
  succLight: number;
  succMoisture: number;
  bugs: number;
  spiders: number;
  snails: number;
  worms: number;
  /** 누적 사건 수 */
  sprouts: number;
  fungusSpawns: number;
  hunts: number;
  /** 달팽이 새끼 누적 */
  snailBirths: number;
  /** 갇힌 쥐며느리·달팽이가 벽을 타고 빠져나온 누적 수 */
  trapEscapes: number;
}

export function waterTotal(w: World): number {
  let cells = 0;
  let soil = 0;
  for (let i = 0; i < N; i++) {
    const t = w.type[i];
    if (t === Cell.WATER) cells++;
    else if (t === Cell.SOIL) soil += w.moist[i];
  }
  return cells * WATER.cellAmount + soil + w.humidity;
}

const visited = new Uint8Array(N);
const stack = new Int32Array(N);
const NEIGHBORS = [...H4, XZ, -XZ];

function pondColumn(i: number): boolean {
  return isPondColumn(i % X, ((i / X) | 0) % Z);
}

/** 웅덩이 밖 물 칸을 6방향으로 이어 덩어리 수를 센다 */
function countPuddles(type: Uint8Array): number {
  visited.fill(0);
  let bodies = 0;
  for (let i = 0; i < N; i++) {
    if (type[i] !== Cell.WATER || visited[i] || pondColumn(i)) continue;
    bodies++;
    let top = 0;
    stack[top++] = i;
    visited[i] = 1;
    while (top > 0) {
      const j = stack[--top];
      for (let k = 0; k < NEIGHBORS.length; k++) {
        const n = j + NEIGHBORS[k];
        if (type[n] === Cell.WATER && !visited[n] && !pondColumn(n)) {
          visited[n] = 1;
          stack[top++] = n;
        }
      }
    }
  }
  return bodies;
}

export function census(w: World): Census {
  const { type, moist, surface } = w;
  let waterCells = 0;
  let pondWater = 0;
  let soilMoisture = 0;
  let moss = 0;
  let stems = 0;
  let leaves = 0;
  let fungi = 0;
  let seeds = 0;
  let litter = 0;
  let clover = 0;
  let flowers = 0;
  const dl = daylight(w.tick);
  const fern = { n: 0, light: 0, moist: 0 };
  const succ = { n: 0, light: 0, moist: 0 };
  for (let i = 0; i < N; i++) {
    const t = type[i];
    if (t === Cell.FERN || t === Cell.SUCC) {
      const h = t === Cell.FERN ? fern : succ;
      h.n++;
      h.light += dl > 0 ? w.light[i] / dl : NaN;
      if (type[i - XZ] === Cell.SOIL) h.moist += moist[i - XZ];
      continue;
    }
    if (t === Cell.CLOVER) clover++;
    else if (t === Cell.FLOWER || t === Cell.FLOWER_BLUE) flowers++;
    if (t === Cell.WATER) {
      waterCells++;
      if (pondColumn(i)) pondWater++;
    } else if (t === Cell.SOIL) soilMoisture += moist[i];
    else if (t === Cell.MOSS) moss++;
    else if (t === Cell.STEM) stems++;
    else if (t === Cell.LEAF) leaves++;
    else if (t === Cell.FUNG || t === Cell.FUNG_GLOW) fungi++;
    else if (t === Cell.SEED) seeds++;
    else if (t === Cell.DEAD) litter++;
  }
  let top = 0;
  let topN = 0;
  let bottom = 0;
  let bottomN = 0;
  for (let z = 1; z < Z - 1; z++)
    for (let x = 1; x < X - 1; x++) {
      const s = idx(x, surface[z * X + x], z);
      if (type[s] === Cell.SOIL) {
        top += moist[s];
        topN++;
      }
      const b = z * X + x + XZ;
      if (type[b] === Cell.SOIL) {
        bottom += moist[b];
        bottomN++;
      }
    }
  return {
    waterCells,
    pondWater,
    puddles: countPuddles(type),
    soilMoisture,
    humidity: w.humidity,
    waterTotal: waterCells * WATER.cellAmount + soilMoisture + w.humidity,
    topMoisture: topN ? top / topN : 0,
    bottomMoisture: bottomN ? bottom / bottomN : 0,
    moss,
    plants: stems + leaves,
    stems,
    fungi,
    seeds,
    litter,
    ferns: fern.n,
    succulents: succ.n,
    clover,
    flowers,
    fernLight: fern.n ? fern.light / fern.n : NaN,
    fernMoisture: fern.n ? fern.moist / fern.n : NaN,
    succLight: succ.n ? succ.light / succ.n : NaN,
    succMoisture: succ.n ? succ.moist / succ.n : NaN,
    bugs: w.critters.bugs.length,
    spiders: w.critters.spiders.length,
    snails: w.critters.snails.length,
    worms: w.critters.worms.length,
    sprouts: w.counters.sprouts,
    fungusSpawns: w.counters.fungi,
    hunts: w.counters.hunts,
    snailBirths: w.counters.births.snails,
    trapEscapes: w.counters.trapEscapes,
  };
}
