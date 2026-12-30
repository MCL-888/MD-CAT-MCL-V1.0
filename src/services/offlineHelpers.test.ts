import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectCatalogAssetPaths,
  collectSegmentAssetPaths,
  computeOfflineCoverage,
  computeOfflinePercent,
} from './offlineHelpers';
import type {MasterCatalogIndex} from '../types/catalog';

const SAMPLE_INDEX: MasterCatalogIndex = {
  schemaVersion: 1,
  generatedAt: '2026-01-01T00:00:00Z',
  catalogs: [
    {
      id: 'cat_a',
      name: 'Cat A',
      segment: '3R',
      plateCount: 2,
      partCount: 2,
      coverPath: 'covers/cat_a.webp',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'cat_b',
      name: 'Cat B',
      segment: '4R',
      plateCount: 1,
      partCount: 1,
      coverPath: 'covers/cat_b.webp',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'cat_2r',
      name: 'Pulsar 2R',
      segment: '2R',
      plateCount: 1,
      partCount: 1,
      coverPath: 'covers/cat_2r.webp',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
  plates: [
    {
      id: 'p1',
      catalogId: 'cat_a',
      plateNo: '1',
      titleEn: 'P1',
      titleEs: 'L1',
      imagePath: 'plates/cat_a/p1.webp',
      width: 100,
      height: 100,
      pdfSpreadPages: [1],
    },
    {
      id: 'p2',
      catalogId: 'cat_a',
      plateNo: '2',
      titleEn: 'P2',
      titleEs: 'L2',
      imagePath: 'plates/cat_a/p1.webp', // duplicate shared image
      width: 100,
      height: 100,
      pdfSpreadPages: [2],
    },
    {
      id: 'p3',
      catalogId: 'cat_b',
      plateNo: '1',
      titleEn: 'P3',
      titleEs: 'L3',
      imagePath: 'plates/cat_b/p3.webp',
      width: 100,
      height: 100,
      pdfSpreadPages: [1],
    },
    {
      id: 'p4',
      catalogId: 'cat_2r',
      plateNo: '1',
      titleEn: 'P4',
      titleEs: 'L4',
      imagePath: 'plates/cat_2r/p4.webp',
      width: 100,
      height: 100,
      pdfSpreadPages: [1],
    },
  ],
  parts: [],
  replacements: [],
  kits: [],
};

test('collectCatalogAssetPaths deduplicates shared covers and plate paths', () => {
  const paths = collectCatalogAssetPaths(SAMPLE_INDEX);
  assert.deepEqual(paths, [
    'covers/cat_a.webp',
    'covers/cat_b.webp',
    'covers/cat_2r.webp',
    'plates/cat_a/p1.webp',
    'plates/cat_b/p3.webp',
    'plates/cat_2r/p4.webp',
  ]);
});

test('collectSegmentAssetPaths filters covers and plates by module segments', () => {
  assert.deepEqual(collectSegmentAssetPaths(SAMPLE_INDEX, ['2R']), [
    'covers/cat_2r.webp',
    'plates/cat_2r/p4.webp',
  ]);
  assert.deepEqual(collectSegmentAssetPaths(SAMPLE_INDEX, ['3R', '4R']), [
    'covers/cat_a.webp',
    'covers/cat_b.webp',
    'plates/cat_a/p1.webp',
    'plates/cat_b/p3.webp',
  ]);
});

test('computeOfflineCoverage reports cached count and missing paths accurately', () => {
  const paths = collectSegmentAssetPaths(SAMPLE_INDEX, ['3R', '4R']);
  const cached = new Set(['./catalog-data/covers/cat_a.webp', './catalog-data/plates/cat_a/p1.webp']);
  const cov = computeOfflineCoverage(paths, './catalog-data/', cached);
  assert.equal(cov.total, 4);
  assert.equal(cov.cached, 2);
  assert.deepEqual(cov.missingPaths, ['covers/cat_b.webp', 'plates/cat_b/p3.webp']);
});

test('computeOfflinePercent handles zero and bounds safely', () => {
  assert.equal(computeOfflinePercent(0, 0), 0);
  assert.equal(computeOfflinePercent(2, 4), 50);
  assert.equal(computeOfflinePercent(10, 4), 100);
  assert.equal(computeOfflinePercent(-2, 4), 0);
});
