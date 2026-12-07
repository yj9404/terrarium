/**
 * 화면 없이 N일 돌려 일별 집계를 출력한다. Worker를 거치지 않고 src/sim/을 직접 부른다.
 *   npm run balance -- --days 30 --seeds 5 [--seed 1] [--quiet]
 * --seed는 첫 시드(기본 1), 시드는 그 값부터 1씩 늘린다. --quiet면 시드별 일별 표를 생략한다.
 */
import { parseArgs } from 'node:util';
import { type Census, census, waterTotal } from '../src/sim/census';
import { TIME } from '../src/sim/params';
import { step } from '../src/sim/step';
import { createWorld } from '../src/sim/world';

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

/** 표에 넣을 열: 머리글, 값 꺼내기(오늘, 어제), 소수 자릿수 */
type Column = [string, (c: Census, prev: Census) => number, number];
const COLUMNS: ReadonlyArray<Column> = [
  ['물칸', (c) => c.waterCells, 0],
  ['웅덩이', (c) => c.pondWater, 0],
  ['물웅덩', (c) => c.puddles, 0],
  ['습도', (c) => c.humidity, 0],
  ['표층M', (c) => c.topMoisture, 3],
  ['바닥M', (c) => c.bottomMoisture, 3],
  ['이끼', (c) => c.moss, 0],
  ['줄기', (c) => c.stems, 0],
  ['풀', (c) => c.plants, 0],
  ['씨앗', (c) => c.seeds, 0],
  ['낙엽', (c) => c.litter, 0],
  ['버섯', (c) => c.fungi, 0],
  ['+새싹', (c, p) => c.sprouts - p.sprouts, 0],
  ['+버섯', (c, p) => c.fungusSpawns - p.fungusSpawns, 0],
];

const pad = (s: string | number, n = 7) => String(s).padStart(n);
const header = (first: string) => pad(first, 4) + COLUMNS.map(([h]) => pad(h)).join('');
const row = (label: string | number, c: Census, prev: Census) =>
  pad(label, 4) + COLUMNS.map(([, get, d]) => pad(get(c, prev).toFixed(d))).join('');

interface SeedResult {
  seed: number;
  final: Census;
  prev: Census;
  drift: number;
  msPerTick: number;
  /** SETTLE_DAY 이후 범위 */
  plants: [number, number];
  moss: [number, number];
  /** 버섯이 하나라도 있던 날 수 */
  fungusDays: number;
}
const results: SeedResult[] = [];
const range = (xs: number[]): [number, number] => [Math.min(...xs), Math.max(...xs)];

for (let s = firstSeed; s < firstSeed + seeds; s++) {
  const w = createWorld(s);
  const start = waterTotal(w);
  let prev = census(w);
  if (!values.quiet) console.log(`\n# 시드 ${s}\n${header('일')}\n${row(0, prev, prev)}`);
  const plants: number[] = [];
  const moss: number[] = [];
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
    if (d >= SETTLE_DAY) {
      plants.push(last.plants);
      moss.push(last.moss);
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
    fungusDays,
  });
}

console.log(`\n# 요약: ${days}일 후 (시드 ${firstSeed}~${firstSeed + seeds - 1}), 범위는 ${SETTLE_DAY}일차부터`);
console.log(header('시드') + pad('풀 범위', 12) + pad('이끼 범위', 12) + pad('버섯날', 6) + pad('물총량차', 10) + pad('ms/틱', 7));
for (const r of results)
  console.log(
    row(r.seed, r.final, r.prev) +
      pad(`${r.plants[0]}~${r.plants[1]}`, 12) +
      pad(`${r.moss[0]}~${r.moss[1]}`, 12) +
      pad(r.fungusDays, 6) +
      pad(r.drift.toExponential(1), 10) +
      pad(r.msPerTick.toFixed(2)),
  );
