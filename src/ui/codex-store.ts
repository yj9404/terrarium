/**
 * 도감 저장 (SPEC-v2 2절): 상자 저장과 별도 키에 둔다. "처음부터"를 눌러도 지우지 않는다.
 * 나중에 로그인을 붙여 서버로 옮길 수 있게 이 객체 하나로 끝난다.
 */
const KEY = 'terrarium-codex-v1';
const VERSION = 1;

export interface CodexRecord {
  /** 처음 발견한 상자 일차 */
  firstDay: number;
  /** 처음 발견한 실제 시각 (ms) */
  firstAt: number;
  /** 지금까지 관찰된 최대 수 */
  maxCount: number;
}

export interface CodexSave {
  version: number;
  entries: Record<string, CodexRecord>;
}

export function readCodex(): CodexSave {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as CodexSave;
      if (d && d.version === VERSION && d.entries && typeof d.entries === 'object') return d;
    }
  } catch {
    // 읽을 수 없으면 빈 도감으로 시작한다
  }
  return { version: VERSION, entries: {} };
}

export function writeCodex(c: CodexSave): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // 저장소가 막혀 있으면 이번에는 건너뛴다 (다음 변화 때 다시 쓴다)
  }
}

/**
 * Worker가 알린 발견·최대 수를 합친다. 새로 기록한 id 목록을 돌려준다.
 * 이미 있는 항목의 처음 발견 기록은 바꾸지 않고 최대 수만 키운다.
 */
export function mergeCodex(c: CodexSave, day: number, found: readonly string[], max: Record<string, number>, now: number): string[] {
  const added: string[] = [];
  for (const id of found)
    if (!c.entries[id]) {
      c.entries[id] = { firstDay: day, firstAt: now, maxCount: max[id] ?? 1 };
      added.push(id);
    }
  for (const [id, n] of Object.entries(max)) {
    const e = c.entries[id];
    if (e && n > e.maxCount) e.maxCount = n;
  }
  return added;
}
