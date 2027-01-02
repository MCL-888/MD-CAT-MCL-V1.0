import React, {useDeferredValue, useEffect, useMemo, useState} from 'react';
import type {
  CatalogMeta,
  FuelFilter,
  MasterCatalogIndex,
  PartOccurrence,
  PartSearchGroup,
  PlateInfo,
  SegmentFilter,
  VehicleSystemFilter,
} from '../types/catalog';
import {SEGMENT_META} from '../types/catalog';
import {clearRecentSearches, loadRecentSearches, saveRecentSearch} from '../services/appSettings';
import {getCachedBlobUrlIfPresent} from '../services/catalogStore';
import {
  formatPartQtyInline,
  isQtyActive,
  type PrecomputedMaps,
  resolveCatalogAssetUrl,
  searchCatalogIndex,
  searchMatchingPlates,
  VEHICLE_SYSTEMS,
} from '../services/searchLogic';
import {CopyCodeButton} from './CopyCodeButton';

interface SearchViewProps {
  index: MasterCatalogIndex;
  maps: PrecomputedMaps;
  catalogBaseUrl: string;
  query: string;
  onQueryChange: (q: string) => void;
  segment: SegmentFilter;
  onSegmentChange: (s: SegmentFilter) => void;
  fuel: FuelFilter;
  onFuelChange: (f: FuelFilter) => void;
  system: VehicleSystemFilter;
  onSystemChange: (sys: VehicleSystemFilter) => void;
  onlyReplacements: boolean;
  onToggleReplacements: () => void;
  onlyKits: boolean;
  onToggleKits: () => void;
  onOpenOccurrence: (occ: PartOccurrence, group: PartSearchGroup) => void;
  onOpenPlate: (catalog: CatalogMeta, plate: PlateInfo) => void;
  onExportOccurrence: (occ: PartOccurrence, group: PartSearchGroup) => void;
  onAddToFollowUp?: (occ: PartOccurrence) => void;
  activeFollowUpLabel?: string;
  onBrowseCatalogs: () => void;
  onSelectQueryCode: (code: string) => void;
  onNotify?: (msg: string) => void;
}

const SEG_TABS: {id: SegmentFilter; label: string}[] = [
  {id: 'ALL', label: 'Todos'},
  {id: '2R', label: '2R'},
  {id: '3R', label: '3R'},
  {id: '4R', label: '4R'},
];

const INITIAL_OCCURRENCES_VISIBLE = 5;

const PlateSuggestThumb: React.FC<{catalogBaseUrl: string; imagePath: string; alt: string}> = React.memo(
  ({catalogBaseUrl, imagePath, alt}) => {
    const [src, setSrc] = useState<string>('');
    useEffect(() => {
      let cancelled = false;
      void getCachedBlobUrlIfPresent(catalogBaseUrl, imagePath).then((url) => {
        if (!cancelled) {
          setSrc(url || resolveCatalogAssetUrl(catalogBaseUrl, imagePath));
        }
      });
      return () => {
        cancelled = true;
      };
    }, [catalogBaseUrl, imagePath]);
    if (!src) return <div className="skeleton" style={{width: '100%', height: '100%'}} aria-hidden="true" />;
    return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" />;
  },
);

function getCardAccentClass(group: PartSearchGroup): string {
  if (group.fuels.lpgOnly) return 'red';
  if (group.replacedBy.length > 0 || group.replaces.length > 0) return 'purple';
  if (group.inKits.length > 0 || group.asKit) return 'amber';
  return 'blue';
}

function formatQtyCell(val?: string): string {
  return isQtyActive(val) ? String(val).trim() : '—';
}

export const SearchView: React.FC<SearchViewProps> = ({
  index,
  maps,
  catalogBaseUrl,
  query,
  onQueryChange,
  segment,
  onSegmentChange,
  fuel,
  onFuelChange,
  system,
  onSystemChange,
  onlyReplacements,
  onToggleReplacements,
  onlyKits,
  onToggleKits,
  onOpenOccurrence,
  onOpenPlate,
  onExportOccurrence,
  onAddToFollowUp,
  activeFollowUpLabel,
  onBrowseCatalogs,
  onSelectQueryCode,
  onNotify,
}) => {
  const deferredQuery = useDeferredValue(query);
  const hasFilters =
    Boolean(deferredQuery.trim()) ||
    segment !== 'ALL' ||
    fuel !== 'ALL' ||
    system !== 'ALL' ||
    onlyReplacements ||
    onlyKits;
  const isStale = query !== deferredQuery;
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const {groups, totalMatches, matchMode} = useMemo(() => {
    if (!hasFilters) return {groups: [], totalMatches: 0, matchMode: 'exact' as const};
    return searchCatalogIndex(index, maps, deferredQuery, {
      segment,
      fuel,
      system,
      onlyWithReplacement: onlyReplacements,
      onlyInKit: onlyKits,
      limit: 60,
    });
  }, [index, maps, deferredQuery, segment, fuel, system, onlyReplacements, onlyKits, hasFilters]);

  const matchingPlates = useMemo(() => {
    if (!hasFilters || onlyReplacements || onlyKits || fuel !== 'ALL') return [];
    return searchMatchingPlates(maps, deferredQuery, {segment, system, limit: 12});
  }, [maps, deferredQuery, segment, system, hasFilters, onlyReplacements, onlyKits, fuel]);

  // Build quick examples dynamically from the active index
  const quickExamples = useMemo(() => {
    const out: {code: string; label: string}[] = [];
    const seen = new Set<string>();

    // Most shared part across catalogs
    let bestSharedCode = '';
    let bestSharedCount = 0;
    for (const entries of maps.partsByGroupKey.values()) {
      const catSet = new Set(entries.map((e) => e.catalogId));
      if (catSet.size > bestSharedCount) {
        bestSharedCount = catSet.size;
        bestSharedCode = entries[0].code;
      }
    }
    if (bestSharedCode && bestSharedCount >= 2) {
      seen.add(bestSharedCode);
      out.push({code: bestSharedCode, label: `${bestSharedCode} · En ${bestSharedCount} catálogos`});
    }

    // LPG-only part
    const lpgPart = index.parts.find((p) => p.lpgOnly && !seen.has(p.code));
    if (lpgPart) {
      seen.add(lpgPart.code);
      out.push({code: lpgPart.code, label: `${lpgPart.code} · Solo GLP`});
    }

    // Replacement part
    const rep = index.replacements.find((r) => r.oldCode && !seen.has(r.oldCode));
    if (rep?.oldCode) {
      seen.add(rep.oldCode);
      out.push({code: rep.oldCode, label: `${rep.oldCode} · Reemplazo`});
    }

    // Kit item
    const kitItem = index.kits.find((k) => k.items.length > 0 && !seen.has(k.items[0].code))?.items[0];
    if (kitItem?.code) {
      seen.add(kitItem.code);
      out.push({code: kitItem.code, label: `${kitItem.code} · En Kit`});
    }

    // Leading-zero part
    const zeroPart = index.parts.find((p) => p.code.startsWith('0') && !seen.has(p.code));
    if (zeroPart) {
      seen.add(zeroPart.code);
      out.push({code: zeroPart.code, label: `${zeroPart.code} · Ceros iniciales`});
    }

    out.push({code: 'balata', label: 'balata · Sinónimo ES/EN'});
    return out;
  }, [index, maps]);

  const lpgTotal = maps.lpgOnlyCount;

  const recordSearch = (term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches(saveRecentSearch(clean));
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        onNotify?.('Tu navegador no permite pegar automáticamente; usa mantener presionado en el campo.');
        return;
      }
      const txt = (await navigator.clipboard.readText()).trim();
      if (!txt) {
        onNotify?.('El portapapeles está vacío.');
        return;
      }
      onQueryChange(txt);
      recordSearch(txt);
    } catch {
      onNotify?.('Permite el acceso al portapapeles o pega manualmente en el buscador.');
    }
  };

  const renderOriginCatalog = (catalogId: string) => {
    const cat = maps.catalogMap.get(catalogId);
    if (!cat) return null;
    const sm = SEGMENT_META[cat.segment];
    return (
      <span className="origin-cat-meta">
        <span style={{color: sm.hex, fontWeight: 800}}>{sm.label}</span>
        <span>·</span>
        <span>{cat.name}</span>
      </span>
    );
  };

  return (
    <div className="page-container">
      {/* Hero Buscador */}
      <section className="search-hero" aria-label="Buscador global de refacciones">
        <div style={{display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px'}}>
          <div>
            <h1 className="head-font" style={{margin: 0, fontSize: '26px', fontWeight: 800, letterSpacing: '0.3px', lineHeight: 1.1}}>
              Buscador Global de Refacciones
            </h1>
            <p style={{margin: '4px 0 0 0', fontSize: '13px', color: '#CBD5E1'}}>
              Busca por código, pieza + modelo, jerga de taller o elige un sistema para ubicarla visualmente.
            </p>
          </div>
          <button type="button" className="suite-link-btn" onClick={onBrowseCatalogs}>
            Explorar {index.catalogs.length} {index.catalogs.length === 1 ? 'catálogo' : 'catálogos'}
          </button>
        </div>

        <div className="search-input-wrap">
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#5A6E89"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{position: 'absolute', left: '14px', pointerEvents: 'none'}}
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            className="search-hero-inp"
            aria-label="Buscar por código, pieza o modelo"
            placeholder="Ej. empaque pulsar 200, cloch, balata boxer, 39128321..."
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim().length >= 2) {
                recordSearch(query);
              }
            }}
            autoComplete="off"
            autoCapitalize="characters"
            enterKeyHint="search"
            spellCheck={false}
          />
          <div className="search-hero-end-actions">
            {!query && (
              <button
                type="button"
                className="search-paste-btn"
                onClick={() => void handlePasteFromClipboard()}
                aria-label="Pegar código desde portapapeles"
                title="Pegar código"
              >
                Pegar
              </button>
            )}
            {query && (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                aria-label="Limpiar búsqueda"
                className="search-clear-btn"
              >
                ×
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Filtros de Segmento, Sistema y Combustible / Estado */}
      <div className="card" style={{padding: '12px 14px'}}>
        <div className="filter-bar-layout">
          <div className="seg-tabs" role="tablist" aria-label="Filtrar por segmento de vehículo">
            {SEG_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={segment === t.id}
                className={`seg-tab${segment === t.id ? ' active' : ''}`}
                onClick={() => {
                  onSegmentChange(t.id);
                  if (t.id === '2R' && fuel !== 'ALL') onFuelChange('ALL');
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="chip-scroll">
            {segment !== '2R' && (
              <>
                <button
                  type="button"
                  className={`chip${fuel === 'ALL' ? ' active' : ''}`}
                  onClick={() => onFuelChange('ALL')}
                >
                  Todo comb.
                </button>
                <button
                  type="button"
                  className={`chip${fuel === 'PET' ? ' active' : ''}`}
                  onClick={() => onFuelChange(fuel === 'PET' ? 'ALL' : 'PET')}
                >
                  PET
                </button>
                <button
                  type="button"
                  className={`chip${fuel === 'CNG' ? ' active' : ''}`}
                  onClick={() => onFuelChange(fuel === 'CNG' ? 'ALL' : 'CNG')}
                >
                  CNG
                </button>
                <button
                  type="button"
                  className={`chip chip-lpg-hint${fuel === 'LPG_ONLY' ? ' active-red' : ''}`}
                  onClick={() => onFuelChange(fuel === 'LPG_ONLY' ? 'ALL' : 'LPG_ONLY')}
                >
                  Solo GLP ({lpgTotal})
                </button>
              </>
            )}
            <button
              type="button"
              className={`chip${onlyReplacements ? ' active' : ''}`}
              onClick={onToggleReplacements}
            >
              Reemplazos
            </button>
            <button
              type="button"
              className={`chip${onlyKits ? ' active' : ''}`}
              onClick={onToggleKits}
            >
              En Kit
            </button>
          </div>
        </div>

        {/* Filtro rápido por Sistema / Zona del vehículo */}
        <div
          className="chip-scroll"
          style={{marginTop: '9px', paddingTop: '9px', borderTop: '1px solid var(--border)', justifyContent: 'flex-start'}}
          aria-label="Filtrar por sistema del vehículo"
        >
          <button
            type="button"
            className={`chip${system === 'ALL' ? ' active' : ''}`}
            onClick={() => onSystemChange('ALL')}
          >
            Todos los sistemas
          </button>
          {VEHICLE_SYSTEMS.map((sys) => (
            <button
              key={sys.id}
              type="button"
              className={`chip${system === sys.id ? ' active' : ''}`}
              onClick={() => onSystemChange(system === sys.id ? 'ALL' : sys.id)}
              title={sys.description}
            >
              {sys.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Estado inicial (Resumen + recientes + ejemplos) */}
      {!hasFilters && (
        <>
          <div className="kpi-grid" style={{marginBottom: '12px'}}>
            <div className="kpi-tile">
              <div className="kpi-val">{index.catalogs.length}</div>
              <div className="kpi-lbl">Catálogos indexados</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{color: 'var(--cyan)'}}>{index.plates.length}</div>
              <div className="kpi-lbl">Láminas WebP HD</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{color: 'var(--primary)'}}>{index.parts.length.toLocaleString('es-MX')}</div>
              <div className="kpi-lbl">Registros de pieza</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{color: 'var(--purple)'}}>{index.replacements.length}</div>
              <div className="kpi-lbl">Reemplazos (Amendment)</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-val" style={{color: 'var(--amber)'}}>{index.kits.length}</div>
              <div className="kpi-lbl">Kits (Kit List)</div>
            </div>
          </div>

          {recentSearches.length > 0 && (
            <div className="card blue" style={{padding: '12px 14px'}}>
              <div className="sec-head" style={{marginBottom: '8px'}}>
                <h2 className="sec-title">Búsquedas recientes</h2>
                <button
                  type="button"
                  className="btn btn-sec btn-sm"
                  style={{minHeight: '30px', padding: '2px 9px', fontSize: '11.5px'}}
                  onClick={() => {
                    clearRecentSearches();
                    setRecentSearches([]);
                  }}
                >
                  Limpiar
                </button>
              </div>
              <div style={{display: 'flex', flexWrap: 'wrap', gap: '7px'}}>
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="chip"
                    onClick={() => onQueryChange(term)}
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="card cyan">
            <div className="sec-head" style={{marginBottom: '8px'}}>
              <h2 className="sec-title">Consultas rápidas</h2>
              <span className="badge b-cyan">Índice offline listo</span>
            </div>
            <p style={{margin: '0 0 10px 0', fontSize: '13px', color: 'var(--muted)'}}>
              Si no conoces el nombre exacto ni el modelo, combina pieza + moto (ej. <strong>empaque pulsar 200</strong>) o elige un <strong>Sistema</strong> arriba para explorar láminas visualmente.
            </p>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
              {quickExamples.map((ex) => (
                <button
                  key={ex.code}
                  type="button"
                  className="btn btn-sec btn-sm"
                  onClick={() => {
                    onQueryChange(ex.code);
                    recordSearch(ex.code);
                  }}
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Resultados */}
      {hasFilters && (
        <>
          <div className="sec-head" style={{marginBottom: '8px', paddingInline: '2px'}}>
            <div style={{fontSize: '13px', fontWeight: 700, color: 'var(--muted)'}}>
              {totalMatches === 0
                ? 'Sin coincidencias con los filtros actuales'
                : totalMatches > groups.length
                  ? `Mostrando ${groups.length} de ${totalMatches} códigos encontrados`
                  : `${totalMatches} ${totalMatches === 1 ? 'código encontrado' : 'códigos encontrados'}`}
            </div>
            <button
              type="button"
              className="btn btn-sec btn-sm"
              onClick={() => {
                onQueryChange('');
                onSegmentChange('ALL');
                onFuelChange('ALL');
                onSystemChange('ALL');
                if (onlyReplacements) onToggleReplacements();
                if (onlyKits) onToggleKits();
              }}
            >
              Limpiar filtros
            </button>
          </div>

          {matchMode !== 'exact' && groups.length > 0 && (
            <div className="fuzzy-hint-banner" role="status">
              <strong>Búsqueda inteligente:</strong> sin coincidencia literal exacta para “{deferredQuery}”. Mostrando{' '}
              {matchMode === 'fuzzy' ? 'resultados con tolerancia ortográfica' : 'coincidencias parciales más cercanas'}.
            </div>
          )}

          {/* Láminas sugeridas para ubicar piezas visualmente */}
          {matchingPlates.length > 0 && (
            <section className="card cyan" style={{padding: '10px 12px', marginBottom: '10px'}} aria-label="Láminas sugeridas">
              <div className="sec-head" style={{marginBottom: '8px'}}>
                <h2 className="sec-title" style={{fontSize: '14px'}}>
                  Láminas sugeridas (ubicación visual)
                </h2>
                <span className="badge b-cyan tabular-nums">{matchingPlates.length} despieces</span>
              </div>
              <div className="plate-suggest-strip">
                {matchingPlates.map((mp) => (
                  <button
                    key={mp.plate.id}
                    type="button"
                    className="plate-suggest-card"
                    onClick={() => {
                      if (query.trim()) recordSearch(query);
                      onOpenPlate(mp.catalog, mp.plate);
                    }}
                  >
                    <div className="plate-suggest-thumb">
                      <PlateSuggestThumb
                        catalogBaseUrl={catalogBaseUrl}
                        imagePath={mp.plate.imagePath}
                        alt={mp.plate.titleEs}
                      />
                    </div>
                    <div className="plate-suggest-meta">
                      <span className="mono" style={{fontWeight: 800, color: 'var(--primary)'}}>
                        Lám. {mp.plate.plateNo}
                      </span>
                      <span style={{color: 'var(--muted)'}}>{mp.catalog.segment}</span>
                    </div>
                    <div className="plate-suggest-title">{mp.plate.titleEs}</div>
                    <div className="plate-suggest-cat">{mp.catalog.name}</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {groups.length === 0 ? (
            <div className="card amber">
              <div className="sec-title" style={{marginBottom: '4px'}}>No se encontraron refacciones</div>
              <p style={{margin: 0, fontSize: '13px', color: 'var(--muted)'}}>
                Prueba buscando por <strong>Sistema</strong> arriba (Motor, Frenos, Suspensión…) o escribe una palabra clave corta como <strong>empaque</strong>, <strong>reten</strong> o <strong>balata</strong>.
              </p>
            </div>
          ) : (
            <div style={{opacity: isStale ? 0.72 : 1, transition: 'opacity 120ms ease'}}>
              {groups.map((group) => {
                const accentClass = getCardAccentClass(group);
                const fuelSummary = group.fuels.lpgOnly
                  ? 'Solo GLP'
                  : [
                      group.fuels.pet ? 'PET' : '',
                      group.fuels.cng ? 'CNG' : '',
                      group.fuels.lpg ? 'LPG' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                const segSummary = (['2R', '3R', '4R'] as const)
                  .filter((seg) => group.segmentCounts[seg] > 0)
                  .map((seg) => `${seg}: ${group.segmentCounts[seg]}`)
                  .join(' · ');
                const has2ROccurrence = group.occurrences.some((o) => o.catalog.segment === '2R');
                const hasOtherSegments =
                  typeof group.totalCatalogCountAllSegments === 'number' &&
                  group.totalCatalogCountAllSegments > group.catalogCount;

                const isExpanded = Boolean(expandedGroups[group.code]);
                const hiddenCount = Math.max(0, group.occurrences.length - INITIAL_OCCURRENCES_VISIBLE);
                const visibleOccurrences =
                  isExpanded || hiddenCount === 0
                    ? group.occurrences
                    : group.occurrences.slice(0, INITIAL_OCCURRENCES_VISIBLE);

                return (
                  <article key={group.code} className={`card ${accentClass}`}>
                    <div className="result-head">
                      <div style={{minWidth: 0, flex: '1 1 260px'}}>
                        <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
                          <span
                            className="mono"
                            style={{
                              fontSize: '19px',
                              fontWeight: 800,
                              color: group.fuels.lpgOnly ? 'var(--red-text)' : 'var(--text)',
                            }}
                          >
                            {group.code}
                          </span>
                          <CopyCodeButton
                            code={group.code}
                            onNotify={onNotify}
                            size="sm"
                            showLabel
                          />
                          {group.fuels.lpgOnly && <span className="badge b-err">Solo GLP</span>}
                          {!group.fuels.lpgOnly && fuelSummary && (
                            <span className="result-inline-meta">{fuelSummary}</span>
                          )}
                          {group.asKit && <span className="badge b-warn">Es un Kit</span>}
                        </div>

                        <div style={{fontSize: '15px', fontWeight: 700, marginTop: '4px', color: 'var(--text)'}}>
                          {group.descEs}
                        </div>
                        <div style={{fontSize: '12.5px', color: 'var(--muted)'}}>
                          EN: {group.descEn}
                        </div>
                      </div>

                      <div className="result-compat-summary tabular-nums">
                        <div className="result-compat-main">
                          {group.catalogCount} {group.catalogCount === 1 ? 'catálogo' : 'catálogos'}
                          {group.occurrences.length > 0 && (
                            <span style={{color: 'var(--muted)', fontWeight: 600}}>
                              {' '}· {group.occurrences.length}{' '}
                              {group.occurrences.length === 1 ? 'aparición' : 'apariciones'}
                            </span>
                          )}
                        </div>
                        {segSummary && (
                          <div className="result-compat-segs">{segSummary}</div>
                        )}
                        {hasOtherSegments && (
                          <div className="result-compat-other">
                            También existe en otros segmentos (total: {group.totalCatalogCountAllSegments} catálogos)
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Reemplazos (Amendment Sheet) */}
                    {(group.replacedBy.length > 0 || group.replaces.length > 0) && (
                      <div className="subcard" style={{marginTop: '10px', marginBottom: '6px', background: 'var(--purple-bg)', borderColor: 'rgba(109, 40, 217, 0.25)'}}>
                        <div style={{fontSize: '11.5px', fontWeight: 800, color: 'var(--purple-text)', marginBottom: '4px'}}>
                          Amendment Sheet · Reemplazos
                        </div>
                        {group.replacedBy.map((r, i) => (
                          <div key={`rb-${i}`} className="rel-row">
                            <span>Reemplazado por:</span>
                            {r.newCode ? (
                              <button
                                type="button"
                                className="btn btn-sec btn-sm mono"
                                style={{minHeight: '28px', padding: '2px 8px'}}
                                onClick={() => {
                                  recordSearch(r.newCode);
                                  onSelectQueryCode(r.newCode);
                                }}
                              >
                                {r.newCode}
                              </button>
                            ) : (
                              <strong style={{color: 'var(--red-text)'}}>Eliminada</strong>
                            )}
                            {renderOriginCatalog(r.catalogId)}
                            {(r.date || r.remarks) && (
                              <span style={{color: 'var(--muted)', fontSize: '11.5px'}}>
                                {[r.date, r.remarks].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </div>
                        ))}
                        {group.replaces.map((r, i) => (
                          <div key={`rp-${i}`} className="rel-row">
                            <span>Sustituye a:</span>
                            {r.oldCode ? (
                              <button
                                type="button"
                                className="btn btn-sec btn-sm mono"
                                style={{minHeight: '28px', padding: '2px 8px'}}
                                onClick={() => {
                                  recordSearch(r.oldCode);
                                  onSelectQueryCode(r.oldCode);
                                }}
                              >
                                {r.oldCode}
                              </button>
                            ) : (
                              <strong>Pieza nueva agregada</strong>
                            )}
                            {renderOriginCatalog(r.catalogId)}
                            {(r.date || r.remarks) && (
                              <span style={{color: 'var(--muted)', fontSize: '11.5px'}}>
                                {[r.date, r.remarks].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Kits (Kit List) */}
                    {(group.inKits.length > 0 || group.asKit) && (
                      <div className="subcard" style={{marginTop: '8px', marginBottom: '6px', background: 'var(--amber-bg)', borderColor: 'rgba(217, 119, 6, 0.3)'}}>
                        <div style={{fontSize: '11.5px', fontWeight: 800, color: 'var(--amber-text)', marginBottom: '4px'}}>
                          Kit List · Kits relacionados
                        </div>
                        {group.inKits.map((k) => (
                          <div key={`inkit-${k.catalogId}-${k.kitCode}`} className="rel-row" style={{marginBottom: '2px'}}>
                            <span>
                              Incluido en{' '}
                              <button
                                type="button"
                                className="mono"
                                onClick={() => {
                                  recordSearch(k.kitCode);
                                  onSelectQueryCode(k.kitCode);
                                }}
                                style={{background: 'transparent', border: 0, padding: 0, fontWeight: 800, color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline'}}
                              >
                                {k.kitCode}
                              </button>{' '}
                              — {k.kitDescription}
                            </span>
                            {renderOriginCatalog(k.catalogId)}
                          </div>
                        ))}
                        {group.asKit && (
                          <div style={{fontSize: '12px', color: 'var(--text)', marginTop: '4px'}}>
                            <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '2px'}}>
                              <strong>Contenido del kit ({group.asKit.items.length} pzas.)</strong>
                              {renderOriginCatalog(group.asKit.catalogId)}
                            </div>
                            <div>
                              {group.asKit.items
                                .map((it) => `${it.code} (${it.description} ×${it.qty})`)
                                .join(' · ')}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Comparativa: tabla en escritorio + tarjetas compactas sin scroll lateral en móvil */}
                    {group.occurrences.length > 0 ? (
                      <>
                        <div className="cmp-table-wrap cmp-desktop-only" style={{marginTop: '10px'}}>
                          <table className="cmp-table" aria-label={`Comparativa de ${group.code} por catálogo`}>
                            <thead>
                              <tr>
                                <th>Catálogo</th>
                                <th>Lámina</th>
                                <th className="col-center">Globo</th>
                                {has2ROccurrence ? (
                                  <th className="col-center">Cant. / Comb.</th>
                                ) : (
                                  <>
                                    <th className="col-center">PET</th>
                                    <th className="col-center">CNG</th>
                                    <th className="col-center">LPG</th>
                                  </>
                                )}
                                <th>Notas</th>
                                <th className="col-right">Acciones</th>
                              </tr>
                            </thead>
                            <tbody>
                              {visibleOccurrences.map((occ, idx) => {
                                const sm = SEGMENT_META[occ.catalog.segment];
                                const metaLine = [occ.catalog.brand, occ.catalog.revision]
                                  .filter(Boolean)
                                  .join(' · ');
                                const isLpg = Boolean(occ.entry.lpgOnly);
                                return (
                                  <tr
                                    key={`${occ.catalog.id}-${occ.plate.id}-${occ.entry.figNo}-${idx}`}
                                    className={isLpg ? 'is-lpg' : undefined}
                                  >
                                    <td className="cmp-cat-cell">
                                      <div className="cmp-cat-name">{occ.catalog.name}</div>
                                      <div className="cmp-cat-meta">
                                        <span style={{color: sm.hex, fontWeight: 800}}>{sm.label}</span>
                                        {metaLine && (
                                          <>
                                            <span>·</span>
                                            <span>{metaLine}</span>
                                          </>
                                        )}
                                      </div>
                                    </td>
                                    <td className="cmp-plate-cell">
                                      <span className="mono cmp-plate-no">Lám. {occ.plate.plateNo}</span>
                                      <span className="cmp-plate-title">{occ.plate.titleEs}</span>
                                    </td>
                                    <td className="col-center mono tabular-nums">
                                      {occ.entry.figNo ? `#${occ.entry.figNo}` : '—'}
                                    </td>
                                    {has2ROccurrence ? (
                                      <td className={`col-center mono tabular-nums${isLpg ? ' lpg-cell' : ''}`}>
                                        {formatPartQtyInline(occ.entry) || '—'}
                                      </td>
                                    ) : (
                                      <>
                                        <td className="col-center mono tabular-nums">
                                          {formatQtyCell(occ.entry.qty?.pet)}
                                        </td>
                                        <td className="col-center mono tabular-nums">
                                          {formatQtyCell(occ.entry.qty?.cng)}
                                        </td>
                                        <td className={`col-center mono tabular-nums${isLpg ? ' lpg-cell' : ''}`}>
                                          {formatQtyCell(occ.entry.qty?.lpg)}
                                        </td>
                                      </>
                                    )}
                                    <td className="cmp-notes-cell">
                                      {occ.entry.notes ? occ.entry.notes : '—'}
                                    </td>
                                    <td className="col-right cmp-actions-cell">
                                      <div className="cmp-actions">
                                        <button
                                          type="button"
                                          className="btn btn-pri btn-sm"
                                          onClick={() => {
                                            if (query.trim()) recordSearch(query);
                                            onOpenOccurrence(occ, group);
                                          }}
                                        >
                                          Ver lámina
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-sec btn-sm"
                                          onClick={() => {
                                            if (query.trim()) recordSearch(query);
                                            onExportOccurrence(occ, group);
                                          }}
                                        >
                                          Ficha HD
                                        </button>
                                        {onAddToFollowUp && (
                                          <button
                                            type="button"
                                            className="btn btn-sec btn-sm"
                                            title={activeFollowUpLabel ? `Agregar a ${activeFollowUpLabel}` : 'Agregar a seguimiento de cliente'}
                                            onClick={() => {
                                              if (query.trim()) recordSearch(query);
                                              onAddToFollowUp(occ);
                                            }}
                                          >
                                            + Cliente
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        <div className="cmp-mobile-only" style={{marginTop: '10px'}}>
                          {visibleOccurrences.map((occ, idx) => {
                            const sm = SEGMENT_META[occ.catalog.segment];
                            const isLpg = Boolean(occ.entry.lpgOnly);
                            const qtyText = formatPartQtyInline(occ.entry);
                            return (
                              <div
                                key={`m-${occ.catalog.id}-${occ.plate.id}-${occ.entry.figNo}-${idx}`}
                                className={`cmp-m-card${isLpg ? ' is-lpg' : ''}`}
                              >
                                <div className="cmp-m-top">
                                  <div className="cmp-cat-name">{occ.catalog.name}</div>
                                  <span style={{color: sm.hex, fontWeight: 800, fontSize: '11.5px', flexShrink: 0}}>
                                    {sm.label}
                                  </span>
                                </div>
                                <div className="cmp-m-plate">
                                  <span className="mono cmp-plate-no">Lám. {occ.plate.plateNo}</span>
                                  <span>{occ.plate.titleEs}</span>
                                </div>
                                <div className="cmp-m-meta mono tabular-nums">
                                  {occ.entry.figNo ? <span>Globo #{occ.entry.figNo}</span> : null}
                                  {qtyText && <span>{qtyText}</span>}
                                </div>
                                {occ.entry.notes && (
                                  <div className="cmp-notes-cell" style={{maxWidth: 'none', marginTop: '2px'}}>
                                    {occ.entry.notes}
                                  </div>
                                )}
                                <div className="cmp-m-actions">
                                  <button
                                    type="button"
                                    className="btn btn-pri btn-sm"
                                    style={{flex: 1}}
                                    onClick={() => {
                                      if (query.trim()) recordSearch(query);
                                      onOpenOccurrence(occ, group);
                                    }}
                                  >
                                    Ver lámina
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sec btn-sm"
                                    style={{flex: 1}}
                                    onClick={() => {
                                      if (query.trim()) recordSearch(query);
                                      onExportOccurrence(occ, group);
                                    }}
                                  >
                                    Ficha HD
                                  </button>
                                  {onAddToFollowUp && (
                                    <button
                                      type="button"
                                      className="btn btn-sec btn-sm"
                                      title={activeFollowUpLabel ? `Agregar a ${activeFollowUpLabel}` : 'Agregar a seguimiento de cliente'}
                                      onClick={() => {
                                        if (query.trim()) recordSearch(query);
                                        onAddToFollowUp(occ);
                                      }}
                                    >
                                      + Cliente
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {hiddenCount > 0 && (
                          <button
                            type="button"
                            className="btn btn-sec btn-sm"
                            style={{width: '100%', marginTop: '8px'}}
                            onClick={() =>
                              setExpandedGroups((prev) => ({
                                ...prev,
                                [group.code]: !prev[group.code],
                              }))
                            }
                          >
                            {isExpanded
                              ? 'Mostrar menos coincidencias'
                              : `Ver ${hiddenCount} ${hiddenCount === 1 ? 'coincidencia más' : 'coincidencias más'} (${group.occurrences.length} total)`}
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="subcard" style={{marginTop: '10px', marginBottom: 0, fontSize: '12px', color: 'var(--muted)'}}>
                        Referencia exclusiva de{' '}
                        {group.asKit || group.inKits.length > 0 ? 'Kit List' : 'Amendment Sheet'} (usa los enlaces de kit o reemplazo arriba para navegar).
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
