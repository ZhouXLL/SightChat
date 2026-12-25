import { DB_NAME, DB_VERSION } from '../shared/constants';

/**
 * IndexedDB layer (single database `sightchat`, schemaVersion = 3).
 *
 * Only extension contexts (service worker, options page, offscreen document)
 * may touch this database. Content scripts run in the page origin, so every
 * read/write they need goes through RPC to the service worker.
 *
 * Migration policy: never mutate schema outside `onupgradeneeded`; branch on
 * `oldVersion` when bumping DB_VERSION.
 */

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const oldVersion = (event as IDBVersionChangeEvent).oldVersion;
      upgrade(req.result, req.transaction as IDBTransaction, oldVersion);
    };
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another extension context'));
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function upgrade(db: IDBDatabase, tx: IDBTransaction, oldVersion: number): void {
  void tx;
  if (oldVersion < 3) {
    if (!db.objectStoreNames.contains('conversations')) {
      const store = db.createObjectStore('conversations', { keyPath: 'id' });
      store.createIndex('byUpdatedAt', 'updatedAt');
    }
    if (!db.objectStoreNames.contains('messages')) {
      const store = db.createObjectStore('messages', { keyPath: 'id' });
      store.createIndex('byConversation', ['conversationId', 'round']);
      store.createIndex('byConversationOnly', 'conversationId');
    }
    if (!db.objectStoreNames.contains('memories')) {
      const store = db.createObjectStore('memories', { keyPath: 'id' });
      store.createIndex('byConversation', 'conversationId');
      store.createIndex('byUpdatedAt', 'updatedAt');
    }
    if (!db.objectStoreNames.contains('profile')) {
      db.createObjectStore('profile', { keyPath: 'conversationId' });
    }
    if (!db.objectStoreNames.contains('assets')) {
      const store = db.createObjectStore('assets', { keyPath: 'id' });
      store.createIndex('byConversation', 'conversationId');
    }
    if (!db.objectStoreNames.contains('jobs')) {
      const store = db.createObjectStore('jobs', { keyPath: 'id' });
      store.createIndex('byStatus', 'status');
      store.createIndex('byConversation', 'conversationId');
    }
  }
}

export function wrapRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function dbGet<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  return (await wrapRequest(db.transaction(store, 'readonly').objectStore(store).get(key))) as T | undefined;
}

export async function dbGetAll<T>(store: string): Promise<T[]> {
  const db = await openDb();
  return (await wrapRequest(db.transaction(store, 'readonly').objectStore(store).getAll())) as T[];
}

export async function dbGetAllByIndex<T>(
  store: string,
  index: string,
  query: IDBValidKey | IDBKeyRange,
): Promise<T[]> {
  const db = await openDb();
  return (await wrapRequest(
    db.transaction(store, 'readonly').objectStore(store).index(index).getAll(query),
  )) as T[];
}

export async function dbCountByIndex(store: string, index: string, query: IDBValidKey): Promise<number> {
  const db = await openDb();
  return wrapRequest(db.transaction(store, 'readonly').objectStore(store).index(index).count(query));
}

export async function dbPut<T>(store: string, value: T, key?: IDBValidKey): Promise<void> {
  const db = await openDb();
  await wrapRequest(db.transaction(store, 'readwrite').objectStore(store).put(value, key));
}

export async function dbDelete(store: string, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  await wrapRequest(db.transaction(store, 'readwrite').objectStore(store).delete(key));
}

/**
 * Close and drop the whole database (used by "reset all data" in options).
 * Must never be called while other contexts hold an open connection; blocked
 * requests resolve rather than hang so the UI can still proceed.
 */
export async function deleteDatabase(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise.catch(() => null);
    db?.close();
    dbPromise = null;
  }
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Failed to delete database'));
    req.onblocked = () => resolve();
  });
}
