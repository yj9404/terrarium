/** 메인 ↔ Worker 메시지 형식. 양쪽이 이 파일만 공유한다. */

/** Worker가 스냅샷을 보내는 간격(ms). 메인은 이 간격으로 생물 위치를 보간한다 */
export const SNAPSHOT_INTERVAL = 140;

/** critters 배열 한 개체의 칸 수: id, x, y, z, kind, dir */
export const CRITTER_STRIDE = 6;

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
  /** 생물: CRITTER_STRIDE개씩 [id, x, y, z, kind, dir] */
  critters: Int32Array;
  /** 실제 초당 틱 수 (개발용 표시) */
  tps: number;
}

export type FromWorker = Snapshot;
