/**
 * 타임랩스 기록: Worker가 하루 한 번 보내는 상자 모습(worker/frame.ts)을 gzip으로 압축해 IndexedDB에 날짜별로 둔다.
 * 상자 저장과 따로 둔다 (DB도 따로라 저장 쪽 판 올림과 얽히지 않는다). "처음부터"·새 상자면 지운다.
 * 하루 약 10~16KB라 1년이 4~6MB다. 그보다 길게 쌓이면 오래된 장부터 하루 걸러 솎아 MAX_FRAMES장을 넘지 않게 한다.
 * 모든 작업은 들어온 순서대로 하나씩 한다 (지우기 바로 뒤의 새 상자 첫 장이 지워지지 않게).
 */
import { unpackFrame } from '../worker/frame';
import type { Snapshot } from '../worker/protocol';

const DB = 'terrarium-timelapse';
const STORE = 'frames';
/** 이보다 많아지면 솎는다 (1년 남짓) */
const MAX_FRAMES = 400;

export interface StoredFrame {
  day: number;
  tick: number;
  /** gzip으로 압축한 한 장 */
  data: ArrayBuffer;
}

export const timelapseSupported = (): boolean =>
  typeof indexedDB !== 'undefined' && typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'day' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 한 트랜잭션 안에서 run을 하고 끝나면 그 결과로 풀린다 */
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      let result: T | undefined;
      const req = run(t.objectStore(STORE));
      if (req) req.onsuccess = () => (result = req.result);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const p = queue.then(job, job);
  queue = p.catch(() => undefined);
  return p;
}

const pipe = async (bytes: BufferSource, stream: CompressionStream | DecompressionStream) =>
  new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();

/** 한 장을 압축해 그날 자리에 둔다 (같은 날이 있으면 바꾼다). 너무 많아지면 솎는다. 압축한 크기(바이트)를 돌려준다 */
export function addFrame(day: number, tick: number, raw: Uint8Array): Promise<number> {
  return enqueue(async () => {
    const data = await pipe(raw as Uint8Array<ArrayBuffer>, new CompressionStream('gzip'));
    await tx('readwrite', (s) => s.put({ day, tick, data } satisfies StoredFrame));
    const n = (await tx<number>('readonly', (s) => s.count())) ?? 0;
    if (n > MAX_FRAMES) await thin();
    return data.byteLength;
  });
}

/** 첫 장과 마지막 장은 두고, 그 사이를 하루 걸러 지운다 */
async function thin(): Promise<void> {
  const keys = ((await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys())) ?? []) as number[];
  await tx('readwrite', (s) => {
    for (let k = 1; k < keys.length - 1; k += 2) s.delete(keys[k]);
  });
}

/** 날짜 순서로 모든 장 (압축된 채) */
export function readFrames(): Promise<StoredFrame[]> {
  return enqueue(async () => ((await tx<StoredFrame[]>('readonly', (s) => s.getAll())) ?? []).sort((a, b) => a.day - b.day));
}

export function clearFrames(): Promise<void> {
  return enqueue(async () => {
    await tx('readwrite', (s) => s.clear());
  });
}

/** 압축을 풀어 화면이 그리는 스냅샷으로. 읽을 수 없으면 null */
export async function decodeFrame(f: StoredFrame): Promise<Snapshot | null> {
  try {
    return unpackFrame(new Uint8Array(await pipe(f.data, new DecompressionStream('gzip'))));
  } catch {
    return null;
  }
}
