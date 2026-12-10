/**
 * 화면 없이 N일 돌려 일별 집계를 출력한다. Worker를 거치지 않고 src/sim/을 직접 부른다.
 * 메모리를 아끼려고 시드를 한 프로세스에서 하나씩 차례로 돌린다 (세계는 한 번에 하나만 둔다).
 *   npm run balance -- --days 60 --seeds 10 [--seed 1] [--quiet] [--save out.json] [--baseline balance/baseline.json] [--md out.md]
 *   npm run balance -- --merge a.json,b.json [--baseline balance/baseline.json] [--save all.json] [--md out.md]
 * --seed는 첫 시드(기본 1), 시드는 그 값부터 1씩 늘린다. --quiet면 시드별 일별 표를 생략한다.
 * 끝에 밸런스 목표마다 시드별로 통과했는지 보고 "통과 n/시드 수"로 센다 (SPEC 7절).
 * --save면 시드별 결과를 JSON으로 남긴다 (scripts/results.ts). --merge는 돌리지 않고 그런 파일들을 합쳐 같은 보고서를 낸다
 * (GitHub Actions에서 시드마다 나눠 돌린 결과를 합칠 때).
 * --baseline에 결과 파일(들)을 주면 같은 시드의 기준선 통과 수를 나란히 보이고, 통과 수가 적은 목표가 있으면 종료 코드 1로 끝난다.
 * --md면 목표·요약 표를 마크다운으로 남긴다 (Actions 실행 요약용).
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type Census, census, waterTotal } from '../src/sim/census';
import { BUG, SNAIL, TIME, WORM } from '../src/sim/params';
import { newWorld } from '../src/sim/setup';
import { Cell, type Species } from '../src/sim/world';
import { step } from '../src/sim/step';
import { loadResults, mdTable, saveResults, seedLabel } from './results';

const { values } = parseArgs({
  options: {
    days: { type: 'string', default: '60' },
    seeds: { type: 'string', default: '10' },
    seed: { type: 'string', default: '1' },
    quiet: { type: 'boolean', default: false },
    save: { type: 'string' },
    baseline: { type: 'string' },
    merge: { type: 'string' },
    md: { type: 'string' },
  },
});
const files = (list?: string) => (list ? list.split(',').filter(Boolean) : []);
const merged = values.merge ? loadResults<SeedResult>(files(values.merge), 'balance') : undefined;
const days = merged?.days ?? Number(values.days);
const seeds = Number(values.seeds);
const firstSeed = Number(values.seed);
if (!(days > 0) || !(seeds > 0) || !Number.isInteger(firstSeed)) {
  console.error('사용법: npm run balance -- --days 60 --seeds 10 [--seed 1] [--quiet] [--save out.json] [--baseline a.json] [--md out.md]');
  console.error('        npm run balance -- --merge a.json,b.json [--baseline a.json] [--save all.json] [--md out.md]');
  process.exit(1);
}
/** 요약의 "범위"는 초기 변화가 가라앉은 이 날부터 본다 */
const SETTLE_DAY = Math.min(10, days);
/** 상한에 눌려 있는 날: 상한의 이 비율 이상 */
const NEAR_CAP = 0.8;
const CAPS = { bugs: BUG.cap, snails: SNAIL.cap, worms: WORM.cap } as const;
type Capped = keyof typeof CAPS;
/** 풀이 포화했는지: 뒤 TREND_DAYS일을 반으로 나눠 평균을 비교한다 */
const TREND_DAYS = 20;
/** 첫 주 쥐며느리 급증을 보는 기간과 목표 상한 (보고만 한다) */
const EARLY_DAYS = 7;

/**
 * 밸런스 목표의 시드별 통과 기준 (SPEC 7절). 목표마다 통과한 시드 수를 세고, 변경은 기준선(main)보다 통과 수가 적은 목표가 없어야 한다.
 * 시드 몇 개짜리 통과·미달은 혼돈으로도 뒤집혀(같은 코드가 시드 1~5와 6~10에서 갈렸다) 비율 문턱 대신 기준선과 견준다
 */
const GOAL = {
  /** 풀: 뒤 20일 평균 변화가 ±20% 이내 */
  plantTrend: 0.2,
  /** 상한 80% 이상인 날이 그 시드 날수의 20% 이하 (쥐며느리·달팽이·지렁이) */
  nearCapShare: 0.2,
} as const;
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
  ['고사리', (c) => c.ferns, 0],
  ['다육', (c) => c.succulents, 0],
  ['클로버', (c) => c.clover, 0],
  ['꽃', (c) => c.flowers, 0],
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
  /** 상한의 80% 이상이던 날 수 (1일차부터) */
  nearCapDays: Record<Capped, number>;
  /** 뒤 20일 중 뒤 절반 평균 / 앞 절반 평균 − 1 (기간이 모자라면 NaN) */
  plantTrend: number;
  /** 최고점 → 30% 이상 감소 → 반등 구간의 최대 감소율 (없으면 0) */
  crash: number;
  /** 버섯이 하나라도 있던 날 수 */
  fungusDays: number;
  /** 첫 EARLY_DAYS일 동안 쥐며느리 최고치 (30틱마다 확인) */
  earlyBugPeak: number;
  /** 1일차부터 하루 끝 클로버 최저치 */
  cloverMin: number;
  /** 종별로 휴면 알이 깨어난 횟수 */
  hatched: Record<Species, number>;
  /** 종별로 처음 0이 된 날 (없으면 0) */
  extinct: { spiders: number; snails: number; worms: number; bugs: number; moss: number };
  /** SETTLE_DAY 이후 하루 끝 값들의 평균: 고사리·다육 칸의 그늘 비율(L/햇빛)과 뿌리 흙 수분 */
  habitat: { fernLight: number; fernMoisture: number; succLight: number; succMoisture: number };
}
const HABITAT_KEYS = ['fernLight', 'fernMoisture', 'succLight', 'succMoisture'] as const;
/** NaN(그날 그 종이 없음)을 뺀 평균 */
const meanOf = (xs: number[]) => {
  const ok = xs.filter((v) => !Number.isNaN(v));
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : NaN;
};
const results: SeedResult[] = [];
const nearCap = (xs: number[], k: Capped) => xs.slice(1).filter((v) => v >= NEAR_CAP * CAPS[k]).length;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function trend(xs: number[]): number {
  if (xs.length < TREND_DAYS) return NaN;
  const half = TREND_DAYS / 2;
  return mean(xs.slice(-half)) / Math.max(1, mean(xs.slice(-TREND_DAYS, -half))) - 1;
}
const range = (xs: number[]): Range => [Math.min(...xs), Math.max(...xs)];

if (merged) results.push(...merged.results);
for (let s = firstSeed; !merged && s < firstSeed + seeds; s++) {
  const w = newWorld(s);
  const start = waterTotal(w);
  let prev = census(w);
  if (!values.quiet) console.log(`\n# 시드 ${s}\n${header('일')}\n${row(0, prev, prev)}`);
  const plants: number[] = [];
  const moss: number[] = [];
  const bugs: number[] = [];
  const daily: Record<Capped, number[]> = { bugs: [prev.bugs], snails: [prev.snails], worms: [prev.worms] };
  const plantsDaily: number[] = [];
  const extinct = { spiders: 0, snails: 0, worms: 0, bugs: 0, moss: 0 };
  const habitat: Record<(typeof HABITAT_KEYS)[number], number[]> = { fernLight: [], fernMoisture: [], succLight: [], succMoisture: [] };
  let fungusDays = 0;
  let earlyBugPeak = prev.bugs;
  let cloverMin = Infinity;
  let last = prev;
  const t0 = performance.now();
  for (let d = 1; d <= days; d++) {
    // 버섯은 하루 안에 났다 사라질 수 있어 틱 중간에도 확인한다
    let fungusSeen = false;
    for (let k = 0; k < TIME.dayTicks; k++) {
      step(w);
      if (!fungusSeen && k % 30 === 0 && (w.type.includes(Cell.FUNG) || w.type.includes(Cell.FUNG_GLOW))) fungusSeen = true;
      if (d <= EARLY_DAYS && k % 30 === 0) earlyBugPeak = Math.max(earlyBugPeak, w.critters.bugs.length);
    }
    if (fungusSeen) fungusDays++;
    prev = last;
    last = census(w);
    for (const k of Object.keys(daily) as Capped[]) daily[k].push(last[k]);
    plantsDaily.push(last.plants);
    cloverMin = Math.min(cloverMin, last.clover);
    for (const key of ['spiders', 'snails', 'worms', 'bugs', 'moss'] as const)
      if (!extinct[key] && last[key] === 0) extinct[key] = d;
    if (d >= SETTLE_DAY) {
      plants.push(last.plants);
      moss.push(last.moss);
      bugs.push(last.bugs);
      for (const k of HABITAT_KEYS) habitat[k].push(last[k]);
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
    nearCapDays: {
      bugs: nearCap(daily.bugs, 'bugs'),
      snails: nearCap(daily.snails, 'snails'),
      worms: nearCap(daily.worms, 'worms'),
    },
    plantTrend: trend(plantsDaily),
    crash: crashAndRebound(daily.bugs),
    fungusDays,
    earlyBugPeak,
    cloverMin,
    hatched: { ...w.counters.hatched },
    extinct,
    habitat: {
      fernLight: meanOf(habitat.fernLight),
      fernMoisture: meanOf(habitat.fernMoisture),
      succLight: meanOf(habitat.succLight),
      succMoisture: meanOf(habitat.succMoisture),
    },
  });
}

if (values.save) saveResults(values.save, { script: 'balance', days, results });
/** 보고서에 쓰는 시드 수와 범위 (합친 결과면 파일들의 시드) */
const count = results.length;
const seedRange = seedLabel(results.map((r) => r.seed));
const fmt = (r: Range) => `${r[0]}~${r[1]}`;
const pct = (v: number) => (Number.isNaN(v) ? '-' : `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`);
const gone = (d: number) => (d ? `${d}일` : '-');
console.log(`\n# 요약: ${days}일 후 (시드 ${seedRange}), 범위는 ${SETTLE_DAY}일차부터`);
console.log(
  header('시드') +
    pad('풀 범위', 11) +
    pad(`풀뒤${TREND_DAYS}일`, 8) +
    pad('이끼 범위', 12) +
    pad('쥐며 범위', 10) +
    pad('상한80%날(쥐/달/지)', 20) +
    pad('감소·반등', 9) +
    pad('버섯날', 6) +
    pad('달팽새끼', 8) +
    pad('전멸(거미/달팽/지렁/쥐며/이끼)', 32) +
    pad('알(쥐/거/달/지)', 16) +
    pad(`쥐${EARLY_DAYS}일최고`, 10) +
    pad('클로버최저', 10) +
    pad('물총량차', 9) +
    pad('ms/틱', 6),
);
for (const r of results) {
  const e = r.extinct;
  console.log(
    row(r.seed, r.final, r.prev) +
      pad(fmt(r.plants), 11) +
      pad(pct(r.plantTrend), 8) +
      pad(fmt(r.moss), 12) +
      pad(fmt(r.bugs), 10) +
      pad(`${r.nearCapDays.bugs}/${r.nearCapDays.snails}/${r.nearCapDays.worms}`, 20) +
      pad(r.crash ? `-${Math.round(r.crash * 100)}%` : '없음', 9) +
      pad(r.fungusDays, 6) +
      pad(r.final.snailBirths, 8) +
      pad([e.spiders, e.snails, e.worms, e.bugs, e.moss].map(gone).join('/'), 32) +
      pad(`${r.hatched.bugs}/${r.hatched.spiders}/${r.hatched.snails}/${r.hatched.worms}`, 16) +
      pad(r.earlyBugPeak, 10) +
      pad(r.cloverMin, 10) +
      pad(r.drift.toExponential(1), 9) +
      pad(r.msPerTick.toFixed(2), 6),
  );
}
type Alive = 'spiders' | 'moss' | 'snails' | 'worms' | 'bugs' | 'ferns' | 'succulents' | 'clover' | 'flowers';
const alive = (k: Alive) => results.filter((r) => r.final[k] > 0).length;
const eggSeeds = (k: Species) => results.filter((r) => r.hatched[k] > 0).length;
console.log(
  `
# 생존 (${days}일차): 거미 ${alive('spiders')}/${count}, 이끼 ${alive('moss')}/${count}, ` +
    `달팽이 ${alive('snails')}/${count}, 지렁이 ${alive('worms')}/${count}, 쥐며느리 ${alive('bugs')}/${count}, ` +
    `고사리 ${alive('ferns')}/${count}, 다육 ${alive('succulents')}/${count}, 클로버 ${alive('clover')}/${count}, 꽃 ${alive('flowers')}/${count}`,
);
console.log(
  `# 휴면 알로 돌아온 시드 (생존에 포함됨): 쥐며느리 ${eggSeeds('bugs')}, 거미 ${eggSeeds('spiders')}, ` +
    `달팽이 ${eggSeeds('snails')}, 지렁이 ${eggSeeds('worms')}`,
);
const f2 = (v: number) => (Number.isNaN(v) ? '-' : v.toFixed(2));
console.log(`
# 사는 곳 (${SETTLE_DAY}일차부터 하루 끝 평균): 그늘 비율 L/햇빛, 뿌리 흙 수분`);
console.log(pad('시드', 4) + pad('고사리 빛', 10) + pad('다육 빛', 10) + pad('고사리 M', 10) + pad('다육 M', 10));
for (const r of results) {
  const h = r.habitat;
  console.log(pad(r.seed, 4) + pad(f2(h.fernLight), 10) + pad(f2(h.succLight), 10) + pad(f2(h.fernMoisture), 10) + pad(f2(h.succMoisture), 10));
}

// ---------- 목표 판정: 목표마다 시드별 통과 여부 ----------
/** 목표 이름 → 시드 → 통과 */
type Passes = Record<string, Record<number, boolean>>;
const goals: [string, (r: SeedResult) => boolean, (r: SeedResult) => string][] = [];
goals.push([
  `풀 뒤 ${TREND_DAYS}일 평균 변화 ±${GOAL.plantTrend * 100}% 이내`,
  (r) => Math.abs(r.plantTrend) <= GOAL.plantTrend,
  (r) => pct(r.plantTrend),
]);
const survive = (k: Alive, name: string) =>
  goals.push([`${name} ${days}일차 생존`, (r) => r.final[k] > 0, (r) => String(r.final[k])]);
survive('snails', '달팽이');
survive('worms', '지렁이');
for (const [k, name] of [['bugs', '쥐며느리'], ['snails', '달팽이'], ['worms', '지렁이']] as const)
  goals.push([
    `${name} 상한(${CAPS[k]})의 ${NEAR_CAP * 100}% 이상인 날 ${GOAL.nearCapShare * 100}% 이하`,
    (r) => r.nearCapDays[k] <= GOAL.nearCapShare * days,
    (r) => String(r.nearCapDays[k]),
  ]);
goals.push([
  '쥐며느리 생존 (휴면 알로 돌아온 경우 제외)',
  (r) => r.final.bugs > 0 && r.hatched.bugs === 0,
  (r) => (r.hatched.bugs ? `${r.final.bugs}(알)` : String(r.final.bugs)),
]);
goals.push([`쥐며느리 감소(최고점 -${CRASH * 100}%)·반등`, (r) => r.crash > 0, (r) => (r.crash ? `-${Math.round(r.crash * 100)}%` : '없음')]);
for (const [k, name] of [['spiders', '거미'], ['moss', '이끼'], ['ferns', '고사리'], ['succulents', '다육'], ['clover', '클로버'], ['flowers', '꽃']] as const)
  survive(k, name);
// 사는 곳이 갈리는지: 고사리 칸이 더 어둡고 다육 칸 흙이 더 마른가. 둘 중 하나라도 없는 시드는 미달로 센다
goals.push([
  '고사리·다육 사는 곳이 갈림 (고사리 빛 < 다육 빛, 다육 M < 고사리 M)',
  (r) => r.habitat.fernLight < r.habitat.succLight && r.habitat.succMoisture < r.habitat.fernMoisture,
  (r) => (Number.isNaN(r.habitat.fernLight) || Number.isNaN(r.habitat.succLight) ? '없음' : `${f2(r.habitat.fernLight)}<${f2(r.habitat.succLight)}`),
]);

const passesOf = (rs: SeedResult[]): Passes =>
  Object.fromEntries(goals.map(([what, ok]) => [what, Object.fromEntries(rs.map((r) => [r.seed, ok(r)]))]));
const passes = passesOf(results);
/** 기준선은 시드별 결과를 지금 판정 코드로 다시 판정한다 (일수가 같아야 한다) */
const base = values.baseline ? loadResults<SeedResult>(files(values.baseline), 'balance') : undefined;
if (base && base.days !== days) {
  console.error(`기준선은 ${base.days}일 결과라 ${days}일 결과와 견줄 수 없다`);
  process.exit(1);
}
const baseline = base ? passesOf(base.results) : undefined;
const seedList = results.map((r) => r.seed);
const missing = seedList.filter((sd) => base && !base.results.some((r) => r.seed === sd));
const passCount = (bySeed: Record<number, boolean>) => seedList.filter((sd) => bySeed[sd]).length;
/** 목표마다 [이름, 통과 수, 기준선 통과 수(없으면 NaN), 시드별 값] */
const rows = goals.map(([what, , got]) => {
  const n = passCount(passes[what]);
  const m = baseline && !missing.length ? passCount(baseline[what]) : NaN;
  return { what, n, m, worse: n < m, got: results.map(got) };
});
const worse = rows.filter((r) => r.worse).length;
const verdict = !base
  ? ''
  : missing.length
    ? `기준선에 시드 ${seedLabel(missing)}가 없어 견주지 않음`
    : worse
      ? `기준선보다 통과 수가 적은 목표 ${worse}개`
      : '모든 목표에서 기준선보다 통과 수가 적지 않음';
console.log(`
# 목표 (${days}일 × 시드 ${seedRange}): 시드별 통과 수${base ? ', 기준선과 같은 시드끼리 비교' : ''}`);
for (const r of rows) {
  const vs = !base ? '' : Number.isNaN(r.m) ? pad('기준선 없음', 14) : pad(`기준선 ${r.m}/${count}`, 12) + (r.worse ? ' 나빠짐' : '      ');
  console.log(`통과 ${pad(`${r.n}/${count}`, 5)}${vs}  ${r.what}: ${r.got.join(' ')}`);
}
if (verdict) console.log(`\n# ${verdict}`);

if (values.md) {
  const md: string[] = [`## 밸런스: ${days}일 × 시드 ${seedRange}`];
  if (verdict) md.push(`**${worse ? '❌' : missing.length ? '⚠️' : '✅'} ${verdict}**`);
  const head = ['목표', '통과', ...(base ? ['기준선', ''] : []), ...seedList.map((sd) => `시드 ${sd}`)];
  md.push(
    mdTable(
      head,
      rows.map((r) => [
        r.what,
        `${r.n}/${count}`,
        ...(base ? [Number.isNaN(r.m) ? '-' : `${r.m}/${count}`, r.worse ? '나빠짐' : ''] : []),
        ...r.got,
      ]),
    ),
  );
  md.push(`### ${days}일차 개체 수와 요약 (범위는 ${SETTLE_DAY}일차부터)`);
  md.push(
    mdTable(
      ['시드', '풀', '이끼', '쥐며', '거미', '달팽', '지렁', '고사리', '다육', '클로버', '꽃', '버섯날', `풀 뒤 ${TREND_DAYS}일`, '쥐며 범위', '상한80%날(쥐/달/지)', '감소·반등', '물총량차'],
      results.map((r) => [
        r.seed,
        r.final.plants,
        r.final.moss,
        r.final.bugs,
        r.final.spiders,
        r.final.snails,
        r.final.worms,
        r.final.ferns,
        r.final.succulents,
        r.final.clover,
        r.final.flowers,
        r.fungusDays,
        pct(r.plantTrend),
        fmt(r.bugs),
        `${r.nearCapDays.bugs}/${r.nearCapDays.snails}/${r.nearCapDays.worms}`,
        r.crash ? `-${Math.round(r.crash * 100)}%` : '없음',
        r.drift.toExponential(1),
      ]),
    ),
  );
  writeFileSync(values.md, md.join('\n\n') + '\n');
}
if (worse) process.exitCode = 1;
