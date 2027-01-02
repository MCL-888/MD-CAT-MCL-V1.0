import type {
  CatalogManifest,
  ClientFollowUp,
  DiagramCacheStats,
  MasterCatalogIndex,
  PlatePin,
} from '../types/catalog';
import {
  mergeMasterIndexes,
  resolveCatalogAssetUrl,
  resolveCatalogBaseUrl,
  resolveIndexUrl,
  resolveManifestUrl,
  validateMasterIndex,
} from './searchLogic';

const DB_NAME = 'md_catalogos_db';
const DB_VERSION = 3;
const STORE_INDEX = 'indexStore';
const STORE_DIAGRAMS = 'diagramCache';
const STORE_PINS = 'platePins';
const STORE_FOLLOWUPS = 'clientFollowups';
const FOLLOWUPS_FALLBACK_KEY = 'md_catalogos_followups_fallback_v1';
const MASTER_KEY = 'master';

interface CachedDiagramRecord {
  key: string;
  blob: Blob;
  bytes: number;
  lastAccessedAt: number;
}

const MAX_MEMORY_URLS = 280;
const TOUCH_THROTTLE_MS = 60_000;

let dbPromise: Promise<IDBDatabase> | null = null;
const objectUrlMemory = new Map<string, string>();
const lastTouchMemory = new Map<string, number>();
let bytesByKeyCache: Map<string, number> | null = null;
let bytesTotalCache = 0;

function getMemoryUrl(key: string): string | undefined {
  const url = objectUrlMemory.get(key);
  if (!url) return undefined;
  // Move to most-recently-used position
  objectUrlMemory.delete(key);
  objectUrlMemory.set(key, url);
  return url;
}

function setMemoryUrl(key: string, url: string): void {
  const existing = objectUrlMemory.get(key);
  if (existing && existing !== url) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
  }
  objectUrlMemory.delete(key);
  objectUrlMemory.set(key, url);
  while (objectUrlMemory.size > MAX_MEMORY_URLS) {
    const oldestKey = objectUrlMemory.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestUrl = objectUrlMemory.get(oldestKey);
    objectUrlMemory.delete(oldestKey);
    if (oldestUrl) {
      try {
        URL.revokeObjectURL(oldestUrl);
      } catch {
        // ignore
      }
    }
  }
}

function recordCachedBytes(key: string, bytes: number): void {
  if (!bytesByKeyCache) return;
  const prev = bytesByKeyCache.get(key) || 0;
  bytesByKeyCache.set(key, bytes);
  bytesTotalCache += bytes - prev;
}

function removeCachedBytes(key: string): void {
  if (!bytesByKeyCache) return;
  const prev = bytesByKeyCache.get(key);
  if (prev !== undefined) {
    bytesTotalCache = Math.max(0, bytesTotalCache - prev);
    bytesByKeyCache.delete(key);
  }
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_INDEX)) {
        db.createObjectStore(STORE_INDEX);
      }
      if (!db.objectStoreNames.contains(STORE_DIAGRAMS)) {
        const store = db.createObjectStore(STORE_DIAGRAMS, {keyPath: 'key'});
        store.createIndex('lastAccessedAt', 'lastAccessedAt', {unique: false});
      }
      if (!db.objectStoreNames.contains(STORE_PINS)) {
        db.createObjectStore(STORE_PINS);
      }
      if (!db.objectStoreNames.contains(STORE_FOLLOWUPS)) {
        db.createObjectStore(STORE_FOLLOWUPS, {keyPath: 'id'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('No se pudo abrir IndexedDB.'));
  });
  return dbPromise;
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) return null;
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkStoragePersisted(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persisted) return null;
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}

export async function getStoredMasterIndex(): Promise<MasterCatalogIndex | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_INDEX, 'readonly');
      const req = tx.objectStore(STORE_INDEX).get(MASTER_KEY);
      req.onsuccess = () => {
        if (!req.result) {
          resolve(null);
          return;
        }
        try {
          resolve(validateMasterIndex(req.result));
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveMasterIndex(index: MasterCatalogIndex): Promise<MasterCatalogIndex> {
  const validated = validateMasterIndex(index);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_INDEX, 'readwrite');
    tx.objectStore(STORE_INDEX).put(validated, MASTER_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo guardar el índice en IndexedDB.'));
  });
  return validated;
}

async function fetchShardJson(url: string, signal?: AbortSignal): Promise<MasterCatalogIndex> {
  const res = await fetch(url, {cache: 'no-cache', signal});
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} al leer ${url}`);
  }
  const raw = await res.json();
  return validateMasterIndex(raw);
}

async function tryFetchManifest(
  baseUrlOrJsonUrl: string,
  signal?: AbortSignal,
): Promise<CatalogManifest | null> {
  const clean = String(baseUrlOrJsonUrl || '').trim();
  if (/\.json(\?.*)?$/i.test(clean) && !/catalog_manifest\.json/i.test(clean)) {
    return null;
  }
  try {
    const manifestUrl = resolveManifestUrl(baseUrlOrJsonUrl);
    const res = await fetch(manifestUrl, {cache: 'no-cache', signal});
    if (!res.ok) return null;
    const raw = (await res.json()) as Partial<CatalogManifest>;
    if (!raw || !Array.isArray(raw.shards) || raw.shards.length === 0) return null;
    return raw as CatalogManifest;
  } catch {
    return null;
  }
}

export async function fetchAndStoreIndexFromUrl(baseUrlOrJsonUrl: string): Promise<MasterCatalogIndex> {
  const manifest = await tryFetchManifest(baseUrlOrJsonUrl);
  let validated: MasterCatalogIndex;

  if (manifest && manifest.shards.length > 0) {
    const base = resolveCatalogBaseUrl(
      /catalog_manifest\.json/i.test(baseUrlOrJsonUrl)
        ? baseUrlOrJsonUrl.replace(/catalog_manifest\.json.*$/i, '')
        : baseUrlOrJsonUrl,
    );
    const shardPromises = manifest.shards.map((sh) => {
      const shardUrl = `${base}${String(sh.path || '').replace(/^\/+/, '')}`;
      return fetchShardJson(shardUrl);
    });
    const loadedShards = await Promise.all(shardPromises);
    validated = mergeMasterIndexes(loadedShards);
    if (manifest.generatedAt) {
      validated.generatedAt = manifest.generatedAt;
    }
  } else {
    const indexUrl = resolveIndexUrl(baseUrlOrJsonUrl);
    validated = await fetchShardJson(indexUrl);
  }

  await saveMasterIndex(validated);
  return validated;
}

async function deleteCachedKeys(keysToDelete: string[]): Promise<void> {
  if (!keysToDelete.length) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readwrite');
      const store = tx.objectStore(STORE_DIAGRAMS);
      for (const key of keysToDelete) {
        store.delete(key);
        removeCachedBytes(key);
        lastTouchMemory.delete(key);
        const memUrl = objectUrlMemory.get(key);
        if (memUrl) {
          try {
            URL.revokeObjectURL(memUrl);
          } catch {
            // ignore
          }
          objectUrlMemory.delete(key);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-critical cache cleanup
  }
}

async function evictChangedCachedAssets(
  baseUrl: string,
  prev: MasterCatalogIndex,
  next: MasterCatalogIndex,
): Promise<void> {
  const keys = new Set<string>();
  const prevPlates = new Map(prev.plates.map((p) => [p.id, p]));
  for (const np of next.plates) {
    const op = prevPlates.get(np.id);
    if (!op || op.width !== np.width || op.height !== np.height || op.imagePath !== np.imagePath) {
      if (op?.imagePath) keys.add(resolveCatalogAssetUrl(baseUrl, op.imagePath));
      if (np.imagePath) keys.add(resolveCatalogAssetUrl(baseUrl, np.imagePath));
    }
  }
  // Always refresh catalog cover thumbs on manifest update (tiny files) so fixed covers appear immediately
  for (const c of prev.catalogs) {
    if (c.coverPath) keys.add(resolveCatalogAssetUrl(baseUrl, c.coverPath));
  }
  for (const c of next.catalogs) {
    if (c.coverPath) keys.add(resolveCatalogAssetUrl(baseUrl, c.coverPath));
  }
  await deleteCachedKeys(Array.from(keys).filter(Boolean));
}

/**
 * Checks in the background using the tiny catalog_manifest.json (~500 bytes)
 * whether newer catalogs or shards exist on the server before downloading any big JSON.
 */
export async function checkForRemoteIndexUpdate(
  baseUrlOrJsonUrl: string,
  current: MasterCatalogIndex,
): Promise<MasterCatalogIndex | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const manifest = await tryFetchManifest(baseUrlOrJsonUrl, controller.signal);
    if (manifest && manifest.shards.length > 0) {
      const remoteCatalogs = manifest.shards.reduce((s, sh) => s + (sh.catalogCount || 0), 0);
      const remotePlates = manifest.shards.reduce((s, sh) => s + (sh.plateCount || 0), 0);
      const remoteParts = manifest.shards.reduce((s, sh) => s + (sh.partCount || 0), 0);
      const isDifferent =
        (manifest.generatedAt && manifest.generatedAt !== current.generatedAt) ||
        remoteCatalogs !== current.catalogs.length ||
        remotePlates !== current.plates.length ||
        remoteParts !== current.parts.length;
      if (!isDifferent) return null;
      const updated = await fetchAndStoreIndexFromUrl(baseUrlOrJsonUrl);
      await evictChangedCachedAssets(baseUrlOrJsonUrl, current, updated);
      return updated;
    }

    const indexUrl = resolveIndexUrl(baseUrlOrJsonUrl);
    const validated = await fetchShardJson(indexUrl, controller.signal);
    const isDifferent =
      validated.generatedAt !== current.generatedAt ||
      validated.catalogs.length !== current.catalogs.length ||
      validated.plates.length !== current.plates.length ||
      validated.parts.length !== current.parts.length;
    if (!isDifferent) return null;
    await saveMasterIndex(validated);
    await evictChangedCachedAssets(baseUrlOrJsonUrl, current, validated);
    return validated;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cursor-based LRU eviction over the `lastAccessedAt` index.
 * Avoids calling getAll() so all cached Blobs are never loaded into RAM at once.
 */
async function pruneDiagramCacheLru(maxBytes: number): Promise<void> {
  try {
    if (!bytesByKeyCache) {
      await getDiagramCacheStats(Math.round(maxBytes / (1024 * 1024)));
    }
    if (bytesTotalCache <= maxBytes) return;

    const db = await openDb();
    let remainingBytes = bytesTotalCache;

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readwrite');
      const store = tx.objectStore(STORE_DIAGRAMS);
      const idx = store.index('lastAccessedAt');
      const req = idx.openCursor(null, 'next');

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || remainingBytes <= maxBytes) {
          return;
        }
        const rec = cursor.value as CachedDiagramRecord;
        const key = rec.key;
        const sz = rec.bytes || rec.blob?.size || 0;
        cursor.delete();
        remainingBytes = Math.max(0, remainingBytes - sz);
        removeCachedBytes(key);
        lastTouchMemory.delete(key);
        const memUrl = objectUrlMemory.get(key);
        if (memUrl) {
          try {
            URL.revokeObjectURL(memUrl);
          } catch {
            // ignore
          }
          objectUrlMemory.delete(key);
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore pruning errors silently
  }
}

export async function getDiagramCacheStats(maxMb: number): Promise<DiagramCacheStats> {
  const maxBytes = Math.max(10, maxMb) * 1024 * 1024;
  if (bytesByKeyCache) {
    return {count: bytesByKeyCache.size, bytes: bytesTotalCache, maxBytes};
  }
  try {
    const db = await openDb();
    const map = new Map<string, number>();
    let total = 0;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readonly');
      const req = tx.objectStore(STORE_DIAGRAMS).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const rec = cursor.value as CachedDiagramRecord;
        const size = rec?.bytes || 0;
        map.set(rec.key, size);
        total += size;
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
    bytesByKeyCache = map;
    bytesTotalCache = total;
    return {count: map.size, bytes: total, maxBytes};
  } catch {
    return {count: 0, bytes: 0, maxBytes};
  }
}

export async function clearDiagramCache(): Promise<void> {
  for (const url of objectUrlMemory.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  objectUrlMemory.clear();
  lastTouchMemory.clear();
  bytesByKeyCache = new Map();
  bytesTotalCache = 0;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_DIAGRAMS, 'readwrite');
    tx.objectStore(STORE_DIAGRAMS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo limpiar la caché de diagramas.'));
  });
}

export async function getCachedDiagramObjectUrl(
  baseUrl: string,
  imagePath: string,
  maxMb: number,
): Promise<{url: string; fromCache: boolean}> {
  const cacheKey = resolveCatalogAssetUrl(baseUrl, imagePath);
  if (!cacheKey) {
    throw new Error('Ruta de diagrama inválida.');
  }
  const existingMem = getMemoryUrl(cacheKey);
  if (existingMem) {
    void touchDiagramAccess(cacheKey);
    return {url: existingMem, fromCache: true};
  }

  // Try IndexedDB cache first
  try {
    const db = await openDb();
    const record: CachedDiagramRecord | undefined = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readonly');
      const req = tx.objectStore(STORE_DIAGRAMS).get(cacheKey);
      req.onsuccess = () => resolve(req.result as CachedDiagramRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (record?.blob) {
      const objUrl = URL.createObjectURL(record.blob);
      setMemoryUrl(cacheKey, objUrl);
      recordCachedBytes(cacheKey, record.bytes || record.blob.size);
      void touchDiagramAccess(cacheKey);
      return {url: objUrl, fromCache: true};
    }
  } catch {
    // Fall through to network fetch
  }

  // Fetch WebP on demand and cache in IndexedDB with LRU cap
  const res = await fetch(cacheKey);
  if (!res.ok) {
    throw new Error(`No se pudo cargar el diagrama (${res.status}).`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  setMemoryUrl(cacheKey, objUrl);

  try {
    const db = await openDb();
    const now = Date.now();
    const rec: CachedDiagramRecord = {
      key: cacheKey,
      blob,
      bytes: blob.size,
      lastAccessedAt: now,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readwrite');
      tx.objectStore(STORE_DIAGRAMS).put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    lastTouchMemory.set(cacheKey, now);
    recordCachedBytes(cacheKey, blob.size);
    const maxBytes = Math.max(10, maxMb) * 1024 * 1024;
    if (!bytesByKeyCache || bytesTotalCache > maxBytes) {
      await pruneDiagramCacheLru(maxBytes);
    }
  } catch {
    // Non-fatal: still return live object URL
  }

  return {url: objUrl, fromCache: false};
}

async function touchDiagramAccess(key: string): Promise<void> {
  const now = Date.now();
  const prev = lastTouchMemory.get(key) || 0;
  if (now - prev < TOUCH_THROTTLE_MS) return;
  lastTouchMemory.set(key, now);
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readwrite');
      const store = tx.objectStore(STORE_DIAGRAMS);
      const getReq = store.get(key);
      getReq.onsuccess = () => {
        const rec = getReq.result as CachedDiagramRecord | undefined;
        if (rec) {
          rec.lastAccessedAt = now;
          store.put(rec);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function getPlatePins(plateId: string): Promise<PlatePin[]> {
  if (!plateId) return [];
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_PINS, 'readonly');
      const req = tx.objectStore(STORE_PINS).get(plateId);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as PlatePin[]) : []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function savePlatePins(plateId: string, pins: PlatePin[]): Promise<void> {
  if (!plateId) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PINS, 'readwrite');
      const store = tx.objectStore(STORE_PINS);
      if (pins.length === 0) {
        store.delete(plateId);
      } else {
        store.put(pins, plateId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal: pins remain active in session state
  }
}

export async function getAllPlatePins(): Promise<Record<string, PlatePin[]>> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const out: Record<string, PlatePin[]> = {};
      const tx = db.transaction(STORE_PINS, 'readonly');
      const req = tx.objectStore(STORE_PINS).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(out);
          return;
        }
        const key = String(cursor.key);
        if (Array.isArray(cursor.value) && cursor.value.length > 0) {
          out[key] = cursor.value as PlatePin[];
        }
        cursor.continue();
      };
      req.onerror = () => resolve(out);
    });
  } catch {
    return {};
  }
}

export async function saveAllPlatePinsMap(
  pinsByPlate: Record<string, PlatePin[]>,
  mode: 'merge' | 'replace' = 'merge',
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PINS, 'readwrite');
    const store = tx.objectStore(STORE_PINS);
    if (mode === 'replace') {
      store.clear();
    }
    for (const [plateId, pins] of Object.entries(pinsByPlate)) {
      if (plateId && Array.isArray(pins) && pins.length > 0) {
        store.put(pins, plateId);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function readFollowUpsFallback(): ClientFollowUp[] {
  try {
    const raw = localStorage.getItem(FOLLOWUPS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ClientFollowUp[]) : [];
  } catch {
    return [];
  }
}

function writeFollowUpsFallback(list: ClientFollowUp[]): void {
  try {
    localStorage.setItem(FOLLOWUPS_FALLBACK_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export async function listClientFollowUps(): Promise<ClientFollowUp[]> {
  try {
    const db = await openDb();
    const list = await new Promise<ClientFollowUp[]>((resolve, reject) => {
      const tx = db.transaction(STORE_FOLLOWUPS, 'readonly');
      const req = tx.objectStore(STORE_FOLLOWUPS).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as ClientFollowUp[]) : []);
      req.onerror = () => reject(req.error);
    });
    return list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } catch {
    return readFollowUpsFallback().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }
}

export async function saveClientFollowUp(record: ClientFollowUp): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FOLLOWUPS, 'readwrite');
      tx.objectStore(STORE_FOLLOWUPS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const prev = readFollowUpsFallback().filter((f) => f.id !== record.id);
    writeFollowUpsFallback([record, ...prev]);
  }
}

export async function deleteClientFollowUp(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FOLLOWUPS, 'readwrite');
      tx.objectStore(STORE_FOLLOWUPS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeFollowUpsFallback(readFollowUpsFallback().filter((f) => f.id !== id));
  }
}

export async function saveAllClientFollowUps(
  list: ClientFollowUp[],
  mode: 'merge' | 'replace' = 'replace',
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FOLLOWUPS, 'readwrite');
      const store = tx.objectStore(STORE_FOLLOWUPS);
      if (mode === 'replace') store.clear();
      for (const item of list) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeFollowUpsFallback(list);
  }
}

export async function getCachedDiagramKeys(): Promise<Set<string>> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readonly');
      const req = tx.objectStore(STORE_DIAGRAMS).getAllKeys();
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result.map(String) : [];
        resolve(new Set(keys));
      };
      req.onerror = () => resolve(new Set());
    });
  } catch {
    return new Set();
  }
}

/**
 * Returns an object URL from memory or IndexedDB without issuing a network request.
 */
export async function getCachedBlobUrlIfPresent(
  baseUrl: string,
  imagePath: string,
): Promise<string | null> {
  if (!imagePath) return null;
  const cacheKey = resolveCatalogAssetUrl(baseUrl, imagePath);
  if (!cacheKey) return null;
  const mem = getMemoryUrl(cacheKey);
  if (mem) return mem;
  try {
    const db = await openDb();
    const record: CachedDiagramRecord | undefined = await new Promise((resolve) => {
      const tx = db.transaction(STORE_DIAGRAMS, 'readonly');
      const req = tx.objectStore(STORE_DIAGRAMS).get(cacheKey);
      req.onsuccess = () => resolve(req.result as CachedDiagramRecord | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (record?.blob) {
      const objUrl = URL.createObjectURL(record.blob);
      setMemoryUrl(cacheKey, objUrl);
      recordCachedBytes(cacheKey, record.bytes || record.blob.size);
      return objUrl;
    }
    return null;
  } catch {
    return null;
  }
}

export interface PrefetchProgress {
  done: number;
  total: number;
  skipped: number;
  failed: number;
  bytesDownloaded: number;
}

function getAdaptiveConcurrency(requested?: number): number {
  const base = requested || 6;
  try {
    const conn = (navigator as Navigator & {connection?: {effectiveType?: string; saveData?: boolean}}).connection;
    if (!conn) return base;
    if (conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') {
      return Math.min(base, 2);
    }
    if (conn.effectiveType === '3g') {
      return Math.min(base, 3);
    }
  } catch {
    // ignore
  }
  return base;
}

async function fetchBlobWithRetry(
  url: string,
  signal?: AbortSignal,
  maxRetries = 2,
): Promise<Blob | null> {
  let attempt = 0;
  while (attempt <= maxRetries) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const res = await fetch(url, {signal});
      if (res.ok) {
        return await res.blob();
      }
      // Do not retry permanent 404s
      if (res.status === 404) return null;
    } catch (err: any) {
      if (signal?.aborted || err?.name === 'AbortError') throw err;
    }
    attempt += 1;
    if (attempt <= maxRetries) {
      const delayMs = attempt === 1 ? 450 : 1200;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, delayMs);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, {once: true});
      });
    }
  }
  return null;
}

export async function prefetchAllCatalogAssets(
  baseUrl: string,
  assetPaths: string[],
  options: {
    signal?: AbortSignal;
    concurrency?: number;
    onProgress?: (progress: PrefetchProgress) => void;
  } = {},
): Promise<PrefetchProgress & {cancelled: boolean}> {
  const {signal, onProgress} = options;
  const concurrency = getAdaptiveConcurrency(options.concurrency);
  const total = assetPaths.length;
  const cachedKeys = await getCachedDiagramKeys();

  const missing: {relPath: string; key: string}[] = [];
  let skipped = 0;
  for (const relPath of assetPaths) {
    const key = resolveCatalogAssetUrl(baseUrl, relPath);
    if (!key || cachedKeys.has(key)) {
      skipped += 1;
    } else {
      missing.push({relPath, key});
    }
  }

  let done = skipped;
  let failed = 0;
  let bytesDownloaded = 0;
  let cancelled = false;
  let lastEmitTs = 0;

  const emit = (force = false) => {
    const now = performance.now();
    if (!force && now - lastEmitTs < 110 && done < total) return;
    lastEmitTs = now;
    onProgress?.({done, total, skipped, failed, bytesDownloaded});
  };
  emit(true);

  if (missing.length === 0) {
    return {done, total, skipped, failed, bytesDownloaded, cancelled: false};
  }

  const db = await openDb();
  let cursor = 0;

  const worker = async () => {
    while (cursor < missing.length) {
      if (signal?.aborted) {
        cancelled = true;
        return;
      }
      const item = missing[cursor++];
      try {
        const blob = await fetchBlobWithRetry(item.key, signal, 2);
        if (!blob) {
          failed += 1;
        } else {
          const now = Date.now();
          const rec: CachedDiagramRecord = {
            key: item.key,
            blob,
            bytes: blob.size,
            lastAccessedAt: now,
          };
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_DIAGRAMS, 'readwrite');
            tx.objectStore(STORE_DIAGRAMS).put(rec);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
          lastTouchMemory.set(item.key, now);
          recordCachedBytes(item.key, blob.size);
          bytesDownloaded += blob.size;
        }
      } catch (err: any) {
        if (signal?.aborted || err?.name === 'AbortError') {
          cancelled = true;
          return;
        }
        failed += 1;
      }
      done += 1;
      emit(false);
    }
  };

  const workers: Promise<void>[] = [];
  const workerCount = Math.min(concurrency, missing.length);
  for (let i = 0; i < workerCount; i++) {
    workers.push(worker());
  }
  await Promise.all(workers);
  emit(true);

  return {done, total, skipped, failed, bytesDownloaded, cancelled};
}
