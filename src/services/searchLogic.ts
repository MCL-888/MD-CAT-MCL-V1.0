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
  PlateSearchMatch,
  SearchMatchMode,
  Segment,
  SegmentFilter,
  VehicleSystemFilter,
  VehicleSystemId,
  VehicleSystemMeta,
} from '../types/catalog';

export const VEHICLE_SYSTEMS: VehicleSystemMeta[] = [
  {
    id: 'motor_enfriamiento',
    label: 'Motor y Enfriamiento',
    shortLabel: 'Motor',
    description: 'Cigüeñal, cárter, cilindro, pistón, cabeza, escape y radiador.',
  },
  {
    id: 'frenos',
    label: 'Frenos',
    shortLabel: 'Frenos',
    description: 'Balatas, discos, cáliper, tambores, bombas y freno de mano.',
  },
  {
    id: 'transmision_diferencial',
    label: 'Transmisión y Cadena',
    shortLabel: 'Transmisión',
    description: 'Embrague, engranes, selector, cadena, sprocket, diferencial y flechas.',
  },
  {
    id: 'direccion_suspension',
    label: 'Suspensión, Dirección y Ruedas',
    shortLabel: 'Suspensión',
    description: 'Horquilla, barras, amortiguadores, manubrio, mazas y llantas.',
  },
  {
    id: 'electrico_iluminacion',
    label: 'Eléctrico e Iluminación',
    shortLabel: 'Eléctrico',
    description: 'Arnés, faros, calaveras, batería, marcha, magneto, CDI y tablero.',
  },
  {
    id: 'combustible_aire',
    label: 'Combustible y Aire',
    shortLabel: 'Combustible',
    description: 'Carburador, inyector, tanque de gasolina, filtro de aire y admisión.',
  },
  {
    id: 'carroceria_cabina',
    label: 'Carrocería y Plásticos',
    shortLabel: 'Carrocería',
    description: 'Salpicaderas, asientos, cubiertas, espejos, parabrisas y cabina.',
  },
  {
    id: 'chasis_soportes',
    label: 'Chasis, Soportes y Cables',
    shortLabel: 'Chasis',
    description: 'Bastidor, soportes generales, chicotes, pedales, paradores y palancas.',
  },
  {
    id: 'glp_gnc',
    label: 'Sistema GLP / GNC',
    shortLabel: 'GLP / GNC',
    description: 'Reguladores, vaporizadores, tanques de gas y válvulas multifunción.',
  },
  {
    id: 'herramientas_accesorios',
    label: 'Herramientas y Accesorios',
    shortLabel: 'Accesorios',
    description: 'Kits de herramientas, gato, etiquetas y accesorios varios.',
  },
];

const PLATE_SYSTEM_RULES: Array<{id: VehicleSystemId; re: RegExp}> = [
  {
    id: 'glp_gnc',
    re: /\b(glp|gnc|lpg|cng|vanaz|lovato|minda)\b|regulador.*gas|regulador.*t60|regulador alta presion|vaporizador|multi.?valvula|tanque.*gas\b|mezclador|inyector.*gas|solenoide.*gas|gas kit|reductor/,
  },
  {
    id: 'frenos',
    re: /freno|balata|tambor|zapata|caliper|mordaza|bomba.*freno|tandem|estacionamiento|cilindro maestro|brake|master cyl|wheel cyl|\babs\b/,
  },
  {
    id: 'motor_enfriamiento',
    re: /carter|crankcase/,
  },
  {
    id: 'electrico_iluminacion',
    re: /electric|arnes|faro|calavera|direccional|bateria|magneto|bobina|motor de arranque|marcha|interruptor|claxon|tablero|instrument|rele|fusible|sensor|bujia|velocimetro|taximetro|estator|rectificador|wiring|harness|head\s*lamp|tail\s*lamp|battery|switch|horn|meter|speedo|ignition|spark|\becu\b|\bcdi\b|relay|starter|lamp|bulb|flasher|wiper|limpiaparabrisas|blink|winker/,
  },
  {
    id: 'combustible_aire',
    re: /combustible|gasolina|carburador|filtro de aire|aire secundario|\bsai\b|admision|inyec|fuel|petrol|carbure|air filter|intake|throttle|tanque.*combust|evap|canister/,
  },
  {
    id: 'transmision_diferencial',
    re: /transmision|embrague|clutch|engran|diferencial|flecha|reversa|selector|velocidades|homocinetica|cv shaft|drive|gear|differential|propeller|axle|reverse|traccion|cadena|sprocket|catarina|polea|eje principal|eje trasero|eje de entrada|eje de salida/,
  },
  {
    id: 'direccion_suspension',
    re: /direccion|suspension|amortiguador|amort\.|resorte|horquilla|tijera|basculante|muelle|manubrio|columna|maza|rueda|llanta|rin|eje delantero|brazo.*arrastre|steering|shock|fork|handle|wheel|hub|tyre|tire|spring|ball joint|trailing arm|swing\s*arm|monoshock/,
  },
  {
    id: 'motor_enfriamiento',
    re: /motor|ciguen|cilindr|piston|cabeza|culata|valvul|balancin|leva|aceite|enfriador|radiador|refrigerante|enfriamiento|tolva|escape|silenciador|mofle|crank|cylinder|camshaft|rocker|valve|oil|cooler|coolant|cooling|radiator|silencer|exhaust|shroud|engine|biela|empaque|junta|patada|kick/,
  },
  {
    id: 'carroceria_cabina',
    re: /carroceria|salpicadera|asiento|parabrisas|puerta|toldo|capota|cabina|espejo|calcoman|emblema|guardafango|caja de carga|batea|cajuela|guantera|lodera|moldura|panel|cofre|defensa|parrilla|visor|tapiz|alfombra|body|fender|seat|windshield|door|hood|canopy|mirror|decal|badge|bumper|cargo|cabin|glass|roof|lock|cerradura|luggage|glove|trim|splash guard|cubierta|tapa|cowl|fairing|tank cover/,
  },
  {
    id: 'chasis_soportes',
    re: /chasis|bastidor|soporte|chicote|cable|pedal|palanca|tornill|parador|caballete|posapie|frame|chassis|mounting|bracket|lever|stand|footrest|rider|pillion/,
  },
  {
    id: 'herramientas_accesorios',
    re: /herramienta|tool|\bkit\b|etiqueta|manual|gata|gato|jack|llave|accesorio|varios|misc/,
  },
];

export function classifyPlateSystemId(plate: Pick<PlateInfo, 'titleEs' | 'titleEn'>): VehicleSystemId {
  const hay = normalizeText(`${plate.titleEs || ''} ${plate.titleEn || ''}`);
  for (const rule of PLATE_SYSTEM_RULES) {
    if (rule.re.test(hay)) return rule.id;
  }
  return 'herramientas_accesorios';
}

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

/**
 * Safely parses JSON stripping prototype-pollution keys (__proto__, constructor, prototype).
 */
export function safeJsonParse(rawText: string): unknown {
  return JSON.parse(rawText, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  });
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
    .map((c) => {
      const cleanIntro = Array.isArray(c.introPages)
        ? c.introPages.map((p) => sanitizeRelativeAssetPath(p)).filter(Boolean)
        : undefined;
      return {
        ...c,
        coverPath: c.coverPath ? sanitizeRelativeAssetPath(c.coverPath) || undefined : undefined,
        introPages: cleanIntro && cleanIntro.length > 0 ? cleanIntro : undefined,
      };
    });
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
  system?: VehicleSystemFilter;
  onlyWithReplacement?: boolean;
  onlyInKit?: boolean;
  limit?: number;
}

export interface IndexedPartMeta {
  entry: PartEntry;
  catalog: CatalogMeta;
  plate: PlateInfo;
  systemId: VehicleSystemId;
  groupKey: string;
  strippedCode: string;
  searchHay: string;
  descHay: string;
  modelHay: string;
  words: string[];
}

export interface IndexedPlateMeta {
  plate: PlateInfo;
  catalog: CatalogMeta;
  systemId: VehicleSystemId;
  partCount: number;
  titleHay: string;
  modelHay: string;
  searchHay: string;
  words: string[];
}

export interface PrecomputedMaps {
  catalogMap: Map<string, CatalogMeta>;
  plateMap: Map<string, PlateInfo>;
  plateSystemMap: Map<string, VehicleSystemId>;
  catalogPlatesMap: Map<string, PlateInfo[]>;
  platePartsMap: Map<string, PartEntry[]>;
  partsByGroupKey: Map<string, PartEntry[]>;
  indexedParts: IndexedPartMeta[];
  indexedPlates: IndexedPlateMeta[];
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

function extractDistinctWords(text: string): string[] {
  const raw = text.split(/[^a-z0-9]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i];
    if (w.length >= 3 && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  }
  return out;
}

export function buildLookupMaps(index: MasterCatalogIndex): PrecomputedMaps {
  const catalogMap = new Map<string, CatalogMeta>();
  const catalogNormName = new Map<string, string>();
  for (const c of index.catalogs) {
    catalogMap.set(c.id, c);
    // Include compact alphanumeric model aliases (e.g. "ns 200" -> also "ns200", "bm 150" -> "bm150")
    const baseModel = normalizeText(`${c.name} ${c.brand || ''} ${c.family || ''} ${c.segment}`);
    const compactModel = baseModel.replace(/\b([a-z]{1,3})\s+(\d{2,4}[a-z]?)\b/g, '$1$2');
    catalogNormName.set(c.id, compactModel === baseModel ? baseModel : `${baseModel} ${compactModel}`);
  }

  const plateMap = new Map<string, PlateInfo>();
  const plateSystemMap = new Map<string, VehicleSystemId>();
  const catalogPlatesMap = new Map<string, PlateInfo[]>();
  const plateNormTitle = new Map<string, string>();
  for (const pl of index.plates) {
    plateMap.set(pl.id, pl);
    const sysId = classifyPlateSystemId(pl);
    plateSystemMap.set(pl.id, sysId);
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
      const modelHay = catalogNormName.get(catalog.id) || '';
      const systemId = plateSystemMap.get(plate.id) || 'herramientas_accesorios';
      const searchHay = `${descHay} ${notesNorm} ${plateHay} ${modelHay}`;
      indexedParts.push({
        entry,
        catalog,
        plate,
        systemId,
        groupKey,
        strippedCode,
        searchHay,
        descHay,
        modelHay,
        words: extractDistinctWords(`${descHay} ${plateHay} ${modelHay}`),
      });
    }
  }

  const indexedPlates: IndexedPlateMeta[] = [];
  for (const pl of index.plates) {
    const catalog = catalogMap.get(pl.catalogId);
    if (!catalog) continue;
    const titleHay = plateNormTitle.get(pl.id) || '';
    const modelHay = catalogNormName.get(catalog.id) || '';
    const searchHay = `${titleHay} ${modelHay}`;
    indexedPlates.push({
      plate: pl,
      catalog,
      systemId: plateSystemMap.get(pl.id) || 'herramientas_accesorios',
      partCount: (platePartsMap.get(pl.id) || []).length,
      titleHay,
      modelHay,
      searchHay,
      words: extractDistinctWords(searchHay),
    });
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
    plateSystemMap,
    catalogPlatesMap,
    platePartsMap,
    partsByGroupKey,
    indexedParts,
    indexedPlates,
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

/**
 * Bilingual ES/EN + Mexican/LATAM workshop slang synonym groups so technicians
 * can find parts even without knowing the official Bajaj catalog name.
 */
const MECHANICAL_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['balata', 'balatas', 'zapata', 'zapatas', 'pastilla', 'pastillas', 'brake shoe', 'brake pad', 'lining'],
  ['empaque', 'empaques', 'junta', 'juntas', 'gasket'],
  ['reten', 'retenes', 'sello', 'sellos', 'oil seal', 'seal'],
  ['oring', 'o-ring', 'liga', 'ligas', 'anillo o', 'o ring'],
  ['balero', 'baleros', 'rodamiento', 'rodamientos', 'cojinete', 'cojinetes', 'bearing', 'taza'],
  ['embrague', 'clutch', 'cloch', 'clouch', 'disco pasta', 'pasta clutch'],
  ['chicote', 'chicotes', 'cable', 'cables', 'guaya', 'guayas'],
  ['mofle', 'silenciador', 'escape', 'exosto', 'silencer', 'exhaust', 'muffler'],
  ['bujia', 'bujias', 'spark plug'],
  ['capuchon', 'pipeta', 'chupete', 'spark plug cap', 'suppressor'],
  ['amortiguador', 'amortiguadores', 'monoshock', 'nitrox', 'shock', 'absorber'],
  ['carburador', 'carburetor', 'carburettor', 'carbu'],
  ['inyector', 'injector', 'cuerpo aceleracion', 'throttle body'],
  ['biela', 'connecting rod', 'con rod'],
  ['ciguenal', 'crankshaft'],
  ['piston', 'embolo'],
  ['anillo', 'anillos', 'aro', 'aros', 'segmento', 'segmentos', 'piston ring', 'ring set'],
  ['cilindro', 'camisa', 'cylinder', 'block'],
  ['rin', 'llanta', 'rueda', 'wheel', 'rim', 'tire', 'tyre'],
  ['faro', 'farola', 'unidad', 'head lamp', 'headlamp', 'headlight'],
  ['calavera', 'stop', 'faro trasero', 'tail lamp', 'taillamp', 'taillight'],
  ['direccional', 'direccionales', 'intermitente', 'intermitentes', 'blinker', 'winker', 'indicator', 'turn'],
  ['marcha', 'arranque', 'estarter', 'starter'],
  ['bendix', 'clutch arranque', 'starter clutch', 'one way'],
  ['patada', 'crank', 'kick', 'pedal arranque'],
  ['cadena', 'chain'],
  ['sprocket', 'esproket', 'catarina', 'estrella', 'corona', 'pinon'],
  ['horquilla', 'telescopica', 'barra', 'barras', 'fork', 'front fork'],
  ['tijera', 'horquillon', 'basculante', 'swing arm', 'swingarm'],
  ['manubrio', 'manillar', 'volante', 'handlebar', 'handle'],
  ['salpicadera', 'guardafango', 'lodera', 'fender', 'mudguard'],
  ['asiento', 'sillin', 'seat'],
  ['tanque', 'deposito', 'tank'],
  ['filtro', 'cedazo', 'colador', 'filter', 'strainer'],
  ['bobina', 'coil'],
  ['estator', 'stator', 'magneto', 'plato bobinas'],
  ['regulador', 'rectificador', 'regulator', 'rectifier'],
  ['relevador', 'rele', 'relay', 'destellador', 'flasher'],
  ['velocimetro', 'tablero', 'tacometro', 'speedometer', 'instrument'],
  ['bomba', 'pump', 'master cylinder', 'cilindro maestro'],
  ['mordaza', 'caliper', 'caliper freno'],
  ['disco', 'rotor', 'disc'],
  ['tambor', 'campana', 'drum'],
  ['valvula', 'valvulas', 'valve'],
  ['balancin', 'balancines', 'punteria', 'punterias', 'rocker', 'rocker arm'],
  ['leva', 'levas', 'arbol levas', 'camshaft'],
  ['tensor', 'templador', 'tensioner'],
  ['guia', 'patin', 'guide'],
  ['resorte', 'muelle', 'spring'],
  ['tornillo', 'perno', 'bolt', 'screw'],
  ['esparrago', 'birlo', 'stud'],
  ['tuerca', 'nut'],
  ['rondana', 'arandela', 'guasa', 'washer'],
  ['seguro', 'candado', 'circlip', 'clip', 'snap ring'],
  ['buje', 'bushing', 'bush', 'spacer'],
  ['goma', 'hule', 'caucho', 'damper', 'rubber', 'silentblock'],
  ['palanca', 'manija', 'manigueta', 'lever'],
  ['posapie', 'posapies', 'estribo', 'footrest', 'step'],
  ['parador', 'caballete', 'pata', 'stand'],
  ['espejo', 'retrovisor', 'mirror'],
  ['freno', 'frenos', 'brake'],
  ['carter', 'monoblock', 'crankcase'],
  ['cabeza', 'culata', 'cylinder head'],
  ['engrane', 'engranaje', 'gear'],
  ['flecha', 'eje', 'shaft', 'axle'],
  ['cruceta', 'yugo', 'cardan', 'propeller', 'flange'],
  ['diferencial', 'satelite', 'planetario', 'differential'],
  ['llave', 'switch', 'cerradura', 'chapa', 'lock', 'ignition'],
  ['claxon', 'pito', 'bocina', 'horn'],
  ['radiador', 'enfriador', 'radiator', 'cooler'],
  ['ventilador', 'abanico', 'fan'],
  ['manguera', 'tubo', 'hose', 'pipe'],
  ['calcomania', 'sticker', 'emblema', 'decal', 'badge'],
  ['tapa', 'cubierta', 'tolva', 'cover', 'cowl', 'shroud'],
  ['delantero', 'delantera', 'frontal', 'front', 'fr'],
  ['trasero', 'trasera', 'posterior', 'rear', 'rr'],
  ['izquierdo', 'izquierda', 'izq', 'left', 'lh'],
  ['derecho', 'derecha', 'der', 'right', 'rh'],
];

const SYNONYM_MAP = new Map<string, readonly string[]>();
for (const group of MECHANICAL_SYNONYM_GROUPS) {
  for (const term of group) {
    SYNONYM_MAP.set(term, group);
  }
}

const STOP_WORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'para',
  'con',
  'por',
  'una',
  'uno',
  'en',
  'al',
  'the',
  'for',
  'and',
  'with',
]);

/**
 * Lightweight Spanish/English singularizer so plurals like "empaques", "retenes",
 * "tornillos", "balancines", "luces" always match singular catalog terms.
 */
export function stemToken(token: string): string {
  const t = normalizeText(token);
  if (t.length <= 3) return t;
  if (t.endsWith('ces') && t.length > 4) return `${t.slice(0, -3)}z`;
  if (t.endsWith('iones') && t.length > 6) return `${t.slice(0, -2)}`;
  if (t.endsWith('es') && t.length > 4 && /[lnrdsz]$/.test(t.slice(0, -2))) {
    return t.slice(0, -2);
  }
  if (t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && t.length > 3) {
    return t.slice(0, -1);
  }
  return t;
}

export function getTokenAlternatives(token: string): readonly string[] {
  const direct = SYNONYM_MAP.get(token);
  if (direct) return direct;
  const stemmed = stemToken(token);
  if (stemmed !== token) {
    const stemSyn = SYNONYM_MAP.get(stemmed);
    if (stemSyn) return stemSyn;
    return [token, stemmed];
  }
  return [token];
}

function tokenMatchesHay(hay: string, alts: readonly string[]): boolean {
  for (let i = 0; i < alts.length; i++) {
    if (hay.includes(alts[i])) return true;
  }
  return false;
}

/**
 * Fast bounded Damerau-Levenshtein distance (supports 1 transposition as 1 edit,
 * e.g. "empaqe" -> "empaque", "pultar" -> "pulsar", "balta" -> "balata").
 */
export function boundedEditDistance(a: string, b: string, maxDist: number): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  let prev2 = new Int16Array(lb + 1);
  let prev = new Int16Array(lb + 1);
  let curr = new Int16Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      let val = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        ca === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
      ) {
        val = Math.min(val, prev2[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev2;
    prev2 = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb];
}

function tokenFuzzyMatchesWords(token: string, words: readonly string[]): boolean {
  if (token.length < 4 || /^\d+$/.test(token)) return false;
  const maxDist = token.length >= 7 ? 2 : 1;
  const firstChar = token.charCodeAt(0);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (Math.abs(w.length - token.length) > maxDist) continue;
    // Quick prefix/substring filter when maxDist === 1
    if (maxDist === 1 && w.charCodeAt(0) !== firstChar && w.charCodeAt(1) !== firstChar) {
      continue;
    }
    if (boundedEditDistance(token, w, maxDist) <= maxDist) return true;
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
  if (!allInDesc) return usedSynonym ? 28 : 34;
  return usedSynonym ? 42 : 48;
}

function computeFuzzyOrPartialScore(
  item: IndexedPartMeta,
  queryTokens: string[],
  tokenAlts: readonly (readonly string[])[],
): {score: number; kind: 'fuzzy' | 'partial' | null} {
  if (!queryTokens.length) return {score: 0, kind: null};
  let exactHits = 0;
  let fuzzyHits = 0;
  for (let i = 0; i < queryTokens.length; i++) {
    if (tokenMatchesHay(item.searchHay, tokenAlts[i])) {
      exactHits += 1;
    } else if (tokenFuzzyMatchesWords(queryTokens[i], item.words)) {
      fuzzyHits += 1;
    }
  }
  const totalHits = exactHits + fuzzyHits;
  if (totalHits === 0) return {score: 0, kind: null};

  // All query tokens matched using fuzzy typo tolerance
  if (totalHits === queryTokens.length && fuzzyHits > 0) {
    const descWords = extractDistinctWords(item.descHay);
    let descHits = 0;
    for (let i = 0; i < queryTokens.length; i++) {
      if (tokenMatchesHay(item.descHay, tokenAlts[i]) || tokenFuzzyMatchesWords(queryTokens[i], descWords)) {
        descHits += 1;
      }
    }
    const descBoost = descHits > 0 ? 4 + Math.min(4, descHits * 2) : 0;
    return {score: 26 + descBoost - Math.min(6, fuzzyHits * 2), kind: 'fuzzy'};
  }

  // Multi-word partial fallback: require at least half of meaningful tokens (min 1 when >=2 tokens)
  if (queryTokens.length >= 2 && totalHits >= Math.ceil(queryTokens.length / 2)) {
    const ratio = totalHits / queryTokens.length;
    const score = Math.round(14 + ratio * 12) - fuzzyHits;
    return {score: Math.max(10, score), kind: 'partial'};
  }

  return {score: 0, kind: null};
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

function tokenizeQuery(trimmed: string): string[] {
  const raw = normalizeText(trimmed)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  const meaningful = raw.filter((t) => !STOP_WORDS.has(t));
  return meaningful.length > 0 ? meaningful : raw;
}

export function searchCatalogIndex(
  index: MasterCatalogIndex,
  maps: PrecomputedMaps,
  rawQuery: string,
  options: SearchOptions = {},
): {groups: PartSearchGroup[]; totalMatches: number; matchMode: SearchMatchMode} {
  const {
    segment = 'ALL',
    fuel = 'ALL',
    system = 'ALL',
    onlyWithReplacement = false,
    onlyInKit = false,
    limit = 60,
  } = options;

  const trimmed = String(rawQuery || '').trim();
  const queryNorm = normalizePartCode(trimmed);
  const queryStripped = stripLeadingZeros(queryNorm);
  const queryTokens = tokenizeQuery(trimmed);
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
    const {entry, catalog, plate, systemId, groupKey, strippedCode, searchHay, descHay} = item;

    if (trackAllSeg) {
      let catSet = allSegmentCatalogsByKey.get(groupKey);
      if (!catSet) {
        catSet = new Set<string>();
        allSegmentCatalogsByKey.set(groupKey, catSet);
      }
      catSet.add(catalog.id);
      if (catalog.segment !== segment) continue;
    }

    if (system !== 'ALL' && systemId !== system) continue;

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

  let matchMode: SearchMatchMode = 'exact';

  // Intelligent fuzzy / partial fallback when exact query yields zero matches (typos or unknown exact name)
  if (grouped.size === 0 && trimmed && queryTokens.length > 0) {
    let sawFuzzy = false;
    let sawPartial = false;
    for (let i = 0; i < indexedParts.length; i++) {
      const item = indexedParts[i];
      if (trackAllSeg && item.catalog.segment !== segment) continue;
      if (system !== 'ALL' && item.systemId !== system) continue;

      const {score, kind} = computeFuzzyOrPartialScore(item, queryTokens, tokenAlts);
      if (score === 0 || !kind) continue;
      if (kind === 'fuzzy') sawFuzzy = true;
      if (kind === 'partial') sawPartial = true;

      const existing = grouped.get(item.groupKey);
      if (existing) {
        existing.canonicalCode = pickCanonicalCode(existing.canonicalCode, item.entry.code);
        existing.occurrences.push({entry: item.entry, catalog: item.catalog, plate: item.plate});
        if (score > existing.bestScore) existing.bestScore = score;
      } else {
        grouped.set(item.groupKey, {
          canonicalCode: item.entry.code,
          occurrences: [{entry: item.entry, catalog: item.catalog, plate: item.plate}],
          bestScore: score,
        });
      }
    }
    if (grouped.size > 0) {
      matchMode = sawFuzzy ? 'fuzzy' : sawPartial ? 'partial' : 'exact';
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
  if (fuel === 'ALL' && system === 'ALL') {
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
            `${k.kitDescription} ${catalog.name} ${k.items.map((i) => `${i.code} ${i.description}`).join(' ')}`,
          );
          const textScore =
            queryTokens.length && queryTokens.every((t, idx) => tokenMatchesHay(descHay, tokenAlts[idx]))
              ? 44
              : 0;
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
            const itemHay = normalizeText(`${item.description} ${catalog.name}`);
            const textScore =
              queryTokens.length &&
              queryTokens.every((t, idx) => tokenMatchesHay(itemHay, tokenAlts[idx]))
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
            const descHay = normalizeText(`${rep.description || ''} ${rep.remarks || ''} ${catalog.name}`);
            const textScore =
              queryTokens.length &&
              queryTokens.every((t, idx) => tokenMatchesHay(descHay, tokenAlts[idx]))
                ? 36
                : 0;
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
    matchMode,
  };
}

/**
 * Finds exploded-view plates matching a descriptive/model/system query so technicians
 * who don't know the exact part name or model can jump straight into visual diagrams.
 */
export function searchMatchingPlates(
  maps: PrecomputedMaps,
  rawQuery: string,
  options: {segment?: SegmentFilter; system?: VehicleSystemFilter; limit?: number} = {},
): PlateSearchMatch[] {
  const {segment = 'ALL', system = 'ALL', limit = 16} = options;
  const trimmed = String(rawQuery || '').trim();
  const queryTokens = tokenizeQuery(trimmed);
  const tokenAlts = queryTokens.map((t) => getTokenAlternatives(t));

  // Don't show plate strip for pure part-code queries (e.g. "39128321" or "DJ101234")
  if (trimmed && queryTokens.length === 1 && /^[a-z0-9]{6,}$/i.test(trimmed) && /\d{3,}/.test(trimmed)) {
    return [];
  }
  if (!trimmed && system === 'ALL') return [];

  const out: PlateSearchMatch[] = [];
  for (let i = 0; i < maps.indexedPlates.length; i++) {
    const ip = maps.indexedPlates[i];
    if (segment !== 'ALL' && ip.catalog.segment !== segment) continue;
    if (system !== 'ALL' && ip.systemId !== system) continue;

    if (!trimmed) {
      out.push({
        plate: ip.plate,
        catalog: ip.catalog,
        systemId: ip.systemId,
        score: 20,
        partCount: ip.partCount,
      });
      continue;
    }

    let exactHits = 0;
    let fuzzyHits = 0;
    let titleHits = 0;
    for (let t = 0; t < queryTokens.length; t++) {
      if (tokenMatchesHay(ip.titleHay, tokenAlts[t])) {
        exactHits += 1;
        titleHits += 1;
      } else if (tokenMatchesHay(ip.searchHay, tokenAlts[t])) {
        exactHits += 1;
      } else if (tokenFuzzyMatchesWords(queryTokens[t], ip.words)) {
        fuzzyHits += 1;
      }
    }
    const totalHits = exactHits + fuzzyHits;
    if (totalHits === queryTokens.length) {
      const score = 30 + titleHits * 15 - fuzzyHits * 4;
      out.push({
        plate: ip.plate,
        catalog: ip.catalog,
        systemId: ip.systemId,
        score,
        partCount: ip.partCount,
      });
    }
  }

  out.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const catCmp = a.catalog.name.localeCompare(b.catalog.name, 'es');
    if (catCmp !== 0) return catCmp;
    return parseLeadingNum(a.plate.plateNo) - parseLeadingNum(b.plate.plateNo);
  });

  return out.slice(0, limit);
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
