/**
 * 버섯 (SPEC 5절): 낙엽 더미나 양분 많은 젖은 흙에 돋아 낙엽을 분해하고 흙에 양분을 돌려준다.
 */
import { CODEX, FUNGUS } from '../params';
import { Cell, H4, TOP, X, XZ, Z, type World, idx, isFungus } from '../world';

const { AIR, SOIL, ROCK, CLAY, MOSS, CLOVER, DEAD, FUNG } = Cell;
const xz = XZ;

/** 분해할 낙엽을 찾는 이웃: 수평 4, 아래, 아래 대각선 4, 위 대각선 4 */
const DECOMPOSE_DIRS: number[] = [...H4, -XZ, ...H4.map((o) => o - XZ), ...H4.map((o) => o + XZ)];

const addNutrient = (w: World, s: number, v: number) => (w.nutr[s] = Math.min(1, w.nutr[s] + v));

/** 버섯을 j에 돋운다 */
export function sproutFungus(w: World, j: number): void {
  // 희귀 변이는 장식 쪽 난수로 정해 생태계 난수 흐름을 바꾸지 않는다
  w.type[j] = w.codexRng['glow-mushroom'].chance(CODEX.glowMushroom) ? Cell.FUNG_GLOW : FUNG;
  w.energy[j] = FUNGUS.spawnEnergy;
  w.moved[j] = w.tick;
  w.counters.fungi++;
}

export function fungusCell(w: World, i: number): void {
  const { type, energy, moist, nutr, rng } = w;
  const b = type[i - xz];
  if (!(b === SOIL || b === DEAD || b === MOSS || b === CLOVER || b === ROCK || b === CLAY || isFungus(b))) {
    type[i] = DEAD;
    energy[i] = 0;
    return;
  }
  const x = i % X;
  const z = ((i / X) | 0) % Z;
  const s = idx(x, w.surface[z * X + x], z);
  const ok = type[s] === SOIL;
  energy[i] -= ok && moist[s] >= FUNGUS.dryMoisture ? FUNGUS.upkeep : FUNGUS.upkeepDry;
  if (ok && nutr[s] > FUNGUS.absorbMinNutrient) {
    energy[i] += FUNGUS.absorb;
    nutr[s] -= FUNGUS.absorb;
  }

  if (rng.chance(FUNGUS.decomposeChance))
    for (let k = 0; k < DECOMPOSE_DIRS.length; k++) {
      const j = i + DECOMPOSE_DIRS[k];
      if (type[j] !== DEAD) continue;
      type[j] = AIR;
      energy[j] = 0;
      energy[i] = Math.min(1, energy[i] + FUNGUS.decomposeEnergy);
      if (ok) addNutrient(w, s, FUNGUS.decomposeNutrient);
      break;
    }

  if (energy[i] <= 0) {
    type[i] = AIR;
    energy[i] = 0;
    if (ok) addNutrient(w, s, FUNGUS.deathNutrient);
    return;
  }

  if (energy[i] > FUNGUS.sporeEnergy && rng.chance(FUNGUS.sporeChance)) {
    const r = FUNGUS.sporeRange;
    const x2 = Math.min(X - 2, Math.max(1, x + Math.round((rng.next() - 0.5) * 2 * r)));
    const z2 = Math.min(Z - 2, Math.max(1, z + Math.round((rng.next() - 0.5) * 2 * r)));
    const sy = w.surface[z2 * X + x2];
    // 낙엽·이끼 더미 꼭대기 바로 위
    let y2 = sy + 1;
    while (y2 < TOP && (type[idx(x2, y2, z2)] === DEAD || type[idx(x2, y2, z2)] === MOSS)) y2++;
    const k = idx(x2, y2, z2);
    const s2 = idx(x2, sy, z2);
    if (type[k] === AIR && type[k - xz] === DEAD && type[s2] === SOIL && moist[s2] > FUNGUS.sporeMinMoisture) {
      sproutFungus(w, k);
      energy[i] -= FUNGUS.sporeCost;
    }
  }
}

/** ① 젖은 흙 위 낙엽의 윗칸에, 습도가 높을 때. s는 낙엽 밑 흙 */
export function tryLitterFungus(w: World, i: number, s: number): void {
  if (
    w.moist[s] > FUNGUS.litterMinMoisture &&
    w.humidity > FUNGUS.litterMinHumidity &&
    w.type[i + xz] === AIR &&
    w.rng.chance(FUNGUS.litterSpawnChance)
  )
    sproutFungus(w, i + xz);
}

/** ② 밤에 양분 많고 젖은 지표. s는 흙, 그 위가 빈 칸이어야 한다 */
export function trySoilFungus(w: World, s: number, dl: number): void {
  if (
    dl < FUNGUS.nightBelow &&
    w.nutr[s] > FUNGUS.soilMinNutrient &&
    w.moist[s] > FUNGUS.soilMinMoisture &&
    w.rng.chance(FUNGUS.soilSpawnChance)
  )
    sproutFungus(w, s + xz);
}
