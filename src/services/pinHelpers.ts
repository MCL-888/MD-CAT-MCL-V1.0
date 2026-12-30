import type {PartEntry, PlatePin} from '../types/catalog';
import {isQtyActive, normalizePartCode, stripLeadingZeros} from './searchLogic';

export const PIN_PALETTE = [
  '#DC2626', // rojo intenso
  '#0D9488', // verde azulado (3R)
  '#16A34A', // verde esmeralda
  '#D97706', // ámbar
  '#6D28D9', // morado
  '#2563EB', // azul contraste
] as const;

export function getPinColor(index: number): string {
  return PIN_PALETTE[Math.abs(index) % PIN_PALETTE.length];
}

export function clampNormalized(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(0.99, Math.max(0.01, Number(value.toFixed(4))));
}

export function codesMatch(a: string, b: string): boolean {
  const na = normalizePartCode(a);
  const nb = normalizePartCode(b);
  if (!na || !nb) return false;
  return na === nb || stripLeadingZeros(na) === stripLeadingZeros(nb);
}

export function toggleSelectedCode(selectedCodes: string[], rawCode: string): string[] {
  const norm = normalizePartCode(rawCode);
  if (!norm) return selectedCodes;
  const idx = selectedCodes.findIndex((c) => codesMatch(c, norm));
  if (idx >= 0) {
    return selectedCodes.filter((_, i) => i !== idx);
  }
  return [...selectedCodes, norm];
}

export function findNextUnpinnedCode(
  selectedCodes: string[],
  pins: PlatePin[],
  justPinnedCode?: string,
): string | null {
  const pinnedSet = new Set(pins.map((p) => stripLeadingZeros(p.code)));
  if (justPinnedCode) pinnedSet.add(stripLeadingZeros(justPinnedCode));
  for (const code of selectedCodes) {
    if (!pinnedSet.has(stripLeadingZeros(code))) {
      return code;
    }
  }
  return null;
}

export function upsertPlatePin(pins: PlatePin[], nextPin: PlatePin): PlatePin[] {
  const filtered = pins.filter((p) => !codesMatch(p.code, nextPin.code));
  return [...filtered, nextPin];
}

export function removePlatePin(pins: PlatePin[], code: string): PlatePin[] {
  return pins.filter((p) => !codesMatch(p.code, code));
}

export function formatPinCalloutLabel(pin: Pick<PlatePin, 'code' | 'figNo'>): string {
  const fig = String(pin.figNo || '').trim();
  const code = String(pin.code || '').trim();
  if (fig && code) return `#${fig} · ${code}`;
  if (code) return code;
  if (fig) return `#${fig}`;
  return '';
}

export function formatDiagramPartBadge(entry: Pick<PartEntry, 'code' | 'figNo'>): string {
  const fig = String(entry.figNo || '').trim();
  const code = String(entry.code || '').trim();
  if (fig && code) return `Globo No. ${fig} · N/P ${code}`;
  if (code) return `N/P ${code}`;
  if (fig) return `Globo No. ${fig}`;
  return '';
}

export function formatSelectionSummaryText(
  catalogName: string,
  plateNo: string,
  plateTitleEs: string,
  parts: PartEntry[],
): string {
  const lines = [`${catalogName} · Lámina ${plateNo}: ${plateTitleEs}`];
  const stdLabels: Record<string, string> = {pet: 'PET', cng: 'CNG', lpg: 'LPG'};
  for (const p of parts) {
    const qtyParts: string[] = [];
    for (const [k, v] of Object.entries(p.qty || {})) {
      if (isQtyActive(v)) {
        const lbl = stdLabels[k.toLowerCase()] || k;
        qtyParts.push(`${lbl}:${String(v).trim()}`);
      }
    }
    const qtyStr = qtyParts.length ? ` [${qtyParts.join(' / ')}]` : '';
    const figStr = p.figNo ? `#${p.figNo} · ` : '';
    lines.push(`- ${figStr}${p.code} — ${p.descEs || p.descEn}${qtyStr}`);
  }
  return lines.join('\n');
}
