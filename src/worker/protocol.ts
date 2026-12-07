/** 메인 ↔ Worker 메시지 형식. 양쪽이 이 파일만 공유한다. */

export type ToWorker =
  | { type: 'init'; seed: number }
  | { type: 'running'; running: boolean }
  | { type: 'speed'; speed: number };

export interface Snapshot {
  type: 'snapshot';
  tick: number;
  /** 셀 타입 그대로 */
  cells: Uint8Array;
  /** 칸별 표시값 0~255: 흙은 수분, 식물·버섯은 에너지, 나머지 0 */
  values: Uint8Array;
  /** 실제 초당 틱 수 (개발용 표시) */
  tps: number;
}

export type FromWorker = Snapshot;
