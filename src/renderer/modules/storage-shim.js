'use strict';

(() => {
  const DB_NAME = 'riff_storage_db';
  const STORE_NAME = 'kv';
  const DB_VERSION = 1;
  const MIGRATION_KEY = '__riff_idb_migrated_v1';
  const STORAGE_TS_KEY = '__riff_storage_ts';
  const CRITICAL_SYNC_KEYS = new Set([
    'devsize_playlists',
    'devsize_favorites',
    'riff_playlist_folders',
    'riff_pinned_playlists',
    'riff_pinned_tracks',
    'riff_sidebar_pinned_tracks',
    'riff_sidebar_library_tracks'
  ]);

  let initPromise = null;
  let db = null;
  const mem = new Map();
  let pendingOps = [];
  let flushScheduled = false;
  let activeFlushPromise = Promise.resolve();

  function buildDiskObjectFromMem() {
    const obj = {};
    for (const [k, v] of mem.entries()) {
      if (!k || k === 'undefined' || k === 'null') continue;
      obj[k] = v;
    }
    window.__RIFF_STORAGE_MAP__ = obj;
    return obj;
  }

  function syncDiskBatch() {
    try {
      if (window.electronAPI && typeof window.electronAPI.storageSaveBatch === 'function') {
        window.electronAPI.storageSaveBatch(buildDiskObjectFromMem());
      }
    } catch (_) {}
  }

  function syncDiskImmediate() {
    try {
      if (window.electronAPI && typeof window.electronAPI.storageSaveSync === 'function') {
        window.electronAPI.storageSaveSync(buildDiskObjectFromMem());
      }
    } catch (_) {}
  }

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

  function enqueueOp(op) {
    if (op.type === 'clear') {
      pendingOps = [op];
    } else {
      pendingOps.push(op);
    }
    if (!flushScheduled) {
      flushScheduled = true;
      queueMicrotask(drainQueue);
    }
  }

  function drainQueue() {
    flushScheduled = false;
    syncDiskBatch();
    if (!db || pendingOps.length === 0) return activeFlushPromise;
    const batch = pendingOps;
    pendingOps = [];
    activeFlushPromise = activeFlushPromise.then(() => new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (let i = 0; i < batch.length; i++) {
          const op = batch[i];
          if (op.type === 'set') {
            store.put(op.value, op.key);
          } else if (op.type === 'remove') {
            store.delete(op.key);
          } else if (op.type === 'clear') {
            store.clear();
            store.put('1', MIGRATION_KEY);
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

  function flushIdbStorage() {
    syncDiskImmediate();
    if (pendingOps.length > 0) {
      return drainQueue().then(() => (pendingOps.length > 0 ? flushIdbStorage() : undefined));
    }
    return activeFlushPromise;
  }

  function installLocalStorageProxy() {
    const touchTs = () => {
      const ts = String(Date.now());
      mem.set(STORAGE_TS_KEY, ts);
      pendingOps.push({ type: 'set', key: STORAGE_TS_KEY, value: ts });
    };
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
        touchTs();
        enqueueOp({ type: 'set', key: k, value: v });
        if (CRITICAL_SYNC_KEYS.has(k)) {
          syncDiskImmediate();
        }
      },
      removeItem(key) {
        const k = String(key);
        if (!mem.has(k)) return;
        mem.delete(k);
        touchTs();
        enqueueOp({ type: 'remove', key: k });
        if (CRITICAL_SYNC_KEYS.has(k)) {
          syncDiskImmediate();
        }
      },
      clear() {
        mem.clear();
        mem.set(MIGRATION_KEY, '1');
        touchTs();
        enqueueOp({ type: 'clear' });
        syncDiskImmediate();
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
          merged.set(STORAGE_TS_KEY, String(Date.now()));
          await writeBatchToDb(db, merged);
          mem.clear();
          for (const [k, v] of merged.entries()) {
            mem.set(k, v);
          }
          syncDiskImmediate();
        } else {
          let diskSync = null;
          try {
            if (window.electronAPI && typeof window.electronAPI.storageInitSync === 'function') {
              diskSync = window.electronAPI.storageInitSync();
            }
          } catch (_) {}
          if (diskSync && typeof diskSync === 'object' && !Array.isArray(diskSync)) {
            const diskTs = Number(diskSync[STORAGE_TS_KEY] || 0);
            const idbTs = Number(mem.get(STORAGE_TS_KEY) || 0);
            let updatedFromDisk = false;
            if (diskTs > 0 && diskTs >= idbTs) {
              for (const [k, rawVal] of Object.entries(diskSync)) {
                if (!k || k === 'undefined' || k === 'null') continue;
                if (rawVal === undefined || rawVal === null) continue;
                const strVal = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
                if (mem.get(k) !== strVal) {
                  mem.set(k, strVal);
                  updatedFromDisk = true;
                }
              }
            } else {
              for (const [k, rawVal] of Object.entries(diskSync)) {
                if (!k || k === 'undefined' || k === 'null') continue;
                if (rawVal === undefined || rawVal === null) continue;
                if (!mem.has(k)) {
                  const strVal = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
                  mem.set(k, strVal);
                  updatedFromDisk = true;
                }
              }
            }
            if (updatedFromDisk) {
              await writeBatchToDb(db, mem);
            }
          }
          syncDiskImmediate();
        }

        installLocalStorageProxy();
        buildDiskObjectFromMem();
        window.__riffIdbShimActive = true;
        window.__riffStorageDaemonAttached = true;
        window.__riffFlushIdbStorage = flushIdbStorage;
        window.flushAsync = () => { syncDiskBatch(); };
        window.flushSync = () => { flushIdbStorage(); };

        window.addEventListener('beforeunload', () => { flushIdbStorage(); });
        window.addEventListener('pagehide', () => { flushIdbStorage(); });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') flushIdbStorage();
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
