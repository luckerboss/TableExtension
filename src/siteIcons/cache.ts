import type { MeasuredIcon } from "./candidates";

export type CachedIcon = MeasuredIcon & { address: string; updated: number; blob: Blob };
const memory = new Map<string, CachedIcon>();
const MAX_ICONS = 128;
let database: Promise<IDBDatabase | undefined> | undefined;
function open() {
  return database ??= new Promise<IDBDatabase | undefined>((resolve) => {
    try {
      const request = indexedDB.open("tablo.site-icons.v1", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("icons", { keyPath: "address" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}
export async function readIconCache(address: string): Promise<CachedIcon | undefined> {
  const cached = memory.get(address);
  if (cached) return cached;
  const db = await open();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const request = db.transaction("icons").objectStore("icons").get(address);
      request.onsuccess = () => {
        const value = request.result as CachedIcon | undefined;
        if (value?.blob instanceof Blob && value.width > 0 && value.height > 0) {
          memory.set(address, value); resolve(value);
        } else resolve(undefined);
      };
      request.onerror = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}
export async function writeIconCache(icon: CachedIcon): Promise<void> {
  memory.set(icon.address, icon);
  if (memory.size > MAX_ICONS) {
    const oldest = Array.from(memory.values()).sort((a, b) => a.updated - b.updated)[0];
    memory.delete(oldest.address);
  }
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction("icons", "readwrite");
      const store = transaction.objectStore("icons");
      store.put(icon);
      const count = store.count();
      count.onsuccess = () => {
        if (count.result <= MAX_ICONS) return;
        const entries: { address: string; updated: number }[] = [];
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          if (cursor.result) {
            entries.push({ address: cursor.result.value.address, updated: cursor.result.value.updated });
            cursor.result.continue();
          } else {
            entries.sort((a, b) => a.updated - b.updated).slice(0, entries.length - MAX_ICONS).forEach((entry) => {
              store.delete(entry.address); memory.delete(entry.address);
            });
          }
        };
      };
      transaction.oncomplete = transaction.onabort = transaction.onerror = () => resolve();
    } catch { resolve(); }
  });
}
