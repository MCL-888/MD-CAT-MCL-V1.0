import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {NavShell} from './components/NavShell';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PinLockGate} from './components/PinLockGate';
import {SearchView} from './components/SearchView';
import {TopBar} from './components/TopBar';

const CatalogBrowser = lazy(() =>
  import('./components/CatalogBrowser').then((m) => ({default: m.CatalogBrowser})),
);
const CompareView = lazy(() =>
  import('./components/CompareView').then((m) => ({default: m.CompareView})),
);
const HdCardModal = lazy(() =>
  import('./components/HdCardModal').then((m) => ({default: m.HdCardModal})),
);
const PlateViewer = lazy(() =>
  import('./components/PlateViewer').then((m) => ({default: m.PlateViewer})),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({default: m.SettingsView})),
);
import {applyTheme, loadAppSettings, saveAppSettings} from './services/appSettings';
import {
  clearDiagramCache,
  fetchAndStoreIndexFromUrl,
  getCachedDiagramKeys,
  getCachedDiagramObjectUrl,
  getDiagramCacheStats,
  getPlatePins,
  getStoredMasterIndex,
  prefetchAllCatalogAssets,
  saveMasterIndex,
} from './services/catalogStore';
import {collectCatalogAssetPaths, computeOfflineCoverage} from './services/offlineHelpers';
import {renderTechnicalCardPng} from './services/exportCardHd';
import {
  buildLookupMaps,
  buildPartGroupForCode,
  countUnsupported2RCatalogs,
  parseCodeFromQueryString,
  validateMasterIndex,
} from './services/searchLogic';
import type {
  ActiveTab,
  AppSettings,
  CatalogMeta,
  DiagramCacheStats,
  FuelFilter,
  MasterCatalogIndex,
  OfflineDownloadState,
  PartEntry,
  PartOccurrence,
  PartSearchGroup,
  PlateInfo,
  PlatePin,
  SegmentFilter,
} from './types/catalog';

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [unlocked, setUnlocked] = useState<boolean>(() => !loadAppSettings().pinEnabled);
  const [activeTab, setActiveTab] = useState<ActiveTab>('buscar');

  const [index, setIndex] = useState<MasterCatalogIndex | null>(null);
  const [loadingIndex, setLoadingIndex] = useState<boolean>(true);
  const [indexError, setIndexError] = useState<string>('');
  const [cacheStats, setCacheStats] = useState<DiagramCacheStats>({
    count: 0,
    bytes: 0,
    maxBytes: 60 * 1024 * 1024,
  });
  const [offlineCachedCount, setOfflineCachedCount] = useState<number>(0);
  const [offlineDownload, setOfflineDownload] = useState<OfflineDownloadState>({
    running: false,
    done: 0,
    total: 0,
    skipped: 0,
    failed: 0,
    bytesDownloaded: 0,
  });
  const offlineAbortRef = useRef<AbortController | null>(null);

  // Search state
  const [query, setQuery] = useState<string>(() => parseCodeFromQueryString(window.location.search));
  const [segment, setSegment] = useState<SegmentFilter>('ALL');
  const [fuel, setFuel] = useState<FuelFilter>('ALL');
  const [onlyReplacements, setOnlyReplacements] = useState<boolean>(false);
  const [onlyKits, setOnlyKits] = useState<boolean>(false);

  // Browser & Viewer state
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>('');
  const [activePlateId, setActivePlateId] = useState<string>('');
  const [highlightCode, setHighlightCode] = useState<string>('');
  const [viewerOrigin, setViewerOrigin] = useState<'buscar' | 'catalogos' | 'comparar'>('catalogos');

  // HD export modal & toast
  const [cardPreview, setCardPreview] = useState<{
    dataUrl: string;
    filename: string;
    partCode: string;
  } | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const [toast, setToast] = useState<string>('');
  const [pwaUpdateFn, setPwaUpdateFn] = useState<(() => void) | null>(null);
  const contentScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onUpdateReady = (ev: Event) => {
      const detail = (ev as CustomEvent<{applyUpdate?: () => void}>).detail;
      if (detail?.applyUpdate) {
        setPwaUpdateFn(() => detail.applyUpdate!);
      }
    };
    window.addEventListener('mdsuite:pwaUpdateReady', onUpdateReady);
    return () => window.removeEventListener('mdsuite:pwaUpdateReady', onUpdateReady);
  }, []);

  // Reset scroll container when changing primary tabs, catalog, or active plate
  useEffect(() => {
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [activeTab, selectedCatalogId, activePlateId]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    applyTheme(settings.theme);
    saveAppSettings(settings);
  }, [settings]);

  const offlineAssetPaths = useMemo(
    () => (index ? collectCatalogAssetPaths(index) : []),
    [index],
  );

  const refreshCacheStats = useCallback(async (maxMb: number) => {
    const stats = await getDiagramCacheStats(maxMb);
    setCacheStats(stats);
  }, []);

  useEffect(() => {
    if (!index) {
      setOfflineCachedCount(0);
      return;
    }
    let cancelled = false;
    void getCachedDiagramKeys().then((keys) => {
      if (cancelled) return;
      const cov = computeOfflineCoverage(offlineAssetPaths, settings.catalogBaseUrl, keys);
      setOfflineCachedCount(cov.cached);
    });
    return () => {
      cancelled = true;
    };
  }, [index, offlineAssetPaths, settings.catalogBaseUrl, cacheStats.count]);

  // Load index from IndexedDB first; if empty, fetch from VITE_CATALOG_BASE_URL
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      setLoadingIndex(true);
      setIndexError('');
      try {
        const stored = await getStoredMasterIndex();
        if (stored && stored.catalogs.length > 0) {
          if (!cancelled) {
            setIndex(stored);
            setLoadingIndex(false);
          }
          void refreshCacheStats(settings.lruMaxMb);
          return;
        }
        const fetched = await fetchAndStoreIndexFromUrl(settings.catalogBaseUrl);
        if (!cancelled) {
          setIndex(fetched);
        }
        void refreshCacheStats(settings.lruMaxMb);
      } catch (err: any) {
        if (!cancelled) {
          setIndexError(err?.message || 'No se pudo cargar catalog_index.json.');
        }
      } finally {
        if (!cancelled) setLoadingIndex(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const maps = useMemo(() => (index ? buildLookupMaps(index) : null), [index]);

  const activePlate = useMemo(
    () => (maps && activePlateId ? maps.plateMap.get(activePlateId) || null : null),
    [maps, activePlateId],
  );

  const activeCatalog = useMemo(
    () => (maps && activePlate ? maps.catalogMap.get(activePlate.catalogId) || null : null),
    [maps, activePlate],
  );

  const catalogPlates = useMemo(
    () => (maps && activeCatalog ? maps.catalogPlatesMap.get(activeCatalog.id) || [] : []),
    [maps, activeCatalog],
  );

  const plateParts = useMemo(
    () => (maps && activePlate ? maps.platePartsMap.get(activePlate.id) || [] : []),
    [maps, activePlate],
  );

  const activeGroup = useMemo(
    () => (index && maps && highlightCode ? buildPartGroupForCode(index, maps, highlightCode) : null),
    [index, maps, highlightCode],
  );

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({...prev, ...patch}));
  }, []);

  const handleReloadFromUrl = useCallback(
    async (url: string) => {
      try {
        const fetched = await fetchAndStoreIndexFromUrl(url);
        setIndex(fetched);
        setSelectedCatalogId('');
        setIndexError('');
        notify(`Índice actualizado: ${fetched.catalogs.length} catálogos, ${fetched.parts.length} piezas`);
      } catch (err: any) {
        notify(`Error al actualizar: ${err?.message || 'revisa la URL'}`);
      }
    },
    [notify],
  );

  const handleImportJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const raw = JSON.parse(text);
        const dropped2R = countUnsupported2RCatalogs(raw);
        const parsed = validateMasterIndex(raw);
        await saveMasterIndex(parsed);
        setIndex(parsed);
        setSelectedCatalogId('');
        setIndexError('');
        const suffix =
          dropped2R > 0
            ? ` (se omitieron ${dropped2R} ${dropped2R === 1 ? 'catálogo' : 'catálogos'} 2R)`
            : '';
        notify(`Importado: ${parsed.catalogs.length} catálogos y ${parsed.parts.length} piezas${suffix}`);
      } catch (err: any) {
        notify(`JSON inválido: ${err?.message || 'no se pudo importar'}`);
      }
    },
    [notify],
  );

  const handleClearDiagramCache = useCallback(async () => {
    offlineAbortRef.current?.abort();
    await clearDiagramCache();
    setOfflineCachedCount(0);
    setOfflineDownload({
      running: false,
      done: 0,
      total: offlineAssetPaths.length,
      skipped: 0,
      failed: 0,
      bytesDownloaded: 0,
    });
    await refreshCacheStats(settings.lruMaxMb);
    notify('Caché de diagramas WebP limpiada. El índice se conserva intacto.');
  }, [refreshCacheStats, settings.lruMaxMb, offlineAssetPaths.length, notify]);

  const handleDownloadAllOffline = useCallback(async () => {
    if (!index || offlineDownload.running) return;
    const total = offlineAssetPaths.length;
    if (total === 0) {
      notify('No hay láminas ni portadas para descargar.');
      return;
    }

    // Ensure LRU cap won't evict the full offline bundle later
    if (settings.lruMaxMb < 30) {
      setSettings((prev) => ({...prev, lruMaxMb: 30}));
    }

    const controller = new AbortController();
    offlineAbortRef.current = controller;
    setOfflineDownload({
      running: true,
      done: offlineCachedCount,
      total,
      skipped: offlineCachedCount,
      failed: 0,
      bytesDownloaded: 0,
    });

    try {
      await saveMasterIndex(index);
      const res = await prefetchAllCatalogAssets(settings.catalogBaseUrl, offlineAssetPaths, {
        signal: controller.signal,
        concurrency: 6,
        onProgress: (p) => {
          setOfflineDownload({
            running: true,
            done: p.done,
            total: p.total,
            skipped: p.skipped,
            failed: p.failed,
            bytesDownloaded: p.bytesDownloaded,
          });
        },
      });
      await refreshCacheStats(Math.max(settings.lruMaxMb, 30));
      setOfflineDownload({
        running: false,
        done: res.done,
        total: res.total,
        skipped: res.skipped,
        failed: res.failed,
        bytesDownloaded: res.bytesDownloaded,
        cancelled: res.cancelled,
      });
      if (res.cancelled) {
        notify(`Descarga cancelada (${res.done}/${res.total} guardadas).`);
      } else if (res.failed > 0) {
        notify(`Offline parcial: ${res.total - res.failed}/${res.total} guardadas (${res.failed} fallaron).`);
      } else {
        notify(`¡Listo! Los ${index.catalogs.length} catálogos (${res.total} imágenes) están disponibles sin internet.`);
      }
    } catch (err: any) {
      setOfflineDownload((prev) => ({...prev, running: false}));
      notify(`No se pudo completar la descarga offline: ${err?.message || 'revisa tu conexión'}`);
    } finally {
      offlineAbortRef.current = null;
    }
  }, [index, offlineDownload.running, offlineAssetPaths, offlineCachedCount, settings.lruMaxMb, settings.catalogBaseUrl, refreshCacheStats, notify]);

  const handleCancelOfflineDownload = useCallback(() => {
    offlineAbortRef.current?.abort();
  }, []);

  const handleOpenOccurrence = useCallback(
    (occ: PartOccurrence, origin: 'buscar' | 'comparar' = 'buscar') => {
      setActivePlateId(occ.plate.id);
      setHighlightCode(occ.entry.code);
      setViewerOrigin(origin);
      setActiveTab('visor');
    },
    [],
  );

  const handleOpenPlate = useCallback((catalog: CatalogMeta, plate: PlateInfo) => {
    setSelectedCatalogId(catalog.id);
    setActivePlateId(plate.id);
    setHighlightCode('');
    setViewerOrigin('catalogos');
    setActiveTab('visor');
  }, []);

  const handleExportCard = useCallback(
    async (
      entry: PartEntry,
      catalog: CatalogMeta,
      plate: PlateInfo,
      group: PartSearchGroup | null,
      knownDiagramUrl?: string,
      knownPins?: PlatePin[],
    ) => {
      if (exporting) return;
      setExporting(true);
      try {
        let diagUrl = knownDiagramUrl || '';
        if (!diagUrl) {
          try {
            const res = await getCachedDiagramObjectUrl(
              settings.catalogBaseUrl,
              plate.imagePath,
              settings.lruMaxMb,
            );
            diagUrl = res.url;
            void refreshCacheStats(settings.lruMaxMb);
          } catch {
            diagUrl = '';
          }
        }
        let platePins = knownPins;
        if (!platePins) {
          try {
            platePins = await getPlatePins(plate.id);
          } catch {
            platePins = [];
          }
        }
        const result = await renderTechnicalCardPng({
          entry,
          catalog,
          plate,
          group,
          diagramUrl: diagUrl,
          pins: platePins,
        });
        setCardPreview({dataUrl: result.dataUrl, filename: result.filename, partCode: entry.code});
      } catch (err: any) {
        notify(`No se pudo generar la ficha HD: ${err?.message || 'error de Canvas'}`);
      } finally {
        setExporting(false);
      }
    },
    [exporting, settings.catalogBaseUrl, settings.lruMaxMb, refreshCacheStats, notify],
  );

  // PIN Lock Gate (optional)
  if (settings.pinEnabled && !unlocked) {
    return (
      <PinLockGate
        expectedHash={settings.pinHash}
        onUnlock={() => setUnlocked(true)}
        theme={settings.theme}
        onToggleTheme={() => handleUpdateSettings({theme: settings.theme === 'dark' ? 'light' : 'dark'})}
      />
    );
  }

  return (
    <div className="app-shell">
      <TopBar
        catalogCount={index?.catalogs.length || 0}
        partCount={index?.parts.length || 0}
        theme={settings.theme}
        mdSuiteUrl={settings.mdSuiteUrl}
        pinEnabled={settings.pinEnabled}
        onToggleTheme={() => handleUpdateSettings({theme: settings.theme === 'dark' ? 'light' : 'dark'})}
        onLockNow={() => setUnlocked(false)}
        onGoHome={() => setActiveTab('buscar')}
        onOpenSettings={() => setActiveTab('ajustes')}
      />

      <div className="main-body">
        <NavShell
          activeTab={activeTab}
          onSelect={setActiveTab}
          variant="rail"
          hasActivePlate={Boolean(activePlate)}
        />

        <main ref={contentScrollRef} className="content-scroll">
          {loadingIndex && (
            <div className="page-container">
              <div className="card">
                <h1 className="sec-title" style={{marginBottom: '8px'}}>Cargando índice de catálogos…</h1>
                <div className="skeleton" style={{height: '18px', width: '65%', marginBottom: '8px'}} />
                <div className="skeleton" style={{height: '44px', width: '100%'}} />
              </div>
            </div>
          )}

          {!loadingIndex && indexError && !index && (
            <div className="page-container">
              <div className="card red">
                <h1 className="sec-title" style={{marginBottom: '6px'}}>No se pudo cargar el índice</h1>
                <p style={{fontSize: '13.5px', color: 'var(--muted)', margin: '0 0 12px 0'}}>
                  {indexError}
                </p>
                <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                  <button
                    type="button"
                    className="btn btn-pri"
                    onClick={() => void handleReloadFromUrl(settings.catalogBaseUrl)}
                  >
                    Reintentar
                  </button>
                  <button type="button" className="btn btn-sec" onClick={() => setActiveTab('ajustes')}>
                    Abrir Ajustes
                  </button>
                </div>
              </div>
            </div>
          )}

          {!loadingIndex && index && maps && (
            <>
              {activeTab === 'buscar' && (
                <SearchView
                  index={index}
                  maps={maps}
                  query={query}
                  onQueryChange={setQuery}
                  segment={segment}
                  onSegmentChange={setSegment}
                  fuel={fuel}
                  onFuelChange={setFuel}
                  onlyReplacements={onlyReplacements}
                  onToggleReplacements={() => setOnlyReplacements((v) => !v)}
                  onlyKits={onlyKits}
                  onToggleKits={() => setOnlyKits((v) => !v)}
                  onOpenOccurrence={(occ) => handleOpenOccurrence(occ, 'buscar')}
                  onExportOccurrence={(occ, grp) =>
                    void handleExportCard(occ.entry, occ.catalog, occ.plate, grp)
                  }
                  onBrowseCatalogs={() => setActiveTab('catalogos')}
                  onSelectQueryCode={(code) => {
                    setQuery(code);
                    setActiveTab('buscar');
                  }}
                  onNotify={notify}
                />
              )}

              {activeTab === 'catalogos' && (
                <Suspense
                  fallback={
                    <div className="page-container">
                      <div className="card">
                        <div className="skeleton" style={{height: '22px', width: '48%', marginBottom: '10px'}} />
                        <div className="skeleton" style={{height: '180px', width: '100%'}} />
                      </div>
                    </div>
                  }
                >
                  <CatalogBrowser
                    index={index}
                    catalogBaseUrl={settings.catalogBaseUrl}
                    selectedCatalogId={selectedCatalogId}
                    onSelectCatalog={setSelectedCatalogId}
                    onOpenPlate={handleOpenPlate}
                    offlineTotal={offlineAssetPaths.length}
                    offlineCachedCount={offlineCachedCount}
                    offlineDownload={offlineDownload}
                    onDownloadAllOffline={() => void handleDownloadAllOffline()}
                    onCancelOfflineDownload={handleCancelOfflineDownload}
                  />
                </Suspense>
              )}

              {activeTab === 'comparar' && (
                <Suspense
                  fallback={
                    <div className="page-container">
                      <div className="card">
                        <div className="skeleton" style={{height: '22px', width: '52%', marginBottom: '10px'}} />
                        <div className="skeleton" style={{height: '240px', width: '100%'}} />
                      </div>
                    </div>
                  }
                >
                  <CompareView
                    index={index}
                    maps={maps}
                    onOpenOccurrence={(occ, origin) => handleOpenOccurrence(occ, origin)}
                    onSearchCode={(code) => {
                      setQuery(code);
                      setActiveTab('buscar');
                    }}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activeTab === 'visor' && (
                <Suspense
                  fallback={
                    <div className="page-container">
                      <div className="card">
                        <div className="skeleton" style={{height: '22px', width: '56%', marginBottom: '10px'}} />
                        <div className="skeleton" style={{height: '320px', width: '100%'}} />
                      </div>
                    </div>
                  }
                >
                  <PlateViewer
                    catalog={activeCatalog}
                    plate={activePlate}
                    plateParts={plateParts}
                    catalogPlates={catalogPlates}
                    highlightCode={highlightCode}
                    activeGroup={activeGroup}
                    catalogBaseUrl={settings.catalogBaseUrl}
                    lruMaxMb={settings.lruMaxMb}
                    onSelectPlate={(pl) => {
                      setActivePlateId(pl.id);
                      setHighlightCode('');
                    }}
                    onSelectPartCode={(code) => setHighlightCode(code)}
                    onExportCard={(entry, diagramUrl, currentPins) => {
                      if (activeCatalog && activePlate) {
                        const grp = buildPartGroupForCode(index, maps, entry.code);
                        void handleExportCard(entry, activeCatalog, activePlate, grp, diagramUrl, currentPins);
                      }
                    }}
                    backLabel={
                      viewerOrigin === 'buscar'
                        ? 'Volver a resultados'
                        : viewerOrigin === 'comparar'
                          ? 'Volver a comparar'
                          : 'Volver a láminas'
                    }
                    onBackToCatalogs={() => {
                      if (viewerOrigin === 'buscar') {
                        setActiveTab('buscar');
                      } else if (viewerOrigin === 'comparar') {
                        setActiveTab('comparar');
                      } else {
                        if (activeCatalog && !selectedCatalogId) {
                          setSelectedCatalogId(activeCatalog.id);
                        }
                        setActiveTab('catalogos');
                      }
                    }}
                    onCacheUpdated={() => void refreshCacheStats(settings.lruMaxMb)}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activeTab === 'ajustes' && (
                <Suspense
                  fallback={
                    <div className="page-container">
                      <div className="card">
                        <div className="skeleton" style={{height: '22px', width: '44%', marginBottom: '10px'}} />
                        <div className="skeleton" style={{height: '200px', width: '100%'}} />
                      </div>
                    </div>
                  }
                >
                  <SettingsView
                    index={index}
                    settings={settings}
                    cacheStats={cacheStats}
                    offlineTotal={offlineAssetPaths.length}
                    offlineCachedCount={offlineCachedCount}
                    offlineDownload={offlineDownload}
                    onDownloadAllOffline={() => void handleDownloadAllOffline()}
                    onCancelOfflineDownload={handleCancelOfflineDownload}
                    onUpdateSettings={handleUpdateSettings}
                    onReloadFromUrl={handleReloadFromUrl}
                    onImportJsonFile={handleImportJsonFile}
                    onClearDiagramCache={handleClearDiagramCache}
                    onLockNow={() => setUnlocked(false)}
                    notify={notify}
                  />
                </Suspense>
              )}
            </>
          )}
        </main>
      </div>

      <NavShell
        activeTab={activeTab}
        onSelect={setActiveTab}
        variant="bar"
        hasActivePlate={Boolean(activePlate)}
      />

      {cardPreview && (
        <Suspense fallback={null}>
          <HdCardModal
            dataUrl={cardPreview.dataUrl}
            filename={cardPreview.filename}
            partCode={cardPreview.partCode}
            onClose={() => setCardPreview(null)}
            notify={notify}
          />
        </Suspense>
      )}

      {pwaUpdateFn && (
        <div role="status" aria-live="polite" className="pwa-update-banner">
          <span>Nueva versión disponible</span>
          <button
            type="button"
            className="btn btn-pri btn-sm"
            style={{minHeight: '32px', padding: '4px 10px'}}
            onClick={() => pwaUpdateFn()}
          >
            Actualizar
          </button>
          <button
            type="button"
            aria-label="Posponer actualización"
            onClick={() => setPwaUpdateFn(null)}
            style={{background: 'transparent', border: 0, color: '#94A3B8', fontSize: '18px', cursor: 'pointer', padding: '0 4px', lineHeight: 1}}
          >
            ×
          </button>
        </div>
      )}

      {toast && (
        <div role="status" aria-live="polite" className="toast-banner">
          {toast}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
