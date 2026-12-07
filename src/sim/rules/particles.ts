/**
 * 입자 (SPEC 2절 3단계): 아래층부터 위로 훑으며 물·낙엽·씨앗을 움직인다.
 * 이번 틱에 이미 움직인 칸은 건너뛰어 한 틱에 두 번 움직이지 않게 한다.
 */
import { LITTER, SEEDS } from '../params';
import { Cell, H4, TOP, XZ, type World } from '../world';
import { tryLitterFungus } from './fungus';
import { moveCell, swapCells, waterCell } from './water';

// import한 값을 지역 상수로 복사해 둔다. Vitest의 모듈 변환은 import를 getter 접근으로 바꾸는데,
// 틱마다 수십만 번 도는 루프에서는 그것만으로 몇 배 느려진다 (브라우저 번들에는 영향 없음).
const { AIR, WATER, DEAD, SEED, SOIL, MOSS, STEM } = Cell;
const top = TOP;
const xz = XZ;
const h4 = H4;
const move = moveCell;
const swap = swapCells;
const water = waterCell;

/**
 * 낙엽·씨앗: 떨어지고, 물 속으로 가라앉고, 비탈에서 미끄러진다.
 * 멈춰 있으면 낙엽은 분해되고(SPEC 5절), 씨앗은 젖은 흙 위에서 싹튼다(SPEC 4절).
 * 두 타이머 모두 energy 칸을 쓴다.
 */
function grain(w: World, i: number, t: number): void {
  const { type, energy, moist } = w;
  const b = i - xz;
  const below = type[b];
  if (below === AIR) return move(w, i, b);
  if (below === WATER) return swap(w, i, b);
  const o = h4[w.rng.int(4)];
  if (type[b + o] === AIR && type[i + o] === AIR) return move(w, i, b + o);

  // 밑의 흙: 바로 아래, 또는 이끼 아래
  const s = below === SOIL ? b : below === MOSS && type[b - xz] === SOIL ? b - xz : -1;
  if (t === DEAD) {
    if (s >= 0) tryLitterFungus(w, i, s);
    energy[i] += s >= 0 ? LITTER.onSoilBase + LITTER.onSoilWet * moist[s] : LITTER.offSoil;
    if (energy[i] > LITTER.decayAt) {
      type[i] = AIR;
      energy[i] = 0;
      if (s >= 0) w.nutr[s] = Math.min(1, w.nutr[s] + LITTER.nutrient);
    }
    return;
  }
  energy[i] += 1;
  if (s >= 0 && moist[s] > SEEDS.minMoisture && w.rng.chance(SEEDS.germinateChance)) {
    type[i] = STEM;
    energy[i] = SEEDS.sproutEnergy;
    w.counters.sprouts++;
  } else if (energy[i] > SEEDS.lifetime) {
    type[i] = AIR;
    energy[i] = 0;
  }
}

export function updateParticles(w: World, dl: number): void {
  const { type, moved, tick } = w;
  for (let y = 1; y <= top; y++)
    for (let i = y * xz, end = i + xz; i < end; i++) {
      if (moved[i] === tick) continue;
      const t = type[i];
      if (t === WATER) water(w, i, dl);
      else if (t === DEAD || t === SEED) grain(w, i, t);
    }
}
