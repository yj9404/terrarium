/**
 * 화면에 쓰는 문장. 시뮬레이션은 사실(숫자·종류)만 넘기고 문장은 여기서 만든다.
 * 종 이름·칸 정보·일지 사건 같은 내용 문장은 언어 설정과 상관없이 영어로 고정한다.
 * 메뉴처럼 언어를 따르는 문구는 i18n.ts에 있다.
 */
import type { CellInfo } from '../sim/tools';
import { DECO_ENTRY, type Grade, codexEntry, critterEntry } from '../sim/codex';
import { Cell, type Flora, Kind, type LogEvent, type Species, type Tool } from '../sim/world';
import { t } from './i18n';

export const CELL_NAMES: Record<number, string> = {
  [Cell.AIR]: 'Empty',
  [Cell.OUT]: 'Glass',
  [Cell.SOIL]: 'Soil',
  [Cell.ROCK]: 'Rock',
  [Cell.WATER]: 'Water',
  [Cell.MOSS]: 'Moss',
  [Cell.STEM]: 'Stem',
  [Cell.LEAF]: 'Leaf',
  [Cell.DEAD]: 'Leaf litter',
  [Cell.SEED]: 'Seed',
  [Cell.FUNG]: 'Mushroom',
  [Cell.CLAY]: 'Clay',
  [Cell.FERN]: 'Fern',
  [Cell.SUCC]: 'Succulent',
  [Cell.CLOVER]: 'Clover',
  [Cell.FLOWER]: 'Flower',
  [Cell.FLOWER_BLUE]: 'Blue Flower',
  [Cell.FUNG_GLOW]: 'Glowing Mushroom',
};

/** 한 개체를 부르는 이름 (도감의 영어 이름과 같다) */
export const SPECIES_NAMES: Record<Species | Flora, string> = {
  bugs: 'Woodlouse',
  spiders: 'Spider',
  snails: 'Snail',
  worms: 'Earthworm',
  moss: 'Moss',
  plants: 'Grass',
  ferns: 'Fern',
  succulents: 'Succulent',
  clover: 'Clover',
};

/** 종 전체를 부르는 이름 (사라짐 안내) */
const SPECIES_PLURAL: Record<Species | Flora, string> = {
  bugs: 'Woodlice',
  spiders: 'Spiders',
  snails: 'Snails',
  worms: 'Earthworms',
  moss: 'Moss',
  plants: 'Grass',
  ferns: 'Ferns',
  succulents: 'Succulents',
  clover: 'Clover',
};

/** 스냅샷의 생물 종류(Kind) → 이름 */
export const KIND_NAMES: Record<number, string> = {
  [Kind.BUG]: 'Woodlouse',
  [Kind.SPIDER]: 'Spider',
  [Kind.SNAIL]: 'Snail',
  [Kind.WORM]: 'Earthworm',
};

/** 개입 도구 이름: 관찰·물방울·씨앗은 메뉴 문구라 언어를 따르고, 생물·이끼는 종 이름이라 영어로 고정한다 */
const TOOL_SPECIES: Record<Exclude<Tool, 'water' | 'seed'>, string> = {
  moss: 'Moss',
  bug: 'Woodlouse',
  snail: 'Snail',
  worm: 'Earthworm',
  spider: 'Spider',
};

export function toolName(tool: Tool | 'look'): string {
  return tool === 'look' || tool === 'water' || tool === 'seed' ? t(`tool.${tool}` as const) : TOOL_SPECIES[tool];
}

const TOOL_DONE: Record<Tool, string> = {
  water: 'Poured a little water',
  seed: 'Scattered some seeds',
  moss: 'Transplanted some moss',
  bug: 'Added a woodlouse',
  snail: 'Added a snail',
  worm: 'Added an earthworm',
  spider: 'Added a spider',
};

/** 'Earthworm' → 'An earthworm' */
function article(name: string): string {
  return `${/^[aeiou]/i.test(name) ? 'An' : 'A'} ${name.toLowerCase()}`;
}

const pct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

export function eventText(e: LogEvent): string {
  switch (e.kind) {
    case 'start':
      return 'The glass box was sealed';
    case 'summary': {
      const parts: string[] = [];
      if (e.sprouts) parts.push(`Sprouts ${e.sprouts}`);
      if (e.bugsBorn || e.bugsDied) parts.push(`Woodlice +${e.bugsBorn} −${e.bugsDied}`);
      if (e.hunts) parts.push(`Spider hunts ${e.hunts}`);
      if (e.fungi) parts.push(`Mushrooms sprouted ${e.fungi}`);
      return parts.length ? parts.join(' · ') : 'A quiet day';
    }
    case 'extinct':
      return `${SPECIES_PLURAL[e.what]} died out`;
    case 'discover':
      return `${isLegend(e.ids) ? 'Legendary find' : 'New species'} · ${speciesNames(e.ids)}`;
    case 'hatch':
      return `${article(SPECIES_NAMES[e.what])} hatched from an egg in the soil`;
    case 'tool':
      return TOOL_DONE[e.tool];
    case 'lid':
      return e.open ? 'Opened the lid' : 'Closed the lid';
    case 'away':
      return e.days >= 1 ? `${days(Math.round(e.days))} passed while you were away` : 'Less than a day passed while you were away';
  }
}

/** 도감 id 목록 → 영어 이름 */
export const speciesNames = (ids: readonly string[]): string => ids.map((id) => codexEntry(id)?.name.en ?? id).join(', ');

/** 따라가는 개체: 생물 종류·변이, 또는 장식 개체 종류 */
export interface Followed {
  kind: number;
  variant: number;
  deco?: number;
}

/** 이름표 앞에 붙이는 등급 (기본은 붙이지 않는다) */
const GRADE_TAG: Partial<Record<Grade, string>> = { rare: 'Rare', conditional: 'Conditional', legendary: 'Legendary' };

function followedName(f: Followed): { name: string; grade?: string } {
  const e = codexEntry((f.deco !== undefined ? DECO_ENTRY[f.deco] : critterEntry(f.kind, f.variant)) ?? '');
  return { name: e?.name.en ?? KIND_NAMES[f.kind] ?? 'Creature', grade: e ? GRADE_TAG[e.grade] : undefined };
}

/** 따라가는 개체 이름표: 이름, 배부름, 산 날 (칸 정보 도구와 같은 말) */
export function tagText(f: Followed & { fullness: number; days: number }): string {
  const { name, grade } = followedName(f);
  const head = grade ? `${grade} · ${name}` : name;
  return f.deco !== undefined ? head : `${head} · Fullness ${f.fullness}% · ${days(f.days)} old`;
}

/** 따라가던 개체가 죽었을 때 (장식 개체는 떠났을 때) */
export function deathText(f: Followed): string {
  const { name } = followedName(f);
  return f.deco !== undefined ? `The ${name} has left` : `The ${name} has died`;
}

/** 모두 전설 등급인 발견 */
export const isLegend = (ids: readonly string[]): boolean => ids.length > 0 && ids.every((id) => codexEntry(id)?.grade === 'legendary');

/** 사라짐 같은 큰 사건은 일지에서 눈에 띄게 */
export const isMajor = (e: LogEvent): boolean => e.kind === 'extinct' || e.kind === 'hatch' || e.kind === 'discover';

export function infoText(info: CellInfo): string {
  const c = info.critter;
  if (c) return `${SPECIES_NAMES[c.species]} · Fullness ${pct(c.fullness)} · ${days(c.days)} old`;
  const name = CELL_NAMES[info.type] ?? 'Unknown';
  switch (info.type) {
    case Cell.SOIL:
      return `${name} · Moisture ${pct(info.moisture)} · Nutrients ${pct(info.nutrient)}`;
    case Cell.MOSS:
    case Cell.STEM:
    case Cell.LEAF:
    case Cell.FUNG:
    case Cell.FUNG_GLOW:
    case Cell.FERN:
    case Cell.SUCC:
    case Cell.CLOVER:
      return `${name} · Energy ${pct(info.energy)} · Light ${pct(info.light)}`;
    case Cell.FLOWER:
    case Cell.FLOWER_BLUE:
      return `${name} · ${info.energy >= 1 ? `blooms ${days(Math.floor(info.energy))} more` : 'wilting soon'}`;
    default:
      return name;
  }
}
