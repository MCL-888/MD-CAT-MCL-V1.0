import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLookupMaps,
  buildPartGroupForCode,
  formatPartQtyInline,
  getPartQtyEntries,
  mergeMasterIndexes,
  normalizePartCode,
  parseCodeFromQueryString,
  resolveCatalogAssetUrl,
  resolveIndexUrl,
  resolveManifestUrl,
  sanitizeRelativeAssetPath,
  searchCatalogIndex,
  stripLeadingZeros,
  validateMasterIndex,
} from './searchLogic';
import type {MasterCatalogIndex} from '../types/catalog';

const SAMPLE_INDEX: MasterCatalogIndex = {
  schemaVersion: 1,
  generatedAt: '2026-12-19T00:00:00.000Z',
  catalogs: [
    {
      id: 're_4s_torito_2020',
      name: 'RE 4S Torito (2020)',
      segment: '3R',
      plateCount: 2,
      partCount: 4,
      updatedAt: '2026-12-19',
    },
    {
      id: 'qute_2022',
      name: 'Qute (2022)',
      segment: '4R',
      plateCount: 1,
      partCount: 1,
      updatedAt: '2026-12-19',
    },
  ],
  plates: [
    {
      id: 're_4s_torito_2020::p001',
      catalogId: 're_4s_torito_2020',
      plateNo: '1',
      titleEn: 'Engine & Crankcase',
      titleEs: 'Motor y Cárter',
      imagePath: 'plates/re_4s_torito_2020/plate_001.webp',
      width: 1280,
      height: 700,
      pdfSpreadPages: [10],
    },
    {
      id: 're_4s_torito_2020::p064',
      catalogId: 're_4s_torito_2020',
      plateNo: '64',
      titleEn: 'Multi Valve (Zero Deg)',
      titleEs: 'Válvula Multifunción (GLP)',
      imagePath: 'plates/re_4s_torito_2020/plate_064.webp',
      width: 1280,
      height: 700,
      pdfSpreadPages: [54],
      lpgRedCount: 1,
    },
    {
      id: 'qute_2022::p001',
      catalogId: 'qute_2022',
      plateNo: '1',
      titleEn: 'Engine',
      titleEs: 'Motor',
      imagePath: 'plates/qute_2022/plate_001.webp',
      width: 1280,
      height: 700,
      pdfSpreadPages: [10],
    },
  ],
  parts: [
    {
      code: '01100342',
      catalogId: 're_4s_torito_2020',
      plateId: 're_4s_torito_2020::p001',
      figNo: '18',
      descEn: 'Bearing ball',
      descEs: 'Balero de bolas',
      qty: {pet: '1', cng: '1', lpg: '1'},
      lpgOnly: false,
    },
    {
      code: '01100342',
      catalogId: 'qute_2022',
      plateId: 'qute_2022::p001',
      figNo: '4',
      descEn: 'Bearing ball',
      descEs: 'Balero de bolas',
      qty: {pet: '1', cng: '-', lpg: '-'},
      lpgOnly: false,
    },
    {
      code: 'AN101418',
      catalogId: 're_4s_torito_2020',
      plateId: 're_4s_torito_2020::p001',
      figNo: '1',
      descEn: 'Valve - intake',
      descEs: 'Válvula de admisión',
      qty: {pet: '1', cng: '1', lpg: '1'},
      lpgOnly: false,
    },
    {
      code: 'AU172078',
      catalogId: 're_4s_torito_2020',
      plateId: 're_4s_torito_2020::p064',
      figNo: '1',
      descEn: 'Multi valve - assly vanaz',
      descEs: 'Válvula multifunción Vanaz',
      qty: {pet: '-', cng: '-', lpg: '1'},
      lpgOnly: true,
    },
    {
      code: 'DK101067',
      catalogId: 're_4s_torito_2020',
      plateId: 're_4s_torito_2020::p001',
      figNo: '13',
      descEn: 'Connecting rod',
      descEs: 'Biela',
      qty: {pet: '1', cng: '1', lpg: '1'},
      lpgOnly: false,
    },
  ],
  replacements: [
    {
      catalogId: 're_4s_torito_2020',
      oldCode: 'AN101418',
      newCode: 'AA102088',
      description: 'VALVE - INTAKE',
      date: '07.01.16',
      remarks: 'REF. CIR. IB-152',
    },
  ],
  kits: [
    {
      catalogId: 're_4s_torito_2020',
      kitCode: '36AA4032',
      kitDescription: 'Connecting rod kit 4s',
      items: [{code: 'DK101067', description: 'Connecting rod', qty: '1'}],
    },
  ],
};

test('normalizePartCode and stripLeadingZeros handle spaces, hyphens, case and zeros', () => {
  assert.equal(normalizePartCode('aa 1021-95 '), 'AA102195');
  assert.equal(normalizePartCode('Aa121259'), 'AA121259');
  assert.equal(stripLeadingZeros('01100342'), '1100342');
  assert.equal(stripLeadingZeros('000123'), '123');
});

test('searchCatalogIndex matches leading-zero codes and computes compatibility across segments', () => {
  const maps = buildLookupMaps(SAMPLE_INDEX);
  const {groups, totalMatches} = searchCatalogIndex(SAMPLE_INDEX, maps, '1100342');
  assert.equal(totalMatches, 1);
  assert.equal(groups[0].code, '01100342');
  assert.equal(groups[0].catalogCount, 2);
  assert.deepEqual(groups[0].segmentCounts, {'2R': 0, '3R': 1, '4R': 1});
});

test('searchCatalogIndex respects segment and LPG-only filters', () => {
  const maps = buildLookupMaps(SAMPLE_INDEX);
  const only4R = searchCatalogIndex(SAMPLE_INDEX, maps, 'balero', {segment: '4R'});
  assert.equal(only4R.totalMatches, 1);
  assert.equal(only4R.groups[0].code, '01100342');
  assert.equal(only4R.groups[0].catalogCount, 1);

  const lpgOnly = searchCatalogIndex(SAMPLE_INDEX, maps, '', {fuel: 'LPG_ONLY'});
  assert.equal(lpgOnly.totalMatches, 1);
  assert.equal(lpgOnly.groups[0].code, 'AU172078');
  assert.equal(lpgOnly.groups[0].fuels.lpgOnly, true);
});

test('replacements and kits link accurately to searched parts', () => {
  const maps = buildLookupMaps(SAMPLE_INDEX);
  const valve = buildPartGroupForCode(SAMPLE_INDEX, maps, 'an 1014 18');
  assert.ok(valve);
  assert.equal(valve.replacedBy.length, 1);
  assert.equal(valve.replacedBy[0].newCode, 'AA102088');

  const rod = buildPartGroupForCode(SAMPLE_INDEX, maps, 'dk101067');
  assert.ok(rod);
  assert.equal(rod.inKits.length, 1);
  assert.equal(rod.inKits[0].kitCode, '36AA4032');
});

test('URL helpers support relative, GitHub Pages, R2, and manifest URLs', () => {
  assert.equal(resolveIndexUrl('./catalog-data/'), './catalog-data/catalog_index.json');
  assert.equal(resolveIndexUrl('https://r2.md.mx/cats'), 'https://r2.md.mx/cats/catalog_index.json');
  assert.equal(resolveIndexUrl('https://r2.md.mx/custom.json'), 'https://r2.md.mx/custom.json');
  assert.equal(resolveManifestUrl('./catalog-data/'), './catalog-data/catalog_manifest.json');
  assert.equal(resolveManifestUrl('https://r2.md.mx/custom.json'), 'https://r2.md.mx/custom.json');
  assert.equal(
    resolveCatalogAssetUrl('https://r2.md.mx/cats', '/plates/a/p1.webp'),
    'https://r2.md.mx/cats/plates/a/p1.webp',
  );
  assert.equal(parseCodeFromQueryString('?q=AA102093'), 'AA102093');
});

test('validateMasterIndex accepts 2R catalogs, preserves dynamic quantities, and merges shards cleanly', () => {
  assert.throws(() => validateMasterIndex({foo: 'bar'}));
  const ok = validateMasterIndex(SAMPLE_INDEX);
  assert.equal(ok.parts.length, 5);
  assert.equal(ok.parts[3].lpgOnly, true);

  const shard2R: MasterCatalogIndex = {
    schemaVersion: 2,
    generatedAt: '2026-12-29T00:00:00.000Z',
    catalogs: [
      {
        id: 'moto_2r',
        name: 'Pulsar NS 200',
        segment: '2R',
        family: 'Pulsar',
        plateCount: 1,
        partCount: 1,
        qtyColumns: ['NS', 'AS'],
        updatedAt: '2026-12-29',
      },
    ],
    plates: [
      {
        id: 'moto_2r::p001',
        catalogId: 'moto_2r',
        plateNo: '1',
        titleEn: 'Engine',
        titleEs: 'Motor',
        imagePath: 'plates/moto_2r/plate_001.webp',
        width: 1280,
        height: 700,
        pdfSpreadPages: [1],
        qtyColumns: ['NS', 'AS'],
      },
    ],
    parts: [
      {
        code: 'DH101010',
        catalogId: 'moto_2r',
        plateId: 'moto_2r::p001',
        figNo: '1',
        descEn: '2R part',
        descEs: 'Pieza 2R',
        qty: {NS: '2', AS: '1'},
      },
    ],
    replacements: [],
    kits: [],
  };

  const validated2R = validateMasterIndex(shard2R);
  assert.equal(validated2R.catalogs.length, 1);
  assert.equal(validated2R.catalogs[0].segment, '2R');
  assert.deepEqual(getPartQtyEntries(validated2R.parts[0]), [
    {key: 'NS', label: 'NS', value: '2', active: true, isLpg: false},
    {key: 'AS', label: 'AS', value: '1', active: true, isLpg: false},
  ]);
  assert.equal(formatPartQtyInline(validated2R.parts[0]), 'NS: 2 · AS: 1');

  const merged = mergeMasterIndexes([ok, validated2R]);
  assert.equal(merged.catalogs.length, 3);
  assert.equal(merged.plates.length, 4);
  assert.equal(merged.parts.length, 6);

  const maps = buildLookupMaps(merged);
  const res2R = searchCatalogIndex(merged, maps, 'DH101010', {segment: '2R'});
  assert.equal(res2R.totalMatches, 1);
  assert.equal(res2R.groups[0].segmentCounts['2R'], 1);
});

test('searchCatalogIndex surfaces kit-only and replacement-only codes', () => {
  const maps = buildLookupMaps(SAMPLE_INDEX);
  const byKit = searchCatalogIndex(SAMPLE_INDEX, maps, '36AA4032');
  assert.equal(byKit.totalMatches, 1);
  assert.equal(byKit.groups[0].code, '36AA4032');
  assert.ok(byKit.groups[0].asKit);
  assert.equal(byKit.groups[0].occurrences.length, 0);

  const byNewRep = searchCatalogIndex(SAMPLE_INDEX, maps, 'AA102088');
  assert.equal(byNewRep.totalMatches, 1);
  assert.equal(byNewRep.groups[0].code, 'AA102088');
  assert.equal(byNewRep.groups[0].replaces.length, 1);
});

test('searchCatalogIndex unifies leading-zero variants across catalogs and reports all-segment count', () => {
  const mixedIndex: MasterCatalogIndex = {
    ...SAMPLE_INDEX,
    parts: [
      {
        code: '1100342',
        catalogId: 're_4s_torito_2020',
        plateId: 're_4s_torito_2020::p064',
        figNo: '12',
        descEn: 'Bearing ball',
        descEs: 'Balero de bolas',
        qty: {pet: '1'},
      },
      {
        code: '01100342',
        catalogId: 'qute_2022',
        plateId: 'qute_2022::p001',
        figNo: '3',
        descEn: 'Bearing ball',
        descEs: 'Balero de bolas',
        qty: {pet: '2'},
      },
      {
        code: '01100342',
        catalogId: 're_4s_torito_2020',
        plateId: 're_4s_torito_2020::p001',
        figNo: '5',
        descEn: 'Bearing ball',
        descEs: 'Balero de bolas',
        qty: {pet: '1'},
      },
    ],
  };
  const maps = buildLookupMaps(mixedIndex);
  const all = searchCatalogIndex(mixedIndex, maps, '1100342');
  assert.equal(all.totalMatches, 1);
  assert.equal(all.groups[0].code, '01100342');
  assert.equal(all.groups[0].occurrences.length, 3);
  assert.equal(all.groups[0].catalogCount, 2);
  assert.equal(all.groups[0].totalCatalogCountAllSegments, 2);
  // Deterministic order: 3R plate 1 -> 3R plate 64 -> 4R plate 1
  assert.deepEqual(
    all.groups[0].occurrences.map((o) => `${o.catalog.segment}:${o.plate.plateNo}:${o.entry.figNo}`),
    ['3R:1:5', '3R:64:12', '4R:1:3'],
  );

  const only4R = searchCatalogIndex(mixedIndex, maps, '1100342', {segment: '4R'});
  assert.equal(only4R.groups[0].catalogCount, 1);
  assert.equal(only4R.groups[0].totalCatalogCountAllSegments, 2);
});

test('sanitizeRelativeAssetPath blocks traversal and external schemes', () => {
  assert.equal(sanitizeRelativeAssetPath('plates/re/plate_001.webp'), 'plates/re/plate_001.webp');
  assert.equal(sanitizeRelativeAssetPath('/covers/torito.webp'), 'covers/torito.webp');
  assert.equal(sanitizeRelativeAssetPath('../../etc/passwd'), '');
  assert.equal(sanitizeRelativeAssetPath('https://evil.com/x.png'), '');
  assert.equal(sanitizeRelativeAssetPath('javascript:alert(1)'), '');
  assert.equal(sanitizeRelativeAssetPath('data:image/svg+xml,...'), '');
});

test('searchCatalogIndex supports ES/EN mechanical synonyms', () => {
  const maps = buildLookupMaps(SAMPLE_INDEX);
  // "rodamiento" is a synonym for "balero" / "bearing"
  const bySynonym = searchCatalogIndex(SAMPLE_INDEX, maps, 'rodamiento');
  assert.equal(bySynonym.totalMatches, 1);
  assert.equal(bySynonym.groups[0].code, '01100342');
});


