/**
 * 물 칸, 응결, 뚜껑 (SPEC 3절).
 * 물 총량 = 물 칸 × 0.5 + 흙 수분 합 + 습도. 뚜껑이 닫혀 있으면 이 값은 보존된다.
 */
import { CONDENSE, WATER } from '../params';
import { Cell, H4, TOP, X, XZ, type World, addMoist, idx } from '../world';

/** 칸 i의 내용을 빈 칸 j로 옮긴다 */
export function moveCell(w: World, i: number, j: number): void {
  w.type[j] = w.type[i];
  w.energy[j] = w.energy[i];
  w.type[i] = Cell.AIR;
  w.energy[i] = 0;
  w.moved[j] = w.tick;
}

/** 두 칸의 내용을 맞바꾼다 */
export function swapCells(w: World, i: number, j: number): void {
  const t = w.type[j];
  const e = w.energy[j];
  w.type[j] = w.type[i];
  w.energy[j] = w.energy[i];
  w.type[i] = t;
  w.energy[i] = e;
  w.moved[i] = w.moved[j] = w.tick;
}

/** 물 칸 i를 흙 j가 빨아들이면 true */
function absorb(w: World, i: number, j: number): boolean {
  if (w.type[j] !== Cell.SOIL || w.moist[j] > WATER.absorbMaxMoisture) return false;
  const got = addMoist(w, j, WATER.cellAmount);
  w.humidity += WATER.cellAmount - got;
  w.type[i] = Cell.AIR;
  return true;
}

export function waterCell(w: World, i: number, dl: number): void {
  const { type, rng } = w;
  const b = i - XZ;
  const below = type[b];

  // 1. 떨어진다. 지난 틱에도 공중이었거나 아래가 계속 비어 있으면 빗방울로 표시한다 (화면 전용).
  // 고인 물 바닥이 스며들어 물기둥이 한 칸씩 내려앉는 것은 표시하지 않는다
  if (below === Cell.AIR) {
    w.fell[b] = w.fell[i] === w.tick - 1 || type[b - XZ] === Cell.AIR ? w.tick : 0;
    return moveCell(w, i, b);
  }
  // 2. 아래 흙이 빨아들인다. 이끼·클로버는 물이 스며 지나간다 (이끼는 최대 2겹)
  if (absorb(w, i, b)) return;
  if (below === Cell.MOSS || below === Cell.CLOVER) {
    if (absorb(w, i, b - XZ)) return;
    if (type[b - XZ] === Cell.MOSS && absorb(w, i, b - 2 * XZ)) return;
  }
  // 3. 수면 증발
  if (type[i + XZ] === Cell.AIR && rng.chance(WATER.evapBase * (WATER.evapOffset + dl))) {
    type[i] = Cell.AIR;
    w.humidity += WATER.cellAmount;
    return;
  }
  // 4. 대각선 아래 → 옆으로 퍼진다 (옆이 흙이면 흡수 시도)
  const s = rng.int(4);
  for (let k = 0; k < 4; k++) {
    const o = H4[(s + k) & 3];
    if (type[b + o] === Cell.AIR && type[i + o] !== Cell.OUT) return moveCell(w, i, b + o);
  }
  for (let k = 0; k < 4; k++) {
    const j = i + H4[(s + k) & 3];
    if (absorb(w, i, j)) return;
    if (type[j] === Cell.AIR) return moveCell(w, i, j);
  }
}

/** 습도가 한도를 넘으면 맨 윗줄 유리에 물방울이 맺혀 떨어진다. 밤에 한도가 내려가 "결로 비"가 된다 */
export function condense(w: World, dl: number): void {
  const cap = CONDENSE.capBase + CONDENSE.capDay * dl;
  for (let k = 0; k < CONDENSE.maxDropsPerTick && w.humidity > cap; k++) {
    const i = idx(1 + w.rng.int(X - 2), TOP, 1 + w.rng.int(X - 2));
    if (w.type[i] !== Cell.AIR) continue;
    w.type[i] = Cell.WATER;
    w.moved[i] = w.tick;
    w.fell[i] = w.tick;
    w.humidity -= WATER.cellAmount;
    w.counters.rain++;
  }
  if (w.lidOpen) w.humidity *= CONDENSE.lidOpenDecay;
}
