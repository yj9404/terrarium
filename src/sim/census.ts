/** 집계: 화면 현황과 밸런스 스크립트가 같이 쓴다 */
import { WATER } from './params';
import { Cell, N, X, XZ, Z, type World, idx } from './world';

export interface Census {
  waterCells: number;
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
  /** 누적 사건 수 */
  sprouts: number;
  fungusSpawns: number;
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

export function census(w: World): Census {
  const { type, moist, surface } = w;
  let waterCells = 0;
  let soilMoisture = 0;
  let moss = 0;
  let stems = 0;
  let leaves = 0;
  let fungi = 0;
  let seeds = 0;
  let litter = 0;
  for (let i = 0; i < N; i++) {
    const t = type[i];
    if (t === Cell.WATER) waterCells++;
    else if (t === Cell.SOIL) soilMoisture += moist[i];
    else if (t === Cell.MOSS) moss++;
    else if (t === Cell.STEM) stems++;
    else if (t === Cell.LEAF) leaves++;
    else if (t === Cell.FUNG) fungi++;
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
    sprouts: w.counters.sprouts,
    fungusSpawns: w.counters.fungi,
  };
}
