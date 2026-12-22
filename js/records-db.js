// 기록 사본을 IndexedDB(bl-records)에 둔다. localStorage는 5MB 안팎이라 쌍둥이 기록 1년이면 찬다.
// 모든 일(읽기·쓰기·지우기)은 부른 차례대로 처리한다. 쓰기가 실패하면(저장 공간 부족 등) 그 Promise가 거절된다.
const NAME = 'bl-records';
const STORE = 'records';

/** IndexedDB가 없으면 null. 있으면 { getAll, write(puts, dels), clear } */
export function openRecordDb() {
  let idb = null;
  try { idb = typeof indexedDB !== 'undefined' ? indexedDB : null; } catch { idb = null; }
  if (!idb) return null;
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((resolve, reject) => {
    const q = idb.open(NAME, 1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(STORE)) q.result.createObjectStore(STORE, { keyPath: 'id' }); };
    q.onsuccess = () => {
      const db = q.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    q.onerror = () => reject(q.error || new Error('idb open'));
    q.onblocked = () => reject(new Error('idb blocked'));
  }));
  let tail = Promise.resolve();
  const run = (mode, fn) => {
    const p = tail.then(open).then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error || new Error('idb error'));
      tx.onabort = () => reject(tx.error || new Error('idb abort'));
    }));
    tail = p.catch(() => {});
    return p;
  };
  return {
    getAll: () => run('readonly', (st) => st.getAll()),
    write: (puts, dels) => run('readwrite', (st) => {
      for (const r of puts) st.put(r);
      for (const id of dels) st.delete(id);
      return null;
    }),
    clear: () => run('readwrite', (st) => { st.clear(); return null; }),
  };
}
