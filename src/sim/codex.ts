/**
 * 도감 (SPEC-v2 2절): 항목 목록과 발견 판정. 저장(브라우저)과 화면은 메인 쪽이 맡고,
 * 여기서는 30틱마다의 개체 수 기록(Sample)으로 무엇이 상자 안에 있는지만 본다.
 * 따라잡기 중에도 기록은 남으므로 그 사이 나타났다 사라진 것도 발견으로 친다.
 */
import { dayOf, note } from './journal';
import type { Sample, World } from './world';

export type Grade = 'basic' | 'rare' | 'conditional' | 'legendary';
export const GRADES: readonly Grade[] = ['basic', 'rare', 'conditional', 'legendary'];

export interface CodexEntry {
  id: string;
  grade: Grade;
  name: { ko: string; en: string };
  /** 못 찾았을 때 보이는 힌트 한 줄 */
  hint: string;
  /** 지금 상자 안의 수. 없으면 아직 판정하지 않는 항목 (M11에서 채운다) */
  count?: (s: Sample) => number;
}

export const CODEX: readonly CodexEntry[] = [
  { id: 'moss', grade: 'basic', name: { ko: '이끼', en: 'Moss' }, hint: '젖은 흙을 낮게 덮는다', count: (s) => s.moss },
  { id: 'grass', grade: 'basic', name: { ko: '풀', en: 'Grass' }, hint: '씨앗이 싹터 줄기와 잎을 올린다', count: (s) => s.plants },
  { id: 'fern', grade: 'basic', name: { ko: '고사리', en: 'Fern' }, hint: '그늘진 젖은 땅을 좋아한다', count: (s) => s.ferns },
  { id: 'succulent', grade: 'basic', name: { ko: '다육', en: 'Succulent' }, hint: '마른 언덕 꼭대기에서 버틴다', count: (s) => s.succulents },
  { id: 'clover', grade: 'basic', name: { ko: '클로버', en: 'Clover' }, hint: '해 드는 맨흙에 번진다', count: (s) => s.clover },
  { id: 'flower', grade: 'basic', name: { ko: '꽃', en: 'Flower' }, hint: '다 자란 풀 끝에 핀다', count: (s) => s.flowers },
  { id: 'mushroom', grade: 'basic', name: { ko: '버섯', en: 'Mushroom' }, hint: '습한 날 낙엽 위에 돋는다', count: (s) => s.fungi },
  { id: 'bug', grade: 'basic', name: { ko: '쥐며느리', en: 'Woodlouse' }, hint: '낙엽을 먹고 흙으로 돌려준다', count: (s) => s.bugs },
  { id: 'snail', grade: 'basic', name: { ko: '달팽이', en: 'Snail' }, hint: '밤이나 습할 때 움직인다', count: (s) => s.snails },
  { id: 'worm', grade: 'basic', name: { ko: '지렁이', en: 'Earthworm' }, hint: '흙 속을 다니며 흙을 기름지게 한다', count: (s) => s.worms },
  { id: 'spider', grade: 'basic', name: { ko: '거미', en: 'Spider' }, hint: '쥐며느리를 쫓아 사냥한다', count: (s) => s.spiders },
  { id: 'white-bug', grade: 'rare', name: { ko: '흰 쥐며느리', en: 'White Woodlouse' }, hint: '드물게 하얀 쥐며느리가 태어난다고 한다' },
  { id: 'gold-snail', grade: 'rare', name: { ko: '금빛 달팽이', en: 'Golden Snail' }, hint: '껍데기가 금빛인 달팽이가 드물게 태어난다고 한다' },
  { id: 'blue-flower', grade: 'rare', name: { ko: '푸른 꽃', en: 'Blue Flower' }, hint: '드물게 푸른 꽃이 핀다고 한다' },
  { id: 'glow-mushroom', grade: 'rare', name: { ko: '밤에 빛나는 버섯', en: 'Glowing Mushroom' }, hint: '밤에 은은하게 빛나는 버섯이 드물게 돋는다고 한다' },
  { id: 'firefly', grade: 'conditional', name: { ko: '반딧불이', en: 'Firefly' }, hint: '습한 밤이 이어지면…' },
  { id: 'butterfly', grade: 'conditional', name: { ko: '나비', en: 'Butterfly' }, hint: '꽃이 여럿 피어 있으면…' },
  { id: 'giant-mushroom', grade: 'conditional', name: { ko: '거대 버섯', en: 'Giant Mushroom' }, hint: '낙엽 더미가 축축한 날이 이어지면…' },
  { id: 'aurora-firefly', grade: 'legendary', name: { ko: '오로라 반딧불이', en: 'Aurora Firefly' }, hint: '???' },
];

export const codexEntry = (id: string): CodexEntry | undefined => CODEX.find((e) => e.id === id);

/** 이번 세계를 지켜보는 상태: 이미 발견한 항목(도감에서 받아 온 것 포함)과 지금까지의 최대 수 */
export interface CodexWatch {
  known: Set<string>;
  max: Record<string, number>;
}

export function createWatch(known: readonly string[], max: Record<string, number> = {}): CodexWatch {
  return { known: new Set(known), max: { ...max } };
}

/**
 * 기록 하나를 보고 새로 발견한 항목을 일지에 한 사건으로 남긴다. 새로 발견한 id와, 최대 수가 늘었는지를 돌려준다.
 */
export function observe(w: World, s: Sample, watch: CodexWatch): { found: string[]; raised: boolean } {
  const found: string[] = [];
  let raised = false;
  for (const e of CODEX) {
    if (!e.count) continue;
    const n = e.count(s);
    if (n <= 0) continue;
    if (n > (watch.max[e.id] ?? 0)) {
      watch.max[e.id] = n;
      raised = true;
    }
    if (!watch.known.has(e.id)) {
      watch.known.add(e.id);
      found.push(e.id);
    }
  }
  if (found.length) note(w, { day: dayOf(w.tick), kind: 'discover', ids: found });
  return { found, raised };
}
