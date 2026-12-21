# Esquema de Datos — MD Catálogos

Diseñado para soportar **50+ catálogos** (~1.5–3 MB comprimido en total para el índice maestro) con búsqueda en **< 5 ms** en **IndexedDB** y carga bajo demanda de diagramas **WebP HD deduplicados**.

---

## 1. Reglas de Normalización (detectadas en el PDF de muestra)

1. **Normalizar siempre el código de pieza (`normalizePartCode`):**
   - Quitar espacios internos (`"AA 1021 95"` → `"AA102195"`).
   - Quitar guiones o saltos de línea accidentales de PDF.
   - Convertir a MAYÚSCULAS (`"Aa121259"` → `"AA121259"`).
   - Para búsqueda tolerante, guardar o comparar también la versión **sin ceros a la izquierda** (`"01100342"` ↔ `"1100342"`).
2. **Fuente de verdad de piezas:** extraer siempre del **cuerpo de láminas** (en la muestra, págs. 10–55), **NO** del `Part Index`, ya que el índice original recorta ceros iniciales en códigos de 8 dígitos.
3. **Detección de lámina:** validar los cambios de lámina tanto por el encabezado (`LÁMINA X`) como por el reinicio de la columna `No.` (`1, 2, 3...`), porque algunos PDFs originales tienen títulos repetidos/desfasados (ej. págs. 23–24 y 44 del catálogo de muestra).
4. **Deduplicación de diagramas:** cuando una lámina abarca 2 o 3 tablas seguidas (ej. Láminas 1, 25, 48, 53a, 62, 63), guardar **1 solo archivo `.webp`** por lámina única y referenciarlo desde todas sus filas.
5. **Etiqueta GLP:** conservar `lpgOnly: true` cuando la pieza solo aplica a LPG (o aparece resaltada en rojo en el catálogo).

---

## 2. Interfaces TypeScript (`src/types/catalog.ts`)

```ts
export type Segment = '2R' | '3R' | '4R';

export interface CatalogMeta {
  id: string;              // Ej. "re_4s_torito_2020"
  name: string;            // Ej. "RE 4S Torito (2020)"
  segment: Segment;        // '2R' | '3R' | '4R'
  revision?: string;       // Ej. "AUG 2020"
  brand?: string;          // Ej. "BAJAJ"
  plateCount: number;
  partCount: number;
  sourceFile?: string;     // Nombre de referencia del PDF origen
  updatedAt: string;       // ISO date
}

export interface PlateInfo {
  id: string;              // Ej. "re_4s_torito_2020::p001"
  catalogId: string;
  plateNo: string;         // Ej. "1", "26a", "53a"
  titleEn: string;         // Ej. "Engine & Crankcase Clutch Side"
  titleEs: string;         // Ej. "Motor y Cárter Lado Embrague"
  imagePath: string;       // Ruta relativa a CATALOG_BASE_URL, ej. "plates/re_4s_torito_2020/plate_001.webp"
  width: number;           // Ancho real en px (para aspect ratio en visor y Canvas HD)
  height: number;          // Alto real en px
  pdfSpreadPages: number[];// Pliegos origen del PDF (trazabilidad)
  lpgRedCount?: number;    // Opcional: si el título traía "Rojo = GLP (N)"
}

export interface PartEntry {
  code: string;            // Código normalizado (ej. "AA101713")
  catalogId: string;
  plateId: string;         // Referencia a PlateInfo.id
  figNo: string;           // Globo en diagrama (ej. "1", "1a", "12")
  descEn: string;
  descEs: string;
  qty: {
    pet?: string;          // "1", "2", "-", "AR"
    cng?: string;
    lpg?: string;
  };
  lpgOnly?: boolean;       // True si solo aplica a LPG / resaltado en rojo
  notes?: string;          // Ej. "Ref. Cir. IB-144", "BSIV", "N.I."
}

export interface PartReplacement {
  catalogId: string;
  oldCode: string;         // Normalizado (ej. "AA102005")
  newCode: string;         // Normalizado (ej. "AA102093")
  description?: string;
  date?: string;           // Ej. "07.01.16"
  remarks?: string;        // Ej. "REF. CIR. IB-152"
  plateHint?: string;      // Ej. "Page 8 / Fig 0"
}

export interface KitDefinition {
  catalogId: string;
  kitCode: string;         // Normalizado (ej. "36AA4032")
  kitDescription: string;
  items: {
    code: string;          // Normalizado (ej. "DK101067")
    description: string;
    qty: string;           // Ej. "1"
  }[];
}

export interface MasterCatalogIndex {
  schemaVersion: 1;
  generatedAt: string;
  catalogs: CatalogMeta[];
  plates: PlateInfo[];
  parts: PartEntry[];
  replacements: PartReplacement[];
  kits: KitDefinition[];
}
```

---

## 3. Estructura de Archivos en Cloudflare Pages / R2

```text
<VITE_CATALOG_BASE_URL>/
├── catalog_index.json                 # Índice maestro unificado (gzip automático por CDN)
└── plates/
    ├── re_4s_torito_2020/
    │   ├── plate_001.webp             # ~120–220 KB, 1600–2000 px ancho
    │   ├── plate_002.webp
    │   └── ...
    └── <otro_catalogo_id>/
        └── ...
```

- Con **50 catálogos**: ~3,500–4,500 archivos `.webp` (cabe sobrado en el límite de **20,000 archivos** de Cloudflare Pages y **25 MB/archivo**).
- Al pasar a **Cloudflare R2** en el futuro, la estructura de carpetas y URLs relativas queda **exactamente igual**.

---

## 4. Consultas Clave que Haremos Instantáneas en IndexedDB

1. **Búsqueda por código:** normalizar consulta → buscar coincidencia exacta en `code` o sin ceros iniciales → devolver:
   - Todos los registros en `parts` agrupados por `catalogId`
   - Conteo de catálogos únicos compatibles y desglose por segmento (`2R`, `3R`, `4R`)
2. **Reemplazos:** buscar `code` en `replacements.oldCode` (indica *"Reemplazado por X"*) y en `replacements.newCode` (indica *"Sustituye a Y"*).
3. **Kits:** buscar `code` en `kits.items[].code` (indica *"Incluido en Kit Z"*) y en `kits.kitCode` (muestra desglose completo del kit).
4. **Tabla completa de una lámina:** filtrar `parts` por `plateId` para mostrar la lista interactiva debajo del diagrama y resaltar la fila del código buscado.
