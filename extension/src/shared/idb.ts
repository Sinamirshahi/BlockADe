// IndexedDB `blockade` (DESIGN.md section 13): large data that does not belong
// in chrome.storage. `listUnits` holds compile units (the user's filters,
// updated bundled lists, subscriptions); `listText` holds downloaded list
// files; `analyzerCache` the logger's engine snapshot; `journal` the traffic
// journal (section 9).

const DB_NAME = 'blockade';
const DB_VERSION = 2;
export type Store = 'listUnits' | 'listText' | 'analyzerCache' | 'journal';
const STORES: Store[] = ['listUnits', 'listText', 'analyzerCache', 'journal'];

// Rebuildable cache: one connection per context.
let opened: Promise<IDBDatabase> | undefined;

const done = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/**
 * Versions up to 0.3.0 stored the same data in a database of another name
 * (section 24.8). Run once, when this one has just been made: it takes over what
 * is there, without replacing anything newer, and deletes the old database.
 */
async function takeOver(db: IDBDatabase): Promise<void> {
  for (const { name } of await indexedDB.databases()) {
    if (!name || name === DB_NAME) continue;
    const old = await done(indexedDB.open(name));
    try {
      for (const store of STORES.filter((s) => old.objectStoreNames.contains(s))) {
        const from = old.transaction(store, 'readonly').objectStore(store);
        const [keys, values] = await Promise.all([done(from.getAllKeys()), done(from.getAll())]);
        const tx = db.transaction(store, 'readwrite');
        const into = tx.objectStore(store);
        const present = new Set((await done(into.getAllKeys())).map(String));
        keys.forEach((k, i) => {
          if (!present.has(String(k))) into.put(values[i], k);
        });
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
      }
    } finally {
      old.close();
    }
    indexedDB.deleteDatabase(name);
  }
}

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    let made = false;
    req.onupgradeneeded = (ev) => {
      made = ev.oldVersion === 0;
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => (opened = undefined);
      // A newer version elsewhere (an extension update) waits for this connection.
      db.onversionchange = () => {
        db.close();
        opened = undefined;
      };
      // Everything in here can be made again, so a failure only costs time.
      if (made) void takeOver(db).catch(() => undefined).then(() => resolve(db));
      else resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).catch((e: unknown) => {
    opened = undefined;
    throw e;
  });
  return opened;
}

function run<T>(store: Store, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = op(tx.objectStore(store));
        tx.oncomplete = () => resolve((req ? req.result : undefined) as T);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export function idbGet<T>(store: Store, key: string): Promise<T | undefined> {
  return run<T | undefined>(store, 'readonly', (s) => s.get(key));
}

export function idbPut(store: Store, key: string, value: unknown): Promise<void> {
  return run<unknown>(store, 'readwrite', (s) => s.put(value, key)).then(() => undefined);
}

export function idbDelete(store: Store, key: string): Promise<void> {
  return run<unknown>(store, 'readwrite', (s) => s.delete(key)).then(() => undefined);
}

export function idbKeys(store: Store): Promise<string[]> {
  return run<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys()).then((ks) => ks.map(String));
}

export function idbGetAll<T>(store: Store): Promise<T[]> {
  return run<T[]>(store, 'readonly', (s) => s.getAll());
}

export function idbClear(store: Store): Promise<void> {
  return run<unknown>(store, 'readwrite', (s) => s.clear()).then(() => undefined);
}

/** Runs `op` in one read-write transaction of `store`; resolves when it commits. */
export function idbTransaction(store: Store, op: (s: IDBObjectStore) => void): Promise<void> {
  return run<void>(store, 'readwrite', (s) => {
    op(s);
  });
}
