/** 메인 ↔ Worker 메시지 형식. 양쪽이 이 파일만 공유한다. */
import type { CellInfo } from '../sim/tools';
import type { LogEvent, Sample, Tool } from '../sim/world';

/** Worker가 스냅샷을 보내는 간격(ms). 메인은 이 간격으로 생물 위치를 보간한다 */
export const SNAPSHOT_INTERVAL = 140;

/** critters 배열 한 개체의 칸 수: id, x, y, z, kind, dir */
export const CRITTER_STRIDE = 6;

export type ToWorker =
  | { type: 'init'; seed: number }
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
  /** 칸별 표시값 0~255: 흙은 수분, 식물·버섯은 에너지, 나머지 0 */
  values: Uint8Array;
  /** 생물: CRITTER_STRIDE개씩 [id, x, y, z, kind, dir] */
  critters: Int32Array;
  /** 실제 초당 틱 수 (개발용 표시) */
  tps: number;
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

export type FromWorker = Snapshot | InfoReply | ToolFailed;
