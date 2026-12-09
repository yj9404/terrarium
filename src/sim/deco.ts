/**
 * 도감 장식 개체와 겉모습 변이 (SPEC-v2 2절, 틱 순서 9단계).
 * 장식 개체는 먹이사슬에 끼지 않는다: 격자도 생물도 바꾸지 않고 w.deco만 바꾼다.
 * 무작위는 판정마다 따로 둔 w.codexRng만 써서, 장식이 있든 없든 생태계는 같은 시드에서 같은 결과를 내고
 * 한 판정의 확률을 바꿔도 다른 판정의 결과는 그대로다.
 */
import { CODEX, JOURNAL, TIME } from './params';
import type { Rng } from './rng';
import {
  Cell,
  type Deco,
  DecoKind,
  type Sample,
  TOP,
  Variant,
  X,
  XZ,
  Z,
  type World,
  daylight,
  idx,
  isPondColumn,
} from './world';

const { AIR, WATER, ROCK, DEAD, MOSS, CLOVER } = Cell;

/** 기본 11종: 하루 동안 한 번이라도 보면 그 비트를 켠다 */
const BASIC: ((s: Sample) => number)[] = [
  (s) => s.moss,
  (s) => s.plants,
  (s) => s.ferns,
  (s) => s.succulents,
  (s) => s.clover,
  (s) => s.flowers,
  (s) => s.fungi,
  (s) => s.bugs,
  (s) => s.snails,
  (s) => s.worms,
  (s) => s.spiders,
];
const FLOWER_BIT = 1 << 5;
const FUNGI_BIT = 1 << 6;
/** 균형의 정원이 날마다 봐야 하는 9종: 꽃·버섯은 피고 지는 게 일상이라 뺀다 */
const CORE = ((1 << BASIC.length) - 1) & ~FLOWER_BIT & ~FUNGI_BIT;

const has = (w: World, kind: number) => w.deco.items.some((d) => d.kind === kind);
const drop = (w: World, kind: number) => (w.deco.items = w.deco.items.filter((d) => d.kind !== kind));

function add(w: World, kind: number, x: number, y: number, z: number): Deco {
  const d: Deco = { id: w.critters.nextId++, kind, x, y, z };
  w.deco.items.push(d);
  return d;
}

/** 안쪽 칸 하나를 무작위로 */
const inner = (r: Rng) => 1 + r.int(X - 2);

export function updateDeco(w: World): void {
  const d = w.deco;
  const t = w.tick;
  const night = daylight(t) === 0;
  const wasNight = daylight(t - 1) === 0;

  // 밤이 시작될 때: 습한 밤이 이어졌으면 반딧불이
  if (night && !wasNight) {
    d.rainNightStart = w.counters.rain;
    const s = latest(w);
    if (d.humidNights >= CODEX.fireflyNights && s && s.moss >= CODEX.fireflyMinMoss) spawnFireflies(w);
  }
  // 밤이 끝날 때: 습한 밤인지 판정하고 반딧불이는 떠난다
  if (!night && wasNight) {
    d.humidNights = w.counters.rain - d.rainNightStart >= CODEX.humidNightRain ? d.humidNights + 1 : 0;
    drop(w, DecoKind.FIREFLY);
    drop(w, DecoKind.AURORA);
  }

  if (d.butterflyUntil >= 0 && t >= d.butterflyUntil) {
    d.butterflyUntil = -1;
    drop(w, DecoKind.BUTTERFLY);
    drop(w, DecoKind.GLASSWING);
  }

  if (t % JOURNAL.sampleTicks === 0) {
    const s = latest(w);
    if (s && s.tick === t) onSample(w, s);
  }
  if (t % TIME.dayTicks === 0) onDayEnd(w);
}

function latest(w: World): Sample | undefined {
  const list = w.journal.samples;
  return list[list.length - 1];
}

function onSample(w: World, s: Sample): void {
  const d = w.deco;
  BASIC.forEach((count, k) => {
    if (count(s) > 0) d.seenToday |= 1 << k;
  });

  // 나비: 꽃 5송이 이상이 하루 이어지면. 나오면 다시 하루를 센다
  if (s.flowers >= CODEX.butterflyFlowers) {
    if (d.flowersSince < 0) d.flowersSince = s.tick;
    if (s.tick - d.flowersSince >= CODEX.butterflyHoldTicks && d.butterflyUntil < 0) {
      // 자리를 먼저 정하고, 나비가 실제로 나올 때만 유리날개인지 판정한다
      const at = flowerTop(w);
      if (at >= 0) {
        const glass = d.rainYesterday >= CODEX.heavyRain && w.codexRng.glasswing.chance(CODEX.glasswingChance);
        add(w, glass ? DecoKind.GLASSWING : DecoKind.BUTTERFLY, at % X, Math.floor(at / XZ), Math.floor(at / X) % Z);
        d.butterflyUntil = s.tick + CODEX.butterflyStayTicks;
      }
      d.flowersSince = s.tick;
    }
  } else d.flowersSince = -1;

  // 오래 산 금빛 달팽이와 거미의 겉모습
  for (const c of w.critters.snails)
    if (c.variant === Variant.GOLD && c.age > CODEX.rainbowSnailDays * TIME.dayTicks) c.variant = Variant.RAINBOW;
  // 거미는 나이를 넘기는 순간(이번 기록 간격 안) 한 번만 굴린다
  const silverAt = CODEX.silverSpiderDays * TIME.dayTicks;
  for (const c of w.critters.spiders)
    if (c.variant === Variant.NONE && c.age > silverAt && c.age <= silverAt + JOURNAL.sampleTicks && w.codexRng['silver-spider'].chance(CODEX.silverSpiderChance))
      c.variant = Variant.SILVER;

  // 화석 자리의 돌이 사라지면 화석도 사라진다
  if (has(w, DecoKind.FOSSIL)) w.deco.items = w.deco.items.filter((it) => it.kind !== DecoKind.FOSSIL || w.type[idx(it.x, it.y, it.z)] === ROCK);
}

function onDayEnd(w: World): void {
  const d = w.deco;
  const rain = w.counters.rain;
  d.rainYesterday = rain - d.rainDayStart;
  d.rainDayStart = rain;
  const day = t2day(w.tick);

  // 거대 버섯: 습한 날이 이어지는 동안만
  d.humidDays = d.rainYesterday >= CODEX.humidDayRain ? d.humidDays + 1 : 0;
  if (d.humidDays === 0) drop(w, DecoKind.GIANT_MUSHROOM);
  else if (d.humidDays >= CODEX.giantDays && !has(w, DecoKind.GIANT_MUSHROOM)) onLitterHeap(w);

  // 균형의 정원: 기본 9종을 날마다 본 날이 이어지고, 그 기간 안에 꽃과 버섯도 한 번 이상 본 동안만
  if (d.seenToday & FLOWER_BIT) d.lastFlowerDay = day;
  if (d.seenToday & FUNGI_BIT) d.lastFungiDay = day;
  d.coexistDays = (d.seenToday & CORE) === CORE ? d.coexistDays + 1 : 0;
  d.seenToday = 0;
  const span = CODEX.gardenDays;
  const garden = d.coexistDays >= span && day - d.lastFlowerDay < span && day - d.lastFungiDay < span;
  if (!garden) drop(w, DecoKind.RAINBOW);
  else if (!has(w, DecoKind.RAINBOW) && w.codexRng['garden-rainbow'].chance(CODEX.gardenChance)) add(w, DecoKind.RAINBOW, X >> 1, 0, Z >> 1);

  // 웅덩이 개구리: 웅덩이가 크게 유지되고 쥐며느리가 많은 동안만
  d.pondDays = pondWater(w) >= CODEX.frogPondCells ? d.pondDays + 1 : 0;
  const frogOk = d.pondDays >= CODEX.frogPondDays && w.critters.bugs.length >= CODEX.frogMinBugs;
  if (!frogOk) drop(w, DecoKind.FROG);
  else if (!has(w, DecoKind.FROG) && w.codexRng['pond-frog'].chance(CODEX.frogChance)) pondEdge(w);

  // 돌 속 화석
  if (day > CODEX.fossilAfterDay && w.codexRng.fossil.chance(CODEX.fossilChance)) exposedRock(w);
}

/** 틱이 끝낸 날의 일차 (그날 마지막 틱 = 다음 날 0틱) */
const t2day = (tick: number) => Math.floor(tick / TIME.dayTicks);

/** 반딧불이: 이끼·클로버 위 1~3칸 공중 */
function spawnFireflies(w: World): void {
  const r = w.codexRng.firefly;
  let placed = 0;
  const aurora = w.codexRng['aurora-firefly'].chance(CODEX.auroraChance);
  for (let k = 0; k < CODEX.attempts && placed < CODEX.fireflyCount; k++) {
    const x = inner(r);
    const z = inner(r);
    const sy = w.surface[z * X + x];
    const top = w.type[idx(x, sy + 1, z)];
    if (top !== MOSS && top !== CLOVER) continue;
    const y = sy + 2 + r.int(3);
    if (y > TOP || w.type[idx(x, y, z)] !== AIR) continue;
    add(w, aurora && placed === 0 ? DecoKind.AURORA : DecoKind.FIREFLY, x, y, z);
    placed++;
  }
}

/** 위가 빈 꽃 하나를 골라 그 바로 위 칸 번호. 꽃은 몇 송이뿐이라 지표를 모두 훑어 고른다. 없으면 −1 */
function flowerTop(w: World): number {
  const tops: number[] = [];
  for (let z = 1; z < Z - 1; z++)
    for (let x = 1; x < X - 1; x++)
      for (let y = TOP - 1; y > w.surface[z * X + x]; y--) {
        const c = w.type[idx(x, y, z)];
        if (c === Cell.FLOWER || c === Cell.FLOWER_BLUE) {
          if (w.type[idx(x, y + 1, z)] === AIR) tops.push(idx(x, y + 1, z));
          break;
        }
        if (c !== AIR) break;
      }
  return tops.length ? tops[w.codexRng.butterfly.int(tops.length)] : -1;
}

/** 지표 낙엽 칸 둘레 3×3×3에 낙엽이 minLitter칸 이상인 더미 위. 그런 더미는 드물어 지표를 모두 훑어 고른다 */
export function litterHeaps(w: World): number[] {
  const out: number[] = [];
  for (let z = 2; z < Z - 2; z++)
    for (let x = 2; x < X - 2; x++) {
      const y = w.surface[z * X + x] + 1;
      if (y >= TOP) continue;
      const i = idx(x, y, z);
      if (w.type[i] !== DEAD || w.type[i + XZ] !== AIR) continue;
      let litter = 0;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++) if (w.type[i + dy * XZ + dz * X + dx] === DEAD) litter++;
      if (litter >= CODEX.giantMinLitter) out.push(i);
    }
  return out;
}

function onLitterHeap(w: World): void {
  const heaps = litterHeaps(w);
  if (!heaps.length) return;
  const i = heaps[w.codexRng['giant-mushroom'].int(heaps.length)];
  add(w, DecoKind.GIANT_MUSHROOM, i % X, Math.floor(i / XZ) + 1, Math.floor(i / X) % Z);
}

/** 처음 웅덩이 자리(열)의 물 칸 수 */
export function pondWater(w: World): number {
  let n = 0;
  for (let z = 1; z < Z - 1; z++)
    for (let x = 1; x < X - 1; x++) {
      if (!isPondColumn(x, z)) continue;
      for (let y = w.surface[z * X + x] + 1; y <= TOP; y++) {
        if (w.type[idx(x, y, z)] !== WATER) break;
        n++;
      }
    }
  return n;
}

/** 물에 닿은 마른 지표 위: 이웃 열 하나의 수면이 이 지표와 높이 차 frogEdgeDrop 안이면 웅덩이가 */
function pondEdge(w: World): void {
  const r = w.codexRng['pond-frog'];
  for (let k = 0; k < CODEX.attempts * 4; k++) {
    const x = inner(r);
    const z = inner(r);
    const y = w.surface[z * X + x] + 1;
    if (y > TOP || w.type[idx(x, y, z)] === WATER) continue;
    const touches = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dz]) => {
      const top = waterTop(w, x + dx, z + dz);
      return top >= 0 && Math.abs(top + 1 - y) <= CODEX.frogEdgeDrop;
    });
    if (!touches) continue;
    add(w, DecoKind.FROG, x, y, z);
    return;
  }
}

/** 열의 수면 높이 (가장 위 물 칸). 지표 바로 위가 물이 아니면 −1 */
function waterTop(w: World, x: number, z: number): number {
  let y = w.surface[z * X + x] + 1;
  if (w.type[idx(x, y, z)] !== WATER) return -1;
  while (y < TOP && w.type[idx(x, y + 1, z)] === WATER) y++;
  return y;
}

/** 위가 트인 돌 칸 하나 */
function exposedRock(w: World): void {
  const r = w.codexRng.fossil;
  for (let k = 0; k < CODEX.attempts * 4; k++) {
    const x = inner(r);
    const z = inner(r);
    const y = w.surface[z * X + x];
    const i = idx(x, y, z);
    if (w.type[i] !== ROCK || w.type[i + XZ] === ROCK) continue;
    if (w.deco.items.some((it) => it.kind === DecoKind.FOSSIL && it.x === x && it.y === y && it.z === z)) continue;
    add(w, DecoKind.FOSSIL, x, y, z);
    return;
  }
}
