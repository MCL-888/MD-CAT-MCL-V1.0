import {Capacitor} from '@capacitor/core';
import {Directory, Encoding, Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import type {AdvisorContact, AppSettings, ClientFollowUp, PlatePin} from '../types/catalog';
import {sanitizeAdvisorContact, sanitizeBaseUrl, sanitizeSuiteUrl} from './appSettings';
import {sanitizeFollowUp} from './followUpLogic';
import {clampNormalized} from './pinHelpers';
import {normalizePartCode, safeJsonParse} from './searchLogic';

export interface FieldBackupSettings {
  theme: 'light' | 'dark';
  catalogBaseUrl: string;
  mdSuiteUrl: string;
  lruMaxMb: number;
  advisor: AdvisorContact;
}

export interface MdCatalogosBackupV1 {
  format: 'md_catalogos_backup_v1';
  schemaVersion: 1;
  exportedAt: string;
  settings: FieldBackupSettings;
  favoriteCatalogIds: string[];
  recentSearches: string[];
  platePins: Record<string, PlatePin[]>;
  followUps: ClientFollowUp[];
}

export const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024; // 10 MB safety cap

export function buildFieldBackupPayload(params: {
  settings: AppSettings;
  favoriteCatalogIds: string[];
  recentSearches: string[];
  platePins: Record<string, PlatePin[]>;
  followUps: ClientFollowUp[];
}): MdCatalogosBackupV1 {
  // Never include pinHash in exported backups
  return {
    format: 'md_catalogos_backup_v1',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      theme: params.settings.theme === 'dark' ? 'dark' : 'light',
      catalogBaseUrl: sanitizeBaseUrl(params.settings.catalogBaseUrl),
      mdSuiteUrl: sanitizeSuiteUrl(params.settings.mdSuiteUrl),
      lruMaxMb: Math.max(10, Math.min(1000, Number(params.settings.lruMaxMb) || 120)),
      advisor: sanitizeAdvisorContact(params.settings.advisor),
    },
    favoriteCatalogIds: Array.from(new Set(params.favoriteCatalogIds.filter(Boolean))),
    recentSearches: params.recentSearches.slice(0, 8),
    platePins: params.platePins,
    followUps: params.followUps,
  };
}

function sanitizePin(raw: unknown): PlatePin | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PlatePin>;
  const code = normalizePartCode(String(obj.code || ''));
  if (!code) return null;
  const color = typeof obj.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(obj.color.trim())
    ? obj.color.trim()
    : '#0B5ED7';
  return {
    code,
    figNo: typeof obj.figNo === 'string' ? obj.figNo.trim().slice(0, 24) : '',
    x: clampNormalized(Number(obj.x) || 0.5),
    y: clampNormalized(Number(obj.y) || 0.5),
    shape: obj.shape === 'circle' ? 'circle' : 'arrow',
    color,
  };
}

export function validateFieldBackupPayload(rawTextOrObj: string | unknown): MdCatalogosBackupV1 {
  const raw = typeof rawTextOrObj === 'string' ? safeJsonParse(rawTextOrObj) : rawTextOrObj;
  if (!raw || typeof raw !== 'object') {
    throw new Error('El archivo de respaldo no es un JSON válido.');
  }
  const obj = raw as Partial<MdCatalogosBackupV1>;
  if (obj.format !== 'md_catalogos_backup_v1') {
    throw new Error('Este archivo no corresponde a un respaldo de MD Catálogos.');
  }

  const rawSettings = (obj.settings || {}) as Partial<FieldBackupSettings>;
  const settings: FieldBackupSettings = {
    theme: rawSettings.theme === 'dark' ? 'dark' : 'light',
    catalogBaseUrl: sanitizeBaseUrl(rawSettings.catalogBaseUrl),
    mdSuiteUrl: sanitizeSuiteUrl(rawSettings.mdSuiteUrl),
    lruMaxMb: Math.max(10, Math.min(1000, Number(rawSettings.lruMaxMb) || 120)),
    advisor: sanitizeAdvisorContact(rawSettings.advisor),
  };

  const favoriteCatalogIds = Array.isArray(obj.favoriteCatalogIds)
    ? Array.from(
        new Set(
          obj.favoriteCatalogIds
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim().slice(0, 140)),
        ),
      )
    : [];

  const recentSearches = Array.isArray(obj.recentSearches)
    ? obj.recentSearches
        .filter((x): x is string => typeof x === 'string' && x.trim().length >= 2)
        .map((x) => x.trim().slice(0, 80))
        .slice(0, 8)
    : [];

  const platePins: Record<string, PlatePin[]> = {};
  if (obj.platePins && typeof obj.platePins === 'object' && !Array.isArray(obj.platePins)) {
    for (const [plateId, list] of Object.entries(obj.platePins)) {
      if (!plateId || plateId === '__proto__' || plateId === 'constructor') continue;
      if (!Array.isArray(list)) continue;
      const cleanList = list.map(sanitizePin).filter((p): p is PlatePin => Boolean(p));
      if (cleanList.length > 0) {
        platePins[plateId.slice(0, 180)] = cleanList;
      }
    }
  }

  const followUps = Array.isArray(obj.followUps)
    ? obj.followUps
        .map(sanitizeFollowUp)
        .filter((f): f is ClientFollowUp => Boolean(f))
    : [];

  return {
    format: 'md_catalogos_backup_v1',
    schemaVersion: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    settings,
    favoriteCatalogIds,
    recentSearches,
    platePins,
    followUps,
  };
}

export function mergePlatePinsMaps(
  existing: Record<string, PlatePin[]>,
  incoming: Record<string, PlatePin[]>,
): Record<string, PlatePin[]> {
  const out: Record<string, PlatePin[]> = {...existing};
  for (const [plateId, incPins] of Object.entries(incoming)) {
    const prev = out[plateId] || [];
    const byCode = new Map<string, PlatePin>();
    for (const p of prev) byCode.set(p.code, p);
    for (const p of incPins) byCode.set(p.code, p);
    out[plateId] = Array.from(byCode.values());
  }
  return out;
}

export async function exportBackupJsonFile(
  payload: MdCatalogosBackupV1,
  options: {share?: boolean; notify?: (msg: string) => void} = {},
): Promise<string> {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const filename = `MD_Catalogos_Respaldo_${stamp}.json`;
  const jsonText = JSON.stringify(payload, null, 2);

  if (Capacitor.isNativePlatform()) {
    try {
      const written = await Filesystem.writeFile({
        path: filename,
        data: jsonText,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      await Share.share({
        title: 'Respaldo MD Catálogos',
        dialogTitle: `Guardar o compartir ${filename}`,
        files: [written.uri],
      });
      options.notify?.(`Respaldo listo: ${filename}`);
      return filename;
    } catch (e: any) {
      if (e?.name === 'AbortError' || /cancel/i.test(String(e?.message || ''))) return filename;
      options.notify?.('No se pudo compartir el respaldo en este dispositivo.');
      return filename;
    }
  }

  if (options.share) {
    try {
      const file = new File([jsonText], filename, {type: 'application/json'});
      const nav = navigator as Navigator & {canShare?: (d: ShareData) => boolean};
      if (nav.share && (!nav.canShare || nav.canShare({files: [file]}))) {
        await nav.share({title: 'Respaldo MD Catálogos', files: [file]});
        options.notify?.(`Respaldo compartido: ${filename}`);
        return filename;
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || /cancel/i.test(String(e?.message || ''))) return filename;
    }
  }

  const blob = new Blob([jsonText], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  options.notify?.(`Respaldo descargado: ${filename}`);
  return filename;
}
