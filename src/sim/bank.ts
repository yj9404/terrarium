/**
 * 흙 속 포자·씨앗·알 (SPEC-v2 5절, 틱 순서 7단계 끝). 새 상자는 황무지로 시작하고, 먹이나 자리가 생기면 흙 속에서 나온다:
 * 그늘이 지면 고사리 포자가 돋고, 이끼가 덮이면 클로버 씨앗이 싹트고 달팽이 알이 깨어나고, 쥐며느리가 늘면 거미 알이 깨어난다.
 * 흙 속 것은 다 쓰이지 않고 남아, 그 종이 다시 모두 사라지면(고사리는 몇 포기만 남아도) 조건이 맞을 때 또 나온다. 그래서
 * 달팽이·거미는 정해진 날을 기다리는 휴면 알(critters/dormant.ts) 대신 먹이가 있을 때 깨어난다 (휴면 알은 흙 속 알이 없는 옛
 * 상자와 쥐며느리·지렁이가 쓴다).
 * 하루 한 번 해 뜰 녘(햇빛 0.36)에 살핀다. 먹히는 대로 다시 돋아 일지가 넘치지 않게 하루 한 번이다. 한낮은 햇빛이 1에서 잘려
 * 잎 그늘 비율이 낮게 나와, 고사리가 돋을 그늘 자리가 해 뜰 녘의 절반(시드 4·8 3일차 15~21열 대 41~47열)이었다.
 * 생물은 지금 수, 식물·먹이 조건은 마지막 개체 수 기록을 보고 판단한다.
 */
import { hatch } from './critters/dormant';
import { dayOf, note } from './journal';
import { BANK, CLOVER, FERN, INITIAL, SEEDS, TERRAIN, TIME } from './params';
import { place } from './rules/flora';
import { crowded } from './rules/particles';
import { type BankId, Cell, type Sample, TOP, X, XZ, Z, type World, daylight, idx, isPondColumn, pondDistance } from './world';

const { AIR, SOIL, MOSS } = Cell;

/**
 * (x, z) 열의 지표가 흙이고 그 위 칸이 비어 있으면(inMoss면 이끼여도) 그 위 칸, 아니면 −1.
 * 고사리 포자는 이끼 사이에서도 돋는다: 3~4일차면 이끼가 지표를 거의 덮어 맨흙만 찾으면 한 곳에 몇 포기밖에 못 돋았다
 */
function bareAbove(w: World, x: number, z: number, inMoss = false): number {
  if (x < 1 || x > X - 2 || z < 1 || z > Z - 2 || isPondColumn(x, z)) return -1;
  const sy = w.surface[z * X + x];
  if (sy + 1 > TOP) return -1;
  const k = idx(x, sy + 1, z);
  const t = w.type[k];
  return (t === AIR || (inMoss && t === MOSS)) && w.type[k - XZ] === SOIL ? k : -1;
}

/** 무작위 열 attempts개 중 ok를 만족하는 첫 지표 위 칸. 없으면 −1 */
function findSpot(w: World, attempts: number, inMoss: boolean, ok: (k: number) => boolean): number {
  for (let a = 0; a < attempts; a++) {
    const k = bareAbove(w, 1 + w.rng.int(X - 2), 1 + w.rng.int(Z - 2), inMoss);
    if (k >= 0 && ok(k)) return k;
  }
  return -1;
}

/** k 둘레 수평 반경 r 안에서 ok인 지표 위 칸에 t를 max포기까지 둔다. 둔 수를 돌려준다 */
function plantAround(w: World, k: number, r: number, max: number, t: number, inMoss: boolean, ok: (j: number) => boolean): number {
  const x = k % X;
  const z = ((k / X) | 0) % Z;
  let n = 0;
  for (let dz = -r; dz <= r && n < max; dz++)
    for (let dx = -r; dx <= r && n < max; dx++) {
      if (dx * dx + dz * dz > r * r) continue;
      const j = bareAbove(w, x + dx, z + dz, inMoss);
      if (j < 0 || !ok(j)) continue;
      place(w, j, t, INITIAL.newPlantEnergy);
      n++;
    }
  return n;
}

/** 고사리 포자: 낮에 잎 그늘이 알맞은 젖은 흙 지표가 넉넉히 생기면 그중 몇 곳에 돋는다 */
function sproutFerns(w: World, dl: number): boolean {
  if (dl < FERN.sporeMinDaylight) return false;
  const spots: number[] = [];
  for (let z = 1; z <= Z - 2; z++)
    for (let x = 1; x <= X - 2; x++) {
      const k = bareAbove(w, x, z, true);
      if (k >= 0 && w.moist[k - XZ] > FERN.minMoisture && w.light[k] > BANK.fernMinLight * dl && w.light[k] < BANK.fernSpotLight * dl)
        spots.push(k);
    }
  if (spots.length < BANK.fernMinSpots) return false;
  for (let n = Math.min(BANK.ferns, spots.length); n > 0; n--) {
    const pick = w.rng.int(spots.length);
    place(w, spots[pick], Cell.FERN, INITIAL.newPlantEnergy);
    spots[pick] = spots[spots.length - 1];
    spots.pop();
  }
  return true;
}

/** 클로버 씨앗: 낮에 해 드는 젖은 맨흙 몇 곳에서 덩어리로 싹튼다 */
function sproutClover(w: World, dl: number): boolean {
  if (dl < FERN.sporeMinDaylight) return false;
  const ok = (k: number) => w.moist[k - XZ] > CLOVER.sporeMinMoisture && w.light[k] > CLOVER.sporeMinLight * dl;
  let placed = 0;
  for (let p = 0; p < BANK.cloverPatches; p++) {
    const k = findSpot(w, BANK.cloverAttempts, false, ok);
    if (k >= 0) placed += plantAround(w, k, BANK.cloverRadius, Infinity, Cell.CLOVER, false, ok);
  }
  return placed > 0;
}

/** 그 종이 하나도 없고 조건이 맞으면 흙 속에서 나온다. 나왔으면 true */
function comeOut(w: World, id: BankId, s: Sample, dl: number): boolean {
  switch (id) {
    case 'ferns':
      if (dayOf(w.tick) < BANK.fernFromDay || s.ferns >= BANK.fernFew || !sproutFerns(w, dl)) return false;
      break;
    case 'clover':
      if (s.clover > 0 || s.moss <= BANK.cloverMoss || !sproutClover(w, dl)) return false;
      break;
    // 알이 깨어나면 일지에 "흙 속 알에서 …가 깨어났다"가 남는다 (dormant.ts hatch)
    case 'snails':
      if (w.critters.snails.length > 0 || s.moss <= BANK.snailMoss || !hatch(w, 'snails', BANK.snails)) return false;
      w.counters.bank[id]++;
      return true;
    case 'spiders':
      if (w.critters.spiders.length > 0 || w.critters.bugs.length <= BANK.spiderBugs || !hatch(w, 'spiders', BANK.spiders, BANK.spiderEnergy))
        return false;
      w.counters.bank[id]++;
      return true;
  }
  w.counters.bank[id]++;
  note(w, { day: dayOf(w.tick), kind: 'sprout', what: id });
  return true;
}

/** 흙 속 풀 씨앗: 처음 며칠 동안 며칠에 한 포기씩 젖은 흙 지표(이끼 사이도)에서 싹튼다 */
function sowGrass(w: World): void {
  const k = findSpot(w, BANK.grassAttempts, true, (j) => {
    const x = j % X;
    const z = ((j / X) | 0) % Z;
    return w.moist[j - XZ] > SEEDS.minMoisture && pondDistance(x, z) >= TERRAIN.pondStemClear && !crowded(w.type, j);
  });
  if (k >= 0) place(w, k, Cell.STEM, INITIAL.sproutEnergy);
}

/** 하루 중 은행을 살피는 틱: 해 뜰 녘 (하루의 첫 틱, 햇빛이 FERN.sporeMinDaylight를 넘는다) */
export const BANK_TICK = 0;

export function updateBank(w: World): void {
  if (!w.bank.length || w.tick % TIME.dayTicks !== BANK_TICK) return;
  const s = w.journal.samples[w.journal.samples.length - 1];
  if (!s) return;
  const dl = daylight(w.tick);
  const day = dayOf(w.tick);
  if (day <= BANK.grassDays && day % BANK.grassEvery === 0) sowGrass(w);
  for (const id of w.bank) comeOut(w, id, s, dl);
}
