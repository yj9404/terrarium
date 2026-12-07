/// <reference lib="webworker" />
/**
 * 시뮬레이션 루프는 여기서만 돈다. 메인 스레드는 스냅샷을 받아 그리기만 한다.
 * M1: 초기 상태를 만들고 스냅샷을 한 번 보낸다. 틱 루프는 M2에서 붙인다.
 */
import { Cell, N, type World, createWorld, isPlant } from '../sim/world';
import type { FromWorker, Snapshot, ToWorker } from './protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let world: World | null = null;

function buildSnapshot(w: World): Snapshot {
  const cells = w.type.slice();
  const values = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const t = cells[i];
    const v = t === Cell.SOIL ? w.moist[i] : isPlant(t) || t === Cell.FUNG ? w.energy[i] : 0;
    values[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
  }
  return { type: 'snapshot', tick: w.tick, cells, values, tps: 0 };
}

function post(msg: FromWorker): void {
  // 버퍼를 복사하지 않고 넘긴다 (Transferable)
  ctx.postMessage(msg, [msg.cells.buffer, msg.values.buffer]);
}

ctx.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    world = createWorld(msg.seed);
    post(buildSnapshot(world));
  }
};
