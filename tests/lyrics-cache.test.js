import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { createFakeIndexedDB } from "./helpers/fake-indexeddb.js";

/**
 * The local lyric cache, executed.
 *
 * This is the store an offline replay reads from, so the two things that matter
 * are: a cached payload comes back intact after the network is gone, and a
 * download that is deleted takes its cached lyrics with it. The rest pins the
 * atomic merge the two fetch effects rely on.
 *
 * happy-dom has no IndexedDB, so a small in-memory stand-in (tests/helpers)
 * backs the real cache module — the cache's own transaction and merge code is
 * what runs, not a reimplementation.
 */

// The DOM has to exist at module scope: `src/store/player.ts` reads
// `localStorage` while it is evaluated, and the download-sync component pulls
// that store in.
const win = new Window({ url: "https://example.test/" });
globalThis.window = win;
globalThis.document = win.document;
globalThis.navigator = win.navigator;
globalThis.location = win.location;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.Audio = win.Audio;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Element = win.Element;
globalThis.Node = win.Node;
globalThis.Event = win.Event;
globalThis.MouseEvent = win.MouseEvent;
globalThis.getComputedStyle = win.getComputedStyle.bind(win);
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(0), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
win.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
});
globalThis.matchMedia = win.matchMedia;

// --- The seams `LyricsDownloadSync` reads through -------------------------
let currentRecords = [];
let lyricsImpl = () => Promise.resolve({ lines: [], synced: true });
let wordsImpl = () => Promise.resolve({ words: [] });

mock.module("@/hooks/useNativeDownloads", () => ({
  // The project's own web default: an unrelated file that picks this up behaves
  // exactly as it would with the real hook on the web.
  useNativeDownloads: () => ({
    platform: "web",
    records: currentRecords,
    storage: null,
    ready: true,
    refresh() {},
  }),
  useNativeDownloadRecord: () => ({
    platform: "web",
    record: null,
    refresh() {},
  }),
}));

mock.module("@/convex/_generated/api", () => {
  const cache = new Map();
  const module = new Proxy(
    {},
    {
      get: (_t, moduleName) => {
        if (typeof moduleName !== "string") return undefined;
        if (!cache.has(moduleName)) {
          cache.set(
            moduleName,
            new Proxy(
              {},
              {
                get: (_t2, fnName) => {
                  const key = `${moduleName}.${fnName}`;
                  if (!cache.has(key)) cache.set(key, key);
                  return cache.get(key);
                },
              },
            ),
          );
        }
        return cache.get(moduleName);
      },
    },
  );
  return { api: module };
});

mock.module("convex/react", () => ({
  useAction: (ref) => {
    if (ref === "lyrics.fetchLyrics") return (args) => lyricsImpl(args);
    if (ref === "wordLyrics.fetchWordLyrics") return (args) => wordsImpl(args);
    // Benign for any other file that inherits this global mock.
    return () => Promise.resolve(null);
  },
  useQuery: () => undefined,
  useMutation: () => () => Promise.resolve(null),
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
  usePaginatedQuery: () => ({ results: [], status: "Success", loadMore() {} }),
  ConvexProvider: ({ children }) => children,
  ConvexReactClient: class {},
}));

let cache;
let LyricsDownloadSync;

const LINES = [{ t: 12, text: "hello" }];
const WORDS = [
  { t: 12, end: 13, text: "hello", words: [{ t: 12, d: 1, w: "hello" }] },
];

function completed(trackId, title = "Song", artist = "Artist") {
  return {
    trackId,
    status: "completed",
    metadata: { title, artist, durationMs: 200000 },
  };
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
}

function mountSync() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(LyricsDownloadSync));
  });
  return {
    root,
    destroy() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

beforeEach(() => {
  globalThis.indexedDB = createFakeIndexedDB();
  currentRecords = [];
  lyricsImpl = (args) => {
    void args;
    return Promise.resolve({ lines: LINES, synced: true });
  };
  wordsImpl = (args) => {
    void args;
    return Promise.resolve({ words: WORDS });
  };
});

afterEach(() => {
  delete globalThis.indexedDB;
});

describe("lyrics cache — offline fallback", () => {
  test("a cached payload is readable back, the way the offline path reads it", async () => {
    await cache.cacheLyrics("t1", { lines: LINES, synced: true });
    const got = await cache.readCachedLyrics("t1");

    expect(got).not.toBeNull();
    expect(got.lines).toEqual(LINES);
    expect(got.synced).toBe(true);
    expect(typeof got.cachedAt).toBe("number");
  });

  test("word timings survive alongside the per-line lyrics", async () => {
    await cache.cacheLyrics("t1", { lines: LINES, synced: true });
    await cache.cacheLyrics("t1", { wordLines: WORDS });

    const got = await cache.readCachedLyrics("t1");
    expect(got.lines).toEqual(LINES);
    expect(got.wordLines).toEqual(WORDS);
  });

  test("a track that was never cached reads as null, not an empty payload", async () => {
    expect(await cache.readCachedLyrics("never-cached")).toBeNull();
  });

  test("without IndexedDB the cache is a no-op, never a crash", async () => {
    // Private mode / quota / older browser. The offline path must see "nothing
    // cached" rather than a thrown error.
    delete globalThis.indexedDB;
    await expect(
      cache.cacheLyrics("t1", { lines: LINES, synced: true }),
    ).resolves.toBeUndefined();
    await expect(cache.readCachedLyrics("t1")).resolves.toBeNull();
  });
});

describe("lyrics cache — the two fetch effects merge instead of racing", () => {
  test("concurrent line and word writes keep both halves", async () => {
    await Promise.all([
      cache.cacheLyrics("t1", { lines: LINES, synced: true }),
      cache.cacheLyrics("t1", { wordLines: WORDS }),
    ]);

    const got = await cache.readCachedLyrics("t1");
    expect(got.lines).toEqual(LINES);
    expect(got.wordLines).toEqual(WORDS);
  });

  test("an explicit null clears only that half", async () => {
    await cache.cacheLyrics("t1", { lines: LINES, synced: true });
    await cache.cacheLyrics("t1", { wordLines: WORDS });

    await cache.cacheLyrics("t1", { lines: null });

    const got = await cache.readCachedLyrics("t1");
    expect(got.lines).toBeNull();
    expect(got.wordLines).toEqual(WORDS);
  });
});

describe("lyrics cache — clearing on download removal", () => {
  test("clearing one track leaves the others untouched", async () => {
    await cache.cacheLyrics("t1", { lines: LINES, synced: true });
    await cache.cacheLyrics("t2", { lines: LINES, synced: true });

    await cache.clearCachedLyrics("t1");

    expect(await cache.readCachedLyrics("t1")).toBeNull();
    expect(await cache.readCachedLyrics("t2")).not.toBeNull();
  });

  test("clearing a track that is not cached does nothing", async () => {
    await cache.cacheLyrics("t1", { lines: LINES, synced: true });
    await expect(cache.clearCachedLyrics("never-cached")).resolves.toBeUndefined();
    expect(await cache.readCachedLyrics("t1")).not.toBeNull();
  });

  test("clearAllCachedLyrics empties the store", async () => {
    await cache.cacheLyrics("t1", { lines: LINES, synced: true });
    await cache.cacheLyrics("t2", { lines: LINES, synced: true });

    await cache.clearAllCachedLyrics();

    expect(await cache.readCachedLyrics("t1")).toBeNull();
    expect(await cache.readCachedLyrics("t2")).toBeNull();
  });

  test("a completed download is cached, and removed when it disappears", async () => {
    currentRecords = [completed("t1")];
    const mounted = mountSync();
    await settle();

    // The finished download's lyrics were fetched and stored.
    const cached = await cache.readCachedLyrics("t1");
    expect(cached).not.toBeNull();
    expect(cached.lines).toEqual(LINES);
    expect(cached.wordLines).toEqual(WORDS);

    // The download is removed from the queue; the next poll must drop its cache.
    currentRecords = [];
    act(() => {
      mounted.root.render(React.createElement(LyricsDownloadSync));
    });
    await settle();

    expect(await cache.readCachedLyrics("t1")).toBeNull();
    mounted.destroy();
  });

  test("removing one download does not clear a track still in the queue", async () => {
    currentRecords = [completed("t1"), completed("t2")];
    const mounted = mountSync();
    await settle();

    expect(await cache.readCachedLyrics("t1")).not.toBeNull();
    expect(await cache.readCachedLyrics("t2")).not.toBeNull();

    currentRecords = [completed("t1")];
    act(() => {
      mounted.root.render(React.createElement(LyricsDownloadSync));
    });
    await settle();

    expect(await cache.readCachedLyrics("t2")).toBeNull();
    expect(await cache.readCachedLyrics("t1")).not.toBeNull();
    mounted.destroy();
  });
});

// Last, because the `await` suspends module evaluation: nothing that registers
// tests may come after these lines.
cache = await import("../src/lib/lyricsCache.ts");
({ LyricsDownloadSync } = await import(
  "../src/components/player/LyricsDownloadSync.tsx"
));
