# MD Catálogos — Kit de Arranque para Proyecto Hermano

Este paquete contiene todo lo necesario para iniciar **MD Catálogos** en un proyecto separado, conservando al 100% la identidad visual, paleta, tipografía, responsive y patrones de exportación de **MD SUITE MCL V5.2**.

> **Nota:** Crear este paquete **no modifica** la aplicación principal (`MD SUITE MCL V5.2`).

---

## 1. Decisiones ya definidas

| Tema | Decisión |
|---|---|
| **Tipo de herramienta** | App hermana independiente (`MD Catálogos`), conectable por enlace directo con `MD SUITE MCL V5.2` |
| **Volumen objetivo** | ~50 catálogos PDF (`2R`, `3R`, `4R`), ~10–30 MB c/u (~500 MB–1.5 GB originales) |
| **Tipo de PDF validado** | Texto 100% seleccionable (`SPC_RE_4S_Torito_2020_MD_SUITE_ES`: 17.9 MB, 73 pliegos dobles, 65 láminas). **No requiere OCR.** |
| **Arquitectura de datos** | **2 capas:** (1) Índice maestro ligero en JSON → guardado en **IndexedDB** (búsqueda instantánea offline) + (2) Diagramas **WebP HD deduplicados** cargados bajo demanda (*lazy load*) con caché local limitada (LRU) |
| **Alojamiento para pruebas** | **Cloudflare Pages** (gratis, **sin tarjeta**, hasta 20,000 archivos, 25 MB máx./archivo, tráfico gratis). Rutas desacopladas mediante `CATALOG_BASE_URL` para poder migrar después a **Cloudflare R2** sin rehacer la app |
| **Seguridad** | Acceso por PIN/sesión igual que MD Suite + opcionalmente *Pages Functions* (token de lectura) o *Cloudflare Access* en Cloudflare Pages |
| **Exportación** | Ficha en **Imagen HD** (Canvas 2D, ~1800–2400 px) con encabezado Refacciones MD, diagrama HD, pieza, descripción EN/ES, compatibilidades, combustible, kits y reemplazos |

---

## 2. Contenido de este paquete

- `DESIGN_SYSTEM.md` — Guía exacta de identidad visual, colores claro/oscuro, tipografías, navegación, tarjetas, badges y tonos de exportación HD.
- `theme.css` — Hoja de estilos base lista para copiar como `src/index.css` en el nuevo proyecto (incluye el arreglo responsive contra desbordamientos de grids/inputs).
- `CATALOG_SCHEMA.md` — Esquema JSON/TypeScript del índice maestro, compatibilidades, `Amendment Sheet` (reemplazos), `Kit List` (kits) y reglas de normalización detectadas en el PDF real.
- `extract_catalog.py` — Script inicial en Python para procesar en PC un PDF de catálogo, extraer el índice JSON y recortar/deduplicar los diagramas en WebP HD listos para subir a Cloudflare Pages.

---

## 3. Estructura sugerida del nuevo proyecto (`md-catalogos`)

```text
md-catalogos/
├── public/
│   ├── icon.svg
│   ├── apple-touch-icon.png
│   ├── pwa-192x192.png
│   ├── pwa-512x512.png
│   ├── pwa-maskable-512x512.png
│   └── catalog-data/          # (Solo para pruebas locales o despliegue a Cloudflare Pages)
│       ├── catalog_index.json
│       └── plates/
│           └── re_4s_torito_2020/
│               ├── plate_001.webp
│               └── ...
├── src/
│   ├── index.css              # Copiar desde theme.css
│   ├── types/catalog.ts       # Interfaces de CATALOG_SCHEMA.md
│   ├── services/
│   │   ├── catalogStore.ts    # IndexedDB + índice invertido + caché LRU de imágenes
│   │   └── exportCardHd.ts    # Generador Canvas HD + compartir (@capacitor/share / Web Share)
│   ├── components/
│   │   ├── TopBar.tsx         # Mismo header navy #091E3A + botón tema + regreso a MD Suite
│   │   ├── SearchView.tsx     # Buscador global + filtros 2R/3R/4R + tarjetas compatibilidad
│   │   ├── PlateViewer.tsx    # Diagrama HD con zoom/paneo + tabla interactiva resaltada
│   │   └── CatalogBrowser.tsx # Explorador por segmento (2R, 3R, 4R) y láminas
│   └── App.tsx
└── tools/
    └── extract_catalog.py     # Copiar desde este paquete
```

---

## 4. Cómo iniciar con el siguiente paso (en el nuevo proyecto)

### Paso A — Probar la extracción del PDF de muestra (en PC)
```bash
pip install pymupdf pillow
python extract_catalog.py SPC_RE_4S_Torito_2020_MD_SUITE_ES.pdf --segment 3R --id re_4s_torito_2020 --name "RE 4S Torito (2020)" --out ./catalog-data
```
Esto genera:
- `./catalog-data/re_4s_torito_2020.json` (índice de la muestra)
- `./catalog-data/plates/re_4s_torito_2020/*.webp` (diagramas recortados y deduplicados)

### Paso B — Copiar identidad visual al nuevo proyecto
1. Crear el nuevo proyecto (React + Vite + TypeScript + Tailwind v4 + `vite-plugin-pwa`).
2. Copiar los íconos de `/public/` (`icon.svg`, `apple-touch-icon.png`, `pwa-*.png`) desde `MD SUITE MCL V5.2`.
3. Copiar `theme.css` como `src/index.css`.
4. Agregar las fuentes de Google en `index.html`:
   `Barlow Semi Condensed (600,700,800)` y `Barlow (400,500,600,700)`.

### Paso C — Prompt listo para pegar al abrir el nuevo proyecto

```text
Vamos a crear la app hermana "MD Catálogos" (Refacciones MD) en React + Vite + TypeScript + Tailwind CSS, usando la identidad visual exacta de theme.css y DESIGN_SYSTEM.md, y el esquema de datos de CATALOG_SCHEMA.md.

Objetivos de la primera versión:
1. Mantener el mismo diseño que MD SUITE MCL V5.2 (topbar navy #091E3A, badge MD, modo claro/oscuro, Barlow Semi Condensed + Barlow, tarjetas con borde lateral de color, navegación lateral en tablet/PC y barra inferior en móvil, botón "Volver a MD Suite").
2. Almacenamiento en IndexedDB (sin usar localStorage para datos grandes) con:
   - Carga del índice JSON (catalog_index.json) desde CATALOG_BASE_URL (por defecto ./catalog-data/ para pruebas y listo para Cloudflare Pages / R2).
   - Búsqueda instantánea por código (tolerante a mayúsculas, espacios y ceros iniciales) o descripción EN/ES, con filtro por segmento: Todos, 2R, 3R, 4R.
   - Conteo y lista de compatibilidad entre catálogos, combustible (PET/CNG/LPG resaltando GLP), reemplazos (Amendment Sheet) y kits (Kit List).
3. Visor de lámina con imagen WebP HD bajo demanda (zoom/paneo + caché local con límite LRU) y tabla bilingüe resaltando la pieza buscada.
4. Botón "Exportar Imagen HD" usando Canvas 2D (~1800–2400 px) con encabezado Refacciones MD, diagrama HD, código, descripción EN/ES, globo No., combustible, compatibilidades y reemplazos/kits, listo para compartir por WhatsApp.
5. Incluir botón en ajustes para "Limpiar caché de diagramas" sin borrar el índice.
```

---

## 5. Puente futuro entre ambas apps (sin acoplarlas)
- **Desde MD Suite → MD Catálogos:** botón *"Ver diagrama"* en cada resultado de Existencias que abra:
  `https://<tu-dominio-catalogos>/?q=<CODIGO>`
- **Desde MD Catálogos → MD Suite:** botón discreto en el TopBar para regresar a la suite operativa.
- **Mismo nombre de variable para migrar de Cloudflare Pages → R2:**
  `VITE_CATALOG_BASE_URL` (solo cambia la URL base y, si activas Worker privado, el header de autorización).
