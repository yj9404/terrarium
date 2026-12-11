/**
 * 메뉴 문구의 한국어/영어 전환. 독·도감·현황·안내·일지의 짧은 라벨이 여기 있고,
 * 칸 정보·일지 사건·이름표 같은 내용 문장은 text.ts가 같은 언어 설정으로 만든다.
 * 왼쪽 위 시계(이름·날짜·때)만 영어로 고정한다.
 *
 * 기본값: 저장된 선택 → 없으면 navigator.languages에 ko가 있으면 한국어, 아니면 영어.
 * 정적인 요소는 data-t(글자), data-t-aria(aria-label), data-t-tip(aria-label + title)에 키를 적어 두면
 * 언어를 바꿀 때 applyStatic이 다시 채운다. 값이 들어가는 문장은 onLang으로 다시 그린다.
 */
export type Lang = 'ko' | 'en';

const KEY = 'terrarium-lang';

const ko = {
  // 상자와 패널
  canvas: '유리 상자 속 생태계. 끌어서 돌리고 확대할 수 있습니다',
  panels: '현황과 관찰 일지',
  codex: '도감',
  timelapse: '타임랩스',
  tlEmpty: '타임랩스는 하루에 한 장씩 남아요. 이틀째부터 볼 수 있어요',
  tlDay: '{day}일차',
  tlRecord: '영상 저장',
  tlRecording: '녹화 중…',
  tlSaved: '영상을 저장했어요',
  tlAspect: '영상 비율',
  tlPortrait: '세로 9:16',
  tlSquare: '정사각 1:1',
  tlClose: '닫기',
  // 안내
  loading: '흙을 고르는 중…',
  noWorker: '이 브라우저에서는 백그라운드 계산(Web Worker)을 쓸 수 없습니다.',
  oldSave: '저장 형식이 바뀌어 새 상자로 시작합니다',
  hintMouse: '끌어서 돌리기 · 휠로 확대',
  hintTouch: '끌어서 돌리기 · 두 손가락으로 확대',
  catchUp: '자리를 비운 사이 {days}일을 빨리 감는 중… {pct}%',
  skipping: '빨리 끝내는 중 {pct}%',
  skip: '건너뛰기',
  newSpecies: '새 종 발견',
  newSpeciesCount: '새 종 {n}개 발견',
  legendFound: '전설 발견',
  lookHint: '상자를 누르면 그 칸의 상태가 보입니다',
  toolHint: '{tool} · 상자를 눌러서 넣기',
  toolFailed: '{tool} · 여기에는 놓을 수 없어요',
  pipAway: '상자는 따로 띄운 창에 있습니다',
  // 독
  controls: '조작',
  play: '재생',
  pause: '일시정지',
  speed: '속도',
  rotateLeft: '왼쪽으로 90° 돌리기',
  rotateRight: '오른쪽으로 90° 돌리기',
  cut: '단면 보기',
  eyeLevel: '눈높이로 보기',
  overview: '전체',
  eyeHintMouse: '끌어서 둘러보기 · 휠로 앞뒤',
  eyeHintTouch: '끌어서 둘러보기 · 두 손가락으로 앞뒤',
  tools: '개입 도구',
  settings: '보기 설정',
  pipOpen: '상자만 따로 띄우기',
  pipClose: '상자 되돌리기',
  // 보기 설정
  view: '시점',
  iso: '등각',
  persp: '원근',
  pixels: '도트',
  off: '끔',
  quality: '품질',
  qLow: '낮음',
  qMedium: '보통',
  qHigh: '높음',
  qAuto: '자동',
  qAutoPicked: '자동 · {q}',
  reset: '처음부터',
  resetConfirm: '한 번 더 누르면 처음부터',
  language: '언어',
  // 개입 도구
  toolList: '상자를 눌러서 넣기',
  'tool.look': '관찰',
  'tool.water': '물방울',
  'tool.seed': '씨앗',
  'tool.moss': '이끼',
  'tool.bug': '쥐며느리',
  'tool.snail': '달팽이',
  'tool.worm': '지렁이',
  'tool.spider': '거미',
  lidOpen: '뚜껑 열기',
  lidClose: '뚜껑 닫기',
  // 현황과 관찰 일지
  chartAria: '최근 12일 개체 수 추이. 숫자는 위 목록에 있습니다',
  chartCap: '최근 12일 추이 · 선마다 자기 최댓값 기준 · 색 표시가 없는 종은 숫자만',
  meta: '물 총량 {water} · 뚜껑 {lid}. 작은 숫자는 하루 전 대비 변화입니다.',
  lidIsOpen: '열림 (습기가 빠져나갑니다)',
  lidIsClosed: '닫힘 (총량이 그대로입니다)',
  journal: '관찰 일지',
  day: '{n}일차',
  localOnly: '상자는 이 브라우저에만 저장됩니다. 다른 기기나 브라우저에서 열면 새 상자로 시작합니다.',
  // 도감
  'grade.basic': '기본',
  'grade.rare': '희귀',
  'grade.conditional': '조건부',
  'grade.legendary': '전설',
  undiscovered: '미발견',
  firstSeen: '{day}일차 처음 발견 · 최대 {max}',
  find: '찾기',
  findTip: '상자 안에서 찾아 따라가기',
  notHere: '지금 상자 안에는 없어요',
} as const;

export type Key = keyof typeof ko;

const en: Record<Key, string> = {
  canvas: 'An ecosystem in a glass box. Drag to rotate and zoom in',
  panels: 'Status and journal',
  codex: 'Field guide',
  timelapse: 'Time-lapse',
  tlEmpty: 'The time-lapse saves one frame a day. It opens from the second day',
  tlDay: 'Day {day}',
  tlRecord: 'Save video',
  tlRecording: 'Recording…',
  tlSaved: 'Video saved',
  tlAspect: 'Video shape',
  tlPortrait: 'Portrait 9:16',
  tlSquare: 'Square 1:1',
  tlClose: 'Close',
  loading: 'Preparing the soil…',
  noWorker: 'This browser cannot run background work (Web Worker).',
  oldSave: 'The save format changed, so a new box begins',
  hintMouse: 'Drag to rotate · Scroll to zoom',
  hintTouch: 'Drag to rotate · Pinch to zoom',
  catchUp: 'Fast-forwarding the {days} days you were away… {pct}%',
  skipping: 'Finishing up {pct}%',
  skip: 'Skip',
  newSpecies: 'New species',
  newSpeciesCount: '{n} new species found',
  legendFound: 'Legendary find',
  lookHint: 'Tap the box to see that cell',
  toolHint: '{tool} · Tap the box to place',
  toolFailed: '{tool} · Cannot place it here',
  pipAway: 'The box is in a floating window',
  controls: 'Controls',
  play: 'Play',
  pause: 'Pause',
  speed: 'Speed',
  rotateLeft: 'Rotate 90° left',
  rotateRight: 'Rotate 90° right',
  cut: 'Cross-section',
  eyeLevel: 'Eye-level view',
  overview: 'Overview',
  eyeHintMouse: 'Drag to look around · Scroll to move',
  eyeHintTouch: 'Drag to look around · Pinch to move',
  tools: 'Tools',
  settings: 'View settings',
  pipOpen: 'Pop out the box',
  pipClose: 'Bring the box back',
  view: 'View',
  iso: 'Iso',
  persp: 'Perspective',
  pixels: 'Pixels',
  off: 'Off',
  quality: 'Quality',
  qLow: 'Low',
  qMedium: 'Medium',
  qHigh: 'High',
  qAuto: 'Auto',
  qAutoPicked: 'Auto · {q}',
  reset: 'Start over',
  resetConfirm: 'Press again to start over',
  language: 'Language',
  toolList: 'Tap the box to place',
  'tool.look': 'Look',
  'tool.water': 'Water',
  'tool.seed': 'Seed',
  'tool.moss': 'Moss',
  'tool.bug': 'Woodlouse',
  'tool.snail': 'Snail',
  'tool.worm': 'Earthworm',
  'tool.spider': 'Spider',
  lidOpen: 'Open lid',
  lidClose: 'Close lid',
  chartAria: 'Population over the last 12 days. The numbers are in the list above',
  chartCap: 'Last 12 days · each line scaled to its own peak · species without a color key are listed only',
  meta: 'Total water {water} · Lid {lid}. Small numbers show the change since a day ago.',
  lidIsOpen: 'open (moisture escapes)',
  lidIsClosed: 'closed (the total stays the same)',
  journal: 'Journal',
  day: 'Day {n}',
  localOnly: 'The box is saved only in this browser. Another device or browser starts a new box.',
  'grade.basic': 'Common',
  'grade.rare': 'Rare',
  'grade.conditional': 'Conditional',
  'grade.legendary': 'Legendary',
  undiscovered: 'Undiscovered',
  firstSeen: 'First seen on day {day} · Max {max}',
  find: 'Find',
  findTip: 'Find and follow it in the box',
  notHere: 'Not in the box right now',
};

const TABLE: Record<Lang, Record<Key, string>> = { ko, en };

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {
    // 저장소를 못 쓰면 브라우저 언어로 정한다
  }
  // navigator가 없거나 비어 있으면 영어 (Node 21+에는 navigator가 있어 테스트는 setup에서 언어를 정한다)
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const prefs = nav?.languages?.length ? nav.languages : [nav?.language ?? ''];
  return prefs.some((l) => /^ko\b/i.test(l)) ? 'ko' : 'en';
}

let current: Lang = initial();
const listeners: Array<() => void> = [];

export const lang = (): Lang => current;

/** 키의 문구. {이름} 자리는 vars로 채운다 */
export function t(key: Key, vars?: Record<string, string | number>): string {
  const s = TABLE[current][key];
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** 글자를 키로 채우고, 언어가 바뀌면 다시 채우도록 표시해 둔다 */
export function setText(el: HTMLElement, key: Key): void {
  el.dataset.t = key;
  el.textContent = t(key);
}

/** 아이콘 버튼처럼 글자가 없는 요소의 이름(aria-label)과 툴팁(title) */
export function setTip(el: HTMLElement, key: Key): void {
  el.dataset.tTip = key;
  el.setAttribute('aria-label', t(key));
  el.title = t(key);
}

/** data-t·data-t-aria·data-t-tip이 붙은 요소를 지금 언어로 채운다 */
export function applyStatic(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-t]')) el.textContent = t(el.dataset.t as Key);
  for (const el of root.querySelectorAll<HTMLElement>('[data-t-aria]')) el.setAttribute('aria-label', t(el.dataset.tAria as Key));
  for (const el of root.querySelectorAll<HTMLElement>('[data-t-tip]')) setTip(el, el.dataset.tTip as Key);
  document.documentElement.lang = current;
}

/** 값이 들어가는 문장처럼 다시 만들어야 하는 것을 등록한다 */
export function onLang(fn: () => void): void {
  listeners.push(fn);
}

export function setLang(l: Lang): void {
  if (l === current) return;
  current = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // 저장소가 막혀 있으면 이번 방문 동안만 바꾼다
  }
  // 테스트(Node)에는 문서가 없다
  if (typeof document !== 'undefined') applyStatic();
  for (const fn of listeners) fn();
}
