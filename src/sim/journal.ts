/**
 * 집계 기록과 관찰 일지 (틱 순서 8단계): 30틱마다 개체 수를 남기고,
 * 하루가 끝나면 요약을, 어떤 무리가 사라지면 그 사건을 일지에 적는다.
 */
import { JOURNAL, TIME, WATER } from './params';
import { Cell, type LogEvent, N, type Sample, type World } from './world';

// import한 값을 지역 상수로 복사해 둔다 (Vitest의 getter 변환이 큰 루프를 느리게 만든다)
const { WATER: W, SOIL, MOSS, STEM, LEAF, FUNG, FERN, SUCC, CLOVER, FLOWER, FLOWER_BLUE, FUNG_GLOW } = Cell;
const n = N;

/** 지금의 개체 수 (격자 한 번 훑기) */
export function sample(w: World): Sample {
  const { type, moist } = w;
  let moss = 0;
  let plants = 0;
  let fungi = 0;
  let ferns = 0;
  let succulents = 0;
  let clover = 0;
  let flowers = 0;
  let water = 0;
  let soil = 0;
  for (let i = 0; i < n; i++) {
    const t = type[i];
    if (t === MOSS) moss++;
    else if (t === STEM || t === LEAF) plants++;
    else if (t === FUNG || t === FUNG_GLOW) fungi++;
    else if (t === FERN) ferns++;
    else if (t === SUCC) succulents++;
    else if (t === CLOVER) clover++;
    else if (t === FLOWER || t === FLOWER_BLUE) flowers++;
    else if (t === W) water++;
    else if (t === SOIL) soil += moist[i];
  }
  const cr = w.critters;
  return {
    tick: w.tick,
    moss,
    plants,
    fungi,
    ferns,
    succulents,
    clover,
    flowers,
    bugs: cr.bugs.length,
    spiders: cr.spiders.length,
    snails: cr.snails.length,
    worms: cr.worms.length,
    water: water * WATER.cellAmount + soil + w.humidity,
  };
}

/** 지금 날짜 (1일차부터) */
export const dayOf = (tick: number): number => Math.floor(tick / TIME.dayTicks) + 1;

export function note(w: World, e: LogEvent): void {
  const ev = w.journal.events;
  ev.push(e);
  if (ev.length > JOURNAL.maxEvents) ev.splice(0, ev.length - JOURNAL.maxEvents);
}

function dayCounters(w: World) {
  const c = w.counters;
  return { sprouts: c.sprouts, fungi: c.fungi, hunts: c.hunts, bugsBorn: c.births.bugs, bugsDied: c.deaths.bugs };
}

/** 새 세계를 일지에 연다 */
export function openJournal(w: World): void {
  w.journal.dayStart = dayCounters(w);
  w.journal.samples.push(sample(w));
  note(w, { day: dayOf(w.tick), kind: 'start' });
}

const WATCHED = ['bugs', 'spiders', 'snails', 'worms', 'moss', 'plants', 'ferns', 'succulents', 'clover'] as const;

/**
 * 뚜껑이 하루 넘게 열려 있으면 일지에 한 번 남긴다. 연 사건(틱이 적힌 것) 뒤에 이미 남겼으면 다시 남기지 않는다.
 * 일지만 읽고 쓴다 (난수·격자를 건드리지 않아 생태계에는 영향이 없다)
 */
function noteDrying(w: World): void {
  if (!w.lidOpen) return;
  const ev = w.journal.events;
  for (let k = ev.length - 1; k >= 0; k--) {
    const e = ev[k];
    if (e.kind === 'drying') return;
    if (e.kind !== 'lid') continue;
    if (e.open && e.tick !== undefined && w.tick - e.tick > TIME.dayTicks) note(w, { day: dayOf(w.tick), kind: 'drying' });
    return;
  }
}

export function updateJournal(w: World): void {
  const j = w.journal;
  if (w.tick % JOURNAL.sampleTicks === 0) {
    noteDrying(w);
    const s = sample(w);
    const prev = j.samples[j.samples.length - 1];
    if (prev) for (const k of WATCHED) if (prev[k] > 0 && s[k] === 0) note(w, { day: dayOf(w.tick), kind: 'extinct', what: k });
    j.samples.push(s);
    if (j.samples.length > JOURNAL.maxSamples) j.samples.splice(0, j.samples.length - JOURNAL.maxSamples);
  }
  if (w.tick % TIME.dayTicks === 0) {
    const now = dayCounters(w);
    const d = j.dayStart;
    // 이 틱으로 끝난 날
    note(w, {
      day: dayOf(w.tick - 1),
      kind: 'summary',
      sprouts: now.sprouts - d.sprouts,
      bugsBorn: now.bugsBorn - d.bugsBorn,
      bugsDied: now.bugsDied - d.bugsDied,
      hunts: now.hunts - d.hunts,
      fungi: now.fungi - d.fungi,
    });
    j.dayStart = now;
  }
}
