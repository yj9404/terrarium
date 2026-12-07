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

/** 표에 넣을 열: 머리글, 값 꺼내기, 소수 자릿수 */
const COLUMNS: ReadonlyArray<[string, (c: Census) => number, number]> = [
  ['물칸', (c) => c.waterCells, 0],
  ['습도', (c) => c.humidity, 1],
  ['표층M', (c) => c.topMoisture, 3],
  ['바닥M', (c) => c.bottomMoisture, 3],
  ['이끼', (c) => c.moss, 0],
  ['풀', (c) => c.plants, 0],
  ['낙엽', (c) => c.litter, 0],
];

const pad = (s: string | number, n = 8) => String(s).padStart(n);
const header = () => pad('일', 4) + COLUMNS.map(([h]) => pad(h)).join('');
const row = (label: string | number, c: Census) =>
  pad(label, 4) + COLUMNS.map(([, get, d]) => pad(get(c).toFixed(d))).join('');

interface SeedResult {
  seed: number;
  final: Census;
  drift: number;
  msPerTick: number;
}
const results: SeedResult[] = [];

for (let s = firstSeed; s < firstSeed + seeds; s++) {
  const w = createWorld(s);
  const start = waterTotal(w);
  if (!values.quiet) console.log(`\n# 시드 ${s}\n${header()}\n${row(0, census(w))}`);
  const t0 = performance.now();
  let last = census(w);
  for (let d = 1; d <= days; d++) {
    for (let k = 0; k < TIME.dayTicks; k++) step(w);
    last = census(w);
    if (!values.quiet) console.log(row(d, last));
  }
  const msPerTick = (performance.now() - t0) / (days * TIME.dayTicks);
  results.push({ seed: s, final: last, drift: last.waterTotal - start, msPerTick });
}

console.log(`\n# 요약: ${days}일 후 (시드 ${firstSeed}~${firstSeed + seeds - 1})`);
console.log(pad('시드', 4) + COLUMNS.map(([h]) => pad(h)).join('') + pad('물총량차', 12) + pad('ms/틱', 8));
for (const r of results)
  console.log(row(r.seed, r.final) + pad(r.drift.toExponential(1), 12) + pad(r.msPerTick.toFixed(2)));
