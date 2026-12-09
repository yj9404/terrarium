/**
 * 화면 없이 N일 돌려 도감 항목마다 몇 개 시드에서 나타났는지 센다. 시드마다 별도 프로세스로 나란히 돈다.
 *   npm run codex -- --days 60 --seeds 5 [--seed 1]
 * 표의 칸은 시드마다 처음 나타난 날 (안 나타났으면 ·). 끝에 장식 조건이 얼마나 자주 맞았는지 덧붙인다.
 */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CODEX, type Grade, createWatch, observe } from '../src/sim/codex';
import { CODEX as CODEX_P, JOURNAL, TIME } from '../src/sim/params';
import { litterHeaps } from '../src/sim/deco';
import { newWorld } from '../src/sim/setup';
import { step } from '../src/sim/step';
import { DecoKind, Variant } from '../src/sim/world';

const { values } = parseArgs({
  options: {
    days: { type: 'string', default: '60' },
    seeds: { type: 'string', default: '5' },
    seed: { type: 'string', default: '1' },
    child: { type: 'boolean', default: false },
  },
});
const days = Number(values.days);
const seeds = Number(values.seeds);
const firstSeed = Number(values.seed);

interface Result {
  seed: number;
  first: Record<string, number>;
  /** 장식 개체가 새로 나타난 횟수 (종류별) */
  spawns: Record<number, number>;
  fireflyNights: number;
  maxHumidDays: number;
  maxCoexistDays: number;
  maxPondDays: number;
  minBugsAfterPond: number;
  maxSpiderAge: number;
  dormant: number;
  spidersPast30: number;
  goldSnails: number;
  frogDays: number;
  heapDays: number;
  /** 기본 11종을 다 못 본 날, 빠진 종별 날 수 */
  missing: Record<string, number>;
  /** 날마다 맺힌 결로 물방울 수 */
  rain: number[];
  /** 균형의 정원 조건이 맞은 날 */
  gardenDays: number;
  /** 비가 많이 내린 다음 날 나타난 나비 수 (유리날개 나비 판정 기회) */
  wetButterflies: number;
}
const BASIC_NAMES = ['moss', 'plants', 'ferns', 'succulents', 'clover', 'flowers', 'fungi', 'bugs', 'snails', 'worms', 'spiders'];

function runSeed(seed: number): Result {
  const w = newWorld(seed);
  const watch = createWatch([]);
  const first: Record<string, number> = {};
  const spawns: Record<number, number> = {};
  const seenIds = new Set<number>();
  let fireflyNights = 0;
  let hadFlies = false;
  let maxHumidDays = 0;
  let maxCoexistDays = 0;
  let maxPondDays = 0;
  let minBugsAfterPond = Infinity;
  let maxSpiderAge = 0;
  const past30 = new Set<number>();
  const gold = new Set<number>();
  let frogDays = 0;
  let heapDays = 0;
  const missing: Record<string, number> = {};
  const rain: number[] = [];
  let gardenDays = 0;
  let wetButterflies = 0;
  for (let t = 0; t < days * TIME.dayTicks; t++) {
    step(w);
    const day = Math.floor(w.tick / TIME.dayTicks) + 1;
    if (w.tick % JOURNAL.sampleTicks === 0) {
      for (const id of observe(w, w.journal.samples[w.journal.samples.length - 1], watch).found) first[id] = day;
      for (const d of w.deco.items)
        if (!seenIds.has(d.id)) {
          seenIds.add(d.id);
          spawns[d.kind] = (spawns[d.kind] ?? 0) + 1;
          if ((d.kind === DecoKind.BUTTERFLY || d.kind === DecoKind.GLASSWING) && w.deco.rainYesterday >= CODEX_P.heavyRain) wetButterflies++;
        }
      const flies = w.deco.items.some((d) => d.kind === DecoKind.FIREFLY || d.kind === DecoKind.AURORA);
      if (flies && !hadFlies) fireflyNights++;
      hadFlies = flies;
      for (const c of w.critters.spiders) {
        maxSpiderAge = Math.max(maxSpiderAge, c.age / TIME.dayTicks);
        if (c.age > CODEX_P.silverSpiderDays * TIME.dayTicks) past30.add(c.id);
      }
      for (const c of w.critters.snails) if (c.variant === Variant.GOLD || c.variant === Variant.RAINBOW) gold.add(c.id);
    }
    if (w.tick % TIME.dayTicks === TIME.dayTicks - 1) {
      const seen = w.deco.seenToday;
      if (seen !== (1 << BASIC_NAMES.length) - 1) BASIC_NAMES.forEach((n, k) => !(seen & (1 << k)) && (missing[n] = (missing[n] ?? 0) + 1));
    }
    if (w.tick % TIME.dayTicks === 0) {
      const d = w.deco;
      maxHumidDays = Math.max(maxHumidDays, d.humidDays);
      rain.push(d.rainYesterday);
      const day = w.tick / TIME.dayTicks;
      if (d.coexistDays >= CODEX_P.gardenDays && day - d.lastFlowerDay < CODEX_P.gardenDays && day - d.lastFungiDay < CODEX_P.gardenDays) gardenDays++;
      maxCoexistDays = Math.max(maxCoexistDays, d.coexistDays);
      maxPondDays = Math.max(maxPondDays, d.pondDays);
      if (d.pondDays >= 20) minBugsAfterPond = Math.min(minBugsAfterPond, w.critters.bugs.length);
      if (d.pondDays >= CODEX_P.frogPondDays && w.critters.bugs.length >= CODEX_P.frogMinBugs) frogDays++;
      if (d.humidDays >= CODEX_P.giantDays && litterHeaps(w).length) heapDays++;
    }
  }
  const h = w.counters.hatched;
  return {
    seed,
    first,
    spawns,
    fireflyNights,
    maxHumidDays,
    maxCoexistDays,
    maxPondDays,
    minBugsAfterPond: Number.isFinite(minBugsAfterPond) ? minBugsAfterPond : -1,
    maxSpiderAge: Math.round(maxSpiderAge * 10) / 10,
    dormant: h.bugs + h.spiders + h.snails + h.worms,
    spidersPast30: past30.size,
    goldSnails: gold.size,
    frogDays,
    heapDays,
    missing,
    rain,
    gardenDays,
    wetButterflies,
  };
}

if (values.child) {
  process.send?.(runSeed(firstSeed));
} else {
  const script = fileURLToPath(import.meta.url);
  const jobs = Array.from(
    { length: seeds },
    (_, k) =>
      new Promise<Result>((resolve, reject) => {
        const p = fork(script, ['--child', '--days', String(days), '--seed', String(firstSeed + k)]);
        p.on('message', (r) => resolve(r as Result));
        p.on('exit', (code) => code && reject(new Error(`시드 ${firstSeed + k} 실패 (${code})`)));
      }),
  );
  const results = await Promise.all(jobs);
  const GRADE_NAMES: Record<Grade, string> = { basic: '기본', rare: '희귀', conditional: '조건부', legendary: '전설' };
  console.log(`${days}일 × ${seeds}시드 · 칸은 처음 나타난 날`);
  console.log(['등급', '항목', ...results.map((r) => `시드${r.seed}`), '시드 수'].join('\t'));
  for (const e of CODEX) {
    const cells = results.map((r) => (r.first[e.id] ? String(r.first[e.id]) : '·'));
    const n = results.filter((r) => r.first[e.id]).length;
    console.log([GRADE_NAMES[e.grade], e.name.ko, ...cells, `${n}/${seeds}`].join('\t'));
  }
  const kinds = Object.entries(DecoKind);
  console.log('\n장식 개체가 나타난 횟수');
  console.log(['종류', ...results.map((r) => `시드${r.seed}`)].join('\t'));
  for (const [name, k] of kinds) console.log([name, ...results.map((r) => r.spawns[k] ?? 0)].join('\t'));
  console.log('\n조건 진단');
  const rows: [string, (r: Result) => number][] = [
    ['반딧불이 밤', (r) => r.fireflyNights],
    ['습한 날 최장 연속', (r) => r.maxHumidDays],
    ['9종 공존 최장 연속', (r) => r.maxCoexistDays],
    ['균형의 정원 조건 맞은 날', (r) => r.gardenDays],
    ['비 많은 다음 날 나비', (r) => r.wetButterflies],
    ['웅덩이 유지 최장', (r) => r.maxPondDays],
    ['웅덩이 20일 뒤 쥐며느리 최저', (r) => r.minBugsAfterPond],
    ['거미 최고 나이(일)', (r) => r.maxSpiderAge],
    ['휴면 알 발동', (r) => r.dormant],
    ['30일 넘긴 거미', (r) => r.spidersPast30],
    ['금빛 달팽이 수', (r) => r.goldSnails],
    ['개구리 조건 맞은 날', (r) => r.frogDays],
    ['거대 버섯 조건+더미 있는 날', (r) => r.heapDays],
  ];
  for (const [name, f] of rows) console.log([name, ...results.map(f)].join('\t'));
  const allRain = results.flatMap((r) => r.rain).sort((a, b) => a - b);
  const pct = (q: number) => allRain[Math.min(allRain.length - 1, Math.floor(allRain.length * q))];
  console.log(`\n하루 결로 물방울 (${allRain.length}일): 중앙 ${pct(0.5)} · 상위 25% ${pct(0.75)} · 상위 10% ${pct(0.9)} · 최대 ${allRain[allRain.length - 1]}`);
  console.log('\n11종을 다 못 본 날, 빠진 종 (날 수)');
  for (const n of BASIC_NAMES) console.log([n, ...results.map((r) => r.missing[n] ?? 0)].join('\t'));
  // 60일까지만 본 시드 수 (90일로 돌렸을 때 60일 기준 판정을 같이 본다)
  if (days > 60) {
    console.log('\n60일까지 나타난 시드 수');
    for (const e of CODEX) if (e.grade !== 'basic') console.log([e.name.ko, `${results.filter((r) => r.first[e.id] && r.first[e.id] <= 60).length}/${seeds}`].join('\t'));
  }
}
