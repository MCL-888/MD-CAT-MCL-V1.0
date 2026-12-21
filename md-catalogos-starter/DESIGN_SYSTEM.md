# Sistema de Diseño — MD Catálogos (Heredado de MD SUITE MCL V5.2)

Referencia exacta extraída de `MD SUITE MCL V5.2` para mantener coherencia visual al 100% en la nueva herramienta hermana.

---

## 1. Paleta de Colores

### Modo Claro (`:root`)
| Token | Hex | Uso |
|---|---|---|
| `--bg` | `#EEF2F7` | Fondo general |
| `--surface` | `#FFFFFF` | Tarjetas, paneles, tablas |
| `--surface-subtle` | `#F6F8FB` | Inputs, subtarjetas, tabs segmentados |
| `--navy` | `#091E3A` | Topbar, encabezados de tabla, hero |
| `--navy-sec` | `#102E56` | Superficies secundarias oscuras |
| `--primary` | `#0B5ED7` | Botones primarios, acento principal, links |
| `--primary-dark` | `#0847A6` | Estado activo / texto sobre cyan suave |
| `--cyan` | `#0096C7` | Acento informativo / **3R (3 ruedas)** |
| `--cyan-soft` | `#E0F2FE` | Fondos suaves de badges/selección |
| `--border` | `#D8E2EE` | Bordes y separadores |
| `--text` | `#10223B` | Texto principal |
| `--muted` | `#5A6E89` | Texto secundario, labels |
| `--green` / `--green-text` / `--green-bg` | `#16A34A` / `#15803D` / `#DCFCE7` | OK / **4R** / compartir / compatibilidad |
| `--amber` / `--amber-text` / `--amber-bg` | `#D97706` / `#92400E` / `#FEF3C7` | Alertas / Kits / Notas circulares |
| `--orange` / `--orange-text` / `--orange-bg` | `#EA580C` / `#C2410C` / `#FFEDD5` | Destacados especiales |
| `--red` / `--red-text` / `--red-bg` | `#DC2626` / `#DC2626` / `#FEE2E2` | **GLP (LPG)** / Reemplazado / Error |
| `--purple` / `--purple-text` / `--purple-bg` | `#6D28D9` / `#6D28D9` / `#EDE9FE` | Reemplazos / Filtros avanzados |

### Modo Oscuro (`html[data-theme="dark"]`)
| Token | Hex |
|---|---|
| `--bg` | `#060E1C` |
| `--surface` | `#0C1C33` |
| `--surface-subtle` | `#102544` |
| `--navy` | `#09172B` |
| `--navy-sec` | `#122A4D` |
| `--primary` | `#3B82F6` |
| `--primary-dark` | `#2563EB` |
| `--cyan` | `#38BDF8` |
| `--cyan-soft` | `#0C314D` |
| `--border` | `#1D375A` |
| `--text` | `#EAF2FF` |
| `--muted` | `#97ACC9` |
| `--red-text` / `--red-bg` | `#F87171` / `#3B1215` |
| `--amber-text` / `--amber-bg` | `#FBBF24` / `#382807` |
| `--green-text` / `--green-bg` | `#4ADE80` / `#113322` |
| `--purple-text` / `--purple-bg` | `#A78BFA` / `#2E1065` |

---

## 2. Tipografía

Cargar desde Google Fonts en `index.html`:
```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@600;700;800&family=Barlow:wght@400;500;600;700&display=swap"
  rel="stylesheet"
/>
```
- **Títulos / KPIs / Marca (`--font-head`):** `'Barlow Semi Condensed', system-ui, -apple-system, sans-serif`
- **Cuerpo / Tablas / Inputs (`--font-body`):** `'Barlow', system-ui, -apple-system, sans-serif`
- **Códigos de pieza (`.mono`):** `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`

---

## 3. Convención Visual para Segmentos de Catálogo

Para mantener el mismo código de color que ya usan los módulos de MD Suite:

| Segmento / Estado | Color | Clase de tarjeta / badge |
|---|---|---|
| **2R (2 ruedas)** | Azul (`#0B5ED7`) | `.card` / `.b-info` |
| **3R (3 ruedas)** | Cyan (`#0096C7`) | `.card.cyan` / `.b-cyan` |
| **4R (4 ruedas)** | Verde (`#16A34A`) | `.card.green` / `.b-ok` |
| **GLP / Exclusivo LPG** | Rojo (`#DC2626`) | `.card.red` / `.b-err` (igual que el PDF original `Rojo = GLP`) |
| **Kits (`Kit List`)** | Ámbar (`#D97706`) | `.card.amber` / `.b-warn` |
| **Reemplazos (`Amendment Sheet`)** | Morado (`#6D28D9`) | `.card.purple` / `.b-purple` |

---

## 4. Layout y Componentes Clave

- **Shell:** `.app-shell` (`height: 100dvh; display: flex; flex-direction: column; overflow: hidden`)
- **TopBar (`.topbar`):** fondo `--navy`, `safe-area-inset-top`, badge `.md-badge` (`40x40`, gradiente `135deg, #0B5ED7, #00B4D8`, texto `MD`), título `MD CATÁLOGOS`, subtítulo `Refacciones MD`, pill de total de catálogos/piezas, botón de tema claro/oscuro y botón de regreso a MD Suite.
- **Navegación adaptativa:**
  - `>= 720px` (tablet / PC): `.nav-rail` lateral de `86px`.
  - `< 720px` (móvil): `.nav-bar` inferior con `safe-area-inset-bottom`.
- **Tarjetas (`.card`):** `border-radius: 15px`, borde de `1px solid var(--border)` y acento izquierdo de `6px`.
- **Inputs / Grids:** siempre usar `min-width: 0; max-width: 100%;` en hijos de grid y `minmax(0, 1fr)` (ya incluido en `theme.css`) para evitar desbordamientos en tablet vertical.
- **Meta tags PWA:** `theme-color: #091E3A`, `apple-mobile-web-app-capable: yes`, `display: standalone`, íconos relativos (`icon.svg`, `apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`).

---

## 5. Estilo para Exportación de Ficha en Imagen HD (Canvas 2D)

Para que las imágenes compartidas por WhatsApp se vean idénticas a los reportes HD de `MD SUITE MCL V5.2`:
- **Ancho objetivo:** `1800 px`–`2400 px` (alta nitidez al hacer zoom en WhatsApp).
- **Header:** banda `#091E3A` con insignia `MD` (`#0B5ED7` → `#00B4D8`), título `FICHA TÉCNICA DE REFACCIÓN`, modelo/lámina, badge de segmento y fecha.
- **Cuerpo superior:** diagrama WebP HD sobre fondo blanco puro (`#FFFFFF`) con borde fino `#D8E2EE`.
- **Cuerpo inferior:** bloque con código en fuente mono grande, descripción **ES / EN**, globo `No.`, chips de combustible (`PET`, `CNG`, `LPG` con rojo si es exclusivo GLP), **lista de catálogos compatibles**, **reemplazos (`Old → New`)** y **kits que contienen la pieza**.
- **Footer:** marca discreta `MD Catálogos · Refacciones MD` + fecha de generación.
- **Tonos oficiales (`TONE_HEX`):**
  `primary: #0B5ED7`, `green: #16A34A`, `amber: #D97706`, `red: #DC2626`, `cyan: #0096C7`, `purple: #6D28D9`.
