/**
 * 저장 문자열을 브라우저에 둔다 (SPEC 10절): localStorage에 쓰고, 용량이 모자라면 IndexedDB에 쓴다.
 * 어느 쪽이든 그 브라우저에만 남는다.
 */
const KEY = 'terrarium.save';
const DB = 'terrarium';
const STORE = 'save';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** 저장. localStorage가 가득 차면 IndexedDB로 옮긴다 (둘 중 하나에만 남긴다) */
export async function writeSave(data: string): Promise<void> {
  try {
    localStorage.setItem(KEY, data);
    return;
  } catch {
    // 용량 초과나 저장소 막힘: IndexedDB로
  }
  try {
    localStorage.removeItem(KEY);
    await idb('readwrite', (s) => s.put(data, KEY));
  } catch {
    // 저장할 곳이 없으면 이번 저장은 건너뛴다 (다음 시도에 다시 쓴다)
  }
}

/** 불러오기. 없으면 null */
export async function readSave(): Promise<string | null> {
  try {
    const local = localStorage.getItem(KEY);
    if (local) return local;
  } catch {
    // localStorage를 못 쓰면 IndexedDB만 본다
  }
  try {
    const v = await idb('readonly', (s) => s.get(KEY) as IDBRequest<string | undefined>);
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}
