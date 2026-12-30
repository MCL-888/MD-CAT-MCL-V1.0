import React, {useEffect, useMemo, useState} from 'react';
import type {CatalogMeta, MasterCatalogIndex, OfflineDownloadState, PlateInfo, SegmentFilter} from '../types/catalog';
import {SEGMENT_META} from '../types/catalog';
import {loadFavoriteCatalogIds, saveFavoriteCatalogIds} from '../services/appSettings';
import {getCachedBlobUrlIfPresent} from '../services/catalogStore';
import {collectSingleCatalogAssetPaths, computeOfflineCoverage, computeOfflinePercent} from '../services/offlineHelpers';
import {normalizeText, resolveCatalogAssetUrl} from '../services/searchLogic';

interface CatalogBrowserProps {
  index: MasterCatalogIndex;
  catalogBaseUrl: string;
  selectedCatalogId: string;
  onSelectCatalog: (catalogId: string) => void;
  onOpenPlate: (catalog: CatalogMeta, plate: PlateInfo) => void;
  offlineTotal: number;
  offlineCachedCount: number;
  cachedKeys: Set<string>;
  offlineDownload: OfflineDownloadState;
  onDownloadAllOffline: () => void;
  onDownloadCatalogOffline: (catalogId: string) => void;
  onCancelOfflineDownload: () => void;
}

const SEG_OPTIONS: {id: SegmentFilter; label: string}[] = [
  {id: 'ALL', label: 'Todos'},
  {id: '3R', label: '3R'},
  {id: '4R', label: '4R'},
];

const CatalogCoverCard: React.FC<{
  catalog: CatalogMeta;
  catalogBaseUrl: string;
  offlineCachedCount: number;
  isFavorite: boolean;
  isCatalogOffline: boolean;
  onToggleFavorite: (e: React.MouseEvent) => void;
  onOpen: () => void;
}> = React.memo(({catalog, catalogBaseUrl, offlineCachedCount, isFavorite, isCatalogOffline, onToggleFavorite, onOpen}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [cachedSrc, setCachedSrc] = useState<string>('');
  const [checkedCache, setCheckedCache] = useState<boolean>(!catalog.coverPath);
  const sm = SEGMENT_META[catalog.segment];
  const hasRealCover = Boolean(catalog.coverPath) && !imgFailed;
  const networkCoverUrl = hasRealCover && catalog.coverPath
    ? resolveCatalogAssetUrl(catalogBaseUrl, catalog.coverPath)
    : '';

  useEffect(() => {
    if (!catalog.coverPath) {
      setCheckedCache(true);
      return;
    }
    if (cachedSrc) return;
    let cancelled = false;
    void getCachedBlobUrlIfPresent(catalogBaseUrl, catalog.coverPath)
      .then((url) => {
        if (cancelled) return;
        if (url) {
          setCachedSrc(url);
          setImgFailed(false);
        }
      })
      .finally(() => {
        if (!cancelled) setCheckedCache(true);
      });
    return () => {
      cancelled = true;
    };
  }, [catalogBaseUrl, catalog.coverPath, offlineCachedCount, cachedSrc]);

  const coverUrl = cachedSrc || (checkedCache ? networkCoverUrl : '');

  const metaParts = [
    sm.fullLabel,
    catalog.brand,
    catalog.revision,
  ].filter(Boolean);

  return (
    <div className="cover-card-wrap">
      <button
        type="button"
        className={`cover-fav-btn${isFavorite ? ' is-fav' : ''}`}
        aria-label={isFavorite ? `Quitar ${catalog.name} de favoritos` : `Marcar ${catalog.name} como favorito`}
        title={isFavorite ? 'Quitar de favoritos' : 'Agregar a favoritos'}
        onClick={onToggleFavorite}
      >
        {isFavorite ? '★' : '☆'}
      </button>

      {isCatalogOffline && (
        <span className="cover-offline-pill" title="Todas las láminas de este catálogo están disponibles sin señal">
          Offline ✓
        </span>
      )}

      <button
        type="button"
        className="cover-card"
        onClick={onOpen}
        aria-label={`Abrir láminas de ${catalog.name}`}
      >
        <div className="cover-frame">
          {hasRealCover ? (
            coverUrl ? (
              <img
                src={coverUrl}
                alt={`Portada de ${catalog.name}`}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
              />
            ) : (
              <div className="skeleton" style={{width: '100%', height: '100%'}} aria-hidden="true" />
            )
          ) : (
            <div
              className={`cover-fallback cover-fallback-${catalog.segment.toLowerCase()}`}
              aria-hidden="true"
            >
              <div className="cover-fallback-top">
                <span className="cover-fallback-seg">{sm.label}</span>
                {catalog.brand && (
                  <span className="cover-fallback-brand">{catalog.brand}</span>
                )}
              </div>
              <div className="cover-fallback-title head-font">{catalog.name}</div>
              <div className="cover-fallback-sub">
                {catalog.plateCount} láminas · {catalog.partCount.toLocaleString('es-MX')} piezas
              </div>
            </div>
          )}
        </div>

        <div className="cover-body">
          <div className="cover-meta" style={{color: sm.hex}}>
            <span className="cover-seg-label">{sm.label}</span>
            <span className="cover-meta-rest">
              {metaParts.slice(1).join(' · ') || sm.fullLabel}
            </span>
          </div>
          <div className="cover-title head-font">{catalog.name}</div>
          <div className="cover-stats tabular-nums">
            <span>{catalog.plateCount} láminas</span>
            <span aria-hidden="true">·</span>
            <span>{catalog.partCount.toLocaleString('es-MX')} piezas</span>
          </div>
        </div>
      </button>
    </div>
  );
});

const PlateThumbImg: React.FC<{
  catalogBaseUrl: string;
  imagePath: string;
  alt: string;
  offlineCachedCount: number;
}> = React.memo(({catalogBaseUrl, imagePath, alt, offlineCachedCount}) => {
  const [cachedSrc, setCachedSrc] = useState<string>('');
  const [checkedCache, setCheckedCache] = useState<boolean>(false);

  useEffect(() => {
    if (cachedSrc) return;
    let cancelled = false;
    void getCachedBlobUrlIfPresent(catalogBaseUrl, imagePath)
      .then((url) => {
        if (!cancelled && url) setCachedSrc(url);
      })
      .finally(() => {
        if (!cancelled) setCheckedCache(true);
      });
    return () => {
      cancelled = true;
    };
  }, [catalogBaseUrl, imagePath, offlineCachedCount, cachedSrc]);

  if (!cachedSrc && !checkedCache) {
    return <div className="skeleton" style={{width: '100%', height: '100%'}} aria-hidden="true" />;
  }

  return (
    <img
      src={cachedSrc || resolveCatalogAssetUrl(catalogBaseUrl, imagePath)}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
    />
  );
});

export const CatalogBrowser: React.FC<CatalogBrowserProps> = ({
  index,
  catalogBaseUrl,
  selectedCatalogId,
  onSelectCatalog,
  onOpenPlate,
  offlineTotal,
  offlineCachedCount,
  cachedKeys,
  offlineDownload,
  onDownloadAllOffline,
  onDownloadCatalogOffline,
  onCancelOfflineDownload,
}) => {
  const [segment, setSegment] = useState<SegmentFilter>('ALL');
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [onlyFavorites, setOnlyFavorites] = useState<boolean>(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteCatalogIds());
  const [plateSearch, setPlateSearch] = useState<string>('');
  const [onlyLpgPlates, setOnlyLpgPlates] = useState<boolean>(false);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const toggleFavorite = (catalogId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavoriteIds((prev) => {
      const next = prev.includes(catalogId)
        ? prev.filter((id) => id !== catalogId)
        : [...prev, catalogId];
      saveFavoriteCatalogIds(next);
      return next;
    });
  };

  // Precompute offline status per catalog
  const catalogOfflineStatus = useMemo(() => {
    const map = new Map<string, {cached: number; total: number}>();
    for (const cat of index.catalogs) {
      const paths = collectSingleCatalogAssetPaths(index, cat.id);
      const cov = computeOfflineCoverage(paths, catalogBaseUrl, cachedKeys);
      map.set(cat.id, {cached: cov.cached, total: cov.total});
    }
    return map;
  }, [index, catalogBaseUrl, cachedKeys]);

  const visibleCatalogs = useMemo(() => {
    const tokens = normalizeText(catalogSearch).split(/\s+/).filter(Boolean);
    const filtered = index.catalogs.filter((c) => {
      if (segment !== 'ALL' && c.segment !== segment) return false;
      if (onlyFavorites && !favoriteSet.has(c.id)) return false;
      if (!tokens.length) return true;
      const hay = normalizeText(`${c.name} ${c.brand || ''} ${c.revision || ''} ${c.segment}`);
      return tokens.every((t) => hay.includes(t));
    });
    // Sort favorites first while keeping original order inside each group
    return filtered.sort((a, b) => {
      const af = favoriteSet.has(a.id) ? 0 : 1;
      const bf = favoriteSet.has(b.id) ? 0 : 1;
      return af - bf;
    });
  }, [index.catalogs, segment, catalogSearch, onlyFavorites, favoriteSet]);

  const activeCatalog = useMemo(
    () =>
      selectedCatalogId
        ? index.catalogs.find((c) => c.id === selectedCatalogId) || null
        : null,
    [index.catalogs, selectedCatalogId],
  );

  const catalogHasLpgPlates = useMemo(() => {
    if (!activeCatalog) return false;
    return index.plates.some(
      (p) => p.catalogId === activeCatalog.id && Boolean(p.lpgRedCount && p.lpgRedCount > 0),
    );
  }, [index.plates, activeCatalog]);

  const plates = useMemo(() => {
    if (!activeCatalog) return [];
    const tokens = normalizeText(plateSearch).split(/\s+/).filter(Boolean);
    return index.plates.filter((p) => {
      if (p.catalogId !== activeCatalog.id) return false;
      if (onlyLpgPlates && !(p.lpgRedCount && p.lpgRedCount > 0)) return false;
      if (!tokens.length) return true;
      const hay = normalizeText(`${p.plateNo} ${p.titleEs} ${p.titleEn}`);
      return tokens.every((t) => hay.includes(t));
    });
  }, [index.plates, activeCatalog, plateSearch, onlyLpgPlates]);

  const handleOpenCatalog = (catalogId: string) => {
    setPlateSearch('');
    setOnlyLpgPlates(false);
    onSelectCatalog(catalogId);
  };

  const handleBackToCatalogs = () => {
    setPlateSearch('');
    setOnlyLpgPlates(false);
    onSelectCatalog('');
  };

  // Dedicated plates view once a catalog is selected
  if (activeCatalog) {
    const sm = SEGMENT_META[activeCatalog.segment];
    const catCov = catalogOfflineStatus.get(activeCatalog.id) || {cached: 0, total: 0};
    const isCatFullyOffline = catCov.total > 0 && catCov.cached >= catCov.total;
    const headerMeta = [
      `${sm.label} · ${sm.fullLabel}`,
      activeCatalog.brand,
      activeCatalog.revision,
      `${activeCatalog.plateCount} láminas`,
      `${activeCatalog.partCount.toLocaleString('es-MX')} piezas`,
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <div className="page-container">
        <div className={`card ${sm.cardClass}`} style={{padding: '12px 14px'}}>
          <div className="plates-view-head" style={{justifyContent: 'space-between'}}>
            <div style={{display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: '1 1 260px', minWidth: 0}}>
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={handleBackToCatalogs}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 12H5" />
                  <path d="m12 19-7-7 7-7" />
                </svg>
                Volver a catálogos
              </button>

              <div className="plates-view-info">
                <h1 className="sec-title" style={{fontSize: '21px'}}>
                  {activeCatalog.name}
                </h1>
                <div className="tabular-nums" style={{fontSize: '12.5px', color: 'var(--muted)'}}>
                  {headerMeta}
                </div>
              </div>
            </div>

            <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
              {offlineDownload.running ? (
                <>
                  <span className="badge b-cyan tabular-nums">
                    {offlineDownload.done}/{offlineDownload.total} ({computeOfflinePercent(offlineDownload.done, offlineDownload.total)}%)
                  </span>
                  <button type="button" className="btn btn-sec btn-sm" onClick={onCancelOfflineDownload}>
                    Cancelar
                  </button>
                </>
              ) : isCatFullyOffline ? (
                <span className="badge b-ok tabular-nums">
                  Catálogo offline listo ({catCov.cached})
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-green btn-sm"
                  onClick={() => onDownloadCatalogOffline(activeCatalog.id)}
                >
                  {catCov.cached > 0
                    ? `Guardar offline (${catCov.cached}/${catCov.total})`
                    : `Guardar catálogo offline (${catCov.total})`}
                </button>
              )}
            </div>
          </div>

          <div className="plates-filter-row">
            <div style={{flex: '1 1 260px', minWidth: 0}}>
              <label htmlFor="plateFilterInput" className="field-lbl">
                Filtrar láminas
              </label>
              <input
                id="plateFilterInput"
                type="search"
                className="inp"
                placeholder="Ej. 25, carburador, embrague..."
                value={plateSearch}
                enterKeyHint="search"
                onChange={(e) => setPlateSearch(e.target.value)}
              />
            </div>

            <div style={{display: 'flex', gap: '10px', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap'}}>
              {(catalogHasLpgPlates || onlyLpgPlates) && (
                <button
                  type="button"
                  className={`chip${onlyLpgPlates ? ' active-red' : ''}`}
                  onClick={() => setOnlyLpgPlates((v) => !v)}
                >
                  Solo con piezas GLP
                </button>
              )}
              <span className="tabular-nums" style={{fontSize: '12.5px', fontWeight: 700, color: 'var(--muted)', whiteSpace: 'nowrap'}}>
                {plates.length} de {activeCatalog.plateCount} láminas
              </span>
            </div>
          </div>
        </div>

        {plates.length === 0 ? (
          <div className="card amber">
            <div className="sec-title" style={{marginBottom: '4px'}}>Sin láminas coincidentes</div>
            <p style={{margin: 0, fontSize: '13px', color: 'var(--muted)'}}>
              Ajusta el texto de búsqueda o desactiva el filtro de GLP para ver todas las láminas de {activeCatalog.name}.
            </p>
          </div>
        ) : (
          <section aria-label={`Láminas de ${activeCatalog.name}`} className="plates-grid">
            {plates.map((plate) => {
              const hasLpg = Boolean(plate.lpgRedCount && plate.lpgRedCount > 0);
              return (
                <button
                  key={plate.id}
                  type="button"
                  className={`card card-hover ${hasLpg ? 'red' : sm.cardClass}`}
                  onClick={() => onOpenPlate(activeCatalog, plate)}
                  style={{textAlign: 'left', marginBottom: 0, padding: '10px 12px'}}
                >
                  <div className="plate-thumb-box">
                    <PlateThumbImg
                      catalogBaseUrl={catalogBaseUrl}
                      imagePath={plate.imagePath}
                      alt={`Vista previa Lámina ${plate.plateNo} — ${plate.titleEs}`}
                      offlineCachedCount={offlineCachedCount}
                    />
                  </div>
                  <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '3px'}}>
                    <span className="mono" style={{fontSize: '12px', fontWeight: 800, color: 'var(--primary)'}}>
                      Lám. {plate.plateNo}
                    </span>
                    {hasLpg && <span className="badge b-err tabular-nums">GLP ({plate.lpgRedCount})</span>}
                  </div>
                  <div style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--text)', lineHeight: 1.25}}>
                    {plate.titleEs}
                  </div>
                  <div style={{fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>
                    {plate.titleEn}
                  </div>
                </button>
              );
            })}
          </section>
        )}
      </div>
    );
  }

  // State A: Cover selector grid (ZERO plate images rendered here)
  return (
    <div className="page-container">
      <div className="card">
        <div className="sec-head" style={{marginBottom: '10px', alignItems: 'center', flexWrap: 'wrap', gap: '10px'}}>
          <div style={{minWidth: 0, flex: '1 1 240px'}}>
            <h1 className="sec-title">Explorador de Catálogos</h1>
            <div style={{fontSize: '12.5px', color: 'var(--muted)'}}>
              Selecciona un catálogo para ver sus láminas o guarda los que necesites sin señal.
            </div>
          </div>

          <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
            <span className="tabular-nums" style={{fontSize: '12.5px', fontWeight: 700, color: 'var(--muted)', whiteSpace: 'nowrap'}}>
              {visibleCatalogs.length} {visibleCatalogs.length === 1 ? 'catálogo' : 'catálogos'}
            </span>

            {offlineDownload.running ? (
              <div style={{display: 'inline-flex', alignItems: 'center', gap: '8px'}}>
                <span className="badge b-cyan tabular-nums">
                  {offlineDownload.done}/{offlineDownload.total} ({computeOfflinePercent(offlineDownload.done, offlineDownload.total)}%)
                </span>
                <button
                  type="button"
                  className="btn btn-sec btn-sm"
                  onClick={onCancelOfflineDownload}
                >
                  Cancelar
                </button>
              </div>
            ) : offlineTotal > 0 && offlineCachedCount >= offlineTotal ? (
              <span className="badge b-ok tabular-nums" title="Todas las portadas y láminas están guardadas en este dispositivo">
                Offline listo ({offlineCachedCount})
              </span>
            ) : (
              <button
                type="button"
                className="btn btn-green btn-sm"
                onClick={onDownloadAllOffline}
                disabled={offlineTotal === 0}
              >
                {offlineCachedCount > 0
                  ? `Descargar offline (${offlineCachedCount}/${offlineTotal})`
                  : 'Descargar todo offline'}
              </button>
            )}
          </div>
        </div>

        {offlineDownload.running && (
          <div style={{height: '6px', background: 'var(--border)', borderRadius: '999px', overflow: 'hidden', marginBottom: '10px'}}>
            <div
              style={{
                width: `${computeOfflinePercent(offlineDownload.done, offlineDownload.total)}%`,
                height: '100%',
                background: 'var(--green)',
                borderRadius: '999px',
                transition: 'width 150ms ease',
              }}
            />
          </div>
        )}

        <div className="catalog-filter-row">
          <div style={{display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', flex: '1 1 320px'}}>
            <div className="seg-tabs" role="tablist" aria-label="Filtrar catálogos por segmento" style={{flex: '1 1 200px'}}>
              {SEG_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={segment === opt.id}
                  className={`seg-tab${
                    segment === opt.id
                      ? opt.id === '3R'
                        ? ' active-cyan'
                        : opt.id === '4R'
                          ? ' active-green'
                          : ' active'
                      : ''
                  }`}
                  onClick={() => setSegment(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {favoriteIds.length > 0 && (
              <button
                type="button"
                className={`chip${onlyFavorites ? ' active' : ''}`}
                onClick={() => setOnlyFavorites((v) => !v)}
              >
                ★ Favoritos ({favoriteIds.length})
              </button>
            )}
          </div>

          <div className="catalog-search-box">
            <label htmlFor="catalogSearchInput" className="field-lbl" style={{marginBottom: '2px'}}>
              Buscar catálogo
            </label>
            <input
              id="catalogSearchInput"
              type="search"
              className="inp"
              placeholder="Ej. Torito, Qute, Maxima, Motodrive..."
              value={catalogSearch}
              enterKeyHint="search"
              onChange={(e) => setCatalogSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {visibleCatalogs.length === 0 ? (
        <div className="card amber">
          <div className="sec-title" style={{marginBottom: '4px'}}>
            No hay catálogos que coincidan con el filtro
          </div>
          <p style={{margin: 0, fontSize: '13px', color: 'var(--muted)'}}>
            Cambia el segmento a <strong>Todos</strong>, desactiva favoritos o limpia el texto de búsqueda.
          </p>
        </div>
      ) : (
        <section aria-label="Portadas de catálogos" className="cover-grid">
          {visibleCatalogs.map((cat) => {
            const cov = catalogOfflineStatus.get(cat.id);
            const isCatOffline = Boolean(cov && cov.total > 0 && cov.cached >= cov.total);
            return (
              <CatalogCoverCard
                key={cat.id}
                catalog={cat}
                catalogBaseUrl={catalogBaseUrl}
                offlineCachedCount={offlineCachedCount}
                isFavorite={favoriteSet.has(cat.id)}
                isCatalogOffline={isCatOffline}
                onToggleFavorite={(e) => toggleFavorite(cat.id, e)}
                onOpen={() => handleOpenCatalog(cat.id)}
              />
            );
          })}
        </section>
      )}
    </div>
  );
};
