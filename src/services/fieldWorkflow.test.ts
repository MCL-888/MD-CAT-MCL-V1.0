import assert from 'node:assert/strict';
import test from 'node:test';
import type {AppSettings, MasterCatalogIndex, PartOccurrence} from '../types/catalog';
import {
  buildFieldBackupPayload,
  mergePlatePinsMaps,
  validateFieldBackupPayload,
} from './backupService';
import {
  buildWhatsAppUrl,
  createEmptyFollowUp,
  formatFollowUpWhatsAppText,
  mergeFollowUpLists,
  occurrenceToFollowUpItem,
  removeItemFromFollowUp,
  updateItemQtyInFollowUp,
  upsertItemInFollowUp,
} from './followUpLogic';
import {
  boundedEditDistance,
  buildLookupMaps,
  safeJsonParse,
  searchCatalogIndex,
  searchMatchingPlates,
  stemToken,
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
      updatedAt: '2027-01-02',
    },
    {
      id: '2r_boxer_bm_150',
      name: 'Boxer BM 150',
      segment: '2R',
      family: 'Boxer',
      brand: 'Bajaj',
      plateCount: 1,
      partCount: 2,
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

  // Part + Model name (previously returned 0!)
  const modelRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'empaque pulsar 200');
  assert.equal(modelRes.matchMode, 'exact');
  assert.equal(modelRes.groups.length, 1);
  assert.equal(modelRes.groups[0].code, 'JL511005');

  // Compact model alias (ns200) + slang ("cloch")
  const slangRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'cloch ns200');
  assert.ok(slangRes.groups.some((g) => g.code === 'JL551401'));

  // LATAM slang ("guaya") matches chicote/cable
  const guayaRes = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, 'guaya');
  assert.ok(guayaRes.groups.some((g) => g.code === 'JL161009'));

  // Spanish plural stemming ("empaques", "retenes")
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

  // System filter: only frenos
  const brakeOnly = searchCatalogIndex(FIELD_SAMPLE_INDEX, maps, '', {system: 'frenos'});
  assert.equal(brakeOnly.groups.length, 2);
  assert.ok(brakeOnly.groups.every((g) => g.occurrences.every((o) => o.plate.id === '2r_boxer_bm_150::p010')));

  // Visual matching plates for "embrague pulsar"
  const plates = searchMatchingPlates(maps, 'embrague pulsar');
  assert.equal(plates.length, 1);
  assert.equal(plates[0].plate.id, '2r_pulsar_ns_200::p002');
});

test('safeJsonParse strips prototype pollution keys', () => {
  const malicious = '{"ok":true,"__proto__":{"polluted":true},"constructor":{"bad":1}}';
  const parsed = safeJsonParse(malicious) as Record<string, unknown>;
  assert.equal(parsed.ok, true);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), false);
});

test('follow-up workflow tracks items, formats WhatsApp message with advisor, and merges cleanly', () => {
  const occ: PartOccurrence = {
    entry: FIELD_SAMPLE_INDEX.parts[0],
    catalog: FIELD_SAMPLE_INDEX.catalogs[0],
    plate: FIELD_SAMPLE_INDEX.plates[0],
  };

  let fu = createEmptyFollowUp({clientName: 'Taller Norte', clientPhone: '55 1234 5678'});
  fu = upsertItemInFollowUp(fu, occurrenceToFollowUpItem(occ, 1));
  fu = upsertItemInFollowUp(fu, occurrenceToFollowUpItem(occ, 2)); // merges qty -> 3
  assert.equal(fu.items.length, 1);
  assert.equal(fu.items[0].qty, 3);

  fu = updateItemQtyInFollowUp(fu, 'JL511005', '2r_pulsar_ns_200::p001', 5);
  assert.equal(fu.items[0].qty, 5);

  const msg = formatFollowUpWhatsAppText(fu, {
    enabled: true,
    name: 'Carlos',
    role: 'Asesor',
    phone: '55 9999 0000',
    email: 'carlos@md.mx',
    branch: 'CDMX',
  });
  assert.match(msg, /Taller Norte/);
  assert.match(msg, /JL511005/);
  assert.match(msg, /x5/);
  assert.match(msg, /Carlos/);

  const wa = buildWhatsAppUrl('55 1234 5678', 'Hola');
  assert.ok(wa.startsWith('https://wa.me/525512345678?text='));

  const newer = {...fu, notes: 'Actualizado', updatedAt: '2027-01-03T10:00:00Z'};
  const merged = mergeFollowUpLists([fu], [newer]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].notes, 'Actualizado');

  const empty = removeItemFromFollowUp(fu, 'JL511005', '2r_pulsar_ns_200::p001');
  assert.equal(empty.items.length, 0);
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

  const fu = createEmptyFollowUp({clientName: 'Cliente 1'});
  const payload = buildFieldBackupPayload({
    settings,
    favoriteCatalogIds: ['2r_pulsar_ns_200'],
    recentSearches: ['balata'],
    platePins: {
      'p1': [{code: 'JL511005', figNo: '2', x: 0.4, y: 0.5, shape: 'arrow', color: '#0B5ED7'}],
    },
    followUps: [fu],
  });

  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('pbkdf2$secret$hashvalue'), false);
  assert.equal(serialized.includes('pinHash'), false);

  const restored = validateFieldBackupPayload(serialized);
  assert.equal(restored.settings.advisor.name, 'Ana');
  assert.equal(restored.followUps.length, 1);
  assert.equal(restored.platePins.p1.length, 1);

  assert.throws(() => validateFieldBackupPayload('{"format":"unknown"}'));

  const mergedPins = mergePlatePinsMaps(
    {p1: [{code: 'A1', figNo: '1', x: 0.2, y: 0.2, shape: 'arrow', color: '#0B5ED7'}]},
    {p1: [{code: 'B2', figNo: '2', x: 0.7, y: 0.7, shape: 'circle', color: '#DC2626'}]},
  );
  assert.equal(mergedPins.p1.length, 2);
});
