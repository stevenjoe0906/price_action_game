// Persist PNG blobs separately from the compact localStorage summaries.
const fallback = new Map<string, Blob>();
const DB = "pa-trade-journal";
const STORE = "charts";
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error("Screenshot storage is blocked"));
  });
}
export function screenshotId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}
export async function saveTradeScreenshot(
  id: string,
  image: Blob,
): Promise<boolean> {
  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(image, id);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
      fallback.delete(id);
      return true;
    } finally {
      db.close();
    }
  } catch {
    fallback.set(id, image);
    return false;
  }
}
export async function readTradeScreenshot(id: string): Promise<Blob | null> {
  if (fallback.has(id)) return fallback.get(id)!;
  try {
    const db = await openDatabase();
    try {
      return await new Promise<Blob | null>((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(id);
        request.onsuccess = () =>
          resolve(request.result instanceof Blob ? request.result : null);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}
/** Remove only the specified images, whether saved or from a discarded game. */
export async function removeTradeScreenshots(
  ids: Iterable<string>,
): Promise<boolean> {
  const keys = [...new Set(ids)];
  if (!keys.length) return true;
  for (const id of keys) fallback.delete(id);
  if (typeof indexedDB === "undefined") return true;
  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        for (const id of keys) tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

/** Clear historical and orphaned screenshots but leave the current active game intact. */
export async function clearHistoricalTradeScreenshots(
  keepIds: Iterable<string>,
): Promise<boolean> {
  const keep = new Set(keepIds);
  for (const id of fallback.keys()) if (!keep.has(id)) fallback.delete(id);
  if (typeof indexedDB === "undefined") return true;
  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const request = tx.objectStore(STORE).openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (typeof cursor.key !== "string" || !keep.has(cursor.key))
            cursor.delete();
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}
