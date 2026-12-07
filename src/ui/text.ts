/** 화면에 쓰는 문장. 시뮬레이션은 사실(숫자·종류)만 넘기고 문장은 여기서 만든다 */
import type { CellInfo } from '../sim/tools';
import { Cell, type LogEvent, type Species, type Tool } from '../sim/world';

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
};

export const SPECIES_NAMES: Record<Species | 'moss' | 'plants', string> = {
  bugs: '쥐며느리',
  spiders: '거미',
  snails: '달팽이',
  worms: '지렁이',
  moss: '이끼',
  plants: '풀',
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
      return e.what === 'moss'
        ? '이끼가 모두 사라졌습니다'
        : e.what === 'plants'
          ? '풀이 모두 사라졌습니다'
          : `${SPECIES_NAMES[e.what]}가 모두 사라졌습니다`;
    case 'tool':
      return TOOL_DONE[e.tool];
    case 'lid':
      return e.open ? '뚜껑을 열었습니다' : '뚜껑을 닫았습니다';
    case 'away':
      return e.days >= 1 ? `자리를 비운 사이 ${Math.round(e.days)}일이 흘렀습니다` : '자리를 비운 사이 하루가 채 지나지 않았습니다';
  }
}

/** 사라짐 같은 큰 사건은 일지에서 눈에 띄게 */
export const isMajor = (e: LogEvent): boolean => e.kind === 'extinct';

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
      return `${name} · 에너지 ${pct(info.energy)} · 받는 빛 ${pct(info.light)}`;
    default:
      return name;
  }
}
