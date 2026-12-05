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
  /**
   * Per-line timing corrections (line index -> seconds), written by the lyric
   * sync controls. Kept with the lyrics record so a correction travels with
   * the lines it was made against.
   */
  lineOffsets?: Record<number, number> | null;
  cachedAt: number;
}

/**
 * The fields a writer may update. A field that is absent is left untouched;
 * a field present as `null` explicitly clears it.
 *
 * Line lyrics and word-timed lyrics arrive from two independent async effects
 * (one per pipeline) that each only know their own half. They used to
 * read-modify-write the whole record, so whichever write landed last replaced
 * the other half with `null` — the two halves raced. Passing only the fields a
 * writer owns, and merging them inside one transaction, removes the race.
 */
export type LyricsCachePatch = Partial<Omit<CachedLyricsPayload, "cachedAt">>;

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
  patch: LyricsCachePatch,
): Promise<void> {
  if (!trackId) return;
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STORE, "readwrite");
    } catch {
      db.close();
      resolve();
      return;
    }
    const store = tx.objectStore(STORE);
    // Read the current row, merge our half into it, and put it back — all
    // inside ONE transaction. IndexedDB serialises readwrite transactions on
    // the same store, so a concurrent line/word write cannot interleave its
    // read between our read and our put, and neither can clobber the other.
    const req = store.get(trackId);
    req.onsuccess = () => {
      const existing = req.result as CachedLyricsPayload | undefined;
      store.put({
        trackId,
        lines: patch.lines !== undefined ? patch.lines : (existing?.lines ?? null),
        synced:
          patch.synced !== undefined ? patch.synced : (existing?.synced ?? true),
        wordLines:
          patch.wordLines !== undefined
            ? patch.wordLines
            : (existing?.wordLines ?? null),
        lineOffsets:
          patch.lineOffsets !== undefined
            ? patch.lineOffsets
            : (existing?.lineOffsets ?? null),
        cachedAt: Date.now(),
      });
    };
    // A failed read aborts the transaction, so nothing is written; onabort
    // below settles the promise and closes the connection.
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = tx.onabort = () => {
      try {
        db.close();
      } catch {
        /* already closed */
      }
      resolve();
    };
  });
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

/**
 * How much the lyric cache actually holds, for the reference's Clear-cache
 * modal: the number of cached tracks and their approximate byte size (JSON of
 * the records, which is what they cost in storage terms).
 */
export async function lyricCacheStats(): Promise<{
  count: number;
  bytes: number;
}> {
  const rows = await withStore<Record<string, unknown>[]>("readonly", (store) =>
    store.getAll(),
  );
  if (!rows || rows.length === 0) return { count: 0, bytes: 0 };
  let bytes = 0;
  for (const row of rows) {
    try {
      bytes += JSON.stringify(row).length;
    } catch {
      /* unreadable record: it costs nothing we can account for */
    }
  }
  return { count: rows.length, bytes };
}

export async function clearCachedLyrics(trackId: string): Promise<void> {
  if (!trackId) return;
  await withStore("readwrite", (store) => store.delete(trackId));
}

export async function clearAllCachedLyrics(): Promise<void> {
  await withStore("readwrite", (store) => store.clear());
}
