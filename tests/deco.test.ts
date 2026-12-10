import { describe, expect, it } from 'vitest';
import { newCritter } from '../src/sim/critters/common';
import { createWatch, observe } from '../src/sim/codex';
import { pondWater, updateDeco } from '../src/sim/deco';
import { sample } from '../src/sim/journal';
import { CODEX, JOURNAL, SPIDER, TIME } from '../src/sim/params';
import { Rng } from '../src/sim/rng';
import { deserialize, serialize } from '../src/sim/save';
import { newWorld } from '../src/sim/setup';
import { step } from '../src/sim/step';
import { CODEX_RNG, Cell, DecoKind, Kind, Variant, type World, XZ, codexSeed, createWorld, daylight, idx } from '../src/sim/world';
import { deathText, eventText, tagText } from '../src/ui/text';

const forever = { lifeMin: 1e9, lifeSpread: 0 };

/** 확률 판정이 늘 맞는 장식 난수 */
class Always extends Rng {
  chance(): boolean {
    return true;
  }
}

/** 지금 틱의 기록 하나를 남긴다 (moss 등은 덮어쓸 수 있다) */
function record(w: World, over: Partial<ReturnType<typeof sample>> = {}): void {
  w.journal.samples.push({ ...sample(w), ...over, tick: w.tick });
}

const kinds = (w: World) => w.deco.items.map((d) => d.kind);

/** 모든 도감 판정의 확률 판정이 늘 맞게 */
function always(w: World): void {
  for (const id of CODEX_RNG) w.codexRng[id] = new Always(1);
}

describe('도감 장식 개체와 변이', () => {
  it('처음 배치한 거미는 배부름이 가득 찬 채 시작한다', () => {
    const w = newWorld(3);
    expect(w.critters.spiders.length).toBeGreaterThan(0);
    for (const s of w.critters.spiders) expect(s.e).toBe(SPIDER.maxEnergy);
  });

  it('장식 쪽 난수는 생태계를 바꾸지 않는다: 변이 칸을 원래 칸으로 보면 격자와 생물이 같다', () => {
    const a = newWorld(5);
    const b = newWorld(5);
    always(b);
    for (let t = 0; t < 600; t++) {
      step(a);
      step(b);
    }
    const plain = (t: number) => (t === Cell.FLOWER_BLUE ? Cell.FLOWER : t === Cell.FUNG_GLOW ? Cell.FUNG : t);
    let diff = 0;
    for (let i = 0; i < a.type.length; i++) if (plain(a.type[i]) !== plain(b.type[i])) diff++;
    expect(diff).toBe(0);
    const pos = (w: World) => w.critters.bugs.map((c) => [c.x, c.y, c.z, c.e]);
    expect(pos(b)).toEqual(pos(a));
    // 늘 맞는 난수면 새로 태어난 쥐며느리는 흰 쥐며느리, 처음 놓은 개체는 그대로
    const white = b.critters.bugs.filter((c) => c.variant === Variant.WHITE).length;
    expect(white > 0).toBe(b.counters.births.bugs > 0);
    expect(a.critters.bugs.every((c) => c.variant === Variant.NONE || c.variant === Variant.WHITE)).toBe(true);
  }, 90_000);

  it('판정마다 난수 흐름이 따로라 한 항목의 확률을 바꿔도 다른 항목의 결과는 그대로다', () => {
    // 같은 시드에서도 항목마다 시드가 다르다
    expect(new Set(CODEX_RNG.map((id) => codexSeed(5, id))).size).toBe(CODEX_RNG.length);
    const P = CODEX as unknown as Record<string, number>;
    /** 반딧불이·화석이 자주 나오게 조건을 채워 둔 세계를 days일 돌린다 */
    function run(over: Record<string, number>) {
      const saved = Object.fromEntries(Object.keys(over).map((k) => [k, P[k]]));
      Object.assign(P, over);
      try {
        const w = newWorld(8);
        w.tick = TIME.dayTicks * CODEX.fossilAfterDay;
        /** 밤마다 나온 반딧불이 [종류, x, y, z] */
        const flies: number[][] = [];
        let had = false;
        for (let t = 0; t < TIME.dayTicks * 2; t++) {
          // 장식 조건만 채운다 (생태계는 그대로 흐른다)
          w.deco.humidNights = CODEX.fireflyNights;
          step(w);
          const now = w.deco.items.filter((d) => d.kind === DecoKind.FIREFLY || d.kind === DecoKind.AURORA);
          if (now.length && !had) flies.push(...now.map((d) => [d.kind, d.x, d.y, d.z]));
          had = now.length > 0;
        }
        return { w, flies };
      } finally {
        Object.assign(P, saved);
      }
    }
    const { w: base, flies: baseFlies } = run({ fossilChance: 1, auroraChance: 0 });
    // 오로라 확률과 흰 쥐며느리 확률만 바꾼다
    const { w: changed, flies: changedFlies } = run({ fossilChance: 1, auroraChance: 1, whiteBug: 1 });
    for (const id of CODEX_RNG)
      if (id !== 'aurora-firefly' && id !== 'white-bug') expect(changed.codexRng[id].state, id).toBe(base.codexRng[id].state);
    // 반딧불이 자리와 화석 자리가 같다 (오로라는 반딧불이 한 마리가 바뀐 것)
    const where = (w: World, ks: number[]) => w.deco.items.filter((d) => ks.includes(d.kind)).map((d) => [d.x, d.y, d.z]);
    expect(baseFlies.length).toBeGreaterThan(0);
    expect(changedFlies.map((f) => f.slice(1))).toEqual(baseFlies.map((f) => f.slice(1)));
    expect(baseFlies.some((f) => f[0] === DecoKind.AURORA)).toBe(false);
    expect(changedFlies.some((f) => f[0] === DecoKind.AURORA)).toBe(true);
    expect(where(changed, [DecoKind.FOSSIL])).toEqual(where(base, [DecoKind.FOSSIL]));
    expect(where(base, [DecoKind.FOSSIL]).length).toBeGreaterThan(0);
    // 생태계 쪽 난수와 격자도 그대로
    expect(changed.rng.state).toBe(base.rng.state);
    expect(Array.from(changed.type).map((t) => (t === Cell.FLOWER_BLUE ? Cell.FLOWER : t))).toEqual(Array.from(base.type).map((t) => (t === Cell.FLOWER_BLUE ? Cell.FLOWER : t)));
  }, 180_000);

  it('습한 밤이 3번 이어지고 이끼가 많으면 다음 밤에 반딧불이가 나오고 새벽에 떠난다', () => {
    const w = newWorld(2);
    w.deco.humidNights = CODEX.fireflyNights;
    // 다음 밤이 시작되는 틱까지
    while (!(daylight(w.tick + 1) === 0 && daylight(w.tick) > 0)) w.tick++;
    record(w, { moss: CODEX.fireflyMinMoss });
    w.tick++;
    updateDeco(w);
    const flies = w.deco.items.filter((d) => d.kind === DecoKind.FIREFLY || d.kind === DecoKind.AURORA);
    expect(flies.length).toBe(CODEX.fireflyCount);
    for (const d of flies) expect(w.type[idx(d.x, d.y, d.z)]).toBe(Cell.AIR);
    while (daylight(w.tick + 1) === 0) w.tick++;
    w.tick++;
    updateDeco(w);
    expect(kinds(w)).not.toContain(DecoKind.FIREFLY);
  });

  it('이끼가 모자라면 습한 밤이 이어져도 반딧불이는 나오지 않는다', () => {
    const w = newWorld(2);
    w.deco.humidNights = CODEX.fireflyNights;
    while (!(daylight(w.tick + 1) === 0 && daylight(w.tick) > 0)) w.tick++;
    record(w, { moss: CODEX.fireflyMinMoss - 1 });
    w.tick++;
    updateDeco(w);
    expect(w.deco.items.length).toBe(0);
  });

  it('금빛 달팽이는 20일, 거미는 30일을 넘기면 겉모습이 바뀌고 도감에 잡힌다', () => {
    const w = createWorld(4);
    // 거미가 30일을 넘기는 순간의 확률 판정은 늘 맞게
    always(w);
    const snail = newCritter(w, 10, w.surface[10 * 64 + 10] + 1, 10, 1, forever);
    snail.variant = Variant.GOLD;
    snail.age = CODEX.rainbowSnailDays * TIME.dayTicks + 1;
    const spider = newCritter(w, 12, w.surface[12 * 64 + 12] + 1, 12, 1, forever);
    spider.age = CODEX.silverSpiderDays * TIME.dayTicks;
    w.critters.snails.push(snail);
    w.critters.spiders.push(spider);
    w.tick = JOURNAL.sampleTicks * 10;
    record(w);
    updateDeco(w);
    expect(snail.variant).toBe(Variant.RAINBOW);
    // 30일 "넘게"라 딱 30일이면 아직
    expect(spider.variant).toBe(Variant.NONE);
    spider.age++;
    w.tick += JOURNAL.sampleTicks;
    record(w);
    updateDeco(w);
    expect(spider.variant).toBe(Variant.SILVER);
    const watch = createWatch([]);
    const { found } = observe(w, w.journal.samples[w.journal.samples.length - 1], watch);
    expect(found).toEqual(expect.arrayContaining(['rainbow-snail', 'silver-spider']));
    expect(found).not.toContain('gold-snail');
    // 전설은 따로 한 사건으로 남긴다
    const discover = w.journal.events.filter((e) => e.kind === 'discover');
    expect(discover.at(-1)).toMatchObject({ ids: ['rainbow-snail', 'silver-spider'] });
  });

  it('웅덩이가 크게 20일 유지되고 쥐며느리가 200마리 이상이면 웅덩이가에 개구리가 나오고, 줄면 떠난다', () => {
    const w = newWorld(1);
    expect(pondWater(w)).toBeGreaterThanOrEqual(CODEX.frogPondCells);
    while (w.critters.bugs.length < CODEX.frogMinBugs) w.critters.bugs.push(newCritter(w, 5, w.surface[5 * 64 + 5] + 1, 5, 1, forever));
    w.deco.pondDays = CODEX.frogPondDays - 1;
    // 조건이 맞은 날의 출현 확률은 늘 맞게
    always(w);
    w.tick = TIME.dayTicks * 21;
    updateDeco(w);
    const frog = w.deco.items.find((d) => d.kind === DecoKind.FROG);
    expect(frog).toBeDefined();
    const at = idx(frog!.x, frog!.y, frog!.z);
    expect(w.type[at]).not.toBe(Cell.WATER);
    // 이웃 열 어딘가(위아래 2칸 안)에 물이 있다
    const near = [1, -1, 64, -64].some((o) => [-2, -1, 0, 1, 2].some((dy) => w.type[at + o + dy * XZ] === Cell.WATER));
    expect(near).toBe(true);
    w.critters.bugs.length = 10;
    w.tick += TIME.dayTicks;
    updateDeco(w);
    expect(kinds(w)).not.toContain(DecoKind.FROG);
  });

  it('40일 이후에만 드러난 돌 칸에 화석이 생긴다', () => {
    const w = newWorld(1);
    always(w);
    w.tick = TIME.dayTicks * CODEX.fossilAfterDay;
    updateDeco(w);
    expect(kinds(w)).not.toContain(DecoKind.FOSSIL);
    w.tick += TIME.dayTicks;
    updateDeco(w);
    const f = w.deco.items.find((d) => d.kind === DecoKind.FOSSIL);
    expect(f).toBeDefined();
    expect(w.type[idx(f!.x, f!.y, f!.z)]).toBe(Cell.ROCK);
    expect(w.type[idx(f!.x, f!.y, f!.z) + XZ]).not.toBe(Cell.ROCK);
  });

  it('꽃·버섯을 뺀 9종이 30일 이어지고 그동안 꽃과 버섯을 한 번 이상 봤으면 무지개가 뜬다', () => {
    const w = newWorld(1);
    always(w);
    const core = { moss: 1, plants: 1, ferns: 1, succulents: 1, clover: 1, flowers: 0, fungi: 0, bugs: 1, snails: 1, worms: 1, spiders: 1 };
    /** 하루를 9종(과 덧붙인 것)으로 보내고 하루 끝까지 */
    const day = (over: Partial<typeof core> = {}) => {
      w.tick += TIME.dayTicks - JOURNAL.sampleTicks;
      record(w, { ...core, ...over });
      updateDeco(w);
      w.tick += JOURNAL.sampleTicks;
      record(w, { ...core, ...over });
      updateDeco(w);
    };
    w.tick = TIME.dayTicks * 10;
    // 30일 동안 9종은 날마다 있었지만 버섯은 한 번도 없었다
    day();
    day({ flowers: 1 });
    for (let k = 2; k < CODEX.gardenDays; k++) day();
    expect(w.deco.coexistDays).toBe(CODEX.gardenDays);
    expect(kinds(w)).not.toContain(DecoKind.RAINBOW);
    // 버섯이 하루 나타나면 꽃·버섯이 모두 지난 30일 안에 있어 뜬다 (꽃·버섯은 날마다 있을 필요가 없다)
    day({ fungi: 1 });
    expect(kinds(w)).toContain(DecoKind.RAINBOW);
    // 꽃을 본 지 30일이 지나면 사라진다
    while (kinds(w).includes(DecoKind.RAINBOW)) day();
    expect(w.tick / TIME.dayTicks - w.deco.lastFlowerDay).toBe(CODEX.gardenDays);
    // 9종 중 하나라도 하루 빠지면 처음부터 센다
    day({ flowers: 1, fungi: 1, snails: 0 });
    expect(w.deco.coexistDays).toBe(0);
  });

  it('저장하고 불러와도 장식 개체·조건·변이가 그대로다', () => {
    const w = newWorld(6);
    w.deco.items.push({ id: w.critters.nextId++, kind: DecoKind.FOSSIL, x: 3, y: 4, z: 5 });
    w.deco.humidNights = 2;
    w.critters.snails[0].variant = Variant.GOLD;
    w.codexRng.fossil.next();
    const back = deserialize(serialize(w, 0))!.world;
    expect(back.deco).toEqual(w.deco);
    for (const id of CODEX_RNG) expect(back.codexRng[id].state).toBe(w.codexRng[id].state);
    expect(back.critters.snails[0].variant).toBe(Variant.GOLD);
  });

  it('이름표와 일지는 변이 등급과 장식 개체, 전설 발견을 드러낸다', () => {
    expect(tagText({ kind: Kind.BUG, variant: Variant.WHITE, fullness: 50, days: 3 })).toBe('Rare · White Woodlouse · Fullness 50% · 3 days old');
    expect(tagText({ kind: Kind.BUG, variant: Variant.NONE, fullness: 50, days: 3 })).toBe('Woodlouse · Fullness 50% · 3 days old');
    expect(tagText({ kind: -1, variant: 0, deco: DecoKind.FIREFLY, fullness: 0, days: 0 })).toBe('Conditional · Firefly');
    expect(deathText({ kind: -1, variant: 0, deco: DecoKind.FROG })).toBe('The Pond Frog has left');
    expect(eventText({ day: 3, kind: 'discover', ids: ['fossil'] })).toBe('Legendary find · Ammonite Fossil');
    expect(eventText({ day: 3, kind: 'discover', ids: ['firefly'] })).toBe('New species · Firefly');
  });
});
