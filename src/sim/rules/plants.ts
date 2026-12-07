/**
 * 식물: 이끼, 줄기, 잎 (SPEC 4절). 버섯도 같은 훑기에서 처리한다 (틱 순서 6단계).
 * 뿌리는 그 열의 지표 흙 칸이다. 광합성으로 에너지를 얻고 유지비를 내며, 남으면 자란다.
 */
import { LEAF_GROW, MOSS_SPREAD, PLANT, STEM_GROW } from '../params';
import { Cell, H4, N, TOP, X, XZ, Z, type World, addMoist, idx } from '../world';
import { fungusCell } from './fungus';

// import한 값을 지역 상수로 복사해 둔다. Vitest의 모듈 변환은 import를 getter 접근으로 바꾸는데,
// 틱마다 수십만 번 도는 루프에서는 그것만으로 몇 배 느려진다 (브라우저 번들에는 영향 없음).
const { AIR, SOIL, ROCK, CLAY, MOSS, STEM, LEAF, DEAD, SEED, FUNG } = Cell;
const xz = XZ;
const n = N;
const h4 = H4;
const add = addMoist;
const fungus = fungusCell;

/** 이끼 성장 방향: 수평 4방향 × 위·같은 높이·아래 */
const MOSS_DIRS: number[] = [];
for (const dy of [-1, 0, 1]) for (const o of H4) MOSS_DIRS.push(dy * XZ + o);

/** 잎을 지탱하는 줄기 탐색 범위 (수평 반경 × 수직 반경) */
const LEAF_REACH: number[] = [];
for (let dy = -LEAF_GROW.stemReachV; dy <= LEAF_GROW.stemReachV; dy++)
  for (let dz = -LEAF_GROW.stemReachH; dz <= LEAF_GROW.stemReachH; dz++)
    for (let dx = -LEAF_GROW.stemReachH; dx <= LEAF_GROW.stemReachH; dx++) LEAF_REACH.push(dy * XZ + dz * X + dx);

function nearStem(type: Uint8Array, i: number): boolean {
  for (let k = 0; k < LEAF_REACH.length; k++) if (type[i + LEAF_REACH[k]] === STEM) return true;
  return false;
}

/** 지지 조건: 이끼·줄기는 아래가 땅(흙·돌·점토)·이끼·줄기, 잎은 가까이에 줄기 */
function supported(type: Uint8Array, t: number, i: number): boolean {
  if (t === LEAF) return nearStem(type, i);
  const b = type[i - xz];
  return b === SOIL || b === ROCK || b === CLAY || b === MOSS || b === STEM;
}

function place(w: World, j: number, t: number, e: number): void {
  w.type[j] = t;
  w.energy[j] = e;
  w.moved[j] = w.tick;
}

/** 이끼가 j에 자랄 수 있는가: 아래가 땅(흙·돌·점토), 또는 흙 위 이끼(2겹까지, 낮은 확률) */
function mossCanGrow(w: World, j: number): boolean {
  const b = w.type[j - xz];
  if (b === SOIL || b === ROCK || b === CLAY) return true;
  return b === MOSS && w.type[j - 2 * xz] === SOIL && w.rng.chance(MOSS_SPREAD.stackChance);
}

function growMoss(w: World, i: number, x: number, z: number): void {
  const { type, energy, rng } = w;
  const j = i + MOSS_DIRS[rng.int(MOSS_DIRS.length)];
  if (type[j] === AIR && mossCanGrow(w, j)) {
    place(w, j, MOSS, MOSS_SPREAD.childEnergy);
    energy[i] -= MOSS_SPREAD.parentCost;
    return;
  }
  if (!rng.chance(MOSS_SPREAD.sporeChance)) return;
  const r = MOSS_SPREAD.sporeRange;
  const x2 = Math.min(X - 2, Math.max(1, x + Math.round((rng.next() - 0.5) * 2 * r)));
  const z2 = Math.min(Z - 2, Math.max(1, z + Math.round((rng.next() - 0.5) * 2 * r)));
  const sy = w.surface[z2 * X + x2];
  if (sy + 1 > TOP) return;
  const s = idx(x2, sy, z2);
  const k = s + xz;
  if (type[k] === AIR && type[s] === SOIL && w.moist[s] > MOSS_SPREAD.sporeMinMoisture) {
    place(w, k, MOSS, MOSS_SPREAD.sporeEnergy);
    energy[i] -= MOSS_SPREAD.sporeCost;
  }
}

function growStem(w: World, i: number, x: number, y: number, z: number): void {
  const { type, energy, rng } = w;
  const h = y - w.surface[z * X + x];
  if (rng.chance(STEM_GROW.upShare)) {
    const up = i + xz;
    const limit = STEM_GROW.heightBase + ((x * 7 + z * 13) % STEM_GROW.heightSpread);
    if (type[up] === AIR && y < TOP - STEM_GROW.ceilingGap && h < limit) {
      place(w, up, STEM, STEM_GROW.upEnergy);
      energy[i] -= STEM_GROW.upCost;
    }
  } else if (h > STEM_GROW.leafMinHeight) {
    const j = i + h4[rng.int(4)] + (rng.chance(STEM_GROW.leafUpChance) ? xz : 0);
    if (type[j] === AIR) {
      place(w, j, LEAF, STEM_GROW.leafEnergy);
      energy[i] -= STEM_GROW.leafCost;
    }
  }
}

/** 잎 아래 한 칸에서 수평으로 ±seedRange 칸 옮긴 자리에 씨앗을 둔다. 그 자리가 비어 있어야 한다 */
function dropSeed(w: World, i: number): void {
  const r = LEAF_GROW.seedRange;
  const x = i % X;
  const z = ((i / X) | 0) % Z;
  const dx = Math.min(X - 2, Math.max(1, x + w.rng.int(2 * r + 1) - r)) - x;
  const dz = Math.min(Z - 2, Math.max(1, z + w.rng.int(2 * r + 1) - r)) - z;
  const j = i - xz + dz * X + dx;
  if (w.type[j] !== AIR) return;
  place(w, j, SEED, 0);
  w.energy[i] -= LEAF_GROW.seedCost;
}

function growLeaf(w: World, i: number): void {
  const { type, energy, rng } = w;
  // 줄기 반대쪽으로 한 칸 더 뻗는다
  for (let k = 0; k < 4; k++) {
    const o = h4[k];
    if (type[i - o] !== STEM) continue;
    if (rng.chance(LEAF_GROW.extendChance) && type[i + o] === AIR) {
      place(w, i + o, LEAF, LEAF_GROW.extendEnergy);
      energy[i] -= LEAF_GROW.extendCost;
      return;
    }
    break;
  }
  if (rng.chance(LEAF_GROW.seedChance)) {
    dropSeed(w, i);
    return;
  }
  // 남는 에너지를 붙은 줄기에 넘긴다
  for (let k = 0; k < 4; k++) {
    const j = i - h4[k];
    if (type[j] === STEM && energy[j] < LEAF_GROW.stemShareBelow) {
      energy[j] += LEAF_GROW.share;
      energy[i] -= LEAF_GROW.share;
      return;
    }
  }
}

export function updatePlants(w: World, dl: number): void {
  const { type, energy, moist, nutr, light, moved, surface, tick, rng } = w;
  const night = PLANT.upkeepNightShare + (1 - PLANT.upkeepNightShare) * dl;
  const upMoss = PLANT.upkeepMoss * night;
  const upStem = PLANT.upkeepStem * night;
  const upLeaf = PLANT.upkeepLeaf * night;
  const { photoRate, effMoss, effStem, effLeaf, dryMoisture, nutrientBase, transpiration, nutrientUse, growEnergy, growChance } =
    PLANT;

  for (let i = xz; i < n - xz; i++) {
    const t = type[i];
    if (moved[i] === tick) continue;
    if (t === FUNG) {
      fungus(w, i);
      continue;
    }
    if (t < MOSS || t > LEAF) continue;

    if (!supported(type, t, i)) {
      type[i] = DEAD;
      energy[i] = 0;
      continue;
    }

    const x = i % X;
    const z = ((i / X) | 0) % Z;
    const s = idx(x, surface[z * X + x], z);
    let gain = 0;
    if (type[s] === SOIL) {
      const wet = moist[s];
      const eff = t === LEAF ? effLeaf : t === MOSS ? effMoss : effStem;
      gain = light[i] * eff * photoRate * Math.min(1, wet / dryMoisture) * (nutrientBase + nutr[s]);
      if (gain > 0) {
        // 증산: 뿌리 흙의 물이 습도로 간다
        w.humidity -= add(w, s, -Math.min(wet, gain * transpiration));
        nutr[s] = Math.max(0, nutr[s] - gain * nutrientUse);
      }
    }

    const e = Math.min(1, energy[i] + gain - (t === LEAF ? upLeaf : t === MOSS ? upMoss : upStem));
    energy[i] = e;
    if (e <= 0) {
      type[i] = DEAD;
      energy[i] = 0;
      continue;
    }
    if (e > growEnergy && rng.chance(growChance)) {
      if (t === MOSS) growMoss(w, i, x, z);
      else if (t === STEM) growStem(w, i, x, (i / xz) | 0, z);
      else growLeaf(w, i);
    }
  }
}
