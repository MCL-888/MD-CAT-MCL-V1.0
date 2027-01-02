import type {
  CatalogMeta,
  FuelFilter,
  MasterCatalogIndex,
  PartEntry,
  PartOccurrence,
  PlateInfo,
  VehicleSystemId,
  VehicleSystemMeta,
} from '../types/catalog';
import {
  getTokenAlternatives,
  isQtyActive,
  normalizePartCode,
  normalizeText,
  type PrecomputedMaps,
  stripLeadingZeros,
} from './searchLogic';

export const VEHICLE_SYSTEMS: VehicleSystemMeta[] = [
  {
    id: 'glp_gnc',
    label: 'Sistema GLP / GNC',
    shortLabel: 'GLP / GNC',
    description: 'Reguladores, vaporizadores, tanques de gas y válvulas multifunción.',
  },
  {
    id: 'frenos',
    label: 'Frenos',
    shortLabel: 'Frenos',
    description: 'Balatas, tambores, bombas tándem, freno de mano y tubería.',
  },
  {
    id: 'motor_enfriamiento',
    label: 'Motor y Enfriamiento',
    shortLabel: 'Motor',
    description: 'Cigüeñal, cárter, cilindro, pistón, cabeza, escape y radiador.',
  },
  {
    id: 'transmision_diferencial',
    label: 'Transmisión y Diferencial',
    shortLabel: 'Transmisión',
    description: 'Embrague, engranes, selector, reversa, diferencial y flechas.',
  },
  {
    id: 'combustible_aire',
    label: 'Combustible y Aire',
    shortLabel: 'Combustible',
    description: 'Carburador, tanque de gasolina, filtro de aire y admisión.',
  },
  {
    id: 'direccion_suspension',
    label: 'Dirección, Suspensión y Ruedas',
    shortLabel: 'Suspensión',
    description: 'Columna, manubrio, horquilla, amortiguadores, mazas y llantas.',
  },
  {
    id: 'electrico_iluminacion',
    label: 'Eléctrico e Iluminación',
    shortLabel: 'Eléctrico',
    description: 'Arnés, faros, calaveras, batería, marcha, magneto y tablero.',
  },
  {
    id: 'carroceria_cabina',
    label: 'Carrocería y Cabina',
    shortLabel: 'Carrocería',
    description: 'Salpicaderas, asientos, parabrisas, toldo, caja de carga y espejos.',
  },
  {
    id: 'chasis_soportes',
    label: 'Chasis, Soportes y Cables',
    shortLabel: 'Chasis',
    description: 'Bastidor, soportes generales, chicotes, pedales y palancas.',
  },
  {
    id: 'herramientas_accesorios',
    label: 'Herramientas y Accesorios',
    shortLabel: 'Accesorios',
    description: 'Kits de herramientas, gato, etiquetas y accesorios varios.',
  },
];

export const VEHICLE_SYSTEM_MAP: Record<VehicleSystemId, VehicleSystemMeta> = VEHICLE_SYSTEMS.reduce(
  (acc, sys) => {
    acc[sys.id] = sys;
    return acc;
  },
  {} as Record<VehicleSystemId, VehicleSystemMeta>,
);

const SYSTEM_RULES: Array<{id: VehicleSystemId; re: RegExp}> = [
  {
    id: 'glp_gnc',
    re: /\b(glp|gnc|lpg|cng|vanaz|lovato|minda)\b|regulador.*gas|regulador.*t60|regulador alta presion|vaporizador|multi.?valvula|tanque.*gas\b|mezclador|inyector.*gas|solenoide.*gas|gas kit|reductor/,
  },
  {
    id: 'frenos',
    re: /freno|balata|tambor|zapata|caliper|bomba.*freno|tandem|estacionamiento|cilindro maestro|brake|master cyl|wheel cyl/,
  },
  {
    id: 'motor_enfriamiento',
    re: /carter|crankcase/,
  },
  {
    id: 'electrico_iluminacion',
    re: /electric|arnes|faro|calavera|direccional|bateria|magneto|bobina|motor de arranque|marcha|interruptor|claxon|tablero|instrument|rele|fusible|sensor|bujia|velocimetro|taximetro|estator|rectificador|wiring|harness|head\s*lamp|tail\s*lamp|battery|switch|horn|meter|speedo|ignition|spark|\becu\b|relay|starter|lamp|bulb|flasher|wiper|limpiaparabrisas/,
  },
  {
    id: 'combustible_aire',
    re: /combustible|gasolina|carburador|filtro de aire|aire secundario|\bsai\b|admision|inyec|fuel|petrol|carbure|air filter|intake|throttle/,
  },
  {
    id: 'transmision_diferencial',
    re: /transmision|embrague|clutch|engran|diferencial|flecha|reversa|selector|velocidades|homocinetica|cv shaft|drive|gear|differential|propeller|axle|reverse|traccion|cadena|sprocket|polea|eje principal|eje trasero|eje de entrada|eje de salida/,
  },
  {
    id: 'direccion_suspension',
    re: /direccion|suspension|amortiguador|amort\.|resorte|horquilla|tijera|muelle|manubrio|columna|maza|rueda|llanta|rin|eje delantero|brazo.*arrastre|steering|shock|fork|handle|wheel|hub|tyre|tire|spring|ball joint|trailing arm/,
  },
  {
    id: 'motor_enfriamiento',
    re: /motor|ciguen|cilindr|piston|cabeza|culata|valvul|balancin|leva|aceite|enfriador|radiador|refrigerante|enfriamiento|tolva|escape|silenciador|mofle|crank|cylinder|camshaft|rocker|valve|oil|cooler|coolant|cooling|radiator|silencer|exhaust|shroud|engine|biela|empaque|junta|patada|kick/,
  },
  {
    id: 'carroceria_cabina',
    re: /carroceria|salpicadera|asiento|parabrisas|puerta|toldo|capota|cabina|espejo|calcoman|emblema|guardafango|caja de carga|batea|cajuela|guantera|lodera|moldura|panel|cofre|defensa|parrilla|visor|tapiz|alfombra|body|fender|seat|windshield|door|hood|canopy|mirror|decal|badge|bumper|cargo|cabin|glass|roof|lock|cerradura|luggage|glove|trim|splash guard|cubierta|tapa/,
  },
  {
    id: 'chasis_soportes',
    re: /chasis|bastidor|soporte|chicote|cable|pedal|palanca|tornill|frame|chassis|mounting|bracket|lever|stand/,
  },
  {
    id: 'herramientas_accesorios',
    re: /herramienta|tool|\bkit\b|etiqueta|manual|gata|gato|jack|llave|accesorio|varios|misc/,
  },
];

export function classifyPlateSystem(plate: Pick<PlateInfo, 'titleEs' | 'titleEn'>): VehicleSystemId {
  const hay = normalizeText(`${plate.titleEs || ''} ${plate.titleEn || ''}`);
  for (const rule of SYSTEM_RULES) {
    if (rule.re.test(hay)) return rule.id;
  }
  return 'herramientas_accesorios';
}

export type CatalogPresetId =
  | 'ALL_2R'
  | 'ALL_3R'
  | 'ALL_4R'
  | 'PULSAR'
  | 'AVENGER'
  | 'BOXER'
  | 'DISCOVER'
  | 'DOMINAR'
  | 'PLATINA'
  | 'RE'
  | 'MAXIMA'
  | 'QUTE'
  | 'HAS_LPG';

export function getCatalogLpgSet(index: MasterCatalogIndex): Set<string> {
  const lpgCatalogs = new Set<string>();
  for (const p of index.plates) {
    if (p.lpgRedCount && p.lpgRedCount > 0) lpgCatalogs.add(p.catalogId);
  }
  for (const part of index.parts) {
    if (part.lpgOnly) lpgCatalogs.add(part.catalogId);
  }
  return lpgCatalogs;
}

export function getCatalogIdsForPreset(
  catalogs: CatalogMeta[],
  preset: CatalogPresetId,
  lpgCatalogs: Set<string>,
): string[] {
  return catalogs
    .filter((c) => {
      if (preset === 'ALL_2R') return c.segment === '2R';
      if (preset === 'ALL_3R') return c.segment === '3R';
      if (preset === 'ALL_4R') return c.segment === '4R';
      if (preset === 'PULSAR') return /pulsar|n160|n250|ns\s*200/i.test(c.name) || c.family === 'Pulsar';
      if (preset === 'AVENGER') return /avenger/i.test(c.name) || c.family === 'Avenger';
      if (preset === 'BOXER') return /boxer/i.test(c.name) || c.family === 'Boxer';
      if (preset === 'DISCOVER') return /discover/i.test(c.name) || c.family === 'Discover';
      if (preset === 'DOMINAR') return /dominar/i.test(c.name) || c.family === 'Dominar';
      if (preset === 'PLATINA') return /platina|\bct\s*100/i.test(c.name) || c.family === 'Platina' || c.family === 'CT';
      if (preset === 'RE') return /\bre\b|torito/i.test(c.name);
      if (preset === 'MAXIMA') return /maxima/i.test(c.name);
      if (preset === 'QUTE') return /qute/i.test(c.name);
      if (preset === 'HAS_LPG') return lpgCatalogs.has(c.id);
      return true;
    })
    .map((c) => c.id);
}

export function getShortCatalogLabel(catalog: CatalogMeta): string {
  const map: Record<string, string> = {
    re_4s_torito_2020: 'RE Torito 20',
    re_4s_petrol_bsiv_2021: 'RE BSIV 21',
    re_4s_205_facelift_ug_2022: 'RE 205 UG 22',
    re_250_petrol_nigeria_2021: 'RE 250 NG 21',
    qute_lhd_rhd_lpg_petrol_2021: 'Qute GLP/P 21',
    qute_lhd_mexico_00bf182d: 'Qute MX',
    re_4s_petrol_00aastzz_motodrive: 'RE Motodrive',
    maxima_z_petrol_00ays1zz: 'Maxima Z Pet',
    re_175_4s_petrol_cng_lpg_2010: 'RE 175 10',
    maxima_z_lpg_petrol_2022: 'Maxima Z 22',
    maxima_cargo_petrol_lpg_2022: 'Max Cargo 22',
    re_205_petrol_cng_lpg_2012: 'RE 205 12',
  };
  if (map[catalog.id]) return map[catalog.id];
  const cleaned = catalog.name
    .replace(/\bBS\s*IV\b/gi, 'BS4')
    .replace(/\bEXPORT\b/gi, 'EXP')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 15 ? `${cleaned.slice(0, 14)}…` : cleaned;
}

export interface SystemPartRef {
  groupKey: string;
  code: string;
  descEs: string;
  descEn: string;
  lpgOnly: boolean;
  pet: boolean;
  cng: boolean;
  lpg: boolean;
  entry: PartEntry;
  plate: PlateInfo;
  catalog: CatalogMeta;
}

export interface ComparisonIndex {
  byCatalogSystem: Map<string, Map<VehicleSystemId, Map<string, SystemPartRef>>>;
  allByCatalog: Map<string, Map<string, SystemPartRef & {systemId: VehicleSystemId}>>;
  plateSystemMap: Map<string, VehicleSystemId>;
}

function matchesFuelFilter(entry: PartEntry, fuel: FuelFilter): boolean {
  if (fuel === 'ALL') return true;
  const pet = isQtyActive(entry.qty?.pet);
  const cng = isQtyActive(entry.qty?.cng);
  const lpg = isQtyActive(entry.qty?.lpg);
  const lpgOnly = Boolean(entry.lpgOnly) || (!pet && !cng && lpg);
  if (fuel === 'PET') return pet;
  if (fuel === 'CNG') return cng;
  if (fuel === 'LPG_ONLY') return lpgOnly;
  return true;
}

function pickCanonical(current: string, candidate: string): string {
  if (candidate.length > current.length) return candidate;
  if (candidate.length === current.length && candidate.localeCompare(current) < 0) return candidate;
  return current;
}

export function buildComparisonIndex(
  index: MasterCatalogIndex,
  maps: PrecomputedMaps,
  fuel: FuelFilter = 'ALL',
): ComparisonIndex {
  const plateSystemMap = new Map<string, VehicleSystemId>();
  for (const plate of index.plates) {
    plateSystemMap.set(plate.id, classifyPlateSystem(plate));
  }

  const byCatalogSystem = new Map<string, Map<VehicleSystemId, Map<string, SystemPartRef>>>();
  const allByCatalog = new Map<string, Map<string, SystemPartRef & {systemId: VehicleSystemId}>>();

  for (const cat of index.catalogs) {
    byCatalogSystem.set(cat.id, new Map());
    allByCatalog.set(cat.id, new Map());
  }

  for (const entry of index.parts) {
    if (!matchesFuelFilter(entry, fuel)) continue;
    const catalog = maps.catalogMap.get(entry.catalogId);
    const plate = maps.plateMap.get(entry.plateId);
    if (!catalog || !plate) continue;

    const systemId = plateSystemMap.get(plate.id) || 'herramientas_accesorios';
    const groupKey = stripLeadingZeros(entry.code) || entry.code;
    if (!groupKey) continue;

    const pet = isQtyActive(entry.qty?.pet);
    const cng = isQtyActive(entry.qty?.cng);
    const lpg = isQtyActive(entry.qty?.lpg);
    const lpgOnly = Boolean(entry.lpgOnly) || (!pet && !cng && lpg);

    let sysMap = byCatalogSystem.get(catalog.id);
    if (!sysMap) {
      sysMap = new Map();
      byCatalogSystem.set(catalog.id, sysMap);
    }
    let partsMap = sysMap.get(systemId);
    if (!partsMap) {
      partsMap = new Map();
      sysMap.set(systemId, partsMap);
    }

    const existing = partsMap.get(groupKey);
    if (existing) {
      existing.code = pickCanonical(existing.code, entry.code);
      existing.lpgOnly = existing.lpgOnly || lpgOnly;
      existing.pet = existing.pet || pet;
      existing.cng = existing.cng || cng;
      existing.lpg = existing.lpg || lpg;
    } else {
      partsMap.set(groupKey, {
        groupKey,
        code: entry.code,
        descEs: entry.descEs || entry.descEn,
        descEn: entry.descEn || entry.descEs,
        lpgOnly,
        pet,
        cng,
        lpg,
        entry,
        plate,
        catalog,
      });
    }

    const catAll = allByCatalog.get(catalog.id)!;
    const existingAll = catAll.get(groupKey);
    if (existingAll) {
      existingAll.code = pickCanonical(existingAll.code, entry.code);
      existingAll.lpgOnly = existingAll.lpgOnly || lpgOnly;
      existingAll.pet = existingAll.pet || pet;
      existingAll.cng = existingAll.cng || cng;
      existingAll.lpg = existingAll.lpg || lpg;
    } else {
      catAll.set(groupKey, {
        groupKey,
        code: entry.code,
        descEs: entry.descEs || entry.descEn,
        descEn: entry.descEn || entry.descEs,
        lpgOnly,
        pet,
        cng,
        lpg,
        entry,
        plate,
        catalog,
        systemId,
      });
    }
  }

  return {byCatalogSystem, allByCatalog, plateSystemMap};
}

export interface VsBaseCell {
  catalogId: string;
  sharedCount: number;
  targetCount: number;
  pctOfBase: number;
}

export interface VsBaseRow {
  system: VehicleSystemMeta;
  baseCount: number;
  cells: VsBaseCell[];
}

export interface VsBaseMatrixResult {
  baseCatalogId: string;
  targetCatalogIds: string[];
  rows: VsBaseRow[];
  baseTotalUnique: number;
  totalSharedByTarget: Record<string, number>;
  totalTargetUnique: Record<string, number>;
}

export function computeVsBaseMatrix(
  compIndex: ComparisonIndex,
  baseCatalogId: string,
  targetCatalogIds: string[],
): VsBaseMatrixResult {
  const baseSysMap = compIndex.byCatalogSystem.get(baseCatalogId);
  const rows: VsBaseRow[] = [];

  for (const system of VEHICLE_SYSTEMS) {
    const baseParts = baseSysMap?.get(system.id);
    const baseCount = baseParts ? baseParts.size : 0;

    const cells: VsBaseCell[] = targetCatalogIds.map((targetId) => {
      const targetParts = compIndex.byCatalogSystem.get(targetId)?.get(system.id);
      const targetCount = targetParts ? targetParts.size : 0;
      let sharedCount = 0;
      if (baseParts && targetParts && baseCount > 0 && targetCount > 0) {
        for (const key of baseParts.keys()) {
          if (targetParts.has(key)) sharedCount += 1;
        }
      }
      const pctOfBase = baseCount > 0 ? Math.round((sharedCount / baseCount) * 100) : 0;
      return {catalogId: targetId, sharedCount, targetCount, pctOfBase};
    });

    rows.push({system, baseCount, cells});
  }

  const baseAll = compIndex.allByCatalog.get(baseCatalogId);
  const baseTotalUnique = baseAll ? baseAll.size : 0;
  const totalSharedByTarget: Record<string, number> = {};
  const totalTargetUnique: Record<string, number> = {};

  for (const targetId of targetCatalogIds) {
    const targetAll = compIndex.allByCatalog.get(targetId);
    totalTargetUnique[targetId] = targetAll ? targetAll.size : 0;
    let shared = 0;
    if (baseAll && targetAll) {
      for (const key of baseAll.keys()) {
        if (targetAll.has(key)) shared += 1;
      }
    }
    totalSharedByTarget[targetId] = shared;
  }

  return {
    baseCatalogId,
    targetCatalogIds,
    rows,
    baseTotalUnique,
    totalSharedByTarget,
    totalTargetUnique,
  };
}

export interface PairwiseMatrixCell {
  rowCatalogId: string;
  colCatalogId: string;
  sharedCount: number;
  rowCount: number;
  colCount: number;
  isSelf: boolean;
  pctOfRow: number;
}

export function computePairwiseMatrix(
  compIndex: ComparisonIndex,
  catalogIds: string[],
  systemFilter: VehicleSystemId | 'ALL',
): PairwiseMatrixCell[][] {
  const getMap = (catId: string): Map<string, SystemPartRef> | undefined =>
    systemFilter === 'ALL'
      ? compIndex.allByCatalog.get(catId)
      : compIndex.byCatalogSystem.get(catId)?.get(systemFilter);

  const maps = catalogIds.map((id) => getMap(id));

  return catalogIds.map((rowId, rIdx) => {
    const rowMap = maps[rIdx];
    const rowCount = rowMap ? rowMap.size : 0;
    return catalogIds.map((colId, cIdx) => {
      const colMap = maps[cIdx];
      const colCount = colMap ? colMap.size : 0;
      const isSelf = rowId === colId;
      let sharedCount = 0;
      if (isSelf) {
        sharedCount = rowCount;
      } else if (rowMap && colMap && rowCount > 0 && colCount > 0) {
        const [smaller, larger] = rowCount <= colCount ? [rowMap, colMap] : [colMap, rowMap];
        for (const key of smaller.keys()) {
          if (larger.has(key)) sharedCount += 1;
        }
      }
      const pctOfRow = rowCount > 0 ? Math.round((sharedCount / rowCount) * 100) : 0;
      return {
        rowCatalogId: rowId,
        colCatalogId: colId,
        sharedCount,
        rowCount,
        colCount,
        isSelf,
        pctOfRow,
      };
    });
  });
}

export interface SharedPartBreakdownItem {
  groupKey: string;
  code: string;
  descEs: string;
  descEn: string;
  lpgOnly: boolean;
  systemId: VehicleSystemId;
  occA: PartOccurrence;
  occB: PartOccurrence;
}

export function getSharedPartsBreakdown(
  compIndex: ComparisonIndex,
  catalogAId: string,
  catalogBId: string,
  systemFilter: VehicleSystemId | 'ALL',
): SharedPartBreakdownItem[] {
  const mapA =
    systemFilter === 'ALL'
      ? compIndex.allByCatalog.get(catalogAId)
      : compIndex.byCatalogSystem.get(catalogAId)?.get(systemFilter);
  const mapB =
    systemFilter === 'ALL'
      ? compIndex.allByCatalog.get(catalogBId)
      : compIndex.byCatalogSystem.get(catalogBId)?.get(systemFilter);

  if (!mapA || !mapB) return [];

  const items: SharedPartBreakdownItem[] = [];
  for (const [key, refA] of mapA.entries()) {
    const refB = mapB.get(key);
    if (!refB) continue;
    const canonical = pickCanonical(refA.code, refB.code);
    const sysId =
      systemFilter === 'ALL'
        ? (refA as SystemPartRef & {systemId: VehicleSystemId}).systemId
        : systemFilter;
    items.push({
      groupKey: key,
      code: canonical,
      descEs: refA.descEs || refB.descEs || refA.descEn,
      descEn: refA.descEn || refB.descEn || refA.descEs,
      lpgOnly: refA.lpgOnly || refB.lpgOnly,
      systemId: sysId,
      occA: {entry: refA.entry, plate: refA.plate, catalog: refA.catalog},
      occB: {entry: refB.entry, plate: refB.plate, catalog: refB.catalog},
    });
  }

  items.sort((a, b) => {
    if (a.lpgOnly !== b.lpgOnly) return a.lpgOnly ? -1 : 1;
    return a.code.localeCompare(b.code);
  });

  return items;
}

export type HeadToHeadBucket = 'shared' | 'onlyA' | 'onlyB';

export interface HeadToHeadPartItem {
  groupKey: string;
  code: string;
  descEs: string;
  descEn: string;
  lpgOnly: boolean;
  systemId: VehicleSystemId;
  occA: PartOccurrence | null;
  occB: PartOccurrence | null;
}

export interface HeadToHeadSystemStat {
  system: VehicleSystemMeta;
  countA: number;
  countB: number;
  sharedCount: number;
  onlyACount: number;
  onlyBCount: number;
  pctOfA: number;
}

export interface HeadToHeadResult {
  catalogAId: string;
  catalogBId: string;
  totalA: number;
  totalB: number;
  sharedCount: number;
  onlyACount: number;
  onlyBCount: number;
  pctOfA: number;
  pctOfUnion: number;
  bySystem: HeadToHeadSystemStat[];
  sharedItems: HeadToHeadPartItem[];
  onlyAItems: HeadToHeadPartItem[];
  onlyBItems: HeadToHeadPartItem[];
}

export function computeHeadToHeadComparison(
  compIndex: ComparisonIndex,
  catalogAId: string,
  catalogBId: string,
): HeadToHeadResult {
  const mapA = compIndex.allByCatalog.get(catalogAId) || new Map();
  const mapB = compIndex.allByCatalog.get(catalogBId) || new Map();

  const sharedItems: HeadToHeadPartItem[] = [];
  const onlyAItems: HeadToHeadPartItem[] = [];
  const onlyBItems: HeadToHeadPartItem[] = [];

  for (const [key, refA] of mapA.entries()) {
    const refB = mapB.get(key);
    if (refB) {
      sharedItems.push({
        groupKey: key,
        code: pickCanonical(refA.code, refB.code),
        descEs: refA.descEs || refB.descEs || refA.descEn,
        descEn: refA.descEn || refB.descEn || refA.descEs,
        lpgOnly: refA.lpgOnly || refB.lpgOnly,
        systemId: refA.systemId,
        occA: {entry: refA.entry, plate: refA.plate, catalog: refA.catalog},
        occB: {entry: refB.entry, plate: refB.plate, catalog: refB.catalog},
      });
    } else {
      onlyAItems.push({
        groupKey: key,
        code: refA.code,
        descEs: refA.descEs || refA.descEn,
        descEn: refA.descEn || refA.descEs,
        lpgOnly: refA.lpgOnly,
        systemId: refA.systemId,
        occA: {entry: refA.entry, plate: refA.plate, catalog: refA.catalog},
        occB: null,
      });
    }
  }

  for (const [key, refB] of mapB.entries()) {
    if (mapA.has(key)) continue;
    onlyBItems.push({
      groupKey: key,
      code: refB.code,
      descEs: refB.descEs || refB.descEn,
      descEn: refB.descEn || refB.descEs,
      lpgOnly: refB.lpgOnly,
      systemId: refB.systemId,
      occA: null,
      occB: {entry: refB.entry, plate: refB.plate, catalog: refB.catalog},
    });
  }

  const sortItems = (arr: HeadToHeadPartItem[]) =>
    arr.sort((a, b) => {
      if (a.lpgOnly !== b.lpgOnly) return a.lpgOnly ? -1 : 1;
      return a.code.localeCompare(b.code);
    });
  sortItems(sharedItems);
  sortItems(onlyAItems);
  sortItems(onlyBItems);

  const sysA = compIndex.byCatalogSystem.get(catalogAId);
  const sysB = compIndex.byCatalogSystem.get(catalogBId);
  const bySystem: HeadToHeadSystemStat[] = [];

  for (const sys of VEHICLE_SYSTEMS) {
    const sA = sysA?.get(sys.id);
    const sB = sysB?.get(sys.id);
    const countA = sA ? sA.size : 0;
    const countB = sB ? sB.size : 0;
    if (countA === 0 && countB === 0) continue;
    let shared = 0;
    if (sA && sB) {
      const [small, big] = countA <= countB ? [sA, sB] : [sB, sA];
      for (const k of small.keys()) {
        if (big.has(k)) shared += 1;
      }
    }
    bySystem.push({
      system: sys,
      countA,
      countB,
      sharedCount: shared,
      onlyACount: Math.max(0, countA - shared),
      onlyBCount: Math.max(0, countB - shared),
      pctOfA: countA > 0 ? Math.round((shared / countA) * 100) : 0,
    });
  }

  bySystem.sort((a, b) => b.sharedCount - a.sharedCount || b.countA - a.countA);

  const totalA = mapA.size;
  const totalB = mapB.size;
  const sharedCount = sharedItems.length;
  const unionCount = totalA + totalB - sharedCount;

  return {
    catalogAId,
    catalogBId,
    totalA,
    totalB,
    sharedCount,
    onlyACount: onlyAItems.length,
    onlyBCount: onlyBItems.length,
    pctOfA: totalA > 0 ? Math.round((sharedCount / totalA) * 100) : 0,
    pctOfUnion: unionCount > 0 ? Math.round((sharedCount / unionCount) * 100) : 0,
    bySystem,
    sharedItems,
    onlyAItems,
    onlyBItems,
  };
}

function matchesPartQuery(
  code: string,
  descEs: string,
  descEn: string,
  qCode: string,
  tokenAlts: readonly (readonly string[])[],
): boolean {
  if (qCode.length >= 2 && code.includes(qCode)) return true;
  if (!tokenAlts.length) return false;
  const hay = normalizeText(`${descEs} ${descEn}`);
  for (let i = 0; i < tokenAlts.length; i++) {
    const alts = tokenAlts[i];
    let hit = false;
    for (let j = 0; j < alts.length; j++) {
      if (hay.includes(alts[j])) {
        hit = true;
        break;
      }
    }
    if (!hit) return false;
  }
  return true;
}

export function filterHeadToHeadItems(
  items: HeadToHeadPartItem[],
  systemFilter: VehicleSystemId | 'ALL',
  rawQuery: string,
): HeadToHeadPartItem[] {
  const trimmed = String(rawQuery || '').trim();
  const qCode = normalizePartCode(trimmed);
  const tokens = normalizeText(trimmed)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  const tokenAlts = tokens.map((t) => getTokenAlternatives(t));

  return items.filter((it) => {
    if (systemFilter !== 'ALL' && it.systemId !== systemFilter) return false;
    if (!trimmed) return true;
    return matchesPartQuery(it.code, it.descEs, it.descEn, qCode, tokenAlts);
  });
}

export interface CompatibleRankingRow {
  catalogId: string;
  catalog: CatalogMeta;
  baseCount: number;
  targetCount: number;
  sharedCount: number;
  pctOfBase: number;
}

export function computeCompatibleRanking(
  compIndex: ComparisonIndex,
  catalogMap: Map<string, CatalogMeta>,
  baseCatalogId: string,
  candidateIds: string[],
  options: {systemFilter?: VehicleSystemId | 'ALL'; partQuery?: string} = {},
): CompatibleRankingRow[] {
  const {systemFilter = 'ALL', partQuery = ''} = options;
  const getMap = (catId: string): Map<string, SystemPartRef> | undefined =>
    systemFilter === 'ALL'
      ? compIndex.allByCatalog.get(catId)
      : compIndex.byCatalogSystem.get(catId)?.get(systemFilter);

  const rawBaseMap = getMap(baseCatalogId);
  if (!rawBaseMap || rawBaseMap.size === 0) return [];

  const trimmed = String(partQuery || '').trim();
  let baseKeys: string[];
  if (trimmed) {
    const qCode = normalizePartCode(trimmed);
    const tokens = normalizeText(trimmed)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);
    const tokenAlts = tokens.map((t) => getTokenAlternatives(t));
    baseKeys = [];
    for (const [k, ref] of rawBaseMap.entries()) {
      if (matchesPartQuery(ref.code, ref.descEs, ref.descEn, qCode, tokenAlts)) {
        baseKeys.push(k);
      }
    }
  } else {
    baseKeys = Array.from(rawBaseMap.keys());
  }

  const baseCount = baseKeys.length;
  if (baseCount === 0) return [];

  const rows: CompatibleRankingRow[] = [];
  for (const candId of candidateIds) {
    if (candId === baseCatalogId) continue;
    const cat = catalogMap.get(candId);
    if (!cat) continue;
    const targetMap = getMap(candId);
    const targetCount = targetMap ? targetMap.size : 0;
    let sharedCount = 0;
    if (targetMap && targetCount > 0) {
      for (let i = 0; i < baseKeys.length; i++) {
        if (targetMap.has(baseKeys[i])) sharedCount += 1;
      }
    }
    if (sharedCount === 0 && trimmed) continue;
    rows.push({
      catalogId: candId,
      catalog: cat,
      baseCount,
      targetCount,
      sharedCount,
      pctOfBase: Math.round((sharedCount / baseCount) * 100),
    });
  }

  rows.sort((a, b) => {
    if (b.sharedCount !== a.sharedCount) return b.sharedCount - a.sharedCount;
    if (b.pctOfBase !== a.pctOfBase) return b.pctOfBase - a.pctOfBase;
    return a.catalog.name.localeCompare(b.catalog.name, 'es');
  });

  return rows;
}

export function formatHeadToHeadSummaryText(
  catA: CatalogMeta,
  catB: CatalogMeta,
  bucketLabel: string,
  systemLabel: string,
  items: HeadToHeadPartItem[],
): string {
  const lines = [
    `MD CATÁLOGOS · COMPARATIVA ${catA.name} vs ${catB.name}`,
    `Vista: ${bucketLabel} · Sistema: ${systemLabel} (${items.length} códigos)`,
    '',
  ];
  items.slice(0, 50).forEach((it, idx) => {
    const locA = it.occA ? `A: Lám.${it.occA.plate.plateNo}${it.occA.entry.figNo ? ` #${it.occA.entry.figNo}` : ''}` : '';
    const locB = it.occB ? `B: Lám.${it.occB.plate.plateNo}${it.occB.entry.figNo ? ` #${it.occB.entry.figNo}` : ''}` : '';
    const locs = [locA, locB].filter(Boolean).join(' | ');
    lines.push(`${idx + 1}. ${it.code} — ${it.descEs}${locs ? ` (${locs})` : ''}`);
  });
  if (items.length > 50) {
    lines.push(`... y ${items.length - 50} códigos más.`);
  }
  return lines.join('\n');
}
