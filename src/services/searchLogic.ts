import type {
  CatalogMeta,
  FuelFilter,
  KitDefinition,
  MasterCatalogIndex,
  PartEntry,
  PartOccurrence,
  PartReplacement,
  PartSearchGroup,
  PlateInfo,
  Segment,
  SegmentFilter,
} from '../types/catalog';

export function normalizePartCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function stripLeadingZeros(code: string): string {
  const norm = normalizePartCode(code);
  return norm.replace(/^0+(?=[A-Z0-9])/, '');
}

export function normalizeText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isQtyActive(val?: string): boolean {
  const s = String(val || '').trim();
  return s !== '' && s !== '-' && s !== '--' && s !== '–' && s !== '—';
}

export function resolveCatalogBaseUrl(configured?: string): string {
  const raw = String(configured || '').trim() || './catalog-data/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export function sanitizeRelativeAssetPath(raw?: string): string {
  const s = String(raw || '').trim().replace(/\\/g, '/');
  if (!s) return '';
  // Reject dangerous schemes, external URLs, control chars, or directory traversal
  if (/^(https?:|data:|blob:|javascript:|vbscript:)/i.test(s) || s.startsWith('//')) return '';
  if (/[\u0000-\u001f\u007f]/.test(s)) return '';
  const clean = s.replace(/^\/+/, '');
  const parts = clean.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '..' || p === '.')) return '';
  return parts.join('/');
}

export function resolveCatalogAssetUrl(baseUrl: string, relativePath: string): string {
  const cleanRel = String(relativePath || '').replace(/^\/+/, '');
  if (/^blob:/i.test(cleanRel)) {
    return cleanRel;
  }
  const safeRel = sanitizeRelativeAssetPath(cleanRel);
  if (!safeRel) return '';
  return `${resolveCatalogBaseUrl(baseUrl)}${safeRel}`;
}

export function resolveIndexUrl(baseUrl: string): string {
  const clean = String(baseUrl || '').trim() || './catalog-data/';
  if (/\.json(\?.*)?$/i.test(clean)) {
    return clean;
  }
  return `${resolveCatalogBaseUrl(clean)}catalog_index.json`;
}

export function resolveManifestUrl(baseUrl: string): string {
  const clean = String(baseUrl || '').trim() || './catalog-data/';
  if (/\.json(\?.*)?$/i.test(clean)) {
    return clean;
  }
  return `${resolveCatalogBaseUrl(clean)}catalog_manifest.json`;
}

export interface QtyDisplayEntry {
  key: string;
  label: string;
  value: string;
  active: boolean;
  isLpg?: boolean;
}

const STANDARD_FUEL_LABELS: Record<string, string> = {
  pet: 'PET',
  cng: 'CNG',
  lpg: 'LPG',
};

/**
 * Returns normalized dynamic quantity columns for a plate/catalog.
 * For 3R/4R catalogs without explicit qtyColumns, defaults to ['pet', 'cng', 'lpg'].
 */
export function getPlateQtyColumns(plate?: PlateInfo | null, catalog?: CatalogMeta | null): string[] {
  if (plate?.qtyColumns && plate.qtyColumns.length > 0) return plate.qtyColumns;
  if (catalog?.qtyColumns && catalog.qtyColumns.length > 0) return catalog.qtyColumns;
  if (catalog?.segment === '2R') return ['Cant.'];
  return ['pet', 'cng', 'lpg'];
}

export function formatQtyColumnLabel(colKey: string): string {
  return STANDARD_FUEL_LABELS[colKey.toLowerCase()] || colKey;
}

/**
 * Extracts active (or all) quantity entries for any part (3R/4R PET/CNG/LPG or 2R dynamic model variants).
 */
export function getPartQtyEntries(
  entry: PartEntry,
  options?: {onlyActive?: boolean; columns?: string[]},
): QtyDisplayEntry[] {
  const qty = entry.qty || {};
  const onlyActive = options?.onlyActive ?? false;
  const cols = options?.columns && options.columns.length > 0 ? options.columns : Object.keys(qty);
  const out: QtyDisplayEntry[] = [];
  for (const key of cols) {
    const raw = qty[key];
    const active = isQtyActive(raw);
    if (onlyActive && !active) continue;
    out.push({
      key,
      label: formatQtyColumnLabel(key),
      value: active ? String(raw).trim() : '—',
      active,
      isLpg: key.toLowerCase() === 'lpg' && Boolean(entry.lpgOnly),
    });
  }
  return out;
}

export function formatPartQtyInline(entry: PartEntry): string {
  const active = getPartQtyEntries(entry, {onlyActive: true});
  if (!active.length) return '';
  return active.map((e) => `${e.label}: ${e.value}`).join(' · ');
}

export function countUnsupported2RCatalogs(_data: unknown): number {
  // 2R is now natively supported
  return 0;
}

export function validateMasterIndex(data: unknown): MasterCatalogIndex {
  if (!data || typeof data !== 'object') {
    throw new Error('El archivo JSON no contiene un objeto válido.');
  }
  const obj = data as Partial<MasterCatalogIndex>;
  if (!Array.isArray(obj.catalogs) || !Array.isArray(obj.plates) || !Array.isArray(obj.parts)) {
    throw new Error('Faltan arreglos requeridos (catalogs, plates, parts) en catalog_index.json.');
  }
  const allowedCatalogs = obj.catalogs
    .filter(
      (c): c is CatalogMeta =>
        Boolean(c) && (c.segment === '2R' || c.segment === '3R' || c.segment === '4R'),
    )
    .map((c) => ({
      ...c,
      coverPath: c.coverPath ? sanitizeRelativeAssetPath(c.coverPath) || undefined : undefined,
    }));
  const allowedCatalogIds = new Set(allowedCatalogs.map((c) => c.id));
  const allowedPlates = obj.plates
    .filter((pl) => allowedCatalogIds.has(pl.catalogId))
    .map((pl) => ({
      ...pl,
      imagePath: sanitizeRelativeAssetPath(pl.imagePath),
    }));
  const allowedPlateIds = new Set(allowedPlates.map((pl) => pl.id));

  return {
    schemaVersion: 1,
    generatedAt: typeof obj.generatedAt === 'string' ? obj.generatedAt : new Date().toISOString(),
    catalogs: allowedCatalogs,
    plates: allowedPlates,
    parts: obj.parts
      .filter((p) => allowedCatalogIds.has(p.catalogId) && allowedPlateIds.has(p.plateId))
      .map((p) => ({
        ...p,
        code: normalizePartCode(p.code),
        qty: p.qty || {},
        lpgOnly:
          typeof p.lpgOnly === 'boolean'
            ? p.lpgOnly
            : !isQtyActive(p.qty?.pet) && !isQtyActive(p.qty?.cng) && isQtyActive(p.qty?.lpg),
      })),
    replacements: Array.isArray(obj.replacements)
      ? obj.replacements
          .filter((r) => allowedCatalogIds.has(r.catalogId))
          .map((r) => ({
            ...r,
            oldCode: r.oldCode ? normalizePartCode(r.oldCode) : '',
            newCode: r.newCode ? normalizePartCode(r.newCode) : '',
          }))
      : [],
    kits: Array.isArray(obj.kits)
      ? obj.kits
          .filter((k) => allowedCatalogIds.has(k.catalogId))
          .map((k) => ({
            ...k,
            kitCode: normalizePartCode(k.kitCode),
            items: Array.isArray(k.items)
              ? k.items.map((it) => ({...it, code: normalizePartCode(it.code)}))
              : [],
          }))
      : [],
  };
}

/**
 * Merges multiple validated index shards (e.g. 3R/4R + 2R + user-imported catalogs).
 * Later shards override earlier ones with the same catalogId.
 */
export function mergeMasterIndexes(shards: MasterCatalogIndex[]): MasterCatalogIndex {
  const catalogById = new Map<string, CatalogMeta>();
  const platesByCat = new Map<string, PlateInfo[]>();
  const partsByCat = new Map<string, PartEntry[]>();
  const repsByCat = new Map<string, PartReplacement[]>();
  const kitsByCat = new Map<string, KitDefinition[]>();
  let latestDate = '';

  for (const shard of shards) {
    if (shard.generatedAt && shard.generatedAt > latestDate) {
      latestDate = shard.generatedAt;
    }
    for (const c of shard.catalogs) {
      catalogById.set(c.id, c);
      platesByCat.set(c.id, []);
      partsByCat.set(c.id, []);
      repsByCat.set(c.id, []);
      kitsByCat.set(c.id, []);
    }
    for (const pl of shard.plates) {
      platesByCat.get(pl.catalogId)?.push(pl);
    }
    for (const pt of shard.parts) {
      partsByCat.get(pt.catalogId)?.push(pt);
    }
    for (const rp of shard.replacements) {
      repsByCat.get(rp.catalogId)?.push(rp);
    }
    for (const k of shard.kits) {
      kitsByCat.get(k.catalogId)?.push(k);
    }
  }

  const catalogs: CatalogMeta[] = [];
  const plates: PlateInfo[] = [];
  const parts: PartEntry[] = [];
  const replacements: PartReplacement[] = [];
  const kits: KitDefinition[] = [];

  for (const [cid, cat] of catalogById.entries()) {
    catalogs.push(cat);
    plates.push(...(platesByCat.get(cid) || []));
    parts.push(...(partsByCat.get(cid) || []));
    replacements.push(...(repsByCat.get(cid) || []));
    kits.push(...(kitsByCat.get(cid) || []));
  }

  return {
    schemaVersion: 1,
    generatedAt: latestDate || new Date().toISOString(),
    catalogs,
    plates,
    parts,
    replacements,
    kits,
  };
}

export interface SearchOptions {
  segment?: SegmentFilter;
  fuel?: FuelFilter;
  onlyWithReplacement?: boolean;
  onlyInKit?: boolean;
  limit?: number;
}

export interface IndexedPartMeta {
  entry: PartEntry;
  catalog: CatalogMeta;
  plate: PlateInfo;
  groupKey: string;
  strippedCode: string;
  searchHay: string;
  descHay: string;
}

export interface PrecomputedMaps {
  catalogMap: Map<string, CatalogMeta>;
  plateMap: Map<string, PlateInfo>;
  catalogPlatesMap: Map<string, PlateInfo[]>;
  platePartsMap: Map<string, PartEntry[]>;
  partsByGroupKey: Map<string, PartEntry[]>;
  indexedParts: IndexedPartMeta[];
  lpgOnlyCount: number;
  replacedByMap: Map<string, PartReplacement[]>;
  replacesMap: Map<string, PartReplacement[]>;
  inKitMap: Map<string, KitDefinition[]>;
  kitByCode: Map<string, KitDefinition>;
}

const SEGMENT_ORDER: Record<Segment, number> = {
  '2R': 0,
  '3R': 1,
  '4R': 2,
};

function parseLeadingNum(raw?: string): number {
  const m = String(raw || '').match(/\d+/);
  return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER;
}

export function sortOccurrences(occurrences: PartOccurrence[]): PartOccurrence[] {
  return [...occurrences].sort((a, b) => {
    const segDiff = (SEGMENT_ORDER[a.catalog.segment] ?? 9) - (SEGMENT_ORDER[b.catalog.segment] ?? 9);
    if (segDiff !== 0) return segDiff;
    const catDiff = a.catalog.name.localeCompare(b.catalog.name, 'es');
    if (catDiff !== 0) return catDiff;
    const pDiff = parseLeadingNum(a.plate.plateNo) - parseLeadingNum(b.plate.plateNo);
    if (pDiff !== 0) return pDiff;
    const pStr = a.plate.plateNo.localeCompare(b.plate.plateNo, 'es');
    if (pStr !== 0) return pStr;
    const fDiff = parseLeadingNum(a.entry.figNo) - parseLeadingNum(b.entry.figNo);
    if (fDiff !== 0) return fDiff;
    return String(a.entry.figNo || '').localeCompare(String(b.entry.figNo || ''), 'es');
  });
}

function pickCanonicalCode(current: string, candidate: string): string {
  if (candidate.length > current.length) return candidate;
  if (candidate.length === current.length && candidate.localeCompare(current) < 0) return candidate;
  return current;
}

export function buildLookupMaps(index: MasterCatalogIndex): PrecomputedMaps {
  const catalogMap = new Map<string, CatalogMeta>();
  for (const c of index.catalogs) catalogMap.set(c.id, c);

  const plateMap = new Map<string, PlateInfo>();
  const catalogPlatesMap = new Map<string, PlateInfo[]>();
  const plateNormTitle = new Map<string, string>();
  for (const pl of index.plates) {
    plateMap.set(pl.id, pl);
    plateNormTitle.set(pl.id, normalizeText(`${pl.titleEs} ${pl.titleEn}`));
    const arr = catalogPlatesMap.get(pl.catalogId);
    if (arr) {
      arr.push(pl);
    } else {
      catalogPlatesMap.set(pl.catalogId, [pl]);
    }
  }

  const platePartsMap = new Map<string, PartEntry[]>();
  const partsByGroupKey = new Map<string, PartEntry[]>();
  const indexedParts: IndexedPartMeta[] = [];
  let lpgOnlyCount = 0;
  for (const entry of index.parts) {
    if (entry.lpgOnly) lpgOnlyCount += 1;

    const pArr = platePartsMap.get(entry.plateId);
    if (pArr) {
      pArr.push(entry);
    } else {
      platePartsMap.set(entry.plateId, [entry]);
    }

    const strippedCode = stripLeadingZeros(entry.code);
    const groupKey = strippedCode || entry.code;
    const gArr = partsByGroupKey.get(groupKey);
    if (gArr) {
      gArr.push(entry);
    } else {
      partsByGroupKey.set(groupKey, [entry]);
    }

    const catalog = catalogMap.get(entry.catalogId);
    const plate = plateMap.get(entry.plateId);
    if (catalog && plate) {
      const descHay = normalizeText(`${entry.descEs} ${entry.descEn}`);
      const notesNorm = entry.notes ? normalizeText(entry.notes) : '';
      const plateHay = plateNormTitle.get(plate.id) || '';
      const searchHay = `${descHay} ${notesNorm} ${plateHay}`;
      indexedParts.push({
        entry,
        catalog,
        plate,
        groupKey,
        strippedCode,
        searchHay,
        descHay,
      });
    }
  }

  const replacedByMap = new Map<string, PartReplacement[]>();
  const replacesMap = new Map<string, PartReplacement[]>();
  for (const r of index.replacements) {
    if (r.oldCode) {
      const arr = replacedByMap.get(r.oldCode) || [];
      arr.push(r);
      replacedByMap.set(r.oldCode, arr);
      const stripped = stripLeadingZeros(r.oldCode);
      if (stripped !== r.oldCode) {
        const sArr = replacedByMap.get(stripped) || [];
        sArr.push(r);
        replacedByMap.set(stripped, sArr);
      }
    }
    if (r.newCode) {
      const arr = replacesMap.get(r.newCode) || [];
      arr.push(r);
      replacesMap.set(r.newCode, arr);
      const stripped = stripLeadingZeros(r.newCode);
      if (stripped !== r.newCode) {
        const sArr = replacesMap.get(stripped) || [];
        sArr.push(r);
        replacesMap.set(stripped, sArr);
      }
    }
  }

  const kitByCode = new Map<string, KitDefinition>();
  const inKitMap = new Map<string, KitDefinition[]>();
  for (const k of index.kits) {
    kitByCode.set(k.kitCode, k);
    for (const item of k.items) {
      const arr = inKitMap.get(item.code) || [];
      if (!arr.some((x) => x.kitCode === k.kitCode)) arr.push(k);
      inKitMap.set(item.code, arr);
      const stripped = stripLeadingZeros(item.code);
      if (stripped !== item.code) {
        const sArr = inKitMap.get(stripped) || [];
        if (!sArr.some((x) => x.kitCode === k.kitCode)) sArr.push(k);
        inKitMap.set(stripped, sArr);
      }
    }
  }

  return {
    catalogMap,
    plateMap,
    catalogPlatesMap,
    platePartsMap,
    partsByGroupKey,
    indexedParts,
    lpgOnlyCount,
    replacedByMap,
    replacesMap,
    inKitMap,
    kitByCode,
  };
}

function getUniqueReplacements(map: Map<string, PartReplacement[]>, code: string): PartReplacement[] {
  const raw = [...(map.get(code) || []), ...(map.get(stripLeadingZeros(code)) || [])];
  const seen = new Set<string>();
  const out: PartReplacement[] = [];
  for (const r of raw) {
    const key = `${r.catalogId}|${r.oldCode}|${r.newCode}|${r.date || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(r);
    }
  }
  return out;
}

function getUniqueKits(map: Map<string, KitDefinition[]>, code: string): KitDefinition[] {
  const raw = [...(map.get(code) || []), ...(map.get(stripLeadingZeros(code)) || [])];
  const seen = new Set<string>();
  const out: KitDefinition[] = [];
  for (const k of raw) {
    const key = `${k.catalogId}|${k.kitCode}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(k);
    }
  }
  return out;
}

function computeCodeMatchScore(
  code: string,
  codeStripped: string,
  queryNorm: string,
  queryStripped: string,
): number {
  if (!queryNorm) return 0;
  if (code === queryNorm) return 100;
  if (queryStripped && codeStripped === queryStripped) return 96;
  if (code.startsWith(queryNorm)) return 82;
  if (queryStripped && codeStripped.startsWith(queryStripped)) return 76;
  if (code.includes(queryNorm)) return 62;
  if (queryStripped && codeStripped.length >= 4 && codeStripped.includes(queryStripped)) return 56;
  return 0;
}

const MECHANICAL_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['balata', 'balatas', 'zapata', 'zapatas', 'pastilla', 'brake shoe', 'brake pad', 'lining'],
  ['empaque', 'empaques', 'junta', 'juntas', 'gasket'],
  ['reten', 'retenes', 'sello', 'oil seal', 'seal'],
  ['balero', 'baleros', 'rodamiento', 'cojinete', 'bearing'],
  ['embrague', 'clutch'],
  ['chicote', 'chicotes', 'cable'],
  ['mofle', 'silenciador', 'escape', 'silencer', 'exhaust'],
  ['bujia', 'bujias', 'spark plug'],
  ['amortiguador', 'amortiguadores', 'shock'],
  ['carburador', 'carburetor', 'carburettor'],
  ['biela', 'connecting rod'],
  ['ciguenal', 'crankshaft'],
  ['piston', 'embolo'],
  ['rin', 'llanta', 'rueda', 'wheel', 'rim'],
  ['faro', 'head lamp', 'headlamp', 'headlight'],
  ['calavera', 'tail lamp', 'taillamp', 'taillight'],
  ['marcha', 'arranque', 'starter'],
  ['cadena', 'chain'],
  ['sprocket', 'catarina', 'estrella', 'pinon'],
  ['horquilla', 'telescopica', 'fork'],
  ['manubrio', 'handlebar', 'handle'],
  ['salpicadera', 'guardafango', 'lodera', 'fender'],
  ['asiento', 'seat'],
  ['tanque', 'tank'],
  ['filtro', 'filter'],
  ['bobina', 'coil'],
  ['estator', 'stator', 'magneto'],
  ['regulador', 'rectificador', 'regulator', 'rectifier'],
  ['velocimetro', 'tablero', 'speedometer'],
  ['bomba', 'pump'],
  ['valvula', 'valvulas', 'valve'],
  ['resorte', 'muelle', 'spring'],
  ['tornillo', 'perno', 'bolt', 'screw'],
  ['tuerca', 'nut'],
  ['rondana', 'arandela', 'washer'],
  ['buje', 'bushing', 'bush'],
  ['palanca', 'lever'],
  ['espejo', 'mirror'],
  ['freno', 'frenos', 'brake'],
  ['carter', 'crankcase'],
  ['cabeza', 'culata', 'cylinder head'],
];

const SYNONYM_MAP = new Map<string, readonly string[]>();
for (const group of MECHANICAL_SYNONYM_GROUPS) {
  for (const term of group) {
    SYNONYM_MAP.set(term, group);
  }
}

export function getTokenAlternatives(token: string): readonly string[] {
  return SYNONYM_MAP.get(token) || [token];
}

function tokenMatchesHay(hay: string, alts: readonly string[]): boolean {
  for (let i = 0; i < alts.length; i++) {
    if (hay.includes(alts[i])) return true;
  }
  return false;
}

function computeTextMatchScorePrecomputed(
  searchHay: string,
  descHay: string,
  queryTokens: string[],
  tokenAlts: readonly (readonly string[])[],
): number {
  if (!queryTokens.length) return 0;
  let usedSynonym = false;
  for (let i = 0; i < queryTokens.length; i++) {
    if (searchHay.includes(queryTokens[i])) continue;
    const alts = tokenAlts[i];
    if (alts.length > 1 && tokenMatchesHay(searchHay, alts)) {
      usedSynonym = true;
      continue;
    }
    return 0;
  }
  let allInDesc = true;
  for (let i = 0; i < queryTokens.length; i++) {
    if (!tokenMatchesHay(descHay, tokenAlts[i])) {
      allInDesc = false;
      break;
    }
  }
  if (!allInDesc) return usedSynonym ? 26 : 30;
  return usedSynonym ? 42 : 48;
}

export function getSegmentBreakdown(
  occurrences: PartOccurrence[],
): {catalogIds: string[]; segmentCounts: Record<Segment, number>} {
  const seenCatalogs = new Set<string>();
  const segmentCounts: Record<Segment, number> = {'2R': 0, '3R': 0, '4R': 0};
  for (const occ of occurrences) {
    if (!seenCatalogs.has(occ.catalog.id)) {
      seenCatalogs.add(occ.catalog.id);
      segmentCounts[occ.catalog.segment] = (segmentCounts[occ.catalog.segment] || 0) + 1;
    }
  }
  return {catalogIds: Array.from(seenCatalogs), segmentCounts};
}

export function buildPartGroupForCode(
  index: MasterCatalogIndex,
  maps: PrecomputedMaps,
  rawCode: string,
): PartSearchGroup | null {
  const codeNorm = normalizePartCode(rawCode);
  const codeStripped = stripLeadingZeros(codeNorm);
  if (!codeNorm) return null;

  const groupKey = codeStripped || codeNorm;
  const matched = maps.partsByGroupKey.get(groupKey) || [];
  if (!matched.length) return null;

  const occurrences: PartOccurrence[] = [];
  for (const entry of matched) {
    const catalog = maps.catalogMap.get(entry.catalogId);
    const plate = maps.plateMap.get(entry.plateId);
    if (catalog && plate) occurrences.push({entry, catalog, plate});
  }
  if (!occurrences.length) return null;

  const sortedOccurrences = sortOccurrences(occurrences);
  let canonicalCode = sortedOccurrences[0].entry.code;
  for (const o of sortedOccurrences) {
    canonicalCode = pickCanonicalCode(canonicalCode, o.entry.code);
  }
  const first =
    sortedOccurrences.find((o) => o.entry.descEs || o.entry.descEn)?.entry ||
    sortedOccurrences[0].entry;
  const {catalogIds, segmentCounts} = getSegmentBreakdown(sortedOccurrences);
  const pet = sortedOccurrences.some((o) => isQtyActive(o.entry.qty.pet));
  const cng = sortedOccurrences.some((o) => isQtyActive(o.entry.qty.cng));
  const lpg = sortedOccurrences.some((o) => isQtyActive(o.entry.qty.lpg));
  const lpgOnly = sortedOccurrences.some((o) => Boolean(o.entry.lpgOnly)) || (!pet && !cng && lpg);

  return {
    code: canonicalCode,
    descEs: first.descEs || first.descEn,
    descEn: first.descEn || first.descEs,
    occurrences: sortedOccurrences,
    catalogIds,
    catalogCount: catalogIds.length,
    totalCatalogCountAllSegments: catalogIds.length,
    segmentCounts,
    fuels: {pet, cng, lpg, lpgOnly},
    replacedBy: getUniqueReplacements(maps.replacedByMap, canonicalCode),
    replaces: getUniqueReplacements(maps.replacesMap, canonicalCode),
    inKits: getUniqueKits(maps.inKitMap, canonicalCode),
    asKit: maps.kitByCode.get(canonicalCode) || maps.kitByCode.get(codeNorm) || null,
    score: 100,
  };
}

export function searchCatalogIndex(
  index: MasterCatalogIndex,
  maps: PrecomputedMaps,
  rawQuery: string,
  options: SearchOptions = {},
): {groups: PartSearchGroup[]; totalMatches: number} {
  const {
    segment = 'ALL',
    fuel = 'ALL',
    onlyWithReplacement = false,
    onlyInKit = false,
    limit = 60,
  } = options;

  const trimmed = String(rawQuery || '').trim();
  const queryNorm = normalizePartCode(trimmed);
  const queryStripped = stripLeadingZeros(queryNorm);
  const queryTokens = normalizeText(trimmed)
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const tokenAlts = queryTokens.map((t) => getTokenAlternatives(t));

  const grouped = new Map<
    string,
    {canonicalCode: string; occurrences: PartOccurrence[]; bestScore: number}
  >();
  const allSegmentCatalogsByKey = new Map<string, Set<string>>();
  const trackAllSeg = segment !== 'ALL';

  const indexedParts = maps.indexedParts;
  for (let i = 0; i < indexedParts.length; i++) {
    const item = indexedParts[i];
    const {entry, catalog, plate, groupKey, strippedCode, searchHay, descHay} = item;

    if (trackAllSeg) {
      let catSet = allSegmentCatalogsByKey.get(groupKey);
      if (!catSet) {
        catSet = new Set<string>();
        allSegmentCatalogsByKey.set(groupKey, catSet);
      }
      catSet.add(catalog.id);
      if (catalog.segment !== segment) continue;
    }

    let score = 0;
    if (!trimmed) {
      score = 10;
    } else {
      const codeScore =
        queryNorm.length >= 2
          ? computeCodeMatchScore(entry.code, strippedCode, queryNorm, queryStripped)
          : 0;
      const textScore = queryTokens.length
        ? computeTextMatchScorePrecomputed(searchHay, descHay, queryTokens, tokenAlts)
        : 0;
      score = codeScore > textScore ? codeScore : textScore;
      if (score === 0) continue;
    }

    const existing = grouped.get(groupKey);
    if (existing) {
      existing.canonicalCode = pickCanonicalCode(existing.canonicalCode, entry.code);
      existing.occurrences.push({entry, catalog, plate});
      if (score > existing.bestScore) existing.bestScore = score;
    } else {
      grouped.set(groupKey, {
        canonicalCode: entry.code,
        occurrences: [{entry, catalog, plate}],
        bestScore: score,
      });
    }
  }

  const results: PartSearchGroup[] = [];
  for (const [groupKey, bucket] of grouped.entries()) {
    const code = bucket.canonicalCode;
    const sortedOccurrences = sortOccurrences(bucket.occurrences);
    const first =
      sortedOccurrences.find((o) => o.entry.descEs || o.entry.descEn)?.entry ||
      sortedOccurrences[0].entry;
    const {catalogIds, segmentCounts} = getSegmentBreakdown(sortedOccurrences);
    const totalCatalogCountAllSegments = trackAllSeg
      ? allSegmentCatalogsByKey.get(groupKey)?.size || catalogIds.length
      : catalogIds.length;
    const pet = sortedOccurrences.some((o) => isQtyActive(o.entry.qty.pet));
    const cng = sortedOccurrences.some((o) => isQtyActive(o.entry.qty.cng));
    const lpg = sortedOccurrences.some((o) => isQtyActive(o.entry.qty.lpg));
    const lpgOnly = sortedOccurrences.some((o) => Boolean(o.entry.lpgOnly)) || (!pet && !cng && lpg);

    if (fuel === 'PET' && !pet) continue;
    if (fuel === 'CNG' && !cng) continue;
    if (fuel === 'LPG_ONLY' && !lpgOnly) continue;

    const replacedBy = getUniqueReplacements(maps.replacedByMap, code);
    const replaces = getUniqueReplacements(maps.replacesMap, code);
    const inKits = getUniqueKits(maps.inKitMap, code);
    const asKit = maps.kitByCode.get(code) || null;

    if (onlyWithReplacement && replacedBy.length === 0 && replaces.length === 0) continue;
    if (onlyInKit && inKits.length === 0 && !asKit) continue;

    let bonus = 0;
    if (replacedBy.length || replaces.length) bonus += 2;
    if (inKits.length || asKit) bonus += 2;
    if (lpgOnly) bonus += 1;

    results.push({
      code,
      descEs: first.descEs || first.descEn,
      descEn: first.descEn || first.descEs,
      occurrences: sortedOccurrences,
      catalogIds,
      catalogCount: catalogIds.length,
      totalCatalogCountAllSegments,
      segmentCounts,
      fuels: {pet, cng, lpg, lpgOnly},
      replacedBy,
      replaces,
      inKits,
      asKit,
      score: bucket.bestScore + bonus,
    });
  }

  // Also surface codes that only appear in Kit List or Amendment Sheet
  if (fuel === 'ALL') {
    const resultKeys = new Set<string>();
    for (let i = 0; i < results.length; i++) {
      const rk = stripLeadingZeros(results[i].code) || results[i].code;
      resultKeys.add(rk);
    }

    for (const k of index.kits) {
      const catalog = maps.catalogMap.get(k.catalogId);
      if (!catalog) continue;
      if (segment !== 'ALL' && catalog.segment !== segment) continue;

      const kitStripped = stripLeadingZeros(k.kitCode);
      const kitKey = kitStripped || k.kitCode;
      if (!onlyWithReplacement && !grouped.has(kitKey) && !resultKeys.has(kitKey)) {
        let score = 0;
        if (!trimmed) {
          score = 8;
        } else {
          const codeScore =
            queryNorm.length >= 2
              ? computeCodeMatchScore(k.kitCode, kitStripped, queryNorm, queryStripped)
              : 0;
          const descHay = normalizeText(
            `${k.kitDescription} ${k.items.map((i) => `${i.code} ${i.description}`).join(' ')}`,
          );
          const textScore = queryTokens.length && queryTokens.every((t) => descHay.includes(t)) ? 44 : 0;
          score = Math.max(codeScore, textScore);
        }
        if (score > 0) {
          resultKeys.add(kitKey);
          results.push({
            code: k.kitCode,
            descEs: k.kitDescription,
            descEn: k.kitDescription,
            occurrences: [],
            catalogIds: [catalog.id],
            catalogCount: 1,
            totalCatalogCountAllSegments: allSegmentCatalogsByKey.get(kitKey)?.size || 1,
            segmentCounts: {
              '2R': catalog.segment === '2R' ? 1 : 0,
              '3R': catalog.segment === '3R' ? 1 : 0,
              '4R': catalog.segment === '4R' ? 1 : 0,
            },
            fuels: {pet: false, cng: false, lpg: false, lpgOnly: false},
            replacedBy: getUniqueReplacements(maps.replacedByMap, k.kitCode),
            replaces: getUniqueReplacements(maps.replacesMap, k.kitCode),
            inKits: getUniqueKits(maps.inKitMap, k.kitCode),
            asKit: k,
            score: score + 2,
          });
        }
      }

      if (!onlyWithReplacement) {
        for (const item of k.items) {
          const itemStripped = stripLeadingZeros(item.code);
          const itemKey = itemStripped || item.code;
          if (!item.code || grouped.has(itemKey) || resultKeys.has(itemKey)) continue;
          let score = 0;
          if (!trimmed) {
            if (!onlyInKit) continue;
            score = 6;
          } else {
            const codeScore =
              queryNorm.length >= 2
                ? computeCodeMatchScore(item.code, itemStripped, queryNorm, queryStripped)
                : 0;
            const textScore =
              queryTokens.length &&
              queryTokens.every((t) => normalizeText(item.description).includes(t))
                ? 40
                : 0;
            score = Math.max(codeScore, textScore);
          }
          if (score > 0) {
            resultKeys.add(itemKey);
            results.push({
              code: item.code,
              descEs: item.description,
              descEn: item.description,
              occurrences: [],
              catalogIds: [catalog.id],
              catalogCount: 1,
              totalCatalogCountAllSegments: allSegmentCatalogsByKey.get(itemKey)?.size || 1,
              segmentCounts: {
                '2R': catalog.segment === '2R' ? 1 : 0,
                '3R': catalog.segment === '3R' ? 1 : 0,
                '4R': catalog.segment === '4R' ? 1 : 0,
              },
              fuels: {pet: false, cng: false, lpg: false, lpgOnly: false},
              replacedBy: getUniqueReplacements(maps.replacedByMap, item.code),
              replaces: getUniqueReplacements(maps.replacesMap, item.code),
              inKits: getUniqueKits(maps.inKitMap, item.code),
              asKit: maps.kitByCode.get(item.code) || null,
              score: score + 1,
            });
          }
        }
      }
    }

    if (!onlyInKit) {
      for (const rep of index.replacements) {
        const catalog = maps.catalogMap.get(rep.catalogId);
        if (!catalog) continue;
        if (segment !== 'ALL' && catalog.segment !== segment) continue;
        const candidates = [rep.oldCode, rep.newCode].filter(Boolean);
        for (const repCode of candidates) {
          const repStripped = stripLeadingZeros(repCode);
          const repKey = repStripped || repCode;
          if (grouped.has(repKey) || resultKeys.has(repKey)) continue;
          let score = 0;
          if (!trimmed) {
            if (!onlyWithReplacement) continue;
            score = 6;
          } else {
            const codeScore =
              queryNorm.length >= 2
                ? computeCodeMatchScore(repCode, repStripped, queryNorm, queryStripped)
                : 0;
            const descHay = normalizeText(`${rep.description || ''} ${rep.remarks || ''}`);
            const textScore = queryTokens.length && queryTokens.every((t) => descHay.includes(t)) ? 36 : 0;
            score = Math.max(codeScore, textScore);
          }
          if (score > 0) {
            resultKeys.add(repKey);
            results.push({
              code: repCode,
              descEs: rep.description || 'Pieza en Amendment Sheet',
              descEn: rep.description || 'Amendment Sheet part',
              occurrences: [],
              catalogIds: [catalog.id],
              catalogCount: 1,
              totalCatalogCountAllSegments: allSegmentCatalogsByKey.get(repKey)?.size || 1,
              segmentCounts: {
                '2R': catalog.segment === '2R' ? 1 : 0,
                '3R': catalog.segment === '3R' ? 1 : 0,
                '4R': catalog.segment === '4R' ? 1 : 0,
              },
              fuels: {pet: false, cng: false, lpg: false, lpgOnly: false},
              replacedBy: getUniqueReplacements(maps.replacedByMap, repCode),
              replaces: getUniqueReplacements(maps.replacesMap, repCode),
              inKits: getUniqueKits(maps.inKitMap, repCode),
              asKit: maps.kitByCode.get(repCode) || null,
              score: score + 1,
            });
          }
        }
      }
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.code.localeCompare(b.code);
  });

  return {
    groups: results.slice(0, limit),
    totalMatches: results.length,
  };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseCodeFromQueryString(search: string): string {
  const params = new URLSearchParams(search || '');
  return (params.get('q') || params.get('code') || '').trim();
}
