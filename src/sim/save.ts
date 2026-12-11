/**
 * 저장과 불러오기 (SPEC 10절). 세계를 문자열 하나로 만들고 되살린다.
 * 격자: 타입은 Uint8 그대로, 수분·양분은 ×255 Uint8, 에너지(낙엽·씨앗 타이머 포함)는 ×50 Uint16, 각각 base64.
 * 생물 배열, 누적 사건 수, 집계 기록, 관찰 일지는 JSON 그대로.
 * 빛·지표 높이·움직임 표시는 다음 틱에 다시 계산되므로 저장하지 않는다.
 *
 * 수분을 Uint8로 줄이면 물 총량이 조금 달라진다. 저장할 때의 총량을 같이 적어 두고,
 * 불러온 뒤 차이를 습도(물 총량의 장부)에 넘겨 총량을 정확히 보존한다.
 */
import { waterTotal } from './census';
import { SAVE, TIME } from './params';
import { Rng } from './rng';
import { BANK_IDS, type BankId, type Counters, type Critter, type CodexRngId, type Critters, type DecoState, type Journal, N, type World, createWorld, updateSurface } from './world';

/**
 * 형식을 바꾸면 올린다. 버전이 다른 저장은 버리고 새로 시작한다.
 * 2: 식물 4종(셀 타입 12~15), 집계 기록의 새 식물 수, 꽃 핀 수 (SPEC-v2 1절), 생물이 물 위에 있던 틱과 익사 수,
 *    휴면 알, 희귀 변이(셀 타입 16·17, 생물 변이)와 장식 개체 (나중에 더한 값은 없으면 기본값으로 읽는다)
 */
export const SAVE_VERSION = 2;

const MOIST_SCALE = 255;
const NUTR_SCALE = 255;
const ENERGY_SCALE = 50;
const U16_MAX = 65535;

/**
 * 생물 한 마리: [id, x, y, z, e, age, maxAge, dir, rest, wet, cool, variant, hx, hz, still, tries, trapY]. id는 개체마다 고유하고
 * 불러와도 그대로라 화면이 따라가던 개체를 이어 따라간다. wet부터는 나중에 더해서 없으면 기본값(0, 갇힘은 지금 자리·갇히지 않음)으로 읽는다
 */
type CritterRow = [number, number, number, number, number, number, number, number, number, number?, number?, number?, number?, number?, number?, number?, number?];

interface SaveData {
  v: number;
  /** 저장한 시각 (ms, 벽시계). 따라잡을 시간을 계산할 때 쓴다 */
  savedAt: number;
  tick: number;
  humidity: number;
  lidOpen: boolean;
  rng: number;
  water: number;
  counters: Counters;
  critters: Record<'bugs' | 'spiders' | 'snails' | 'worms', CritterRow[]> & { nextId: number; dormant?: Critters['dormant'] };
  journal: Journal;
  grid: { type: string; moist: string; nutr: string; energy: string };
  deco?: DecoState;
  codexRng?: Record<string, number>;
  /** 흙 속에 포자·씨앗·알이 있는 종 (6단계에 더함. 없으면 빈 목록: 이어 돌리는 옛 상자에는 아무것도 나오지 않는다) */
  bank?: string[];
}

// ---------- base64 (Node·브라우저 공통, 외부 API 없이) ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Uint8Array(128);
for (let k = 0; k < B64.length; k++) B64_INDEX[B64.charCodeAt(k)] = k;

export function toBase64(bytes: Uint8Array): string {
  const out: string[] = [];
  const CHUNK = 3 * 4096;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    let s = '';
    const end = Math.min(bytes.length, start + CHUNK);
    for (let i = start; i < end; i += 3) {
      const a = bytes[i];
      const b = i + 1 < end ? bytes[i + 1] : 0;
      const c = i + 2 < end ? bytes[i + 2] : 0;
      const n = (a << 16) | (b << 8) | c;
      s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
      s += i + 1 < end ? B64[(n >> 6) & 63] : '=';
      s += i + 2 < end ? B64[n & 63] : '=';
    }
    out.push(s);
  }
  return out.join('');
}

export function fromBase64(s: string): Uint8Array {
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n =
      (B64_INDEX[s.charCodeAt(i)] << 18) |
      (B64_INDEX[s.charCodeAt(i + 1)] << 12) |
      (B64_INDEX[s.charCodeAt(i + 2)] << 6) |
      B64_INDEX[s.charCodeAt(i + 3)];
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

// ---------- 격자 ----------
function packUnit(src: Float32Array, scale: number): string {
  const q = new Uint8Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const v = Math.round(src[i] * scale);
    q[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return toBase64(q);
}

function unpackUnit(s: string, scale: number, dst: Float32Array): void {
  const q = fromBase64(s);
  for (let i = 0; i < dst.length; i++) dst[i] = q[i] / scale;
}

function packEnergy(src: Float32Array): string {
  const q = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const v = Math.round(src[i] * ENERGY_SCALE);
    q[i] = v < 0 ? 0 : v > U16_MAX ? U16_MAX : v;
  }
  return toBase64(new Uint8Array(q.buffer));
}

function unpackEnergy(s: string, dst: Float32Array): void {
  const bytes = fromBase64(s);
  const q = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
  for (let i = 0; i < dst.length; i++) dst[i] = q[i] / ENERGY_SCALE;
}

// ---------- 생물 ----------
const toRow = (c: Critter): CritterRow => [c.id, c.x, c.y, c.z, c.e, c.age, c.maxAge, c.dir, c.rest, c.wet, c.cool, c.variant, c.hx, c.hz, c.still, c.tries, c.trapY];
const fromRow = ([id, x, y, z, e, age, maxAge, dir, rest, wet = 0, cool = 0, variant = 0, hx = x, hz = z, still = 0, tries = 0, trapY = -1]: CritterRow): Critter => ({
  id,
  x,
  y,
  z,
  e,
  age,
  maxAge,
  dir,
  rest,
  wet,
  cool,
  hx,
  hz,
  still,
  tries,
  trapY,
  eaten: false,
  variant,
});

function packCritters(cr: Critters): SaveData['critters'] {
  return {
    bugs: cr.bugs.map(toRow),
    spiders: cr.spiders.map(toRow),
    snails: cr.snails.map(toRow),
    worms: cr.worms.map(toRow),
    nextId: cr.nextId,
    dormant: cr.dormant,
  };
}

// ---------- 공개 ----------
/** 저장한 뒤 지난 시간만큼 따라잡을 틱 수: 자리 비운 1분 = 하루, 최대 SAVE.maxCatchUpDays일 */
export function catchUpTicks(savedAt: number, now: number): number {
  const minutes = Math.max(0, now - savedAt) / 60000;
  return Math.min(Math.round(minutes * SAVE.ticksPerAwayMinute), SAVE.maxCatchUpDays * TIME.dayTicks);
}

export function serialize(w: World, savedAt: number): string {
  const data: SaveData = {
    v: SAVE_VERSION,
    savedAt,
    tick: w.tick,
    humidity: w.humidity,
    lidOpen: w.lidOpen,
    rng: w.rng.state,
    water: waterTotal(w),
    counters: w.counters,
    critters: packCritters(w.critters),
    journal: w.journal,
    deco: w.deco,
    codexRng: Object.fromEntries(Object.entries(w.codexRng).map(([id, r]) => [id, r.state])),
    bank: w.bank,
    grid: {
      type: toBase64(w.type),
      moist: packUnit(w.moist, MOIST_SCALE),
      nutr: packUnit(w.nutr, NUTR_SCALE),
      energy: packEnergy(w.energy),
    },
  };
  return JSON.stringify(data);
}

export interface Loaded {
  world: World;
  savedAt: number;
}

/** 버전이 다르거나 읽을 수 없으면 null (새로 시작한다) */
export function deserialize(text: string): Loaded | null {
  let d: SaveData;
  try {
    d = JSON.parse(text) as SaveData;
  } catch {
    return null;
  }
  if (!d || d.v !== SAVE_VERSION) return null;
  const type = fromBase64(d.grid.type);
  if (type.length !== N) return null;

  // 빈 세계를 만들고 저장된 값으로 덮는다 (시드는 곧 rng 상태로 바뀐다)
  const w = createWorld(0);
  w.type.set(type);
  unpackUnit(d.grid.moist, MOIST_SCALE, w.moist);
  unpackUnit(d.grid.nutr, NUTR_SCALE, w.nutr);
  unpackEnergy(d.grid.energy, w.energy);
  w.tick = d.tick;
  w.lidOpen = d.lidOpen;
  w.rng = new Rng(0);
  w.rng.state = d.rng;
  // 나중에 더한 집계는 빈 세계의 0을 기본값으로 둔다
  w.counters = { ...w.counters, ...d.counters };
  w.critters = {
    bugs: d.critters.bugs.map(fromRow),
    spiders: d.critters.spiders.map(fromRow),
    snails: d.critters.snails.map(fromRow),
    worms: d.critters.worms.map(fromRow),
    nextId: d.critters.nextId,
    dormant: { ...w.critters.dormant, ...d.critters.dormant },
  };
  w.journal = d.journal;
  if (d.deco) w.deco = { ...w.deco, ...d.deco };
  w.bank = (d.bank ?? []).filter((id): id is BankId => (BANK_IDS as readonly string[]).includes(id));
  for (const [id, state] of Object.entries(d.codexRng ?? {})) if (id in w.codexRng) w.codexRng[id as CodexRngId].state = state;
  w.moved.fill(0);
  updateSurface(w);
  // 수분을 줄이며 생긴 차이를 습도로 돌려 물 총량을 저장 때와 같게 한다
  w.humidity = d.humidity;
  w.humidity += d.water - waterTotal(w);
  return { world: w, savedAt: d.savedAt };
}
