export type Segment = '2R' | '3R' | '4R';
export type SegmentFilter = 'ALL' | Segment;
export type FuelFilter = 'ALL' | 'PET' | 'CNG' | 'LPG_ONLY';
export type ActiveTab = 'buscar' | 'catalogos' | 'comparar' | 'visor' | 'seguimiento' | 'ajustes';

export type VehicleSystemId =
  | 'glp_gnc'
  | 'frenos'
  | 'motor_enfriamiento'
  | 'transmision_diferencial'
  | 'combustible_aire'
  | 'direccion_suspension'
  | 'electrico_iluminacion'
  | 'carroceria_cabina'
  | 'chasis_soportes'
  | 'herramientas_accesorios';

export type VehicleSystemFilter = 'ALL' | VehicleSystemId;
export type SearchMatchMode = 'exact' | 'fuzzy' | 'partial';

export interface VehicleSystemMeta {
  id: VehicleSystemId;
  label: string;
  shortLabel: string;
  description: string;
}

export type FollowUpStatus = 'pendiente' | 'cotizado' | 'pedido' | 'entregado';

export interface FollowUpPartItem {
  code: string;
  descEs: string;
  descEn?: string;
  qty: number;
  catalogId: string;
  catalogName: string;
  segment: Segment;
  plateId: string;
  plateNo: string;
  plateTitle: string;
  figNo: string;
  notes?: string;
}

export interface ClientFollowUp {
  id: string;
  clientName: string;
  clientPhone: string;
  vehicleModel: string;
  unitRef: string;
  status: FollowUpStatus;
  notes: string;
  items: FollowUpPartItem[];
  createdAt: string;
  updatedAt: string;
}

export interface PlateSearchMatch {
  plate: PlateInfo;
  catalog: CatalogMeta;
  systemId: VehicleSystemId;
  score: number;
  partCount: number;
}

export interface CatalogMeta {
  id: string;
  name: string;
  segment: Segment;
  family?: string;
  revision?: string;
  brand?: string;
  plateCount: number;
  partCount: number;
  qtyColumns?: string[];
  sourceFile?: string;
  coverPath?: string;
  updatedAt: string;
}

export interface PlateInfo {
  id: string;
  catalogId: string;
  plateNo: string;
  titleEn: string;
  titleEs: string;
  imagePath: string;
  width: number;
  height: number;
  pdfSpreadPages: number[];
  lpgRedCount?: number;
  qtyColumns?: string[];
}

export type PartQty = Record<string, string | undefined>;

export interface PartEntry {
  code: string;
  catalogId: string;
  plateId: string;
  figNo: string;
  descEn: string;
  descEs: string;
  qty: PartQty;
  lpgOnly?: boolean;
  notes?: string;
}

export interface PartReplacement {
  catalogId: string;
  oldCode: string;
  newCode: string;
  description?: string;
  date?: string;
  remarks?: string;
  plateHint?: string;
}

export interface KitComponentItem {
  code: string;
  description: string;
  qty: string;
}

export interface KitDefinition {
  catalogId: string;
  kitCode: string;
  kitDescription: string;
  items: KitComponentItem[];
}

export interface MasterCatalogIndex {
  schemaVersion: 1 | 2;
  generatedAt: string;
  catalogs: CatalogMeta[];
  plates: PlateInfo[];
  parts: PartEntry[];
  replacements: PartReplacement[];
  kits: KitDefinition[];
}

export interface CatalogManifestShard {
  id: string;
  label: string;
  segments: Segment[];
  path: string;
  generatedAt: string;
  catalogCount: number;
  plateCount: number;
  partCount: number;
}

export interface CatalogManifest {
  schemaVersion: number;
  generatedAt: string;
  shards: CatalogManifestShard[];
}

export interface PartOccurrence {
  entry: PartEntry;
  catalog: CatalogMeta;
  plate: PlateInfo;
}

export interface PartSearchGroup {
  code: string;
  descEs: string;
  descEn: string;
  occurrences: PartOccurrence[];
  catalogIds: string[];
  catalogCount: number;
  totalCatalogCountAllSegments?: number;
  segmentCounts: Record<Segment, number>;
  fuels: {
    pet: boolean;
    cng: boolean;
    lpg: boolean;
    lpgOnly: boolean;
  };
  replacedBy: PartReplacement[];
  replaces: PartReplacement[];
  inKits: KitDefinition[];
  asKit: KitDefinition | null;
  score: number;
}

export interface DiagramCacheStats {
  count: number;
  bytes: number;
  maxBytes: number;
}

export interface OfflineDownloadState {
  running: boolean;
  done: number;
  total: number;
  skipped: number;
  failed: number;
  bytesDownloaded: number;
  cancelled?: boolean;
}

export type MarkerShape = 'arrow' | 'circle';

export interface PlatePin {
  code: string;
  figNo: string;
  x: number; // normalized 0..1 relative to image width
  y: number; // normalized 0..1 relative to image height
  shape: MarkerShape;
  color: string;
}

export interface AdvisorContact {
  enabled: boolean;
  name: string;
  role: string;
  phone: string;
  email: string;
  branch: string;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  catalogBaseUrl: string;
  mdSuiteUrl: string;
  lruMaxMb: number;
  pinEnabled: boolean;
  pinHash: string;
  advisor: AdvisorContact;
}

export const SEGMENT_META: Record<
  Segment,
  {label: string; fullLabel: string; cardClass: string; badgeClass: string; hex: string}
> = {
  '2R': {
    label: '2R',
    fullLabel: '2 Ruedas',
    cardClass: 'blue',
    badgeClass: 'b-blue',
    hex: '#0B5ED7',
  },
  '3R': {
    label: '3R',
    fullLabel: '3 Ruedas',
    cardClass: 'cyan',
    badgeClass: 'b-cyan',
    hex: '#0096C7',
  },
  '4R': {
    label: '4R',
    fullLabel: '4 Ruedas',
    cardClass: 'blue',
    badgeClass: 'b-blue',
    hex: '#1D4ED8',
  },
};

export const TONE_HEX = {
  primary: '#0B5ED7',
  blue: '#0B5ED7',
  green: '#16A34A',
  amber: '#D97706',
  red: '#DC2626',
  cyan: '#0096C7',
  purple: '#6D28D9',
} as const;
