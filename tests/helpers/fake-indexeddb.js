/**
 * A minimal in-memory IndexedDB for tests.
 *
 * happy-dom (20.x) does not implement IndexedDB, so anything that stores data
 * through it is untestable in the default suite. This stand-in covers the exact
 * surface `src/lib/lyricsCache.ts` uses — open with an upgrade hook, one object
 * store, and transactions over that store — and nothing else.
 *
 * Transactions are SERIALISED per database, like the real thing, so a
 * read-modify-write inside one transaction still sees the previous writer's
 * commit. That is what lets a test prove the cache merges rather than races.
 *
 * Everything settles on microtasks, so a test can `await` the promise the
 * cache returns and know the write is done.
 */

function request() {
  return { result: undefined, error: null, onsuccess: null, onerror: null };
}

function makeTx(entry) {
  const tx = {
    oncomplete: null,
    onerror: null,
    onabort: null,
    error: null,
    _ops: [],
    _closed: false,
  };

  const enqueue = (fn) => {
    const req = request();
    tx._ops.push({ req, fn });
    return req;
  };

  tx.objectStore = () => ({
    get(key) {
      return enqueue(() => entry.data.get(key));
    },
    put(value) {
      const key = entry.keyPath ? value?.[entry.keyPath] : value?.key;
      return enqueue(() => {
        entry.data.set(key, value);
        return value;
      });
    },
    delete(key) {
      return enqueue(() => {
        entry.data.delete(key);
        return undefined;
      });
    },
    clear() {
      return enqueue(() => {
        entry.data.clear();
        return undefined;
      });
    },
  });

  return tx;
}

function runTx(tx, done) {
  const step = () => {
    if (tx._closed) return;
    const op = tx._ops.shift();
    if (!op) {
      tx._closed = true;
      queueMicrotask(() => {
        tx.oncomplete?.({ target: tx });
        done();
      });
      return;
    }
    queueMicrotask(() => {
      try {
        op.req.result = op.fn();
        op.req.onsuccess?.({ target: op.req });
        step();
      } catch (err) {
        tx._closed = true;
        tx.error = err;
        queueMicrotask(() => {
          tx.onerror?.({ target: tx });
          tx.onabort?.({ target: tx });
          done();
        });
      }
    });
  };
  step();
}

function pump(rec) {
  if (rec.running) return;
  const tx = rec.queue.shift();
  if (!tx) return;
  rec.running = true;
  runTx(tx, () => {
    rec.running = false;
    pump(rec);
  });
}

function schedulePump(rec) {
  if (rec.running || rec.scheduled) return;
  rec.scheduled = true;
  queueMicrotask(() => {
    rec.scheduled = false;
    pump(rec);
  });
}

function makeDb(rec) {
  return {
    objectStoreNames: {
      contains: (name) => rec.stores.has(name),
    },
    createObjectStore(name, options = {}) {
      let entry = rec.stores.get(name);
      if (!entry) {
        entry = { keyPath: options.keyPath ?? null, data: new Map() };
        rec.stores.set(name, entry);
      }
      return entry;
    },
    transaction(name) {
      const entry = rec.stores.get(name);
      if (!entry) throw new Error(`fake-indexeddb: unknown store "${name}"`);
      const tx = makeTx(entry);
      rec.queue.push(tx);
      schedulePump(rec);
      return tx;
    },
    close() {},
  };
}

export function createFakeIndexedDB() {
  /** name -> { version, stores: Map<string, { keyPath, data }>, queue, running } */
  const databases = new Map();

  return {
    open(name, version = 1) {
      const req = request();
      queueMicrotask(() => {
        let rec = databases.get(name);
        const isNew = !rec;
        if (!rec) {
          rec = {
            version,
            stores: new Map(),
            queue: [],
            running: false,
            scheduled: false,
          };
          databases.set(name, rec);
        }
        req.result = makeDb(rec);
        try {
          if (isNew) req.onupgradeneeded?.({ target: req });
          req.onsuccess?.({ target: req });
        } catch (err) {
          req.error = err;
          req.onerror?.({ target: req });
        }
      });
      return req;
    },
  };
}
