// Persist failed/low-quality lookups so each new tab does not repeat the same failures.
const RETRY_DELAY = 24 * 60 * 60 * 1000;
const memory = new Map<string, number>();
let database: Promise<IDBDatabase | undefined> | undefined;
function open() {
  return database ??= new Promise<IDBDatabase | undefined>((resolve) => {
    try {
      const request = indexedDB.open("tablo.site-icon-retries.v1", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("origins", { keyPath: "origin" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}
export async function iconLookupPaused(url: string): Promise<boolean> {
  const origin = new URL(url).origin;
  if (memory.has(origin)) return memory.get(origin)! > Date.now();
  const db = await open();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const request = db.transaction("origins").objectStore("origins").get(origin);
      request.onsuccess = () => {
        const retryAt = Number(request.result?.retryAt) || 0;
        memory.set(origin, retryAt); resolve(retryAt > Date.now());
      };
      request.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}
export async function pauseIconLookup(url: string): Promise<void> {
  const origin = new URL(url).origin, retryAt = Date.now() + RETRY_DELAY;
  memory.set(origin, retryAt);
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction("origins", "readwrite");
      const store = transaction.objectStore("origins");
      store.put({ origin, retryAt });
      const request = store.getAll();
      request.onsuccess = () => {
        request.result.sort((a, b) => a.retryAt - b.retryAt).slice(0, Math.max(0, request.result.length - 128))
          .forEach((entry) => { store.delete(entry.origin); memory.delete(entry.origin); });
      };
      transaction.oncomplete = transaction.onerror = transaction.onabort = () => resolve();
    } catch { resolve(); }
  });
}
