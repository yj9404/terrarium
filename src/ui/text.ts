/**
 * 화면에 쓰는 내용 문장 (칸 정보·일지 사건·이름표·종 이름). 시뮬레이션은 사실(숫자·종류)만 넘기고
 * 문장은 여기서 지금 언어(i18n.ts)로 만든다. 메뉴처럼 짧은 고정 문구는 i18n.ts에 있다.
 * 왼쪽 위 시계(이름·날짜·때)만 언어와 상관없이 영어로 둔다 (main.ts).
 */
import type { CellInfo } from '../sim/tools';
import { DECO_ENTRY, type Grade, codexEntry, critterEntry } from '../sim/codex';
import { Cell, type Flora, Kind, type LogEvent, type Sample, type Species, type Tool } from '../sim/world';
import { type Lang, lang, t } from './i18n';

const CELL_NAMES: Record<Lang, Record<number, string>> = {
  en: {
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
  },
  ko: {
    [Cell.AIR]: '빈 칸',
    [Cell.OUT]: '유리',
    [Cell.SOIL]: '흙',
    [Cell.ROCK]: '바위',
    [Cell.WATER]: '물',
    [Cell.MOSS]: '이끼',
    [Cell.STEM]: '줄기',
    [Cell.LEAF]: '잎',
    [Cell.DEAD]: '낙엽',
    [Cell.SEED]: '씨앗',
    [Cell.FUNG]: '버섯',
    [Cell.CLAY]: '점토',
    [Cell.FERN]: '고사리',
    [Cell.SUCC]: '다육',
    [Cell.CLOVER]: '클로버',
    [Cell.FLOWER]: '꽃',
    [Cell.FLOWER_BLUE]: '푸른 꽃',
    [Cell.FUNG_GLOW]: '밤에 빛나는 버섯',
  },
};

/** 한 개체를 부르는 이름 (도감 이름과 같다) */
const SPECIES_NAMES: Record<Lang, Record<Species | Flora, string>> = {
  en: {
    bugs: 'Woodlouse',
    spiders: 'Spider',
    snails: 'Snail',
    worms: 'Earthworm',
    moss: 'Moss',
    plants: 'Grass',
    ferns: 'Fern',
    succulents: 'Succulent',
    clover: 'Clover',
  },
  ko: {
    bugs: '쥐며느리',
    spiders: '거미',
    snails: '달팽이',
    worms: '지렁이',
    moss: '이끼',
    plants: '풀',
    ferns: '고사리',
    succulents: '다육',
    clover: '클로버',
  },
};

/** 종 전체를 부르는 영어 이름 (사라짐 안내). 한국어는 한 개체 이름과 같다 */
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

/** 스냅샷의 생물 종류(Kind) → 종 */
const KIND_SPECIES: Record<number, Species> = {
  [Kind.BUG]: 'bugs',
  [Kind.SPIDER]: 'spiders',
  [Kind.SNAIL]: 'snails',
  [Kind.WORM]: 'worms',
};

/** 현황 목록·그래프의 줄 이름 */
type Row = Exclude<keyof Sample, 'tick' | 'water'>;
const ROW_NAMES: Record<Lang, Record<Row, string>> = {
  en: { ...SPECIES_NAMES.en, fungi: 'Mushroom', flowers: 'Flower' },
  ko: { ...SPECIES_NAMES.ko, fungi: '버섯', flowers: '꽃' },
};
export const rowName = (k: Row): string => ROW_NAMES[lang()][k];

/** 개입 도구 이름 */
export const toolName = (tool: Tool | 'look'): string => t(`tool.${tool}` as const);

const TOOL_DONE: Record<Lang, Record<Tool, string>> = {
  en: {
    water: 'Poured a little water',
    seed: 'Scattered some seeds',
    moss: 'Transplanted some moss',
    bug: 'Added a woodlouse',
    snail: 'Added a snail',
    worm: 'Added an earthworm',
    spider: 'Added a spider',
  },
  ko: {
    water: '물을 조금 부었다',
    seed: '씨앗을 뿌렸다',
    moss: '이끼를 옮겨 심었다',
    bug: '쥐며느리를 넣었다',
    snail: '달팽이를 넣었다',
    worm: '지렁이를 넣었다',
    spider: '거미를 넣었다',
  },
};

/** 'Earthworm' → 'An earthworm' */
function article(name: string): string {
  return `${/^[aeiou]/i.test(name) ? 'An' : 'A'} ${name.toLowerCase()}`;
}

/** 받침에 따라 이/가를 붙인다 ('달팽이' → '달팽이가', '풀' → '풀이') */
function subj(word: string): string {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return word + (c >= 0 && c < 11172 && c % 28 !== 0 ? '이' : '가');
}

const pct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const ko = () => lang() === 'ko';

export function eventText(e: LogEvent): string {
  const k = ko();
  switch (e.kind) {
    case 'start':
      return k ? '유리 상자를 닫았다' : 'The glass box was sealed';
    case 'summary': {
      const parts: string[] = [];
      if (e.sprouts) parts.push(k ? `새싹 ${e.sprouts}` : `Sprouts ${e.sprouts}`);
      if (e.bugsBorn || e.bugsDied) parts.push(`${k ? '쥐며느리' : 'Woodlice'} +${e.bugsBorn} −${e.bugsDied}`);
      if (e.hunts) parts.push(k ? `거미 사냥 ${e.hunts}` : `Spider hunts ${e.hunts}`);
      if (e.fungi) parts.push(k ? `버섯 돋음 ${e.fungi}` : `Mushrooms sprouted ${e.fungi}`);
      return parts.length ? parts.join(' · ') : k ? '조용한 하루' : 'A quiet day';
    }
    case 'extinct':
      return k ? `${subj(SPECIES_NAMES.ko[e.what])} 모두 사라졌다` : `${SPECIES_PLURAL[e.what]} died out`;
    case 'discover':
      return `${t(isLegend(e.ids) ? 'legendFound' : 'newSpecies')} · ${speciesNames(e.ids)}`;
    case 'hatch':
      return k
        ? `흙 속 알에서 ${subj(SPECIES_NAMES.ko[e.what])} 깨어났다`
        : `${article(SPECIES_NAMES.en[e.what])} hatched from an egg in the soil`;
    case 'sprout':
      if (e.what === 'ferns') return k ? '흙 속 포자에서 고사리가 돋았다' : 'Ferns sprouted from spores in the soil';
      return k ? '흙 속 씨앗에서 클로버가 싹텄다' : 'Clover sprouted from seeds in the soil';
    case 'tool':
      return TOOL_DONE[lang()][e.tool];
    case 'lid':
      if (k) return e.open ? '뚜껑을 열었다' : '뚜껑을 닫았다';
      return e.open ? 'Opened the lid' : 'Closed the lid';
    case 'away':
      if (k) return e.days >= 1 ? `자리를 비운 사이 ${Math.round(e.days)}일이 지났다` : '자리를 비운 사이 하루가 채 지나지 않았다';
      return e.days >= 1 ? `${days(Math.round(e.days))} passed while you were away` : 'Less than a day passed while you were away';
  }
}

/** 도감 id 목록 → 이름 */
export const speciesNames = (ids: readonly string[]): string => ids.map((id) => codexEntry(id)?.name[lang()] ?? id).join(', ');

/** 따라가는 개체: 생물 종류·변이, 또는 장식 개체 종류 */
export interface Followed {
  kind: number;
  variant: number;
  deco?: number;
}

/** 이름표 앞에 붙이는 등급 (기본은 붙이지 않는다) */
const TAGGED: ReadonlySet<Grade> = new Set(['rare', 'conditional', 'legendary']);

function followedName(f: Followed): { name: string; grade?: string } {
  const e = codexEntry((f.deco !== undefined ? DECO_ENTRY[f.deco] : critterEntry(f.kind, f.variant)) ?? '');
  const species = KIND_SPECIES[f.kind];
  const name = e?.name[lang()] ?? (species ? SPECIES_NAMES[lang()][species] : ko() ? '생물' : 'Creature');
  return { name, grade: e && TAGGED.has(e.grade) ? t(`grade.${e.grade}`) : undefined };
}

/** 배부름과 산 날 (이름표와 칸 정보가 같은 말을 쓴다) */
const vitals = (fullness: string, d: number): string =>
  ko() ? `배부름 ${fullness} · 태어난 지 ${d}일` : `Fullness ${fullness} · ${days(d)} old`;

/** 따라가는 개체 이름표: 이름, 배부름, 산 날 */
export function tagText(f: Followed & { fullness: number; days: number }): string {
  const { name, grade } = followedName(f);
  const head = grade ? `${grade} · ${name}` : name;
  return f.deco !== undefined ? head : `${head} · ${vitals(`${f.fullness}%`, f.days)}`;
}

/** 따라가던 개체가 죽었을 때 (장식 개체는 떠났을 때) */
export function deathText(f: Followed): string {
  const { name } = followedName(f);
  if (ko()) return `${subj(name)} ${f.deco !== undefined ? '떠났다' : '죽었다'}`;
  return f.deco !== undefined ? `The ${name} has left` : `The ${name} has died`;
}

/** 모두 전설 등급인 발견 */
export const isLegend = (ids: readonly string[]): boolean => ids.length > 0 && ids.every((id) => codexEntry(id)?.grade === 'legendary');

/** 사라짐 같은 큰 사건은 일지에서 눈에 띄게 */
export const isMajor = (e: LogEvent): boolean => e.kind === 'extinct' || e.kind === 'hatch' || e.kind === 'sprout' || e.kind === 'discover';

export function infoText(info: CellInfo): string {
  const k = ko();
  const c = info.critter;
  if (c) return `${SPECIES_NAMES[lang()][c.species]} · ${vitals(pct(c.fullness), c.days)}`;
  const name = CELL_NAMES[lang()][info.type] ?? (k ? '알 수 없음' : 'Unknown');
  switch (info.type) {
    case Cell.SOIL:
      return k
        ? `${name} · 수분 ${pct(info.moisture)} · 양분 ${pct(info.nutrient)}`
        : `${name} · Moisture ${pct(info.moisture)} · Nutrients ${pct(info.nutrient)}`;
    case Cell.MOSS:
    case Cell.STEM:
    case Cell.LEAF:
    case Cell.FUNG:
    case Cell.FUNG_GLOW:
    case Cell.FERN:
    case Cell.SUCC:
    case Cell.CLOVER:
      return k
        ? `${name} · 에너지 ${pct(info.energy)} · 빛 ${pct(info.light)}`
        : `${name} · Energy ${pct(info.energy)} · Light ${pct(info.light)}`;
    case Cell.FLOWER:
    case Cell.FLOWER_BLUE: {
      const left = Math.floor(info.energy);
      if (k) return `${name} · ${left >= 1 ? `${left}일 더 핀다` : '곧 시든다'}`;
      return `${name} · ${left >= 1 ? `blooms ${days(left)} more` : 'wilting soon'}`;
    }
    default:
      return name;
  }
}

/** 관찰 도구로 누른 칸: 좌표·높이와 칸 정보 */
export const cellText = (x: number, y: number, z: number, info: CellInfo): string =>
  `(${x}, ${z}) · ${ko() ? '높이' : 'height'} ${y} · ${infoText(info)}`;
