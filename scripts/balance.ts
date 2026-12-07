/**
 * 화면 없이 N일 돌려 일별 집계를 출력한다. Worker를 거치지 않고 src/sim/을 직접 부른다.
 *   npm run balance -- --days 30 --seeds 5 [--seed 1] [--quiet]
 * --seed는 첫 시드(기본 1), 시드는 그 값부터 1씩 늘린다. --quiet면 시드별 일별 표를 생략한다.
 */
import { parseArgs } from 'node:util';
import { type Census, census, waterTotal } from '../src/sim/census';
import { BUG, TIME } from '../src/sim/params';
import { newWorld } from '../src/sim/setup';
import { step } from '../src/sim/step';

const { values } = parseArgs({
  options: {
    days: { type: 'string', default: '30' },
    seeds: { type: 'string', default: '5' },
    seed: { type: 'string', default: '1' },
    quiet: { type: 'boolean', default: false },
  },
});
const days = Number(values.days);
const seeds = Number(values.seeds);
const firstSeed = Number(values.seed);
if (!(days > 0) || !(seeds > 0) || !Number.isInteger(firstSeed)) {
  console.error('사용법: npm run balance -- --days 30 --seeds 5 [--seed 1] [--quiet]');
  process.exit(1);
}
/** 요약의 "범위"는 초기 변화가 가라앉은 이 날부터 본다 */
const SETTLE_DAY = Math.min(10, days);
/** 쥐며느리가 상한에 눌려 있는 날: 상한의 이 비율 이상 */
const NEAR_CAP = 0.8;
/** 먹이·포식으로 조절되는지: 최고점에서 이만큼 줄었다가 바닥에서 REBOUND만큼 다시 늘었는가 */
const CRASH = 0.3;
const REBOUND = 0.1;

/**
 * 일별 개체 수에서 "최고점 → 30% 이상 감소 → 다시 증가" 구간 중 가장 큰 감소율 (없으면 0).
 * 바닥 뒤에 바닥의 1.1배 이상으로 늘어난 날이 있어야 센다.
 */
function crashAndRebound(xs: number[]): number {
  let best = 0;
  for (let i = 0; i < xs.length; i++)
    for (let j = i + 1; j < xs.length; j++) {
      const drop = 1 - xs[j] / xs[i];
      if (drop < CRASH || drop <= best) continue;
      if (xs.slice(j + 1).some((v) => v >= xs[j] * (1 + REBOUND) && v > xs[j])) best = drop;
    }
  return best;
}

/** 표에 넣을 열: 머리글, 값 꺼내기(오늘, 어제), 소수 자릿수 */
type Column = [string, (c: Census, prev: Census) => number, number];
const COLUMNS: ReadonlyArray<Column> = [
  ['물칸', (c) => c.waterCells, 0],
  ['웅덩이', (c) => c.pondWater, 0],
  ['물웅덩', (c) => c.puddles, 0],
  ['표층M', (c) => c.topMoisture, 3],
  ['이끼', (c) => c.moss, 0],
  ['풀', (c) => c.plants, 0],
  ['낙엽', (c) => c.litter, 0],
  ['버섯', (c) => c.fungi, 0],
  ['+버섯', (c, p) => c.fungusSpawns - p.fungusSpawns, 0],
  ['쥐며', (c) => c.bugs, 0],
  ['거미', (c) => c.spiders, 0],
  ['+사냥', (c, p) => c.hunts - p.hunts, 0],
  ['달팽', (c) => c.snails, 0],
  ['+달팽', (c, p) => c.snailBirths - p.snailBirths, 0],
  ['지렁', (c) => c.worms, 0],
];

const pad = (s: string | number, n = 7) => String(s).padStart(n);
const header = (first: string) => pad(first, 4) + COLUMNS.map(([h]) => pad(h)).join('');
const row = (label: string | number, c: Census, prev: Census) =>
  pad(label, 4) + COLUMNS.map(([, get, d]) => pad(get(c, prev).toFixed(d))).join('');

type Range = [number, number];
interface SeedResult {
  seed: number;
  final: Census;
  prev: Census;
  drift: number;
  msPerTick: number;
  /** SETTLE_DAY 이후 범위 */
  plants: Range;
  moss: Range;
  bugs: Range;
  /** 쥐며느리가 상한의 80% 이상이던 날 수 (1일차부터) */
  nearCapDays: number;
  /** 최고점 → 30% 이상 감소 → 반등 구간의 최대 감소율 (없으면 0) */
  crash: number;
  /** 버섯이 하나라도 있던 날 수 */
  fungusDays: number;
  /** 종별로 처음 0이 된 날 (없으면 0) */
  extinct: { spiders: number; snails: number; worms: number; bugs: number; moss: number };
}
const results: SeedResult[] = [];
const range = (xs: number[]): Range => [Math.min(...xs), Math.max(...xs)];

for (let s = firstSeed; s < firstSeed + seeds; s++) {
  const w = newWorld(s);
  const start = waterTotal(w);
  let prev = census(w);
  if (!values.quiet) console.log(`\n# 시드 ${s}\n${header('일')}\n${row(0, prev, prev)}`);
  const plants: number[] = [];
  const moss: number[] = [];
  const bugs: number[] = [];
  const bugsDaily: number[] = [prev.bugs];
  const extinct = { spiders: 0, snails: 0, worms: 0, bugs: 0, moss: 0 };
  let fungusDays = 0;
  let last = prev;
  const t0 = performance.now();
  for (let d = 1; d <= days; d++) {
    // 버섯은 하루 안에 났다 사라질 수 있어 틱 중간에도 확인한다
    let fungusSeen = false;
    for (let k = 0; k < TIME.dayTicks; k++) {
      step(w);
      if (!fungusSeen && k % 30 === 0 && census(w).fungi > 0) fungusSeen = true;
    }
    if (fungusSeen) fungusDays++;
    prev = last;
    last = census(w);
    bugsDaily.push(last.bugs);
    for (const key of ['spiders', 'snails', 'worms', 'bugs', 'moss'] as const)
      if (!extinct[key] && last[key] === 0) extinct[key] = d;
    if (d >= SETTLE_DAY) {
      plants.push(last.plants);
      moss.push(last.moss);
      bugs.push(last.bugs);
    }
    if (!values.quiet) console.log(row(d, last, prev));
  }
  const msPerTick = (performance.now() - t0) / (days * TIME.dayTicks);
  results.push({
    seed: s,
    final: last,
    prev,
    drift: last.waterTotal - start,
    msPerTick,
    plants: range(plants),
    moss: range(moss),
    bugs: range(bugs),
    nearCapDays: bugsDaily.slice(1).filter((v) => v >= NEAR_CAP * BUG.cap).length,
    crash: crashAndRebound(bugsDaily),
    fungusDays,
    extinct,
  });
}

const fmt = (r: Range) => `${r[0]}~${r[1]}`;
const gone = (d: number) => (d ? `${d}일` : '-');
console.log(`\n# 요약: ${days}일 후 (시드 ${firstSeed}~${firstSeed + seeds - 1}), 범위는 ${SETTLE_DAY}일차부터`);
console.log(
  header('시드') +
    pad('풀 범위', 11) +
    pad('이끼 범위', 12) +
    pad('쥐며 범위', 10) +
    pad('상한80%날', 9) +
    pad('감소·반등', 9) +
    pad('버섯날', 6) +
    pad('달팽새끼', 8) +
    pad('전멸(거미/달팽/지렁/쥐며/이끼)', 32) +
    pad('물총량차', 9) +
    pad('ms/틱', 6),
);
for (const r of results) {
  const e = r.extinct;
  console.log(
    row(r.seed, r.final, r.prev) +
      pad(fmt(r.plants), 11) +
      pad(fmt(r.moss), 12) +
      pad(fmt(r.bugs), 10) +
      pad(r.nearCapDays, 9) +
      pad(r.crash ? `-${Math.round(r.crash * 100)}%` : '없음', 9) +
      pad(r.fungusDays, 6) +
      pad(r.final.snailBirths, 8) +
      pad([e.spiders, e.snails, e.worms, e.bugs, e.moss].map(gone).join('/'), 32) +
      pad(r.drift.toExponential(1), 9) +
      pad(r.msPerTick.toFixed(2), 6),
  );
}
const alive = (k: 'spiders' | 'moss' | 'snails' | 'worms' | 'bugs') => results.filter((r) => r.final[k] > 0).length;
console.log(
  `\n# 생존 (${days}일차): 거미 ${alive('spiders')}/${seeds}, 이끼 ${alive('moss')}/${seeds}, ` +
    `달팽이 ${alive('snails')}/${seeds}, 지렁이 ${alive('worms')}/${seeds}, 쥐며느리 ${alive('bugs')}/${seeds}`,
);
const capDays = results.reduce((n, r) => n + r.nearCapDays, 0);
console.log(
  `# 쥐며느리: 상한 ${NEAR_CAP * 100}% 이상인 날 ${capDays}/${days * seeds} (${Math.round((capDays / (days * seeds)) * 100)}%), ` +
    `감소·반등 있는 시드 ${results.filter((r) => r.crash > 0).length}/${seeds}`,
);
