import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComparisonIndex,
  classifyPlateSystem,
  computePairwiseMatrix,
  computeVsBaseMatrix,
  getCatalogIdsForPreset,
  getCatalogLpgSet,
  getSharedPartsBreakdown,
  VEHICLE_SYSTEMS,
} from './compareLogic';
import {buildLookupMaps} from './searchLogic';
import type {MasterCatalogIndex} from '../types/catalog';

const CMP_SAMPLE: MasterCatalogIndex = {
  schemaVersion: 1,
  generatedAt: '2026-12-22T00:00:00.000Z',
  catalogs: [
    {id: 'torito', name: 'RE 4S Torito (2020)', segment: '3R', plateCount: 2, partCount: 4, updatedAt: '2026-12-22'},
    {id: 'maxima', name: 'Maxima Z LPG & Petrol (2022)', segment: '3R', plateCount: 2, partCount: 3, updatedAt: '2026-12-22'},
    {id: 'qute', name: 'Qute LHD Mexico', segment: '4R', plateCount: 1, partCount: 1, updatedAt: '2026-12-22'},
  ],
  plates: [
    {id: 't::p1', catalogId: 'torito', plateNo: '1', titleEn: 'Engine Crankcase', titleEs: 'Motor y Cárter', imagePath: 'p1.webp', width: 100, height: 100, pdfSpreadPages: [1]},
    {id: 't::p2', catalogId: 'torito', plateNo: '87', titleEn: 'LPG Regulator Vanaz Kit', titleEs: 'Regulador GLP (Vanaz Kit)', imagePath: 'p2.webp', width: 100, height: 100, pdfSpreadPages: [2], lpgRedCount: 2},
    {id: 'm::p1', catalogId: 'maxima', plateNo: '1', titleEn: 'Crankshaft Assy', titleEs: 'Ensamble de Cigüeñal', imagePath: 'mp1.webp', width: 100, height: 100, pdfSpreadPages: [1]},
    {id: 'm::p2', catalogId: 'maxima', plateNo: '50', titleEn: 'Brake Drum & Shoes', titleEs: 'Freno de Tambor', imagePath: 'mp2.webp', width: 100, height: 100, pdfSpreadPages: [2]},
    {id: 'q::p1', catalogId: 'qute', plateNo: '1', titleEn: 'Radiator Assembly', titleEs: 'Ensamble de Radiador', imagePath: 'qp1.webp', width: 100, height: 100, pdfSpreadPages: [1]},
  ],
  parts: [
    {code: '01100342', catalogId: 'torito', plateId: 't::p1', figNo: '1', descEn: 'Bearing', descEs: 'Balero', qty: {pet: '1', lpg: '1'}},
    {code: '39128321', catalogId: 'torito', plateId: 't::p1', figNo: '2', descEn: 'Nut', descEs: 'Tuerca', qty: {pet: '2', cng: '2'}},
    {code: 'AU172078', catalogId: 'torito', plateId: 't::p2', figNo: '1', descEn: 'Multi valve', descEs: 'Válvula GLP', qty: {lpg: '1'}, lpgOnly: true},
    {code: '1100342', catalogId: 'maxima', plateId: 'm::p1', figNo: '5', descEn: 'Bearing', descEs: 'Balero', qty: {pet: '1'}},
    {code: '39128321', catalogId: 'maxima', plateId: 'm::p1', figNo: '6', descEn: 'Nut', descEs: 'Tuerca', qty: {pet: '2'}},
    {code: 'AB151011', catalogId: 'maxima', plateId: 'm::p2', figNo: '3', descEn: 'Brake shoe', descEs: 'Balata', qty: {pet: '2'}},
    {code: '01100342', catalogId: 'qute', plateId: 'q::p1', figNo: '9', descEn: 'Bearing', descEs: 'Balero', qty: {pet: '1'}},
  ],
  replacements: [],
  kits: [],
};

test('classifyPlateSystem handles precedence for all key domains including GLP and cooling', () => {
  assert.equal(classifyPlateSystem({titleEs: 'Regulador GLP (Vanaz Kit)', titleEn: 'LPG Regulator'}), 'glp_gnc');
  assert.equal(classifyPlateSystem({titleEs: 'Pedal de Freno', titleEn: 'Brake Pedal'}), 'frenos');
  assert.equal(classifyPlateSystem({titleEs: 'Motor de Arranque (Marcha)', titleEn: 'Starter Motor'}), 'electrico_iluminacion');
  assert.equal(classifyPlateSystem({titleEs: 'Ensamble de Radiador', titleEn: 'Radiator Assembly'}), 'motor_enfriamiento');
  assert.equal(classifyPlateSystem({titleEs: 'Cajuela y Herrajes', titleEn: 'Luggage Box & Fittings'}), 'carroceria_cabina');
  assert.equal(classifyPlateSystem({titleEs: 'Diferencial', titleEn: 'Differential'}), 'transmision_diferencial');
  assert.equal(classifyPlateSystem({titleEs: 'Carburador', titleEn: 'Carburetor'}), 'combustible_aire');
  assert.equal(VEHICLE_SYSTEMS.length, 10);
});

test('computeVsBaseMatrix normalizes leading zeros and returns accurate shared counts', () => {
  const maps = buildLookupMaps(CMP_SAMPLE);
  const compIdx = buildComparisonIndex(CMP_SAMPLE, maps, 'ALL');
  const matrix = computeVsBaseMatrix(compIdx, 'torito', ['maxima', 'qute']);

  const motorRow = matrix.rows.find((r) => r.system.id === 'motor_enfriamiento')!;
  assert.equal(motorRow.baseCount, 2);
  assert.equal(motorRow.cells[0].sharedCount, 2); // maxima shares 01100342==1100342 and 39128321
  assert.equal(motorRow.cells[0].pctOfBase, 100);
  assert.equal(motorRow.cells[1].sharedCount, 1); // qute shares 01100342
  assert.equal(motorRow.cells[1].pctOfBase, 50);

  const glpRow = matrix.rows.find((r) => r.system.id === 'glp_gnc')!;
  assert.equal(glpRow.baseCount, 1);
  assert.equal(glpRow.cells[0].sharedCount, 0);

  assert.equal(matrix.baseTotalUnique, 3);
  assert.equal(matrix.totalSharedByTarget.maxima, 2);
  assert.equal(matrix.totalSharedByTarget.qute, 1);
});

test('computePairwiseMatrix is symmetric and breakdown exposes canonical codes and plates', () => {
  const maps = buildLookupMaps(CMP_SAMPLE);
  const compIdx = buildComparisonIndex(CMP_SAMPLE, maps, 'ALL');
  const pair = computePairwiseMatrix(compIdx, ['torito', 'maxima', 'qute'], 'ALL');

  assert.equal(pair[0][1].sharedCount, 2);
  assert.equal(pair[1][0].sharedCount, 2);
  assert.equal(pair[0][2].sharedCount, 1);
  assert.equal(pair[1][2].sharedCount, 1);

  const breakdown = getSharedPartsBreakdown(compIdx, 'torito', 'maxima', 'motor_enfriamiento');
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].code, '01100342');
  assert.equal(breakdown[0].occA.plate.plateNo, '1');
  assert.equal(breakdown[0].occB.plate.plateNo, '1');
});

test('fuel filter and catalog presets filter accurately', () => {
  const maps = buildLookupMaps(CMP_SAMPLE);
  const lpgIdx = buildComparisonIndex(CMP_SAMPLE, maps, 'LPG_ONLY');
  const matrix = computeVsBaseMatrix(lpgIdx, 'torito', ['maxima']);
  assert.equal(matrix.baseTotalUnique, 1);
  assert.equal(matrix.totalTargetUnique.maxima, 0);

  const lpgSet = getCatalogLpgSet(CMP_SAMPLE);
  assert.deepEqual(getCatalogIdsForPreset(CMP_SAMPLE.catalogs, 'HAS_LPG', lpgSet), ['torito']);
  assert.deepEqual(getCatalogIdsForPreset(CMP_SAMPLE.catalogs, 'ALL_3R', lpgSet), ['torito', 'maxima']);
  assert.deepEqual(getCatalogIdsForPreset(CMP_SAMPLE.catalogs, 'ALL_4R', lpgSet), ['qute']);
  assert.deepEqual(getCatalogIdsForPreset(CMP_SAMPLE.catalogs, 'MAXIMA', lpgSet), ['maxima']);
  assert.deepEqual(getCatalogIdsForPreset(CMP_SAMPLE.catalogs, 'QUTE', lpgSet), ['qute']);
});
