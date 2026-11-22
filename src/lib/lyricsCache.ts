/**
 * Local lyric cache.
 *
 * Lyrics normally come from Convex actions, so a downloaded track played with
 * no network shows nothing. This module keeps the last successfully fetched
 * payload per track id in IndexedDB (no size limit worth worrying about — a
 * full track's lyrics are a few kilobytes) so the offline path can render the
 * same lines the online path would have.
 *
 * The cache is deliberately keyed by track id rather than by the lyrics lookup
 * key (title|artist|album), because downloads and playback identify a track by
 * its id and the offline path only knows the id.
 *
 * Every operation is best-effort: IndexedDB can be unavailable (private mode,
 * quota, older browsers) and the worst outcome is "no cached lyrics", never a
 * crash. Callers must treat a null result as "nothing cached".
 */

export interface CachedLyricLine {
  t: number;
  text: string;
  blank?: boolean;
}

export interface CachedWord {
  t: number;
  d: number;
  w: string;
}

export interface CachedWordLine {
  t: number;
  end: number;
  words: CachedWord[];
  text: string;
}

export interface CachedLyricsPayload {
  lines: CachedLyricLine[] | null;
  synced: boolean;
  wordLines: CachedWordLine[] | null;
  cachedAt: number;
}

const DB_NAME = "synq-lyrics";
const STORE = "lyrics";
const VERSION = 1;

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, VERSION);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "trackId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return openDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(STORE, mode);
      } catch {
        db.close();
        resolve(null);
        return;
      }
      const store = tx.objectStore(STORE);
      const req = fn(store);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        try {
          db.close();
        } catch {
          /* already closed */
        }
        resolve(null);
      };
    });
  });
}

export async function cacheLyrics(
  trackId: string,
  payload: Omit<CachedLyricsPayload, "cachedAt">,
): Promise<void> {
  if (!trackId) return;
  await withStore("readwrite", (store) =>
    store.put({ trackId, ...payload, cachedAt: Date.now() }),
  );
}

export async function readCachedLyrics(
  trackId: string,
): Promise<CachedLyricsPayload | null> {
  if (!trackId) return null;
  const result = await withStore<CachedLyricsPayload>("readonly", (store) =>
    store.get(trackId),
  );
  return result ?? null;
}

export async function clearCachedLyrics(trackId: string): Promise<void> {
  if (!trackId) return;
  await withStore("readwrite", (store) => store.delete(trackId));
}

export async function clearAllCachedLyrics(): Promise<void> {
  await withStore("readwrite", (store) => store.clear());
}
