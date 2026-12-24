'use strict';

(() => {
  const DB_NAME = 'riff_storage_db';
  const STORE_NAME = 'kv';
  const DB_VERSION = 1;
  const MIGRATION_KEY = '__riff_idb_migrated_v1';

  let initPromise = null;
  let db = null;
  const mem = new Map();
  let pendingOps = new Map();
  let clearPending = false;
  let flushTimer = null;
  let activeFlushPromise = Promise.resolve();

  function isEmptyDefault(val) {
    if (val === undefined || val === null) return true;
    const s = String(val).trim();
    return s === '' || s === '[]' || s === '{}' || s === 'null';
  }

  function snapshotNativeStorage(nativeStorage) {
    const snap = new Map();
    if (!nativeStorage) return snap;
    try {
      const len = nativeStorage.length;
      for (let i = 0; i < len; i++) {
        const k = nativeStorage.key(i);
        if (k !== null && k !== undefined) {
          const v = nativeStorage.getItem(k);
          if (v !== null && v !== undefined) snap.set(String(k), String(v));
        }
      }
    } catch (_) {}
    return snap;
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      let req;
      try {
        req = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const upgradeDb = req.result;
        if (!upgradeDb.objectStoreNames.contains(STORE_NAME)) {
          upgradeDb.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
  }

  function readAllFromDb(database) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();
      let keys = [];
      let vals = [];
      keysReq.onsuccess = () => { keys = keysReq.result || []; };
      valsReq.onsuccess = () => { vals = valsReq.result || []; };
      tx.oncomplete = () => {
        const out = new Map();
        for (let i = 0; i < keys.length; i++) {
          const v = vals[i];
          if (v !== undefined && v !== null) {
            out.set(String(keys[i]), String(v));
          }
        }
        resolve(out);
      };
      tx.onerror = () => reject(tx.error || new Error('IndexedDB read failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB read aborted'));
    });
  }

  function writeBatchToDb(database, map) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [k, v] of map.entries()) {
        store.put(v, k);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
    });
  }

  const CRITICAL_FLUSH_KEYS = new Set(['devsize_favorites', 'devsize_playlists', 'riff_track_stats']);

  function enqueueOp(op) {
    if (op.type === 'clear') {
      clearPending = true;
      pendingOps.clear();
    } else {
      pendingOps.set(op.key, op);
    }
    if (op.type !== 'clear' && CRITICAL_FLUSH_KEYS.has(op.key)) {
      drainQueue();
      return;
    }
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        drainQueue();
      }, 120);
    }
  }

  function drainQueue() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!db || (!clearPending && pendingOps.size === 0)) return activeFlushPromise;
    const doClear = clearPending;
    clearPending = false;
    const batch = pendingOps;
    pendingOps = new Map();
    activeFlushPromise = activeFlushPromise.then(() => new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        if (doClear) {
          store.clear();
          store.put('1', MIGRATION_KEY);
        }
        for (const op of batch.values()) {
          if (op.type === 'set') {
            store.put(op.value, op.key);
          } else if (op.type === 'remove') {
            store.delete(op.key);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch (_) {
        resolve();
      }
    }));
    return activeFlushPromise;
  }

  function mirrorToDiskSync() {
    try {
      if (window.electronAPI && typeof window.electronAPI.storageSaveSync === 'function' && mem.size > 0) {
        const snap = {};
        for (const [k, v] of mem.entries()) {
          if (k && k !== MIGRATION_KEY) snap[k] = v;
        }
        window.electronAPI.storageSaveSync(snap);
      }
    } catch (_) {}
  }

  function flushIdbStorage(syncDisk = false) {
    if (syncDisk) mirrorToDiskSync();
    if (clearPending || pendingOps.size > 0) {
      return drainQueue().then(() => ((clearPending || pendingOps.size > 0) ? flushIdbStorage(false) : undefined));
    }
    return activeFlushPromise;
  }

  function installLocalStorageProxy() {
    const storageApi = {
      getItem(key) {
        const k = String(key);
        return mem.has(k) ? mem.get(k) : null;
      },
      setItem(key, value) {
        const k = String(key);
        const v = String(value);
        if (mem.get(k) === v) return;
        mem.set(k, v);
        enqueueOp({ type: 'set', key: k, value: v });
      },
      removeItem(key) {
        const k = String(key);
        if (!mem.has(k)) return;
        mem.delete(k);
        enqueueOp({ type: 'remove', key: k });
      },
      clear() {
        mem.clear();
        mem.set(MIGRATION_KEY, '1');
        enqueueOp({ type: 'clear' });
      },
      key(index) {
        const idx = Number(index);
        if (!Number.isFinite(idx) || idx < 0) return null;
        const i = Math.floor(idx);
        if (i >= mem.size) return null;
        let n = 0;
        for (const k of mem.keys()) {
          if (n === i) return k;
          n++;
        }
        return null;
      }
    };

    const proxy = new Proxy({}, {
      get(target, prop, receiver) {
        if (prop === 'length') return mem.size;
        if (prop === 'getItem') return storageApi.getItem;
        if (prop === 'setItem') return storageApi.setItem;
        if (prop === 'removeItem') return storageApi.removeItem;
        if (prop === 'clear') return storageApi.clear;
        if (prop === 'key') return storageApi.key;
        if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
        if (prop in Object.prototype) return Reflect.get(target, prop, receiver);
        return mem.has(prop) ? mem.get(prop) : undefined;
      },
      set(target, prop, value) {
        if (typeof prop === 'symbol') return Reflect.set(target, prop, value);
        if (prop === 'length' || prop === 'getItem' || prop === 'setItem' || prop === 'removeItem' || prop === 'clear' || prop === 'key') {
          return false;
        }
        storageApi.setItem(prop, value);
        return true;
      },
      deleteProperty(target, prop) {
        if (typeof prop === 'symbol') return Reflect.deleteProperty(target, prop);
        storageApi.removeItem(prop);
        return true;
      },
      has(target, prop) {
        if (typeof prop === 'symbol') return Reflect.has(target, prop);
        if (prop === 'length' || prop === 'getItem' || prop === 'setItem' || prop === 'removeItem' || prop === 'clear' || prop === 'key') {
          return true;
        }
        return mem.has(prop) || (prop in Object.prototype);
      },
      ownKeys() {
        return Array.from(mem.keys());
      },
      getOwnPropertyDescriptor(target, prop) {
        if (typeof prop === 'string' && mem.has(prop)) {
          return {
            value: mem.get(prop),
            writable: true,
            enumerable: true,
            configurable: true
          };
        }
        return undefined;
      }
    });

    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      enumerable: true,
      get() {
        return proxy;
      }
    });
  }

  function initStorageShim() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const nativeStorage = window.localStorage;
      const nativeSnapshot = snapshotNativeStorage(nativeStorage);

      try {
        db = await openDb();
        const existing = await readAllFromDb(db);
        mem.clear();
        for (const [k, v] of existing.entries()) {
          mem.set(k, v);
        }

        if (mem.get(MIGRATION_KEY) !== '1') {
          let legacyJson = null;
          try {
            if (window.electronAPI && typeof window.electronAPI.readLegacyStorageJson === 'function') {
              legacyJson = await window.electronAPI.readLegacyStorageJson();
            }
          } catch (_) {
            legacyJson = null;
          }

          const merged = new Map();
          if (legacyJson && typeof legacyJson === 'object' && !Array.isArray(legacyJson)) {
            for (const [k, rawVal] of Object.entries(legacyJson)) {
              if (!k || k === 'undefined' || k === 'null') continue;
              if (rawVal === undefined || rawVal === null) continue;
              const strVal = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
              merged.set(k, strVal);
            }
          }

          for (const [k, nativeVal] of nativeSnapshot.entries()) {
            if (!k || k === 'undefined' || k === 'null') continue;
            if (nativeVal === '') continue;
            const existingVal = merged.get(k);
            const existingPopulated = existingVal !== undefined && !isEmptyDefault(existingVal);
            if (existingPopulated && isEmptyDefault(nativeVal)) continue;
            merged.set(k, nativeVal);
          }

          for (const [k, idbVal] of mem.entries()) {
            if (!k || k === MIGRATION_KEY || k === 'undefined' || k === 'null') continue;
            const existingVal = merged.get(k);
            if (existingVal === undefined || (isEmptyDefault(existingVal) && !isEmptyDefault(idbVal))) {
              merged.set(k, idbVal);
            }
          }

          merged.set(MIGRATION_KEY, '1');
          await writeBatchToDb(db, merged);
          mem.clear();
          for (const [k, v] of merged.entries()) {
            mem.set(k, v);
          }
        }

        installLocalStorageProxy();
        window.__riffIdbShimActive = true;
        window.__riffStorageDaemonAttached = true;
        window.__riffFlushIdbStorage = flushIdbStorage;
        window.flushAsync = () => { flushIdbStorage(false); };
        window.flushSync = () => { flushIdbStorage(true); };

        window.addEventListener('beforeunload', () => { flushIdbStorage(true); });
        window.addEventListener('pagehide', () => { flushIdbStorage(true); });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') flushIdbStorage(true);
        });

        return true;
      } catch (_) {
        db = null;
        window.__riffIdbShimActive = false;
        window.__riffStorageDaemonAttached = true;
        return false;
      }
    })();
    return initPromise;
  }

  window.initStorageShim = initStorageShim;
})();
