/**
 * 격자, 셀 타입, 인덱스 계산, 초기 지형 생성 (SPEC 1절).
 * DOM·Three.js를 쓰지 않는다. Node와 Worker에서 그대로 돈다.
 */
import { INITIAL, TERRAIN, TIME } from './params';
import { Rng } from './rng';

// ---------- 격자 크기 ----------
export const X = 64;
export const Z = 64;
export const Y = 34;
/** 내부 최고 높이. 내부는 x,z ∈ [1, X-2], y ∈ [1, TOP] */
export const TOP = 30;
export const XZ = X * Z;
export const N = X * Y * Z;

// ---------- 셀 타입 ----------
export const Cell = {
  AIR: 0,
  OUT: 1,
  SOIL: 2,
  ROCK: 3,
  WATER: 4,
  MOSS: 5,
  STEM: 6,
  LEAF: 7,
  DEAD: 8,
  SEED: 9,
  FUNG: 10,
  /** 점토: 물을 빨아들이지도 퍼뜨리지도 않는 땅. 웅덩이 바닥과 둘레를 막아 물이 빠지지 않게 한다 */
  CLAY: 11,
  /** 고사리: 그늘지고 젖은 지표 (SPEC-v2 1절) */
  FERN: 12,
  /** 다육: 마른 지표 */
  SUCC: 13,
  /** 클로버: 햇빛 드는 맨흙을 이끼처럼 덮는다 */
  CLOVER: 14,
  /** 꽃: 다 자란 줄기 끝 칸이 피운다. 에너지 칸은 남은 개화 일수로 쓴다 */
  FLOWER: 15,
  /** 푸른 꽃: 꽃의 희귀 변이 (SPEC-v2 2절). 규칙은 꽃과 같고 색만 다르다 */
  FLOWER_BLUE: 16,
  /** 밤에 빛나는 버섯: 버섯의 희귀 변이. 규칙은 버섯과 같다 */
  FUNG_GLOW: 17,
} as const;
export type CellType = (typeof Cell)[keyof typeof Cell];

/** 식물(광합성하는 칸)인가. MOSS·STEM·LEAF와 FERN·SUCC·CLOVER가 각각 연속된 값이라는 점에 기대고 있다. 꽃은 광합성하지 않는다 */
export const isPlant = (t: number): boolean => (t >= Cell.MOSS && t <= Cell.LEAF) || (t >= Cell.FERN && t <= Cell.CLOVER);

/** 꽃 (희귀 변이 포함) */
export const isFlower = (t: number): boolean => t === Cell.FLOWER || t === Cell.FLOWER_BLUE;
/** 버섯 (희귀 변이 포함) */
export const isFungus = (t: number): boolean => t === Cell.FUNG || t === Cell.FUNG_GLOW;

/** 지표 덮개: 물이 스며 지나가고, 낙엽·씨앗이 그 아래 흙에 닿고, 생물이 그 안을 걷는다 */
export const isCover = (t: number): boolean => t === Cell.MOSS || t === Cell.CLOVER;

/** 땅(지표가 될 수 있고 빛을 막고 식물을 받치는 칸): 흙, 돌, 점토 */
export const isGround = (t: number): boolean => t === Cell.SOIL || t === Cell.ROCK || t === Cell.CLAY;

// ---------- 인덱스 ----------
/** i = (y*Z + z)*X + x */
export const idx = (x: number, y: number, z: number): number => (y * Z + z) * X + x;
export const xOf = (i: number): number => i % X;
export const zOf = (i: number): number => ((i / X) | 0) % Z;
export const yOf = (i: number): number => (i / XZ) | 0;

export const isInside = (x: number, y: number, z: number): boolean =>
  x >= 1 && x <= X - 2 && z >= 1 && z <= Z - 2 && y >= 1 && y <= TOP;

/** 수평 4방향 이웃 오프셋 */
export const H4 = [1, -1, X, -X] as const;

// ---------- 상태 ----------
export interface World {
  /** 셀 타입 (Cell) */
  type: Uint8Array;
  /** 흙 수분 M (0~1) */
  moist: Float32Array;
  /** 흙 양분 Nu (0~1) */
  nutr: Float32Array;
  /** 식물·버섯 에너지 E. 낙엽·씨앗은 같은 칸을 타이머로 쓴다 */
  energy: Float32Array;
  /** 열마다 가장 위의 땅(SOIL/ROCK/CLAY) 높이 (없으면 0). 인덱스 z*X + x */
  surface: Int16Array;
  /** 빛 L (0~1). 매 틱 다시 계산한다 */
  light: Float32Array;
  /** 이번 틱에 이미 움직인 칸 표시 (값이 현재 tick이면 움직인 것) */
  moved: Uint32Array;
  /**
   * 화면 전용: 이번 틱에 공중을 떨어지고 있는 물 칸(빗방울) 표시 (값이 현재 tick이면 빗방울).
   * 스냅샷이 이 표시로 빗방울과 고인 물을 나눠 보낸다. 시뮬레이션 규칙은 읽지 않으므로 밸런스와 상관없고 저장하지 않는다
   */
  fell: Uint32Array;
  /**
   * 공기 습도 (물 칸 0.5 단위와 같은 척도).
   * 물 총량의 장부 역할도 한다: Float32 반올림으로 생기는 아주 작은 차이는 여기로 넘겨
   * 총량을 정확히 보존한다 (addMoist 참고).
   */
  humidity: number;
  lidOpen: boolean;
  tick: number;
  rng: Rng;
  /** 누적 사건 수. 관찰 일지와 밸런스 집계가 하루 차이로 쓴다 */
  counters: Counters;
  /** 생물은 격자 칸이 아니라 별도 배열의 개체다 (SPEC 6절) */
  critters: Critters;
  /** 30틱마다의 개체 수 기록과 관찰 일지 (journal.ts) */
  journal: Journal;
  /**
   * 도감 장식 개체와 그 조건 (deco.ts). 먹이사슬에 끼지 않는다.
   * 희귀 변이·장식 개체의 무작위는 판정마다 따로 둔 codexRng만 써서, 생태계 쪽 난수 흐름(rng)을 바꾸지 않고
   * 한 판정의 확률을 바꿔도 다른 판정의 결과가 그대로다
   */
  deco: DecoState;
  codexRng: Record<CodexRngId, Rng>;
}

/** 무작위를 쓰는 도감 판정마다의 난수 흐름 (도감 항목 id) */
export const CODEX_RNG = [
  'white-bug',
  'gold-snail',
  'blue-flower',
  'glow-mushroom',
  'firefly',
  'aurora-firefly',
  'butterfly',
  'glasswing',
  'giant-mushroom',
  'silver-spider',
  'pond-frog',
  'fossil',
  'garden-rainbow',
] as const;
export type CodexRngId = (typeof CODEX_RNG)[number];

/** 시드와 항목 id로 그 판정의 시드를 만든다 (FNV-1a로 id를 섞고 murmur3 마무리로 고르게 편다) */
export function codexSeed(seed: number, id: string): number {
  let h = 0x811c9dc5 ^ seed;
  for (let k = 0; k < id.length; k++) h = Math.imul(h ^ id.charCodeAt(k), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function codexRngs(seed: number): Record<CodexRngId, Rng> {
  return Object.fromEntries(CODEX_RNG.map((id) => [id, new Rng(codexSeed(seed, id))])) as Record<CodexRngId, Rng>;
}

/** 생물 겉모습 변이 (SPEC-v2 2절). 능력치는 원래 종과 같다 */
export const Variant = { NONE: 0, WHITE: 1, GOLD: 2, RAINBOW: 3, SILVER: 4 } as const;

/** 장식 개체 종류 */
export const DecoKind = {
  FIREFLY: 0,
  AURORA: 1,
  BUTTERFLY: 2,
  GLASSWING: 3,
  GIANT_MUSHROOM: 4,
  FROG: 5,
  FOSSIL: 6,
  RAINBOW: 7,
} as const;

/** 장식 개체 하나: 화면이 이 자리를 중심으로 움직임을 그린다 (반딧불이·나비는 화면에서만 날아다닌다) */
export interface Deco {
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
}

export interface DecoState {
  items: Deco[];
  nextId: number;
  /** 습한 밤·습한 날·웅덩이와 쥐며느리 조건·기본 9종(꽃·버섯 뺌) 공존이 이어진 수 */
  humidNights: number;
  humidDays: number;
  pondDays: number;
  coexistDays: number;
  /** 이번 밤이 이미 습한 밤으로 판정됐는지, 이번 밤·오늘이 시작될 때의 결로 물방울 수 */
  nightHumid: boolean;
  rainNightStart: number;
  rainDayStart: number;
  /** 어제 하루 결로 물방울 수 */
  rainYesterday: number;
  /** 오늘 기록에서 한 번이라도 본 기본 종 (비트마다 한 종) */
  seenToday: number;
  /** 꽃·버섯을 마지막으로 본 날 (균형의 정원은 지난 30일 안에 둘 다 한 번 이상 봐야 한다) */
  lastFlowerDay: number;
  lastFungiDay: number;
  /** 꽃 5송이 이상이 이어지기 시작한 틱 (−1이면 아님) */
  flowersSince: number;
  /** 나비가 떠나는 틱 */
  butterflyUntil: number;
}

export type Species = 'bugs' | 'spiders' | 'snails' | 'worms';
/** 사라지면 일지에 남기는 식물 무리. 꽃은 피고 지는 게 일상이라 넣지 않는다 */
export type Flora = 'moss' | 'plants' | 'ferns' | 'succulents' | 'clover';

/** 30틱마다 남기는 집계. 화면의 현황·추이 그래프가 쓴다 */
export interface Sample {
  tick: number;
  moss: number;
  /** 줄기 + 잎 */
  plants: number;
  fungi: number;
  ferns: number;
  succulents: number;
  clover: number;
  flowers: number;
  bugs: number;
  spiders: number;
  snails: number;
  worms: number;
  /** 물 총량 (물 칸 × 0.5 + 흙 수분 + 습도) */
  water: number;
}

export type Tool = 'water' | 'seed' | 'moss' | 'bug' | 'snail' | 'worm' | 'spider';

/** 관찰 일지 사건. 문장은 화면 쪽에서 만든다 (시뮬레이션은 사실만 남긴다) */
export type LogEvent =
  | { day: number; kind: 'start' }
  | {
      day: number;
      kind: 'summary';
      sprouts: number;
      bugsBorn: number;
      bugsDied: number;
      hunts: number;
      fungi: number;
    }
  | { day: number; kind: 'extinct'; what: Species | Flora }
  /** 전멸한 종이 휴면 알에서 다시 나왔다 */
  | { day: number; kind: 'hatch'; what: Species }
  /** 도감에 없던 항목을 처음 발견했다. 같은 기록에서 함께 발견한 것은 한 사건으로 묶는다 (id는 sim/codex.ts의 CODEX) */
  | { day: number; kind: 'discover'; ids: string[] }
  | { day: number; kind: 'tool'; tool: Tool }
  /** tick은 연 틱 (하루 넘게 열려 있는지 볼 때 쓴다. 예전 저장에는 없다) */
  | { day: number; kind: 'lid'; open: boolean; tick?: number }
  /** 뚜껑이 하루 넘게 열려 있다 (연 뒤 한 번) */
  | { day: number; kind: 'drying' }
  /** 다시 열었을 때 자리 비운 동안을 따라잡은 날 수 */
  | { day: number; kind: 'away'; days: number };

export interface Journal {
  samples: Sample[];
  events: LogEvent[];
  /** 하루 요약을 내려고 하루 시작 때 기억해 둔 누적 사건 수 */
  dayStart: { sprouts: number; fungi: number; hunts: number; bugsBorn: number; bugsDied: number };
}

export interface Counters {
  /** 씨앗이 줄기로 싹튼 수 */
  sprouts: number;
  /** 버섯이 새로 돋은 수 */
  fungi: number;
  /** 거미가 쥐며느리를 잡은 수 */
  hunts: number;
  /** 꽃이 핀 수 */
  blooms: number;
  /** 물 위에서 물가를 찾지 못해 죽은 생물 수 (deaths에도 들어간다) */
  drowned: number;
  /** 갇힌 쥐며느리·달팽이가 벽을 타고 빠져나온 수 (TRAP) */
  trapEscapes: number;
  /** 종별로 휴면 알이 깨어난 횟수 */
  hatched: Record<Species, number>;
  /** 결로로 맺힌 물방울 수 (도감 조건부 항목의 "습한 밤·비 온 날"에 쓴다) */
  rain: number;
  /** 종별로 태어난 새끼 수와 죽은 수 (잡아먹힘 포함) */
  births: Record<Species, number>;
  deaths: Record<Species, number>;
}

export const Kind = { BUG: 0, SPIDER: 1, SNAIL: 2, WORM: 3 } as const;
export type KindId = (typeof Kind)[keyof typeof Kind];

export interface Critter {
  /** 화면에서 같은 개체를 이어 그리기 위한 번호 */
  id: number;
  x: number;
  y: number;
  z: number;
  e: number;
  age: number;
  maxAge: number;
  /** 진행 방향: 0 +x, 1 −x, 2 +z, 3 −z (짝끼리 반대) */
  dir: number;
  /** 거미: 길이 막혀 사냥을 쉬는 남은 틱 */
  rest: number;
  /** 물 위(발밑이 물)에 이어서 있던 틱. 물가에 닿으면 0 */
  wet: number;
  /** 다시 새끼를 칠 수 있을 때까지 남은 틱 (번식 쿨다운) */
  cool: number;
  /** 갇힘 판정 (TRAP): 기준 자리, 거기 머문 틱, 그동안 움직이려 한 횟수, 갇힌 높이 (−1이면 갇히지 않음) */
  hx: number;
  hz: number;
  still: number;
  tries: number;
  trapY: number;
  /** 잡아먹혀 이번 틱에 빠질 개체 */
  eaten: boolean;
  /** 겉모습 변이 (Variant) */
  variant: number;
}

export interface Critters {
  bugs: Critter[];
  spiders: Critter[];
  snails: Critter[];
  worms: Critter[];
  nextId: number;
  /** 휴면 알 (SPEC-v2 3절): 종마다 알이 깨어날 틱. −1이면 기다리는 알이 없다 (그 종이 살아 있음) */
  dormant: Record<Species, number>;
}

export function newDecoState(): DecoState {
  return {
    items: [],
    nextId: 1,
    humidNights: 0,
    humidDays: 0,
    pondDays: 0,
    coexistDays: 0,
    nightHumid: false,
    rainNightStart: 0,
    rainDayStart: 0,
    rainYesterday: 0,
    seenToday: 0,
    lastFlowerDay: -1e6,
    lastFungiDay: -1e6,
    flowersSince: -1,
    butterflyUntil: -1,
  };
}

export function daylight(tick: number): number {
  const phase = (tick % TIME.dayTicks) / TIME.dayTicks;
  const v = (Math.sin(phase * Math.PI * 2) + TIME.daylightOffset) * TIME.daylightGain;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** daylight가 처음으로 TIME.startDaylight에 닿는 아침 틱 */
export function morningTick(): number {
  const s = TIME.startDaylight / TIME.daylightGain - TIME.daylightOffset;
  return Math.ceil((Math.asin(s) / (Math.PI * 2)) * TIME.dayTicks);
}

/**
 * 흙 수분을 delta만큼 바꾸고 실제로 바뀐 양을 돌려준다.
 * Float32에 저장하면서 반올림되므로 delta와 미세하게 다를 수 있다. 수분을 옮기는 쪽은
 * 반드시 이 반환값으로 상대편을 계산해야 물 총량이 정확히 맞는다.
 */
export function addMoist(w: World, i: number, delta: number): number {
  const before = w.moist[i];
  w.moist[i] = before + delta;
  return w.moist[i] - before;
}

export function updateSurface(w: World): void {
  const { type, surface } = w;
  for (let z = 0; z < Z; z++) {
    for (let x = 0; x < X; x++) {
      let y = TOP;
      while (y > 0) {
        if (isGround(type[idx(x, y, z)])) break;
        y--;
      }
      surface[z * X + x] = y;
    }
  }
}

/** 웅덩이를 파기 전 지형 높이 */
function groundHeight(x: number, z: number): number {
  const T = TERRAIN;
  const hill = z > T.hillStartZ ? T.hillHeight * Math.min(1, (z - T.hillStartZ) / T.hillRampZ) : 0;
  let h =
    T.baseHeight +
    Math.round(
      T.waveX.amp * Math.sin(x / T.waveX.period) +
        T.waveZ.amp * Math.cos(z / T.waveZ.period) +
        T.waveXZ.amp * Math.sin((x + z) / T.waveXZ.period) +
        hill,
    );
  return h;
}

/** 웅덩이 바닥은 수면(둘레 최저)에서 가운데로 갈수록 깊게 판다. 비탈이어도 둘레보다 수면이 높아지지 않는다 */
function terrainHeight(x: number, z: number): number {
  const h = groundHeight(x, z);
  const d = pondDistance(x, z);
  if (d >= TERRAIN.pond.radius) return h;
  const dig = Math.round(TERRAIN.pond.depth * (1 - d / TERRAIN.pond.radius));
  return Math.max(1, Math.min(h, pondWaterLevel()) - dig);
}

const pondDistance = (x: number, z: number): number =>
  Math.hypot(x - TERRAIN.pond.x, z - TERRAIN.pond.z);

/** 처음 웅덩이를 판 열인가 */
export const isPondColumn = (x: number, z: number): boolean => pondDistance(x, z) < TERRAIN.pond.radius;

let waterLevelCache = 0;

/** 웅덩이 수면: 웅덩이 열에 수평으로 붙은 바깥 열 중 가장 낮은 지표. 이보다 높으면 넘친다 */
export function pondWaterLevel(): number {
  if (waterLevelCache) return waterLevelCache;
  let level = Infinity;
  for (let z = 1; z <= Z - 2; z++)
    for (let x = 1; x <= X - 2; x++) {
      if (!isPondColumn(x, z)) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const nz = z + dz;
        if (!isPondColumn(nx, nz)) level = Math.min(level, groundHeight(nx, nz));
      }
    }
  waterLevelCache = level;
  return level;
}

/** 지표 바로 위 칸 인덱스 */
const aboveSurface = (w: World, x: number, z: number): number => idx(x, w.surface[z * X + x] + 1, z);

export function createWorld(seed: number): World {
  const w: World = {
    type: new Uint8Array(N),
    moist: new Float32Array(N),
    nutr: new Float32Array(N),
    energy: new Float32Array(N),
    surface: new Int16Array(XZ),
    light: new Float32Array(N),
    moved: new Uint32Array(N),
    fell: new Uint32Array(N),
    humidity: INITIAL.humidity,
    lidOpen: false,
    tick: morningTick(),
    rng: new Rng(seed),
    codexRng: codexRngs(seed),
    deco: newDecoState(),
    counters: {
      sprouts: 0,
      fungi: 0,
      hunts: 0,
      blooms: 0,
      drowned: 0,
      trapEscapes: 0,
      hatched: { bugs: 0, spiders: 0, snails: 0, worms: 0 },
      rain: 0,
      births: { bugs: 0, spiders: 0, snails: 0, worms: 0 },
      deaths: { bugs: 0, spiders: 0, snails: 0, worms: 0 },
    },
    critters: { bugs: [], spiders: [], snails: [], worms: [], nextId: 1, dormant: { bugs: -1, spiders: -1, snails: -1, worms: -1 } },
    journal: {
      samples: [],
      events: [],
      dayStart: { sprouts: 0, fungi: 0, hunts: 0, bugsBorn: 0, bugsDied: 0 },
    },
  };
  const { type, moist, nutr, energy, rng } = w;

  // 유리벽과 빈 공간
  for (let y = 0; y < Y; y++)
    for (let z = 0; z < Z; z++)
      for (let x = 0; x < X; x++) type[idx(x, y, z)] = isInside(x, y, z) ? Cell.AIR : Cell.OUT;

  // 흙과 웅덩이 물
  const waterLevel = pondWaterLevel();
  for (let z = 1; z <= Z - 2; z++) {
    for (let x = 1; x <= X - 2; x++) {
      const h = terrainHeight(x, z);
      for (let y = 1; y <= Math.min(h, TOP); y++) {
        const i = idx(x, y, z);
        type[i] = Cell.SOIL;
        moist[i] = INITIAL.soilMoisture;
        nutr[i] = rng.range(INITIAL.soilNutrientMin, INITIAL.soilNutrientMax);
      }
      if (pondDistance(x, z) < TERRAIN.pond.radius)
        for (let y = h + 1; y <= waterLevel; y++) type[idx(x, y, z)] = Cell.WATER;
    }
  }

  // 돌 덩어리 (흙·물 위에 덮어씀)
  for (let y = 1; y <= TOP; y++)
    for (let z = 1; z <= Z - 2; z++)
      for (let x = 1; x <= X - 2; x++) {
        for (const r of TERRAIN.rocks) {
          const dy = (y - r.y) * r.ySquash;
          if ((x - r.x) ** 2 + dy * dy + (z - r.z) ** 2 < r.r2) {
            const i = idx(x, y, z);
            type[i] = Cell.ROCK;
            moist[i] = 0;
            nutr[i] = 0;
            break;
          }
        }
      }

  sealPond(w);
  updateSurface(w);

  // 이끼: 웅덩이 밖 흙 지표의 일부
  for (let z = 1; z <= Z - 2; z++)
    for (let x = 1; x <= X - 2; x++) {
      if (pondDistance(x, z) < TERRAIN.pondMossClear) continue;
      const s = w.surface[z * X + x];
      const i = idx(x, s + 1, z);
      if (s + 1 <= TOP && type[i] === Cell.AIR && type[idx(x, s, z)] === Cell.SOIL && rng.chance(INITIAL.mossCover)) {
        type[i] = Cell.MOSS;
        energy[i] = INITIAL.mossEnergy;
      }
    }

  // 줄기와 낙엽은 정해진 개수가 될 때까지 무작위 지점에 둔다 (무한 루프 방지용 시도 상한)
  scatter(w, INITIAL.stemCount, INITIAL.stemMargin, (i, x, z) => {
    if (pondDistance(x, z) < TERRAIN.pondStemClear) return false;
    if (type[i] !== Cell.AIR && type[i] !== Cell.MOSS) return false;
    type[i] = Cell.STEM;
    energy[i] = INITIAL.stemEnergy;
    return true;
  });
  scatter(w, INITIAL.litterCount, INITIAL.litterMargin, (i) => {
    if (type[i] !== Cell.AIR) return false;
    type[i] = Cell.DEAD;
    energy[i] = 0;
    return true;
  });
  placeNewPlants(w);

  return w;
}

/**
 * 고사리·다육·클로버 처음 배치 (SPEC-v2 1절). 사는 곳은 params.ts INITIAL 설명 참고.
 * 고사리는 낮은 땅의 줄기 둘레에 먼저 두고, 그런 줄기가 모자라면 낮은 땅 아무 데나 둔다.
 */
function placeNewPlants(w: World): void {
  const { type, energy, rng } = w;
  const I = INITIAL;
  const height = (x: number, z: number) => w.surface[z * X + x];
  const bare = (i: number) => type[i] === Cell.AIR && type[i - XZ] === Cell.SOIL;
  const plant = (i: number, t: number) => {
    type[i] = t;
    energy[i] = I.newPlantEnergy;
  };

  const stems: number[] = [];
  for (let i = XZ; i < N - XZ; i++) if (type[i] === Cell.STEM) stems.push(i);
  let ferns = 0;
  for (let attempt = 0; ferns < I.ferns && attempt < I.ferns * 50; attempt++) {
    let x: number;
    let z: number;
    if (stems.length && attempt < I.ferns * 25) {
      const st = stems[rng.int(stems.length)];
      const r = I.fernNearStem;
      x = xOf(st) + rng.int(2 * r + 1) - r;
      z = zOf(st) + rng.int(2 * r + 1) - r;
    } else {
      x = 1 + rng.int(X - 2);
      z = 1 + rng.int(Z - 2);
    }
    if (x < 1 || x > X - 2 || z < 1 || z > Z - 2 || height(x, z) > I.fernMaxHeight || height(x, z) + 1 > TOP) continue;
    if (pondDistance(x, z) < TERRAIN.pondMossClear) continue;
    const i = aboveSurface(w, x, z);
    if (!bare(i)) continue;
    plant(i, Cell.FERN);
    ferns++;
  }

  scatter(w, I.succulents, I.stemMargin, (i, x, z) => {
    if (height(x, z) < I.succMinHeight || !bare(i)) return false;
    plant(i, Cell.SUCC);
    return true;
  });

  const r = I.cloverPatchRadius;
  scatter(w, I.cloverPatches, I.litterMargin, (i, x, z) => {
    if (pondDistance(x, z) < TERRAIN.pondMossClear || !bare(i)) return false;
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r) continue;
        const a = x + dx;
        const b = z + dz;
        if (a < 1 || a > X - 2 || b < 1 || b > Z - 2 || height(a, b) + 1 > TOP) continue;
        const j = aboveSurface(w, a, b);
        if (bare(j)) plant(j, Cell.CLOVER);
      }
    return true;
  });
}

/** 웅덩이 물에 닿은 흙(바로 밑 바닥과 옆 둘레 한 칸)을 점토로 바꾼다 */
function sealPond(w: World): void {
  const { type, moist, nutr } = w;
  const touching = [XZ, ...H4];
  const clay: number[] = [];
  for (let i = XZ; i < N - XZ; i++) {
    if (type[i] !== Cell.SOIL) continue;
    for (const o of touching)
      if (type[i + o] === Cell.WATER) {
        clay.push(i);
        break;
      }
  }
  for (const i of clay) {
    type[i] = Cell.CLAY;
    moist[i] = 0;
    nutr[i] = 0;
  }
}

function scatter(
  w: World,
  count: number,
  margin: number,
  place: (i: number, x: number, z: number) => boolean,
): void {
  const span = X - 2 * margin;
  let placed = 0;
  for (let attempt = 0; placed < count && attempt < count * 50; attempt++) {
    const x = margin + w.rng.int(span);
    const z = margin + w.rng.int(span);
    if (w.surface[z * X + x] + 1 > TOP) continue;
    if (place(aboveSurface(w, x, z), x, z)) placed++;
  }
}
