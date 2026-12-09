/**
 * 도감 (SPEC-v2 2절): 항목 목록과 발견 판정. 저장(브라우저)과 화면은 메인 쪽이 맡고,
 * 여기서는 30틱마다의 개체 수 기록(Sample)과 그때의 변이·장식 개체 수(Seen)로 무엇이 상자 안에 있는지만 본다.
 * 따라잡기 중에도 기록은 남으므로 그 사이 나타났다 사라진 것도 발견으로 친다.
 */
import { dayOf, note } from './journal';
import { Cell, DecoKind, Kind, N, type Sample, Variant, type World } from './world';

export type Grade = 'basic' | 'rare' | 'conditional' | 'legendary';
export const GRADES: readonly Grade[] = ['basic', 'rare', 'conditional', 'legendary'];

export interface CodexEntry {
  id: string;
  grade: Grade;
  name: { ko: string; en: string };
  /** 못 찾았을 때 보이는 힌트 한 줄 */
  hint: string;
  /** 지금 상자 안의 수 */
  count: (s: Sample, v: Seen) => number;
}

/** 기록 순간의 희귀 변이와 장식 개체 수 */
export interface Seen {
  variants: Record<number, { bugs: number; snails: number; spiders: number }>;
  blueFlowers: number;
  glowMushrooms: number;
  deco: Record<number, number>;
}

export function seen(w: World): Seen {
  const variants: Seen['variants'] = {};
  for (const v of Object.values(Variant)) variants[v] = { bugs: 0, snails: 0, spiders: 0 };
  for (const k of ['bugs', 'snails', 'spiders'] as const) for (const c of w.critters[k]) variants[c.variant][k]++;
  let blueFlowers = 0;
  let glowMushrooms = 0;
  const type = w.type;
  for (let i = 0; i < N; i++) {
    const t = type[i];
    if (t === Cell.FLOWER_BLUE) blueFlowers++;
    else if (t === Cell.FUNG_GLOW) glowMushrooms++;
  }
  const deco: Seen['deco'] = {};
  for (const d of w.deco.items) deco[d.kind] = (deco[d.kind] ?? 0) + 1;
  return { variants, blueFlowers, glowMushrooms, deco };
}

const decoCount = (...kinds: number[]) => (_: Sample, v: Seen) => kinds.reduce((n, k) => n + (v.deco[k] ?? 0), 0);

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
  { id: 'white-bug', grade: 'rare', name: { ko: '흰 쥐며느리', en: 'White Woodlouse' }, hint: '드물게 하얀 쥐며느리가 태어난다고 한다', count: (_, v) => v.variants[Variant.WHITE].bugs },
  { id: 'gold-snail', grade: 'rare', name: { ko: '금빛 달팽이', en: 'Golden Snail' }, hint: '껍데기가 금빛인 달팽이가 드물게 태어난다고 한다', count: (_, v) => v.variants[Variant.GOLD].snails },
  { id: 'blue-flower', grade: 'rare', name: { ko: '푸른 꽃', en: 'Blue Flower' }, hint: '드물게 푸른 꽃이 핀다고 한다', count: (_, v) => v.blueFlowers },
  { id: 'glow-mushroom', grade: 'rare', name: { ko: '밤에 빛나는 버섯', en: 'Glowing Mushroom' }, hint: '밤에 은은하게 빛나는 버섯이 드물게 돋는다고 한다', count: (_, v) => v.glowMushrooms },
  { id: 'firefly', grade: 'conditional', name: { ko: '반딧불이', en: 'Firefly' }, hint: '습한 밤이 이어지면…', count: decoCount(DecoKind.FIREFLY, DecoKind.AURORA) },
  { id: 'butterfly', grade: 'conditional', name: { ko: '나비', en: 'Butterfly' }, hint: '꽃이 여럿 피어 있으면…', count: decoCount(DecoKind.BUTTERFLY, DecoKind.GLASSWING) },
  { id: 'giant-mushroom', grade: 'conditional', name: { ko: '거대 버섯', en: 'Giant Mushroom' }, hint: '낙엽 더미가 축축한 날이 이어지면…', count: decoCount(DecoKind.GIANT_MUSHROOM) },
  { id: 'aurora-firefly', grade: 'legendary', name: { ko: '오로라 반딧불이', en: 'Aurora Firefly' }, hint: '???', count: decoCount(DecoKind.AURORA) },
  { id: 'rainbow-snail', grade: 'legendary', name: { ko: '무지갯빛 달팽이', en: 'Rainbow Snail' }, hint: '???', count: (_, v) => v.variants[Variant.RAINBOW].snails },
  { id: 'silver-spider', grade: 'legendary', name: { ko: '백발 거미', en: 'Silver Spider' }, hint: '???', count: (_, v) => v.variants[Variant.SILVER].spiders },
  { id: 'glasswing', grade: 'legendary', name: { ko: '유리날개 나비', en: 'Glasswing Butterfly' }, hint: '???', count: decoCount(DecoKind.GLASSWING) },
  { id: 'pond-frog', grade: 'legendary', name: { ko: '웅덩이 개구리', en: 'Pond Frog' }, hint: '???', count: decoCount(DecoKind.FROG) },
  { id: 'fossil', grade: 'legendary', name: { ko: '돌 속 화석', en: 'Ammonite Fossil' }, hint: '???', count: decoCount(DecoKind.FOSSIL) },
  { id: 'garden-rainbow', grade: 'legendary', name: { ko: '균형의 정원', en: 'Garden in Balance' }, hint: '???', count: decoCount(DecoKind.RAINBOW) },
];

export const codexEntry = (id: string): CodexEntry | undefined => CODEX.find((e) => e.id === id);

/** 생물 종류(Kind)·변이 → 도감 id (변이가 아니면 기본 종) */
export function critterEntry(kind: number, variant: number): string | undefined {
  const base = { [Kind.BUG]: 'bug', [Kind.SNAIL]: 'snail', [Kind.SPIDER]: 'spider', [Kind.WORM]: 'worm' }[kind];
  const v = { [Variant.WHITE]: 'white-bug', [Variant.GOLD]: 'gold-snail', [Variant.RAINBOW]: 'rainbow-snail', [Variant.SILVER]: 'silver-spider' }[variant];
  return v ?? base;
}

/** 장식 개체 종류(DecoKind) → 도감 id */
export const DECO_ENTRY: Record<number, string> = {
  [DecoKind.FIREFLY]: 'firefly',
  [DecoKind.AURORA]: 'aurora-firefly',
  [DecoKind.BUTTERFLY]: 'butterfly',
  [DecoKind.GLASSWING]: 'glasswing',
  [DecoKind.GIANT_MUSHROOM]: 'giant-mushroom',
  [DecoKind.FROG]: 'pond-frog',
  [DecoKind.FOSSIL]: 'fossil',
  [DecoKind.RAINBOW]: 'garden-rainbow',
};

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
  const v = seen(w);
  for (const e of CODEX) {
    const n = e.count(s, v);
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
  // 전설은 따로 한 줄로 남겨 눈에 띄게 한다
  const legend = found.filter((id) => codexEntry(id)?.grade === 'legendary');
  const rest = found.filter((id) => !legend.includes(id));
  if (rest.length) note(w, { day: dayOf(w.tick), kind: 'discover', ids: rest });
  if (legend.length) note(w, { day: dayOf(w.tick), kind: 'discover', ids: legend });
  return { found, raised };
}
