import assert from 'node:assert/strict';
import test from 'node:test';
import type {AppSettings, MasterCatalogIndex} from '../types/catalog';
import {
  buildFieldBackupPayload,
  mergePlatePinsMaps,
  validateFieldBackupPayload,
} from './backupService';
import {
  buildComparisonIndex,
  computeCompatibleRanking,
  computeHeadToHeadComparison,
  filterHeadToHeadItems,
  formatHeadToHeadSummaryText,
} from './compareLogic';
import {collectCatalogAssetPaths, collectSingleCatalogAssetPaths} from './offlineHelpers';
import {
  boundedEditDistance,
  buildLookupMaps,
  safeJsonParse,
  searchCatalogIndex,
  searchMatchingPlates,
  stemToken,
  validateMasterIndex,
} from './searchLogic';

const FIELD_SAMPLE_INDEX: MasterCatalogIndex = {
  schemaVersion: 1,
  generatedAt: '2027-01-02T00:00:00Z',
  catalogs: [
    {
      id: '2r_pulsar_ns_200',
      name: 'Pulsar NS 200',
      segment: '2R',
      family: 'Pulsar',
      brand: 'Bajaj',
      plateCount: 2,
      partCount: 3,
      introPages: [
        'intro/2r_pulsar_ns_200/p01.webp',
        'intro/2r_pulsar_ns_200/p02.webp',
        'intro/2r_pulsar_ns_200/p03.webp',
      ],
      updatedAt: '2027-01-02',
    },
    {
      id: '2r_boxer_bm_150',
      name: 'Boxer BM 150',
      segment: '2R',
      family: 'Boxer',
      brand: 'Bajaj',
      plateCount: 1,
      partCount: 3,
      introPages: ['intro/2r_boxer_bm_150/p01.webp'],
      updatedAt: '2027-01-02',
    },
  ],
  plates: [
    {
      id: '2r_pulsar_ns_200::p001',
      catalogId: '2r_pulsar_ns_200',
      plateNo: '1',
      titleEn: 'Cylinder Head & Gasket',
      titleEs: 'Cabeza de Cilindro y Empaque',
      imagePath: 'plates/2r_pulsar_ns_200/p001.webp',
      width: 1200,
      height: 900,
      pdfSpreadPages: [1],
    },
    {
      id: '2r_pulsar_ns_200::p002',
      catalogId: '2r_pulsar_ns_200',
      plateNo: '2',
      titleEn: 'Clutch Assembly',
      titleEs: 'Conjunto de Embrague',
      imagePath: 'plates/2r_pulsar_ns_200/p002.webp',
      width: 1200,
      height: 900,
      pdfSpreadPages: [2],
    },
    {
      id: '2r_boxer_bm_150::p010',
      catalogId: '2r_boxer_bm_150',
      plateNo: '10',
      titleEn: 'Rear Brake Drum & Shoe',
      titleEs: 'Tambor y Zapata de Freno Trasero',
      imagePath: 'plates/2r_boxer_bm_150/p010.webp',
      width: 1200,
      height: 900,
      pdfSpreadPages: [10],
    },
  ],
  parts: [
    {
      code: 'JL511005',
      catalogId: '2r_pulsar_ns_200',
      plateId: '2r_pulsar_ns_200::p001',
      figNo: '2',
      descEn: 'GASKET CYLINDER HEAD',
      descEs: 'Empaque de cabeza de cilindro',
      qty: {'Cant.': '1'},
    },
    {
      code: 'JL551401',
      catalogId: '2r_pulsar_ns_200',
      plateId: '2r_pulsar_ns_200::p002',
      figNo: '5',
      descEn: 'CLUTCH PLATE FRICTION',
      descEs: 'Disco de embrague',
      qty: {'Cant.': '5'},
    },
    {
      code: 'JL161009',
      catalogId: '2r_pulsar_ns_200',
      plateId: '2r_pulsar_ns_200::p002',
      figNo: '11',
      descEn: 'CABLE CLUTCH',
      descEs: 'Chicote de embrague',
      qty: {'Cant.': '1'},
    },
    {
      code: '39128321',
      catalogId: '2r_pulsar_ns_200',
      plateId: '2r_pulsar_ns_200::p001',
      figNo: '9',
      descEn: 'OIL SEAL',
      descEs: 'Retén de aceite',
      qty: {'Cant.': '1'},
    },
    {
      code: 'PF131220',
      catalogId: '2r_boxer_bm_150',
      plateId: '2r_boxer_bm_150::p010',
      figNo: '4',
      descEn: 'BRAKE SHOE KIT',
      descEs: 'Juego de balata de freno',
      qty: {'Cant.': '1'},
    },
    {
      code: '39128321',
      catalogId: '2r_boxer_bm_150',
      plateId: '2r_boxer_bm_150::p010',
      figNo: '8',
      descEn: 'OIL SEAL',
      descEs: 'Retén de aceite',
      qty: {'Cant.': '2'},
    },
  ],
  replacements: [],
  kits: [],
};

test('search finds part + model combination, compact model alias, workshop slang, and plurals', () => {
  const maps = buildLookupMaps(FIELD_SAMPLE_INDEX);

  const modelRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'empaque pulsar 200');
  assert.equal(modelRes.matchMode, 'exact');
  assert.ok(modelRes.groups.some((g) => g.code === 'JL511005'));

  const slangRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'cloch ns200');
  assert.ok(slangRes.groups.some((g) => g.code === 'JL551401'));

  const guayaRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'guaya');
  assert.ok(guayaRes.groups.some((g) => g.code === 'JL161009'));

  assert.equal(stemToken('empaques'), 'empaque');
  assert.equal(stemToken('retenes'), 'reten');
  const pluralRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'retenes boxer');
  assert.equal(pluralRes.groups[0]?.code, '39128321');
});

test('fuzzy search tolerates typos and system filter + visual plate search narrow down unknown parts', () => {
  const maps = buildLookupMaps(FIELD_SAMPLE_INDEX);

  assert.equal(boundedEditDistance('empaqe', 'empaque', 1), 1);
  assert.equal(boundedEditDistance('pultar', 'pulsar', 1), 1);

  const typoRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'empaqe pultar');
  assert.equal(typoRes.matchMode, 'fuzzy');
  assert.equal(typoRes.groups[0]?.code, 'JL511005');

  const brakeOnly = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, '', {system: 'frenos'});
  assert.equal(brakeOnly.groups.length, 2);
  assert.ok(brakeOnly.groups.every((g) => g.occurrences.every((o) => o.plate.id === '2r_boxer_bm_150::p010')));

  const plates = searchMatchingPlates(maps, 'embrague pulsar');
  assert.equal(plates.length, 1);
  assert.equal(plates[0].plate.id, '2r_pulsar_ns_200::p002');
});

test('introPages are validated, sanitized, and included in offline asset collectors', () => {
  const validated = validateMasterIndex({
    ...FIELD_SAMPLE_INDEX,
    catalogs: [
      {
        ...FIELD_SAMPLE_INDEX.catalogs[0],
        introPages: ['intro/2r_pulsar_ns_200/p01.webp', '../evil.webp', 'https://bad.com/x.webp'],
      },
    ],
  });
  assert.deepEqual(validated.catalogs[0].introPages, ['intro/2r_pulsar_ns_200/p01.webp']);

  const allAssets = collectCatalogAssetPaths(FIELD_SAMPLE_INDEX);
  assert.ok(allAssets.includes('intro/2r_pulsar_ns_200/p01.webp'));
  assert.ok(allAssets.includes('intro/2r_pulsar_ns_200/p02.webp'));
  assert.ok(allAssets.includes('intro/2r_pulsar_ns_200/p03.webp'));

  const singleAssets = collectSingleCatalogAssetPaths(FIELD_SAMPLE_INDEX, '2r_pulsar_ns_200');
  assert.ok(singleAssets.includes('intro/2r_pulsar_ns_200/p03.webp'));
});

test('Head-to-Head comparison and Compatible Ranking compute shared, exclusive parts, and part-query ranking', () => {
  const maps = buildLookupMaps(FIELD_SAMPLE_INDEX);
  const compIndex = buildComparisonIndex(FIELD_SAMPLE_INDEX, maps, 'ALL');

  const h2h = computeHeadToHeadComparison(compIndex, '2r_pulsar_ns_200', '2r_boxer_bm_150');
  assert.equal(h2h.totalA, 4);
  assert.equal(h2h.totalB, 2);
  assert.equal(h2h.sharedCount, 1);
  assert.equal(h2h.onlyACount, 3);
  assert.equal(h2h.onlyBCount, 1);
  assert.equal(h2h.sharedItems[0].code, '39128321');
  assert.equal(h2h.onlyBItems[0].code, 'PF131220');

  // Slang filter on Head-to-Head items ("cloch" matches embrague)
  const filteredOnlyA = filterHeadToHeadItems(h2h.onlyAItems, 'ALL', 'cloch');
  assert.equal(filteredOnlyA.length, 2);

  const summary = formatHeadToHeadSummaryText(
    FIELD_SAMPLE_INDEX.catalogs[0],
    FIELD_SAMPLE_INDEX.catalogs[1],
    'Compartidas',
    'Todos',
    h2h.sharedItems,
  );
  assert.match(summary, /39128321/);

  // Ranking with specific part query ("reten" / oil seal)
  const ranking = computeCompatibleRanking(
    compIndex,
    maps.catalogMap,
    '2r_pulsar_ns_200',
    ['2r_pulsar_ns_200', '2r_boxer_bm_150'],
    {partQuery: 'reten'},
  );
  assert.equal(ranking.length, 1);
  assert.equal(ranking[0].catalogId, '2r_boxer_bm_150');
  assert.equal(ranking[0].sharedCount, 1);
  assert.equal(ranking[0].pctOfBase, 100);
});

test('safeJsonParse strips prototype pollution keys', () => {
  const malicious = '{"ok":true,"__proto__":{"polluted":true},"constructor":{"bad":1}}';
  const parsed = safeJsonParse(malicious) as Record<string, unknown>;
  assert.equal(parsed.ok, true);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), false);
});

test('field backup never exports pinHash, sanitizes imported pins/URLs, and merges pins safely', () => {
  const settings: AppSettings = {
    theme: 'dark',
    catalogBaseUrl: './catalog-data/',
    mdSuiteUrl: 'https://mdsuite.example.com',
    lruMaxMb: 200,
    pinEnabled: true,
    pinHash: 'pbkdf2$secret$hashvalue',
    advisor: {
      enabled: true,
      name: 'Ana',
      role: 'Ventas',
      phone: '5511223344',
      email: 'ana@md.mx',
      branch: 'Norte',
    },
  };

  const payload = buildFieldBackupPayload({
    settings,
    favoriteCatalogIds: ['2r_pulsar_ns_200'],
    recentSearches: ['balata'],
    platePins: {
      p1: [{code: 'JL511005', figNo: '2', x: 0.4, y: 0.5, shape: 'arrow', color: '#0B5ED7'}],
    },
  });

  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('pbkdf2$secret$hashvalue'), false);
  assert.equal(serialized.includes('pinHash'), false);

  const restored = validateFieldBackupPayload(serialized);
  assert.equal(restored.settings.advisor.name, 'Ana');
  assert.equal(restored.platePins.p1.length, 1);

  assert.throws(() => validateFieldBackupPayload('{"format":"unknown"}'));

  const mergedPins = mergePlatePinsMaps(
    {p1: [{code: 'A1', figNo: '1', x: 0.2, y: 0.2, shape: 'arrow', color: '#0B5ED7'}]},
    {p1: [{code: 'B2', figNo: '2', x: 0.7, y: 0.7, shape: 'circle', color: '#DC2626'}]},
  );
  assert.equal(mergedPins.p1.length, 2);
});
