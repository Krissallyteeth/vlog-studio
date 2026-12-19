import { now } from '../lib/ids.js';

/*
 * 小红书 performance data lives in its own IndexedDB database, separate from the planning
 * database ("vlog-studio"), so the planning schema stays untouched (older app versions can still
 * open it). Every local write of a post / income record / setting also records an outbox entry in
 * the same transaction; the sync engine uploads those when signed in (xhs/sync-xhs.js).
 * Screenshot blobs have an independent, digest-verified sync path in shot-sync.js.
 */

const DB_NAME = 'vlog-studio-xhs';
const DB_VERSION = 2; // v2: outbox
export const STORES = ['posts', 'income', 'shots', 'meta'];
const KIND = { posts: 'post', income: 'income', meta: 'meta' };
/** Meta keys starting with "local:" are device-only (sync cursors, markers). */
export const isLocalKey = (key) => String(key).startsWith('local:');

let dbPromise = null;

export function openXhsDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: name === 'meta' ? 'key' : 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

async function run(names, mode, work) {
  const db = await openXhsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([names].flat(), mode);
    let result;
    tx.oncomplete = () => resolve(result);
    // A deliberate stale-write abort can fire request errors before onabort, with tx.error still null.
    tx.onerror = () => { if (tx.error) reject(tx.error); };
    tx.onabort = () => reject(tx.error ?? new Error('aborted'));
    const stores = [names].flat().map((n) => tx.objectStore(n));
    const req = work(Array.isArray(names) ? stores : stores[0]);
    if (req) req.onsuccess = () => (result = req.result);
  });
}

const idOf = (store, rec) => (store === 'meta' ? rec.key : rec.id);
const queued = (store, id) => KIND[store] && !(store === 'meta' && isLocalKey(id));
const entry = (store, id, deleted, at) => ({ key: `${KIND[store]}:${id}`, kind: KIND[store], id, deleted, at });

export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
export const listShotKeys = () => run('shots', 'readonly', (s) => s.getAllKeys());
export const getOne = (store, id) => run(store, 'readonly', (s) => s.get(id));

// Store a checkpoint and its local images together, or leave both untouched.
export async function putCheckpoint(post, shots, expectedStamp) {
  await run(['posts', 'shots', 'outbox'], 'readwrite', ([posts, images, outbox]) => {
    posts.get(post.id).onsuccess = ({ target }) => {
      if (!target.result || target.result.updatedAt !== expectedStamp) return posts.transaction.abort();
      for (const shot of shots) images.put(shot);
      posts.put(post);
      outbox.put(entry('posts', post.id, false, now()));
    };
  });
}

/** Local write: records + outbox entries in one transaction. */
export const putMany = (store, list, expectedStamps) =>
  run(KIND[store] ? [store, 'outbox'] : store, 'readwrite', (stores) => {
    const [s, o] = Array.isArray(stores) ? stores : [stores];
    const at = now();
    for (const x of list) {
      const id = idOf(store, x);
      if (expectedStamps?.has(id)) {
        s.get(id).onsuccess = (e) => {
          if (e.target.result?.updatedAt !== expectedStamps.get(id)) s.transaction.abort();
        };
      }
      s.put(x);
      if (o && queued(store, id)) o.put(entry(store, id, false, at));
    }
  });

export const deleteOne = (store, id, expectedStamp) =>
  run(KIND[store] ? [store, 'outbox'] : store, 'readwrite', (stores) => {
    const [s, o] = Array.isArray(stores) ? stores : [stores];
    if (expectedStamp !== undefined) {
      s.get(id).onsuccess = e => {
        if (e.target.result?.updatedAt !== expectedStamp) s.transaction.abort();
      };
    }
    s.delete(id);
    if (o && queued(store, id)) o.put(entry(store, id, true, now()));
  });

export async function getMetaValue(key) {
  return (await getOne('meta', key))?.value;
}
export const setMetaValue = (key, value) => putMany('meta', [{ key, value, updatedAt: Date.now() }]);

/** Replaces whole stores (restore / delete-all); removed records are queued as deletions. */
export const replaceStores = (data, { restoreMode } = {}) => {
  const names = Object.keys(data);
  const synced = names.filter((n) => KIND[n]);
  return run([...names, ...(synced.length ? ['outbox'] : [])], 'readwrite', (stores) => {
    const o = synced.length ? stores.at(-1) : null;
    const at = now();
    names.forEach((name, i) => {
      const s = stores[i];
      if (name === 'shots' && restoreMode) {
        for (const shot of data.shots) {
          s.get(shot.id).onsuccess = (event) => {
            if (!event.target.result?.blob && shot.blob) s.put(shot);
          };
        }
        return;
      }
      const keep = new Set(data[name].map((x) => idOf(name, x)));
      const fill = (removeIds = [], records = data[name]) => {
        if (!restoreMode) s.clear();
        else for (const id of removeIds) s.delete(id);
        for (const x of records) {
          s.put(x);
          if (o && queued(name, idOf(name, x))) o.put(entry(name, idOf(name, x), false, at));
        }
      };
      if (!o || !KIND[name]) return fill();
      s.getAllKeys().onsuccess = (e) => {
        const keys = e.target.result;
        const removed = restoreMode === 'merge' ? [] : keys.filter((id) => !keep.has(id) && queued(name, id));
        for (const id of removed) o.put(entry(name, id, true, at));
        if (restoreMode === 'merge' && name === 'meta' && keys.includes('baselines')) {
          s.get('baselines').onsuccess = (event) => {
            const existing = event.target.result?.value;
            const incoming = Array.isArray(existing) && existing.length
              ? data.meta.filter((m) => m.key !== 'baselines' && m.key !== 'activeBaseline') : data.meta;
            fill(removed, incoming);
          };
          return;
        }
        fill(removed);
      };
    });
  });
};

// ── Sync helpers (used by xhs/sync-xhs.js only) ──────────
export const getOutbox = () => run('outbox', 'readonly', (s) => s.getAll());
/** Removes uploaded entries, but keeps any re-queued (newer `at`) while the upload ran. */
export const ackOutbox = (entries) =>
  run('outbox', 'readwrite', (o) => {
    for (const en of entries) {
      o.get(en.key).onsuccess = (e) => {
        if (e.target.result?.at === en.at) o.delete(en.key);
      };
    }
  });
/** Queues every synced record (first sign-in on this device). */
export const queueAllXhs = () =>
  run(['posts', 'income', 'meta', 'outbox'], 'readwrite', ([p, i, m, o]) => {
    const at = now();
    p.getAllKeys().onsuccess = (e) => e.target.result.forEach((id) => o.put(entry('posts', id, false, at)));
    i.getAllKeys().onsuccess = (e) => e.target.result.forEach((id) => o.put(entry('income', id, false, at)));
    m.getAllKeys().onsuccess = (e) => e.target.result.filter((k) => !isLocalKey(k)).forEach((id) => o.put(entry('meta', id, false, at)));
  });
/** Changes that came from the server: written WITHOUT queueing them back. */
export const applyRemoteXhs = ({ put = {}, remove = {} }) => {
  const names = [...new Set([...Object.keys(put), ...Object.keys(remove)])];
  if (!names.length) return Promise.resolve();
  return run(names, 'readwrite', (stores) => {
    names.forEach((n, i) => {
      for (const x of put[n] ?? []) stores[i].put(x);
      for (const id of remove[n] ?? []) stores[i].delete(id);
    });
  });
};

export async function closeXhsDB() {
  if (!dbPromise) return;
  (await dbPromise.catch(() => null))?.close();
  dbPromise = null;
}

export const hypothesisRecords = () => run('meta', 'readonly', s =>
  s.getAll(IDBKeyRange.bound('hypothesis:', 'hypothesis:\uffff')));

export const ideaRecords = () => run('meta', 'readonly', s =>
  s.getAll(IDBKeyRange.bound('idea:', 'idea:\uffff')));

// A separate synced meta record per recommendation avoids replacing unrelated trials.
const trialPrefix = 'trial:';
export const listTrials = () => run('meta', 'readonly', (s) =>
  s.getAll(IDBKeyRange.bound(trialPrefix, trialPrefix + '\uffff'))).then((rows) => rows.map((row) => row.value));

const decisionPrefix = 'ad-decision:';
export const listDecisions = () => run('meta', 'readonly', (s) =>
  s.getAll(IDBKeyRange.bound(decisionPrefix, decisionPrefix + '\uffff'))).then((rows) => rows.map((row) => row.value));
export const writeDecision = (decision) => writeVersioned(decisionPrefix + decision.key, decision, 0);
export const writeTrial = (trial, expectedRevision = 0) => writeVersioned(trialPrefix + trial.sourceId, trial, expectedRevision);

async function writeVersioned(key, value, expectedRevision) {
  const db = await openXhsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['meta', 'outbox'], 'readwrite');
    let saved = false;
    const meta = tx.objectStore('meta');
    meta.get(key).onsuccess = (event) => {
      if ((event.target.result?.value?.revision ?? 0) !== expectedRevision) return;
      const at = now();
      meta.put({ key, value: { ...value, revision: expectedRevision + 1 }, updatedAt: at });
      tx.objectStore('outbox').put(entry('meta', key, false, at));
      saved = true;
    };
    tx.oncomplete = () => resolve(saved);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

// A date change must move the record and queue both sync events atomically.
const followerKey = date => 'follower:' + date;
export const followerRecords = () => run('meta', 'readonly', s =>
  s.getAll(IDBKeyRange.bound(followerKey(''), followerKey('\uffff'))));

export function writeFollowerRecord(previous, next) {
  return run(['meta', 'outbox'], 'readwrite', ([meta, outbox]) => {
    const at = now();
    const check = (key, expected) => {
      meta.get(key).onsuccess = e => {
        if (e.target.result?.updatedAt !== expected) meta.transaction.abort();
      };
    };
    if (previous) {
      const key = followerKey(previous.date);
      check(key, previous.updatedAt);
      if (previous.date !== next?.date) {
        meta.delete(key);
        outbox.put(entry('meta', key, true, at));
      }
    }
    if (next) {
      const key = followerKey(next.date);
      if (next.date !== previous?.date) check(key, undefined);
      meta.put({ key, value: { count: next.count }, updatedAt: at });
      outbox.put(entry('meta', key, false, at));
    }
  });
}
