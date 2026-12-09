/** 화면에 쓰는 문장. 시뮬레이션은 사실(숫자·종류)만 넘기고 문장은 여기서 만든다 */
import type { CellInfo } from '../sim/tools';
import { DECO_ENTRY, type Grade, codexEntry, critterEntry } from '../sim/codex';
import { Cell, type Flora, Kind, type LogEvent, type Species, type Tool } from '../sim/world';

export const CELL_NAMES: Record<number, string> = {
  [Cell.AIR]: '빈 공간',
  [Cell.OUT]: '유리',
  [Cell.SOIL]: '흙',
  [Cell.ROCK]: '돌',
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
};

export const SPECIES_NAMES: Record<Species | Flora, string> = {
  bugs: '쥐며느리',
  spiders: '거미',
  snails: '달팽이',
  worms: '지렁이',
  moss: '이끼',
  plants: '풀',
  ferns: '고사리',
  succulents: '다육',
  clover: '클로버',
};

/** 스냅샷의 생물 종류(Kind) → 이름 */
export const KIND_NAMES: Record<number, string> = {
  [Kind.BUG]: '쥐며느리',
  [Kind.SPIDER]: '거미',
  [Kind.SNAIL]: '달팽이',
  [Kind.WORM]: '지렁이',
};

export const TOOL_NAMES: Record<Tool | 'look', string> = {
  look: '관찰',
  water: '물방울',
  seed: '씨앗',
  moss: '이끼',
  bug: '쥐며느리',
  snail: '달팽이',
  worm: '지렁이',
  spider: '거미',
};

const TOOL_DONE: Record<Tool, string> = {
  water: '물을 조금 부었습니다',
  seed: '씨앗을 뿌렸습니다',
  moss: '이끼를 옮겨 심었습니다',
  bug: '쥐며느리를 넣었습니다',
  snail: '달팽이를 넣었습니다',
  worm: '지렁이를 넣었습니다',
  spider: '거미를 넣었습니다',
};

/** 받침 있는 글자로 끝나면 '이', 아니면 '가' */
function subject(word: string): string {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 !== 0 ? '이' : '가';
}

const pct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;

export function eventText(e: LogEvent): string {
  switch (e.kind) {
    case 'start':
      return '유리 상자를 닫았습니다';
    case 'summary': {
      const parts: string[] = [];
      if (e.sprouts) parts.push(`새싹 ${e.sprouts}`);
      if (e.bugsBorn || e.bugsDied) parts.push(`쥐며느리 +${e.bugsBorn} −${e.bugsDied}`);
      if (e.hunts) parts.push(`거미 사냥 ${e.hunts}`);
      if (e.fungi) parts.push(`버섯 ${e.fungi}곳 돋음`);
      return parts.length ? parts.join(' · ') : '조용한 하루';
    }
    case 'extinct':
      return `${SPECIES_NAMES[e.what]}${subject(SPECIES_NAMES[e.what])} 모두 사라졌습니다`;
    case 'discover':
      return `${isLegend(e.ids) ? '전설 발견' : '새 종 발견'} · ${e.ids.map((id) => codexEntry(id)?.name.ko ?? id).join(', ')}`;
    case 'hatch':
      return `흙 속 알에서 ${SPECIES_NAMES[e.what]}${subject(SPECIES_NAMES[e.what])} 깨어났습니다`;
    case 'tool':
      return TOOL_DONE[e.tool];
    case 'lid':
      return e.open ? '뚜껑을 열었습니다' : '뚜껑을 닫았습니다';
    case 'away':
      return e.days >= 1 ? `자리를 비운 사이 ${Math.round(e.days)}일이 흘렀습니다` : '자리를 비운 사이 하루가 채 지나지 않았습니다';
  }
}

/** 따라가는 개체 이름표: 이름, 배부름, 산 날 (칸 정보 도구와 같은 말) */
/** 따라가는 개체: 생물 종류·변이, 또는 장식 개체 종류 */
export interface Followed {
  kind: number;
  variant: number;
  deco?: number;
}

/** 이름표 앞에 붙이는 등급 (기본은 붙이지 않는다) */
const GRADE_TAG: Partial<Record<Grade, string>> = { rare: '희귀', conditional: '조건부', legendary: '전설' };

function followedName(f: Followed): { name: string; grade?: string } {
  const e = codexEntry((f.deco !== undefined ? DECO_ENTRY[f.deco] : critterEntry(f.kind, f.variant)) ?? '');
  return { name: e?.name.ko ?? KIND_NAMES[f.kind] ?? '생물', grade: e ? GRADE_TAG[e.grade] : undefined };
}

export function tagText(f: Followed & { fullness: number; days: number }): string {
  const { name, grade } = followedName(f);
  const head = grade ? `${grade} · ${name}` : name;
  return f.deco !== undefined ? head : `${head} · 배부름 ${f.fullness}% · ${f.days}일 삶`;
}

/** 따라가던 개체가 죽었을 때 (장식 개체는 떠났을 때) */
export function deathText(f: Followed): string {
  const { name } = followedName(f);
  return f.deco !== undefined ? `${name}${subject(name)} 떠났습니다` : `${name}${subject(name)} 생을 마쳤습니다`;
}

/** 모두 전설 등급인 발견 */
export const isLegend = (ids: readonly string[]): boolean => ids.length > 0 && ids.every((id) => codexEntry(id)?.grade === 'legendary');

/** 사라짐 같은 큰 사건은 일지에서 눈에 띄게 */
export const isMajor = (e: LogEvent): boolean => e.kind === 'extinct' || e.kind === 'hatch' || e.kind === 'discover';

export function infoText(info: CellInfo): string {
  const c = info.critter;
  if (c) return `${SPECIES_NAMES[c.species]} · 배부름 ${pct(c.fullness)} · ${c.days}일 삶`;
  const name = CELL_NAMES[info.type] ?? '알 수 없음';
  switch (info.type) {
    case Cell.SOIL:
      return `${name} · 수분 ${pct(info.moisture)} · 양분 ${pct(info.nutrient)}`;
    case Cell.MOSS:
    case Cell.STEM:
    case Cell.LEAF:
    case Cell.FUNG:
    case Cell.FUNG_GLOW:
    case Cell.FERN:
    case Cell.SUCC:
    case Cell.CLOVER:
      return `${name} · 에너지 ${pct(info.energy)} · 받는 빛 ${pct(info.light)}`;
    case Cell.FLOWER:
    case Cell.FLOWER_BLUE:
      return `${name} · ${info.energy >= 1 ? `${Math.floor(info.energy)}일 더 핌` : '곧 시듦'}`;
    default:
      return name;
  }
}
