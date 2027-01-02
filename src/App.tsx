import {App as CapApp} from '@capacitor/app';
import {Capacitor} from '@capacitor/core';
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {HdCardModal} from './components/HdCardModal';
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
const FollowUpView = lazy(() =>
  import('./components/FollowUpView').then((m) => ({default: m.FollowUpView})),
);
const PlateViewer = lazy(() =>
  import('./components/PlateViewer').then((m) => ({default: m.PlateViewer})),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({default: m.SettingsView})),
);
import {
  applyTheme,
  loadAppSettings,
  loadFavoriteCatalogIds,
  loadRecentSearches,
  saveAppSettings,
  saveFavoriteCatalogIds,
  saveRecentSearch,
} from './services/appSettings';
import {
  buildFieldBackupPayload,
  exportBackupJsonFile,
  MAX_BACKUP_FILE_BYTES,
  mergePlatePinsMaps,
  validateFieldBackupPayload,
} from './services/backupService';
import {
  checkForRemoteIndexUpdate,
  checkStoragePersisted,
  clearDiagramCache,
  deleteClientFollowUp,
  fetchAndStoreIndexFromUrl,
  getAllPlatePins,
  getCachedDiagramKeys,
  getCachedDiagramObjectUrl,
  getDiagramCacheStats,
  getPlatePins,
  getStoredMasterIndex,
  listClientFollowUps,
  prefetchAllCatalogAssets,
  requestPersistentStorage,
  saveAllClientFollowUps,
  saveAllPlatePinsMap,
  saveClientFollowUp,
  saveMasterIndex,
} from './services/catalogStore';
import {
  createEmptyFollowUp,
  mergeFollowUpLists,
  occurrenceToFollowUpItem,
  upsertItemInFollowUp,
} from './services/followUpLogic';
import {
  collectCatalogAssetPaths,
  collectSegmentAssetPaths,
  collectSingleCatalogAssetPaths,
  computeOfflineCoverage,
} from './services/offlineHelpers';
import {renderTechnicalCardPng} from './services/exportCardHd';
import {
  buildLookupMaps,
  buildPartGroupForCode,
  mergeMasterIndexes,
  parseCodeFromQueryString,
  safeJsonParse,
  validateMasterIndex,
} from './services/searchLogic';
import type {
  ActiveTab,
  AppSettings,
  CatalogMeta,
  ClientFollowUp,
  DiagramCacheStats,
  FuelFilter,
  MasterCatalogIndex,
  OfflineDownloadState,
  PartEntry,
  PartOccurrence,
  PartSearchGroup,
  PlateInfo,
  PlatePin,
  Segment,
  SegmentFilter,
  VehicleSystemFilter,
} from './types/catalog';

const MAX_INDEX_IMPORT_BYTES = 25 * 1024 * 1024;
const ACTIVE_FOLLOWUP_KEY = 'md_catalogos_active_followup_v1';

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
    maxBytes: 120 * 1024 * 1024,
  });
  const [cachedKeys, setCachedKeys] = useState<Set<string>>(() => new Set());
  const [offlineCachedCount, setOfflineCachedCount] = useState<number>(0);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [offlineDownload, setOfflineDownload] = useState<OfflineDownloadState>({
    running: false,
    done: 0,
    total: 0,
    skipped: 0,
    failed: 0,
    bytesDownloaded: 0,
  });
  const offlineAbortRef = useRef<AbortController | null>(null);

  // Client Follow-Up state (100% offline in IndexedDB)
  const [followUps, setFollowUps] = useState<ClientFollowUp[]>([]);
  const [activeFollowUpId, setActiveFollowUpId] = useState<string>(() => {
    try {
      return localStorage.getItem(ACTIVE_FOLLOWUP_KEY) || '';
    } catch {
      return '';
    }
  });

  // Search state
  const [query, setQuery] = useState<string>(() => parseCodeFromQueryString(window.location.search));
  const [segment, setSegment] = useState<SegmentFilter>('ALL');
  const [fuel, setFuel] = useState<FuelFilter>('ALL');
  const [systemFilter, setSystemFilter] = useState<VehicleSystemFilter>('ALL');
  const [onlyReplacements, setOnlyReplacements] = useState<boolean>(false);
  const [onlyKits, setOnlyKits] = useState<boolean>(false);

  // Browser, Compare & Viewer state
  const [browserSegment, setBrowserSegment] = useState<SegmentFilter>('ALL');
  const [compareSegment, setCompareSegment] = useState<SegmentFilter>('ALL');
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>('');
  const [activePlateId, setActivePlateId] = useState<string>('');
  const [highlightCode, setHighlightCode] = useState<string>('');
  const [viewerOrigin, setViewerOrigin] = useState<'buscar' | 'catalogos' | 'comparar' | 'seguimiento'>('catalogos');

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

  // Ref for Android / Browser back navigation without stale closures
  const navStateRef = useRef({
    cardPreviewOpen: false,
    activeTab: 'buscar' as ActiveTab,
    selectedCatalogId: '',
    viewerOrigin: 'catalogos' as 'buscar' | 'catalogos' | 'comparar' | 'seguimiento',
  });
  navStateRef.current = {
    cardPreviewOpen: Boolean(cardPreview),
    activeTab,
    selectedCatalogId,
    viewerOrigin,
  };

  useEffect(() => {
    const onUpdateReady = (ev: Event) => {
      const detail = (ev as CustomEvent<{applyUpdate?: () => void}>).detail;
      if (detail?.applyUpdate) {
        setPwaUpdateFn(() => detail.applyUpdate!);
      }
    };
    window.addEventListener('mdcatalogos:pwaUpdateReady', onUpdateReady);
    return () => window.removeEventListener('mdcatalogos:pwaUpdateReady', onUpdateReady);
  }, []);

  // Check persistent storage status & load offline client follow-ups once on mount
  useEffect(() => {
    void checkStoragePersisted().then((val) => setStoragePersisted(val));
    void listClientFollowUps().then((list) => {
      setFollowUps(list);
      setActiveFollowUpId((prev) => {
        if (prev && list.some((f) => f.id === prev)) return prev;
        const firstOpen = list.find((f) => f.status !== 'entregado') || list[0];
        return firstOpen ? firstOpen.id : '';
      });
    });
  }, []);

  useEffect(() => {
    try {
      if (activeFollowUpId) {
        localStorage.setItem(ACTIVE_FOLLOWUP_KEY, activeFollowUpId);
      } else {
        localStorage.removeItem(ACTIVE_FOLLOWUP_KEY);
      }
    } catch {
      // ignore
    }
  }, [activeFollowUpId]);

  // Handle back navigation hierarchy for Capacitor Android hardware back button and PWA history
  const handleBackNavigation = useCallback((): boolean => {
    const st = navStateRef.current;
    if (st.cardPreviewOpen) {
      setCardPreview(null);
      return true;
    }
    if (st.activeTab === 'visor') {
      if (st.viewerOrigin === 'buscar') {
        setActiveTab('buscar');
      } else if (st.viewerOrigin === 'comparar') {
        setActiveTab('comparar');
      } else if (st.viewerOrigin === 'seguimiento') {
        setActiveTab('seguimiento');
      } else {
        setActiveTab('catalogos');
      }
      return true;
    }
    if (st.activeTab === 'catalogos' && st.selectedCatalogId) {
      setSelectedCatalogId('');
      return true;
    }
    if (st.activeTab !== 'buscar') {
      setActiveTab('buscar');
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      let handle: {remove: () => Promise<void>} | null = null;
      void CapApp.addListener('backButton', () => {
        const handled = handleBackNavigation();
        if (!handled) {
          void CapApp.exitApp();
        }
      }).then((h) => {
        handle = h;
      });
      return () => {
        void handle?.remove();
      };
    }

    // In mobile PWA / browser, keep one history sentinel while navigated deep so gesture Back works naturally
    const onPopState = () => {
      const handled = handleBackNavigation();
      if (handled) {
        window.history.pushState({mdCatNav: true}, '');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [handleBackNavigation]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const isDeep = Boolean(cardPreview) || activeTab !== 'buscar' || Boolean(selectedCatalogId);
    if (isDeep && !window.history.state?.mdCatNav) {
      window.history.pushState({mdCatNav: true}, '');
    }
  }, [cardPreview, activeTab, selectedCatalogId]);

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
    const t = window.setTimeout(() => setToast(''), 3400);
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
      setCachedKeys(new Set());
      setOfflineCachedCount(0);
      return;
    }
    let cancelled = false;
    void getCachedDiagramKeys().then((keys) => {
      if (cancelled) return;
      setCachedKeys(keys);
      const cov = computeOfflineCoverage(offlineAssetPaths, settings.catalogBaseUrl, keys);
      setOfflineCachedCount(cov.cached);
    });
    return () => {
      cancelled = true;
    };
  }, [index, offlineAssetPaths, settings.catalogBaseUrl, cacheStats.count]);

  // Load index from IndexedDB first for instant offline startup, then check for remote updates in background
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
          // Background silent check for newer catalog_manifest.json / shards when online
          void checkForRemoteIndexUpdate(settings.catalogBaseUrl, stored).then((updated) => {
            if (!cancelled && updated) {
              setIndex(updated);
              void refreshCacheStats(settings.lruMaxMb);
              notify(
                `Catálogos actualizados automáticamente (${updated.catalogs.length} catálogos · ${updated.parts.length.toLocaleString('es-MX')} piezas)`,
              );
            }
          });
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
        notify(`Índice actualizado: ${fetched.catalogs.length} catálogos, ${fetched.parts.length.toLocaleString('es-MX')} piezas`);
      } catch (err: any) {
        notify(`Error al actualizar: ${err?.message || 'revisa la URL'}`);
      }
    },
    [notify],
  );

  const handleImportJsonFile = useCallback(
    async (file: File, mode: 'merge' | 'replace' = 'merge') => {
      try {
        if (file.size > MAX_INDEX_IMPORT_BYTES) {
          notify('Archivo demasiado grande (máximo 25 MB).');
          return;
        }
        const text = await file.text();
        const raw = safeJsonParse(text);
        const parsed = validateMasterIndex(raw);
        const nextIndex =
          mode === 'merge' && index && index.catalogs.length > 0
            ? mergeMasterIndexes([index, parsed])
            : parsed;
        await saveMasterIndex(nextIndex);
        setIndex(nextIndex);
        setSelectedCatalogId('');
        setIndexError('');
        const verb = mode === 'merge' && index ? 'Combinado' : 'Importado';
        notify(
          `${verb}: ${nextIndex.catalogs.length} catálogos y ${nextIndex.parts.length.toLocaleString('es-MX')} piezas`,
        );
      } catch (err: any) {
        notify(`JSON inválido: ${err?.message || 'no se pudo importar'}`);
      }
    },
    [index, notify],
  );

  const openFollowUpsCount = useMemo(
    () => followUps.filter((f) => f.status !== 'entregado').length,
    [followUps],
  );

  const activeFollowUp = useMemo(
    () => followUps.find((f) => f.id === activeFollowUpId) || null,
    [followUps, activeFollowUpId],
  );

  const handleSaveFollowUp = useCallback(async (record: ClientFollowUp) => {
    await saveClientFollowUp(record);
    setFollowUps((prev) => {
      const next = [record, ...prev.filter((f) => f.id !== record.id)];
      return next.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    });
  }, []);

  const handleDeleteFollowUp = useCallback(
    async (id: string) => {
      await deleteClientFollowUp(id);
      setFollowUps((prev) => {
        const next = prev.filter((f) => f.id !== id);
        if (activeFollowUpId === id) {
          const fallback = next.find((f) => f.status !== 'entregado') || next[0];
          setActiveFollowUpId(fallback ? fallback.id : '');
        }
        return next;
      });
      notify('Seguimiento eliminado.');
    },
    [activeFollowUpId, notify],
  );

  const handleAddOccurrencesToFollowUp = useCallback(
    async (occurrences: PartOccurrence[]) => {
      if (!occurrences.length) return;
      let target =
        followUps.find((f) => f.id === activeFollowUpId && f.status !== 'entregado') ||
        followUps.find((f) => f.status !== 'entregado');
      if (!target) {
        const dateLabel = new Date().toLocaleDateString('es-MX', {day: '2-digit', month: 'short'});
        target = createEmptyFollowUp({
          clientName: `Seguimiento campo · ${dateLabel}`,
          vehicleModel: occurrences[0].catalog.name,
        });
      }
      let updated = target;
      for (const occ of occurrences) {
        updated = upsertItemInFollowUp(updated, occurrenceToFollowUpItem(occ, 1));
      }
      await handleSaveFollowUp(updated);
      setActiveFollowUpId(updated.id);
      const addedLabel =
        occurrences.length === 1 ? occurrences[0].entry.code : `${occurrences.length} piezas`;
      notify(`Agregado ${addedLabel} a "${updated.clientName}" (${updated.items.length} códigos)`);
    },
    [followUps, activeFollowUpId, handleSaveFollowUp, notify],
  );

  const handleAddPartsToFollowUp = useCallback(
    (entries: PartEntry[], catalog: CatalogMeta, plate: PlateInfo) => {
      const occs: PartOccurrence[] = entries.map((entry) => ({entry, catalog, plate}));
      void handleAddOccurrencesToFollowUp(occs);
    },
    [handleAddOccurrencesToFollowUp],
  );

  const handleExportFieldBackup = useCallback(
    async (share: boolean) => {
      try {
        const [platePins, allFollowUps] = await Promise.all([
          getAllPlatePins(),
          listClientFollowUps(),
        ]);
        const payload = buildFieldBackupPayload({
          settings,
          favoriteCatalogIds: loadFavoriteCatalogIds(),
          recentSearches: loadRecentSearches(),
          platePins,
          followUps: allFollowUps,
        });
        await exportBackupJsonFile(payload, {share, notify});
      } catch (err: any) {
        notify(`Error al respaldar: ${err?.message || 'intenta de nuevo'}`);
      }
    },
    [settings, notify],
  );

  const handleImportFieldBackup = useCallback(
    async (file: File, mode: 'merge' | 'replace' = 'merge') => {
      try {
        if (file.size > MAX_BACKUP_FILE_BYTES) {
          notify('Respaldo demasiado grande (máximo 10 MB).');
          return;
        }
        const text = await file.text();
        const backup = validateFieldBackupPayload(text);

        // Apply settings while preserving current PIN hash locally
        setSettings((prev) => ({
          ...prev,
          theme: backup.settings.theme,
          catalogBaseUrl: backup.settings.catalogBaseUrl,
          mdSuiteUrl: backup.settings.mdSuiteUrl,
          lruMaxMb: backup.settings.lruMaxMb,
          advisor:
            mode === 'replace' || !prev.advisor.name
              ? backup.settings.advisor
              : prev.advisor,
        }));

        // Favorites & recent searches
        const nextFavs =
          mode === 'merge'
            ? Array.from(new Set([...loadFavoriteCatalogIds(), ...backup.favoriteCatalogIds]))
            : backup.favoriteCatalogIds;
        saveFavoriteCatalogIds(nextFavs);
        for (const term of [...backup.recentSearches].reverse()) {
          saveRecentSearch(term);
        }

        // Plate pins
        const currentPins = mode === 'merge' ? await getAllPlatePins() : {};
        const nextPins =
          mode === 'merge' ? mergePlatePinsMaps(currentPins, backup.platePins) : backup.platePins;
        await saveAllPlatePinsMap(nextPins, 'replace');

        // Client follow-ups
        const currentFu = mode === 'merge' ? await listClientFollowUps() : [];
        const nextFu =
          mode === 'merge' ? mergeFollowUpLists(currentFu, backup.followUps) : backup.followUps;
        await saveAllClientFollowUps(nextFu, 'replace');
        setFollowUps(nextFu);
        if (nextFu.length > 0 && !nextFu.some((f) => f.id === activeFollowUpId)) {
          setActiveFollowUpId(nextFu[0].id);
        }

        const verb = mode === 'merge' ? 'Respaldo combinado' : 'Respaldo restaurado';
        notify(
          `${verb}: ${nextFu.length} clientes, ${Object.keys(nextPins).length} láminas con marcas y ${nextFavs.length} favoritos.`,
        );
      } catch (err: any) {
        notify(`Respaldo inválido: ${err?.message || 'no se pudo leer'}`);
      }
    },
    [activeFollowUpId, notify],
  );

  const handleClearDiagramCache = useCallback(async () => {
    offlineAbortRef.current?.abort();
    await clearDiagramCache();
    setCachedKeys(new Set());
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

  const runOfflinePrefetch = useCallback(
    async (assetPaths: string[], label: string) => {
      if (!index || offlineDownload.running) return;
      const total = assetPaths.length;
      if (total === 0) {
        notify('No hay láminas ni portadas para descargar.');
        return;
      }

      // Request persistent storage so the OS won't evict offline catalogs
      const persisted = await requestPersistentStorage();
      if (persisted !== null) setStoragePersisted(persisted);

      // Ensure LRU cap is large enough so downloaded images are not evicted immediately
      const estimatedNeededMb = Math.min(1000, Math.ceil((total * 38) / 1024) + 30);
      const effectiveMaxMb = Math.max(settings.lruMaxMb, estimatedNeededMb);
      if (effectiveMaxMb > settings.lruMaxMb) {
        setSettings((prev) => ({...prev, lruMaxMb: effectiveMaxMb}));
      }

      const controller = new AbortController();
      offlineAbortRef.current = controller;
      setOfflineDownload({
        running: true,
        done: 0,
        total,
        skipped: 0,
        failed: 0,
        bytesDownloaded: 0,
      });

      try {
        await saveMasterIndex(index);
        const res = await prefetchAllCatalogAssets(settings.catalogBaseUrl, assetPaths, {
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
        await refreshCacheStats(effectiveMaxMb);
        const keys = await getCachedDiagramKeys();
        setCachedKeys(keys);
        const cov = computeOfflineCoverage(offlineAssetPaths, settings.catalogBaseUrl, keys);
        setOfflineCachedCount(cov.cached);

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
          notify(`Offline parcial en ${label}: ${res.total - res.failed}/${res.total} guardadas (${res.failed} fallaron).`);
        } else {
          notify(`¡Listo! ${label} (${res.total} imágenes) disponible sin señal.`);
        }
      } catch (err: any) {
        setOfflineDownload((prev) => ({...prev, running: false}));
        notify(`No se pudo completar la descarga offline: ${err?.message || 'revisa tu conexión'}`);
      } finally {
        offlineAbortRef.current = null;
      }
    },
    [index, offlineDownload.running, offlineAssetPaths, settings.lruMaxMb, settings.catalogBaseUrl, refreshCacheStats, notify],
  );

  const handleDownloadAllOffline = useCallback(async () => {
    if (!index) return;
    await runOfflinePrefetch(offlineAssetPaths, `Los ${index.catalogs.length} catálogos`);
  }, [index, offlineAssetPaths, runOfflinePrefetch]);

  const handleDownloadSegmentOffline = useCallback(
    async (segments: Segment[], label: string) => {
      if (!index) return;
      const paths = collectSegmentAssetPaths(index, segments);
      await runOfflinePrefetch(paths, label);
    },
    [index, runOfflinePrefetch],
  );

  const handleDownloadCatalogOffline = useCallback(
    async (catalogId: string) => {
      if (!index) return;
      const cat = index.catalogs.find((c) => c.id === catalogId);
      const paths = collectSingleCatalogAssetPaths(index, catalogId);
      await runOfflinePrefetch(paths, cat ? cat.name : 'Catálogo');
    },
    [index, runOfflinePrefetch],
  );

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
          advisor: settings.advisor,
        });
        setCardPreview({dataUrl: result.dataUrl, filename: result.filename, partCode: entry.code});
      } catch (err: any) {
        notify(`No se pudo generar la ficha HD: ${err?.message || 'error de Canvas'}`);
      } finally {
        setExporting(false);
      }
    },
    [exporting, settings.catalogBaseUrl, settings.lruMaxMb, settings.advisor, refreshCacheStats, notify],
  );

  // PIN Lock Gate (optional)
  if (settings.pinEnabled && !unlocked) {
    return (
      <PinLockGate
        expectedHash={settings.pinHash}
        onUnlock={(upgradedHash) => {
          if (upgradedHash) {
            handleUpdateSettings({pinHash: upgradedHash});
          }
          setUnlocked(true);
        }}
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
          openFollowUpsCount={openFollowUpsCount}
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
                  catalogBaseUrl={settings.catalogBaseUrl}
                  query={query}
                  onQueryChange={setQuery}
                  segment={segment}
                  onSegmentChange={(nextSeg) => {
                    setSegment(nextSeg);
                    if (nextSeg === '2R') setFuel('ALL');
                  }}
                  fuel={fuel}
                  onFuelChange={setFuel}
                  system={systemFilter}
                  onSystemChange={setSystemFilter}
                  onlyReplacements={onlyReplacements}
                  onToggleReplacements={() => setOnlyReplacements((v) => !v)}
                  onlyKits={onlyKits}
                  onToggleKits={() => setOnlyKits((v) => !v)}
                  onOpenOccurrence={(occ) => handleOpenOccurrence(occ, 'buscar')}
                  onOpenPlate={(cat, pl) => {
                    setSelectedCatalogId(cat.id);
                    setActivePlateId(pl.id);
                    setHighlightCode('');
                    setViewerOrigin('buscar');
                    setActiveTab('visor');
                  }}
                  onExportOccurrence={(occ, grp) =>
                    void handleExportCard(occ.entry, occ.catalog, occ.plate, grp)
                  }
                  onAddToFollowUp={(occ) => void handleAddOccurrencesToFollowUp([occ])}
                  activeFollowUpLabel={activeFollowUp?.clientName}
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
                    segment={browserSegment}
                    onSegmentChange={setBrowserSegment}
                    selectedCatalogId={selectedCatalogId}
                    onSelectCatalog={setSelectedCatalogId}
                    onOpenPlate={handleOpenPlate}
                    offlineTotal={offlineAssetPaths.length}
                    offlineCachedCount={offlineCachedCount}
                    cachedKeys={cachedKeys}
                    offlineDownload={offlineDownload}
                    onDownloadAllOffline={() => void handleDownloadAllOffline()}
                    onDownloadSegmentOffline={(segs, label) => void handleDownloadSegmentOffline(segs, label)}
                    onDownloadCatalogOffline={(catId) => void handleDownloadCatalogOffline(catId)}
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
                    segment={compareSegment}
                    onSegmentChange={setCompareSegment}
                    onOpenOccurrence={(occ, origin) => handleOpenOccurrence(occ, origin)}
                    onSearchCode={(code) => {
                      setQuery(code);
                      setActiveTab('buscar');
                    }}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activeTab === 'seguimiento' && (
                <Suspense
                  fallback={
                    <div className="page-container">
                      <div className="card">
                        <div className="skeleton" style={{height: '22px', width: '52%', marginBottom: '10px'}} />
                        <div className="skeleton" style={{height: '200px', width: '100%'}} />
                      </div>
                    </div>
                  }
                >
                  <FollowUpView
                    followUps={followUps}
                    activeFollowUpId={activeFollowUpId}
                    advisor={settings.advisor}
                    onSelectActiveFollowUp={setActiveFollowUpId}
                    onSaveFollowUp={handleSaveFollowUp}
                    onDeleteFollowUp={handleDeleteFollowUp}
                    onOpenPlateByIds={(catId, plId, code) => {
                      if (maps.plateMap.has(plId)) {
                        setSelectedCatalogId(catId);
                        setActivePlateId(plId);
                        setHighlightCode(code);
                        setViewerOrigin('seguimiento');
                        setActiveTab('visor');
                      } else {
                        setQuery(code);
                        setActiveTab('buscar');
                      }
                    }}
                    onExportBackup={handleExportFieldBackup}
                    onGoSearch={() => setActiveTab('buscar')}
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
                    advisor={settings.advisor}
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
                    onAddPartsToFollowUp={handleAddPartsToFollowUp}
                    activeFollowUpLabel={activeFollowUp?.clientName}
                    backLabel={
                      viewerOrigin === 'buscar'
                        ? 'Volver a resultados'
                        : viewerOrigin === 'comparar'
                          ? 'Volver a comparar'
                          : viewerOrigin === 'seguimiento'
                            ? 'Volver a clientes'
                            : 'Volver a láminas'
                    }
                    onBackToCatalogs={() => {
                      if (viewerOrigin === 'buscar') {
                        setActiveTab('buscar');
                      } else if (viewerOrigin === 'comparar') {
                        setActiveTab('comparar');
                      } else if (viewerOrigin === 'seguimiento') {
                        setActiveTab('seguimiento');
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
                    cachedKeys={cachedKeys}
                    offlineDownload={offlineDownload}
                    storagePersisted={storagePersisted}
                    onDownloadAllOffline={() => void handleDownloadAllOffline()}
                    onDownloadSegmentOffline={(segs, label) => void handleDownloadSegmentOffline(segs, label)}
                    onCancelOfflineDownload={handleCancelOfflineDownload}
                    onUpdateSettings={handleUpdateSettings}
                    onReloadFromUrl={handleReloadFromUrl}
                    onImportJsonFile={handleImportJsonFile}
                    onClearDiagramCache={handleClearDiagramCache}
                    onLockNow={() => setUnlocked(false)}
                    followUpCount={followUps.length}
                    onExportFieldBackup={handleExportFieldBackup}
                    onImportFieldBackup={handleImportFieldBackup}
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
        openFollowUpsCount={openFollowUpsCount}
      />

      {cardPreview && (
        <HdCardModal
          dataUrl={cardPreview.dataUrl}
          filename={cardPreview.filename}
          partCode={cardPreview.partCode}
          onClose={() => setCardPreview(null)}
          notify={notify}
        />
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
