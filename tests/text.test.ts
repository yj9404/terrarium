import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Cell, DecoKind, Kind, Variant } from '../src/sim/world';
import { setLang } from '../src/ui/i18n';
import { cellText, deathText, eventText, rowName, tagText, toolName } from '../src/ui/text';

const soil = { type: Cell.SOIL, moisture: 0.42, nutrient: 0.7, energy: 0, light: 0, critter: null };

describe('한국어 화면 문장', () => {
  beforeEach(() => setLang('ko'));
  afterEach(() => setLang('en'));

  it('일지 사건은 받침에 맞는 조사로 쓴다', () => {
    expect(eventText({ day: 2, kind: 'extinct', what: 'snails' })).toBe('달팽이가 모두 사라졌다');
    expect(eventText({ day: 2, kind: 'extinct', what: 'plants' })).toBe('풀이 모두 사라졌다');
    expect(eventText({ day: 2, kind: 'hatch', what: 'worms' })).toBe('흙 속 알에서 지렁이가 깨어났다');
    expect(eventText({ day: 2, kind: 'tool', tool: 'bug' })).toBe('쥐며느리를 넣었다');
    expect(eventText({ day: 3, kind: 'discover', ids: ['fossil'] })).toBe('전설 발견 · 돌 속 화석');
  });

  it('이름표·칸 정보·도구·현황 이름이 한국어다', () => {
    expect(tagText({ kind: Kind.BUG, variant: Variant.WHITE, fullness: 50, days: 3 })).toBe('희귀 · 흰 쥐며느리 · 배부름 50% · 태어난 지 3일');
    expect(deathText({ kind: -1, variant: 0, deco: DecoKind.FROG })).toBe('웅덩이 개구리가 떠났다');
    expect(cellText(3, 5, 7, soil)).toBe('(3, 7) · 높이 5 · 흙 · 수분 42% · 양분 70%');
    expect(toolName('spider')).toBe('거미');
    expect(rowName('fungi')).toBe('버섯');
  });

  it('영어로 되돌리면 영어 문장이 나온다', () => {
    setLang('en');
    expect(cellText(3, 5, 7, soil)).toBe('(3, 7) · height 5 · Soil · Moisture 42% · Nutrients 70%');
  });
});
