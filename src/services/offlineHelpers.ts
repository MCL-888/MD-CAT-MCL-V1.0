import type {MasterCatalogIndex, Segment} from '../types/catalog';
import {resolveCatalogAssetUrl} from './searchLogic';

/**
 * Collects all unique cover and plate image paths across the master index.
 */
export function collectCatalogAssetPaths(index: MasterCatalogIndex): string[] {
  const seen = new Set<string>();
  for (const cat of index.catalogs) {
    const p = (cat.coverPath || '').trim();
    if (p) seen.add(p);
    if (Array.isArray(cat.introPages)) {
      for (const ip of cat.introPages) {
        const clean = (ip || '').trim();
        if (clean) seen.add(clean);
      }
    }
  }
  for (const plate of index.plates) {
    const p = (plate.imagePath || '').trim();
    if (p) seen.add(p);
  }
  return Array.from(seen);
}

/**
 * Collects all unique cover, intro page, and plate image paths for a specific set of segments (e.g. ['2R'] or ['3R','4R']).
 */
export function collectSegmentAssetPaths(
  index: MasterCatalogIndex,
  segments: readonly Segment[],
): string[] {
  const segSet = new Set<Segment>(segments);
  const catIds = new Set<string>();
  const seen = new Set<string>();
  for (const cat of index.catalogs) {
    if (!segSet.has(cat.segment)) continue;
    catIds.add(cat.id);
    const p = (cat.coverPath || '').trim();
    if (p) seen.add(p);
    if (Array.isArray(cat.introPages)) {
      for (const ip of cat.introPages) {
        const clean = (ip || '').trim();
        if (clean) seen.add(clean);
      }
    }
  }
  for (const plate of index.plates) {
    if (!catIds.has(plate.catalogId)) continue;
    const p = (plate.imagePath || '').trim();
    if (p) seen.add(p);
  }
  return Array.from(seen);
}

/**
 * Collects all unique cover, intro page, and plate image paths for a single catalog.
 */
export function collectSingleCatalogAssetPaths(
  index: MasterCatalogIndex,
  catalogId: string,
): string[] {
  const seen = new Set<string>();
  const cat = index.catalogs.find((c) => c.id === catalogId);
  if (cat?.coverPath?.trim()) {
    seen.add(cat.coverPath.trim());
  }
  if (Array.isArray(cat?.introPages)) {
    for (const ip of cat.introPages) {
      const clean = (ip || '').trim();
      if (clean) seen.add(clean);
    }
  }
  for (const plate of index.plates) {
    if (plate.catalogId !== catalogId) continue;
    const p = (plate.imagePath || '').trim();
    if (p) seen.add(p);
  }
  return Array.from(seen);
}

/**
 * Computes exact coverage of cached IndexedDB keys against the current catalog assets.
 */
export function computeOfflineCoverage(
  assetPaths: string[],
  baseUrl: string,
  cachedKeys: Set<string>,
): {total: number; cached: number; missingPaths: string[]} {
  const missingPaths: string[] = [];
  let cached = 0;
  for (const relPath of assetPaths) {
    const key = resolveCatalogAssetUrl(baseUrl, relPath);
    if (cachedKeys.has(key)) {
      cached += 1;
    } else {
      missingPaths.push(relPath);
    }
  }
  return {total: assetPaths.length, cached, missingPaths};
}

/**
 * Clamped integer percentage (0..100) for offline download progress bars.
 */
export function computeOfflinePercent(done: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}
