import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampNormalized,
  codesMatch,
  findNextUnpinnedCode,
  formatDiagramPartBadge,
  formatPinCalloutLabel,
  formatSelectionSummaryText,
  getPinColor,
  PIN_PALETTE,
  removePlatePin,
  toggleSelectedCode,
  upsertPlatePin,
} from './pinHelpers';
import type {PartEntry, PlatePin} from '../types/catalog';

test('toggleSelectedCode adds and removes codes with leading-zero tolerance', () => {
  let sel = toggleSelectedCode([], '01100342');
  assert.deepEqual(sel, ['01100342']);

  sel = toggleSelectedCode(sel, 'AA102088');
  assert.deepEqual(sel, ['01100342', 'AA102088']);

  // Toggling without leading zero removes matching code
  sel = toggleSelectedCode(sel, '1100342');
  assert.deepEqual(sel, ['AA102088']);
});

test('upsertPlatePin, removePlatePin, and findNextUnpinnedCode manage pins cleanly', () => {
  const pin1: PlatePin = {
    code: 'AA102088',
    figNo: '1',
    x: 0.25,
    y: 0.4,
    shape: 'arrow',
    color: getPinColor(0),
  };
  let pins = upsertPlatePin([], pin1);
  assert.equal(pins.length, 1);
  assert.equal(findNextUnpinnedCode(['AA102088', 'DK101067'], pins), 'DK101067');

  // Updating an existing code replaces instead of duplicating
  pins = upsertPlatePin(pins, {...pin1, x: 0.5, shape: 'circle'});
  assert.equal(pins.length, 1);
  assert.equal(pins[0].x, 0.5);
  assert.equal(pins[0].shape, 'circle');

  pins = removePlatePin(pins, 'AA102088');
  assert.equal(pins.length, 0);
  assert.equal(codesMatch('01100342', '1100342'), true);
});

test('clampNormalized keeps pin coordinates strictly inside the image bounds', () => {
  assert.equal(clampNormalized(-0.4), 0.01);
  assert.equal(clampNormalized(1.5), 0.99);
  assert.equal(clampNormalized(0.34567), 0.3457);
  assert.equal(getPinColor(PIN_PALETTE.length), PIN_PALETTE[0]);
});

test('formatPinCalloutLabel and formatDiagramPartBadge always include part number', () => {
  assert.equal(formatPinCalloutLabel({figNo: '18', code: '24121268'}), '#18 · 24121268');
  assert.equal(formatPinCalloutLabel({figNo: '', code: '24121268'}), '24121268');
  assert.equal(formatPinCalloutLabel({figNo: ' 4 ', code: ' AA102088 '}), '#4 · AA102088');
  assert.equal(formatPinCalloutLabel({figNo: '7', code: ''}), '#7');

  assert.equal(formatDiagramPartBadge({figNo: '18', code: '24121268'}), 'Globo No. 18 · N/P 24121268');
  assert.equal(formatDiagramPartBadge({figNo: '', code: '24121268'}), 'N/P 24121268');
  assert.equal(formatDiagramPartBadge({figNo: ' 12 ', code: ' 39128321 '}), 'Globo No. 12 · N/P 39128321');
  assert.equal(formatDiagramPartBadge({figNo: '5', code: ''}), 'Globo No. 5');
});

test('formatSelectionSummaryText formats multi-part quote summary clearly', () => {
  const parts: PartEntry[] = [
    {
      code: 'AA102088',
      catalogId: 're_4s_torito_2020',
      plateId: 'p1',
      figNo: '1',
      descEn: 'Intake valve',
      descEs: 'Válvula de admisión',
      qty: {pet: '1', cng: '1', lpg: '-'},
    },
  ];
  const text = formatSelectionSummaryText('RE 4S Torito (2020)', '7', 'Balancines', parts);
  assert.match(text, /RE 4S Torito \(2020\) · Lámina 7: Balancines/);
  assert.match(text, /#1 · AA102088 — Válvula de admisión \[PET:1 \/ CNG:1\]/);
});
