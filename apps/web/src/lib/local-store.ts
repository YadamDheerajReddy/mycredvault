/** A tiny IndexedDB key-value store. Only for values that are not secret (Doc 04 §1). */
type Key = 'email' | 'device-id' | 'theme' | `revision:${string}`;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('mcv', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error('IndexedDB is unavailable.'));
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('kv', mode);
      const req = action(transaction.objectStore('kv'));
      // Not req.onsuccess: a write can still be lost until its transaction completes.
      transaction.oncomplete = () => resolve(req.result as T);
      transaction.onabort = () => reject(new Error('IndexedDB failed.'));
    });
  } finally {
    db.close();
  }
}

/** Private windows may block IndexedDB. Forgetting these values is harmless. */
export const recall = (key: Key) =>
  run<string | undefined>('readonly', (store) => store.get(key)).catch(() => undefined);
export const remember = (key: Key, value: string) =>
  run('readwrite', (store) => store.put(value, key)).catch(() => undefined);

/** A random id, so the server can tell a new device from a known one. */
export async function deviceId(): Promise<string> {
  const known = await recall('device-id');
  if (known) return known;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const id = btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  await remember('device-id', id);
  return id;
}
