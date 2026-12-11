/**
 * 흙 속 포자·씨앗·알 (SPEC-v2 5절, 틱 순서 7단계 끝). 새 상자는 황무지로 시작하고, 먹이나 자리가 생기면 흙 속에서 나온다:
 * 그늘이 지면 고사리 포자가 돋고, 이끼가 덮이면 클로버 씨앗이 싹트고 달팽이 알이 깨어나고, 쥐며느리가 늘면 거미 알이 깨어난다.
 * 알은 한 번만 깨어나고, 그 뒤 전멸하면 휴면 알(critters/dormant.ts)이 맡는다. 포자·씨앗은 흙에 남아 있다가
 * 그 식물이 다시 모두 사라지면 조건이 맞을 때 또 돋는다 (생물의 휴면 알과 같은 회복 경로).
 * 조건은 개체 수 기록(30틱마다)을 보고 판단한다.
 */
import { hatch } from './critters/dormant';
import { dayOf, note } from './journal';
import { BANK, CLOVER, FERN, INITIAL, JOURNAL } from './params';
import { place } from './rules/flora';
import { type BankId, Cell, type Sample, TOP, X, XZ, Z, type World, daylight, idx, isPondColumn } from './world';

const { AIR, SOIL } = Cell;

/** (x, z) 열의 지표 위 칸이 비어 있고 지표가 흙이면 그 위 칸, 아니면 −1 */
function bareAbove(w: World, x: number, z: number): number {
  if (x < 1 || x > X - 2 || z < 1 || z > Z - 2 || isPondColumn(x, z)) return -1;
  const sy = w.surface[z * X + x];
  if (sy + 1 > TOP) return -1;
  const k = idx(x, sy + 1, z);
  return w.type[k] === AIR && w.type[k - XZ] === SOIL ? k : -1;
}

/** 무작위 열 attempts개 중 ok를 만족하는 첫 지표 위 칸. 없으면 −1 */
function findSpot(w: World, attempts: number, ok: (k: number) => boolean): number {
  for (let a = 0; a < attempts; a++) {
    const k = bareAbove(w, 1 + w.rng.int(X - 2), 1 + w.rng.int(Z - 2));
    if (k >= 0 && ok(k)) return k;
  }
  return -1;
}

/** k 둘레 수평 반경 r 안에서 ok인 지표 위 칸에 t를 max포기까지 둔다. 둔 수를 돌려준다 */
function plantAround(w: World, k: number, r: number, max: number, t: number, ok: (j: number) => boolean): number {
  const x = k % X;
  const z = ((k / X) | 0) % Z;
  let n = 0;
  for (let dz = -r; dz <= r && n < max; dz++)
    for (let dx = -r; dx <= r && n < max; dx++) {
      if (dx * dx + dz * dz > r * r) continue;
      const j = bareAbove(w, x + dx, z + dz);
      if (j < 0 || !ok(j)) continue;
      place(w, j, t, INITIAL.newPlantEnergy);
      n++;
    }
  return n;
}

/** 고사리 포자: 풀이 자란 뒤 낮에 잎 그늘이 짙은 젖은 맨흙 몇 곳을 찾아 그 둘레의 그늘에 돋는다 */
function sproutFerns(w: World, s: Sample, dl: number): boolean {
  if (s.plants <= BANK.fernPlants || dl < FERN.sporeMinDaylight) return false;
  const wet = (k: number) => w.moist[k - XZ] > FERN.minMoisture;
  const ok = (k: number) => wet(k) && w.light[k] < FERN.sporeMaxLight * dl;
  let placed = 0;
  for (let p = 0; p < BANK.fernPatches; p++) {
    const k = findSpot(w, BANK.fernAttempts, (j) => wet(j) && w.light[j] < BANK.fernSpotLight * dl);
    if (k >= 0) placed += plantAround(w, k, BANK.fernRadius, BANK.ferns, Cell.FERN, ok);
  }
  return placed > 0;
}

/** 클로버 씨앗: 낮에 해 드는 젖은 맨흙 몇 곳에서 덩어리로 싹튼다 */
function sproutClover(w: World, dl: number): boolean {
  if (dl < FERN.sporeMinDaylight) return false;
  const ok = (k: number) => w.moist[k - XZ] > CLOVER.sporeMinMoisture && w.light[k] > CLOVER.sporeMinLight * dl;
  let placed = 0;
  for (let p = 0; p < BANK.cloverPatches; p++) {
    const k = findSpot(w, BANK.cloverAttempts, ok);
    if (k >= 0) placed += plantAround(w, k, BANK.cloverRadius, Infinity, Cell.CLOVER, ok);
  }
  return placed > 0;
}

/** 포자·씨앗: 그 식물이 하나도 없을 때만 돋는다. 돋았으면 true (흙에는 계속 남는다) */
function sprout(w: World, id: 'ferns' | 'clover', s: Sample, dl: number): boolean {
  if (s[id] > 0) return false;
  if (id === 'ferns' ? !sproutFerns(w, s, dl) : s.moss <= BANK.cloverMoss || s.bugs >= BANK.cloverMaxBugs || !sproutClover(w, dl)) return false;
  w.counters.sprouted[id]++;
  note(w, { day: dayOf(w.tick), kind: 'sprout', what: id });
  return true;
}

/** 알: 먹이가 생기면 깨어난다. 깨어났으면 true (목록에서 빠진다). 일지에 "흙 속 알에서 …가 깨어났다"가 남는다 (dormant.ts hatch) */
function wake(w: World, id: 'snails' | 'spiders', s: Sample): boolean {
  if (id === 'snails') return s.moss > BANK.snailMoss && hatch(w, 'snails', BANK.snails);
  return s.bugs > BANK.spiderBugs && hatch(w, 'spiders', BANK.spiders, BANK.spiderEnergy);
}

export function updateBank(w: World): void {
  if (!w.bank.length || w.tick % JOURNAL.sampleTicks !== 0) return;
  const s = w.journal.samples[w.journal.samples.length - 1];
  if (!s) return;
  const dl = daylight(w.tick);
  const left: BankId[] = [];
  for (const id of w.bank) {
    if (id === 'ferns' || id === 'clover') sprout(w, id, s, dl);
    else if (wake(w, id, s)) continue;
    left.push(id);
  }
  w.bank = left;
}
