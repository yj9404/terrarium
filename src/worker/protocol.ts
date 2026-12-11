/** 메인 ↔ Worker 메시지 형식. 양쪽이 이 파일만 공유한다. */
import type { CellInfo } from '../sim/tools';
import type { LogEvent, Sample, Tool } from '../sim/world';

/** Worker가 스냅샷을 보내는 간격(ms). 메인은 이 간격으로 생물 위치를 보간한다 */
export const SNAPSHOT_INTERVAL = 140;

/**
 * critters 배열 한 개체의 칸 수: id, x, y, z, kind, dir, 배부름(0~100 %), 산 날.
 * id는 세계 안에서 개체마다 고유하고 저장해도 그대로라, 화면이 같은 개체를 이어 그리고 따라간다 (SPEC-v2 3절)
 */
export const CRITTER_STRIDE = 9;
/** 장식 개체 한 마리의 칸 수: [id, 종류(DecoKind), x, y, z] */
export const DECO_STRIDE = 5;
/** 스냅샷 하나에 싣는 결로 비 열 수 (10× 속도에서도 넉넉하게) */
export const RAIN_LOG_MAX = 512;

export type ToWorker =
  /**
   * 저장이 있으면 save로 되살리고 now(벽시계 ms)까지 따라잡는다. 없거나 버전이 다르면 seed로 새로.
   * codexKnown·codexMax는 도감에 이미 있는 항목과 최대 수 (이미 아는 항목은 다시 발견으로 치지 않는다)
   */
  | { type: 'init'; seed: number; save: string | null; now: number; codexKnown: string[]; codexMax: Record<string, number> }
  /** 지금 상태를 저장해 보내 달라 (탭을 숨길 때) */
  | { type: 'save-now' }
  /** 남은 따라잡기를 화면 갱신 없이 최대 속도로 끝낸다 */
  | { type: 'skip-catch-up' }
  | { type: 'running'; running: boolean }
  | { type: 'speed'; speed: number }
  | { type: 'tool'; tool: Tool; x: number; y: number; z: number }
  | { type: 'lid'; open: boolean }
  /** 처음부터: 새 시드로 새 세계 */
  | { type: 'reset'; seed: number }
  /** 칸 정보 요청. id로 답을 짝짓는다 */
  | { type: 'inspect'; id: number; x: number; y: number; z: number };

/** 현황·추이·일지. 바뀌었을 때만 스냅샷에 실어 보낸다 */
export interface Status {
  /** 30틱마다의 기록 (오래된 것부터) */
  samples: Sample[];
  /** 지금 개체 수 */
  now: Sample;
  /** 최근 일지 사건 (오래된 것부터) */
  events: LogEvent[];
  lidOpen: boolean;
}

export interface Snapshot {
  type: 'snapshot';
  tick: number;
  /** 셀 타입 그대로 */
  cells: Uint8Array;
  /** 칸별 표시값 0~255: 흙은 수분, 식물·버섯은 에너지, 물은 이번 틱에 공중을 떨어지는 빗방울이면 255(고인 물 0), 나머지 0 */
  values: Uint8Array;
  /** 생물: CRITTER_STRIDE개씩 [id, x, y, z, kind, dir, 배부름 %, 산 날, 변이] */
  critters: Int32Array;
  /** 도감 장식 개체: DECO_STRIDE개씩 [id, 종류, x, y, z] */
  deco: Int32Array;
  /** 실제 초당 틱 수 (개발용 표시) */
  tps: number;
  /** 공기 습도 (물 총량 단위). 화면이 유리 결로를 그린다 */
  humidity: number;
  /** 지난 스냅샷 뒤로 맨 윗줄 유리에 맺혀 떨어진 결로 비의 열 (z × X + x). 많으면 앞의 RAIN_LOG_MAX개만 */
  rain: Uint16Array;
  status?: Status;
}

export interface InfoReply {
  type: 'info';
  id: number;
  x: number;
  y: number;
  z: number;
  info: CellInfo | null;
}

/** 도구를 놓을 자리가 없었을 때만 보낸다 (놓았으면 일지에 남는다) */
export interface ToolFailed {
  type: 'tool-failed';
  tool: Tool;
}

/** 저장할 문자열. 메인이 브라우저 저장소에 쓴다 */
export interface Saved {
  type: 'saved';
  data: string;
}

/** 시작 결과: 저장에서 되살렸는지, 저장 형식이 달라 새로 시작했는지 */
export interface Started {
  type: 'started';
  from: 'new' | 'save' | 'old-version';
  /** 따라잡을 틱 수 (0이면 바로 시작) */
  catchUp: number;
}

/** 따라잡기 진행 (done/total 틱). 끝나면 done === total로 한 번 더 보낸다 */
export interface CatchUp {
  type: 'catch-up';
  done: number;
  total: number;
  /** 건너뛰는 중 (화면 갱신 없이 돌리는 중) */
  skipping: boolean;
}

/** 도감: 새로 발견한 항목과 지금까지의 최대 수. 발견하거나 최대 수가 늘었을 때만 보낸다 */
export interface CodexUpdate {
  type: 'codex';
  /** 발견한 상자 일차 */
  day: number;
  found: string[];
  max: Record<string, number>;
}

/**
 * 타임랩스 한 장 (worker/frame.ts 형식, 압축 전). 하루에 한 번, 상자가 시작한 때와 같은 아침 시각에 보낸다.
 * 새 상자를 만들 때도 첫 장을 보낸다
 */
export interface Frame {
  type: 'frame';
  day: number;
  tick: number;
  data: Uint8Array;
}

export type FromWorker = Snapshot | InfoReply | ToolFailed | Saved | Started | CatchUp | CodexUpdate | Frame;
