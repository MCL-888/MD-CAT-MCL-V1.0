import React, {useDeferredValue, useEffect, useMemo, useState} from 'react';
import type {
  FuelFilter,
  MasterCatalogIndex,
  PartOccurrence,
  SegmentFilter,
  VehicleSystemId,
} from '../types/catalog';
import {SEGMENT_META} from '../types/catalog';
import {copyTextToClipboard} from '../services/clipboard';
import {
  buildComparisonIndex,
  type CatalogPresetId,
  computeCompatibleRanking,
  computeHeadToHeadComparison,
  computePairwiseMatrix,
  computeVsBaseMatrix,
  filterHeadToHeadItems,
  formatHeadToHeadSummaryText,
  getCatalogIdsForPreset,
  getCatalogLpgSet,
  getSharedPartsBreakdown,
  getShortCatalogLabel,
  type HeadToHeadBucket,
  VEHICLE_SYSTEM_MAP,
  VEHICLE_SYSTEMS,
} from '../services/compareLogic';
import {
  formatPartQtyInline,
  normalizePartCode,
  normalizeText,
  type PrecomputedMaps,
} from '../services/searchLogic';
import {CopyCodeButton} from './CopyCodeButton';

interface CompareViewProps {
  index: MasterCatalogIndex;
  maps: PrecomputedMaps;
  segment: SegmentFilter;
  onSegmentChange: (seg: SegmentFilter) => void;
  onOpenOccurrence: (occ: PartOccurrence, origin: 'comparar') => void;
  onSearchCode: (code: string) => void;
  onNotify?: (msg: string) => void;
}

type CompareViewMode = 'head_to_head' | 'ranking' | 'matrix';
type MatrixSubMode = 'vs_base' | 'pairwise';

interface BreakdownSelection {
  catalogAId: string;
  catalogBId: string;
  systemFilter: VehicleSystemId | 'ALL';
}

const PRESET_CHIPS: {id: CatalogPresetId | 'ALL'; label: string}[] = [
  {id: 'PULSAR', label: 'Pulsar (2R)'},
  {id: 'BOXER', label: 'Boxer (2R)'},
  {id: 'DISCOVER', label: 'Discover (2R)'},
  {id: 'AVENGER', label: 'Avenger (2R)'},
  {id: 'DOMINAR', label: 'Dominar (2R)'},
  {id: 'PLATINA', label: 'Platina / CT'},
  {id: 'ALL_2R', label: 'Todas 2R'},
  {id: 'ALL_3R', label: 'Todas 3R'},
  {id: 'ALL_4R', label: '4R Qute'},
  {id: 'RE', label: 'Familia RE'},
  {id: 'MAXIMA', label: 'Familia Maxima'},
  {id: 'HAS_LPG', label: 'Con GLP'},
  {id: 'ALL', label: 'Todas'},
];

const SEGMENT_SORT_ORDER: Record<string, number> = {'2R': 0, '3R': 1, '4R': 2};
const MAX_PAIRWISE_COLUMNS = 18;
const INITIAL_PART_ROWS = 40;

function getHeatLevel(sharedCount: number, pct: number): number {
  if (sharedCount <= 0) return 0;
  if (pct >= 65) return 4;
  if (pct >= 40) return 3;
  if (pct >= 18) return 2;
  return 1;
}

function formatQtySummary(occ: PartOccurrence): string {
  return formatPartQtyInline(occ.entry) || '—';
}

export const CompareView: React.FC<CompareViewProps> = ({
  index,
  maps,
  segment,
  onSegmentChange,
  onOpenOccurrence,
  onSearchCode,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<CompareViewMode>('head_to_head');
  const [matrixSubMode, setMatrixSubMode] = useState<MatrixSubMode>('vs_base');
  const [fuel, setFuel] = useState<FuelFilter>('ALL');

  const lpgCatalogs = useMemo(() => getCatalogLpgSet(index), [index]);

  const sortedCatalogs = useMemo(() => {
    return [...index.catalogs].sort((a, b) => {
      if (a.segment !== b.segment) {
        return (SEGMENT_SORT_ORDER[a.segment] ?? 9) - (SEGMENT_SORT_ORDER[b.segment] ?? 9);
      }
      return a.name.localeCompare(b.name, 'es');
    });
  }, [index.catalogs]);

  const segmentCatalogs = useMemo(
    () => sortedCatalogs.filter((c) => segment === 'ALL' || c.segment === segment),
    [sortedCatalogs, segment],
  );

  // Pick smart default pair (two related models in same family if available)
  const [defaultA, defaultB] = useMemo(() => {
    const pulsars = sortedCatalogs.filter((c) => normalizeText(c.name).includes('pulsar'));
    if (pulsars.length >= 2) return [pulsars[0].id, pulsars[1].id];
    if (sortedCatalogs.length >= 2) return [sortedCatalogs[0].id, sortedCatalogs[1].id];
    return [sortedCatalogs[0]?.id || '', sortedCatalogs[0]?.id || ''];
  }, [sortedCatalogs]);

  // Head-to-Head state
  const [modelAId, setModelAId] = useState<string>(() => defaultA);
  const [modelBId, setModelBId] = useState<string>(() => defaultB);
  const [abBucket, setAbBucket] = useState<HeadToHeadBucket>('shared');
  const [abSystem, setAbSystem] = useState<VehicleSystemId | 'ALL'>('ALL');
  const [abQuery, setAbQuery] = useState<string>('');
  const [abVisibleCount, setAbVisibleCount] = useState<number>(INITIAL_PART_ROWS);
  const [showAllSystems, setShowAllSystems] = useState<boolean>(false);
  const deferredAbQuery = useDeferredValue(abQuery);

  // Ranking state
  const [rankBaseId, setRankBaseId] = useState<string>(() => defaultA);
  const [rankSystem, setRankSystem] = useState<VehicleSystemId | 'ALL'>('ALL');
  const [rankPartQuery, setRankPartQuery] = useState<string>('');
  const deferredRankQuery = useDeferredValue(rankPartQuery);

  // Matrix state (advanced 3rd tab)
  const [pairwiseSystem, setPairwiseSystem] = useState<VehicleSystemId | 'ALL'>('ALL');
  const [hideZeroRows, setHideZeroRows] = useState<boolean>(true);
  const [selectorOpen, setSelectorOpen] = useState<boolean>(false);
  const [unitPickerQuery, setUnitPickerQuery] = useState<string>('');
  const [activePreset, setActivePreset] = useState<CatalogPresetId | 'ALL' | 'CUSTOM'>('PULSAR');

  const initialMatrixIds = useMemo(() => {
    const pulsarIds = getCatalogIdsForPreset(sortedCatalogs, 'PULSAR', lpgCatalogs);
    if (pulsarIds.length >= 2) return pulsarIds;
    return sortedCatalogs.slice(0, Math.min(12, sortedCatalogs.length)).map((c) => c.id);
  }, [sortedCatalogs, lpgCatalogs]);

  const [selectedIds, setSelectedIds] = useState<string[]>(() => initialMatrixIds);
  const [matrixBaseId, setMatrixBaseId] = useState<string>(() => initialMatrixIds[0] || defaultA);

  // Breakdown sheet state (used by Ranking & Matrix)
  const [breakdown, setBreakdown] = useState<BreakdownSelection | null>(null);
  const [breakdownQuery, setBreakdownQuery] = useState<string>('');

  // Keep selected IDs valid if catalog index reloads
  useEffect(() => {
    const validIds = new Set(sortedCatalogs.map((c) => c.id));
    if (!validIds.has(modelAId) && defaultA) setModelAId(defaultA);
    if (!validIds.has(modelBId) && defaultB) setModelBId(defaultB);
    if (!validIds.has(rankBaseId) && defaultA) setRankBaseId(defaultA);
    setSelectedIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      return kept.length >= 2 ? kept : initialMatrixIds;
    });
    if (!validIds.has(matrixBaseId)) {
      setMatrixBaseId(initialMatrixIds[0] || defaultA);
    }
  }, [sortedCatalogs, defaultA, defaultB, initialMatrixIds, modelAId, modelBId, rankBaseId, matrixBaseId]);

  // Reset pagination when Head-to-Head filters change
  useEffect(() => {
    setAbVisibleCount(INITIAL_PART_ROWS);
  }, [modelAId, modelBId, abBucket, abSystem, deferredAbQuery]);

  // Close sheet on Escape
  useEffect(() => {
    if (!breakdown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBreakdown(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [breakdown]);

  const effectiveFuel: FuelFilter = segment === '2R' ? 'ALL' : fuel;

  const compIndex = useMemo(
    () => buildComparisonIndex(index, maps, effectiveFuel),
    [index, maps, effectiveFuel],
  );

  // Ensure A and B stay inside active segment if user switches segment tabs
  const effectiveModelAId = useMemo(() => {
    if (segmentCatalogs.some((c) => c.id === modelAId)) return modelAId;
    return segmentCatalogs[0]?.id || sortedCatalogs[0]?.id || '';
  }, [segmentCatalogs, sortedCatalogs, modelAId]);

  const effectiveModelBId = useMemo(() => {
    if (segmentCatalogs.some((c) => c.id === modelBId) && modelBId !== effectiveModelAId) {
      return modelBId;
    }
    const other = segmentCatalogs.find((c) => c.id !== effectiveModelAId);
    return other?.id || effectiveModelAId;
  }, [segmentCatalogs, modelBId, effectiveModelAId]);

  const effectiveRankBaseId = useMemo(() => {
    if (segmentCatalogs.some((c) => c.id === rankBaseId)) return rankBaseId;
    return segmentCatalogs[0]?.id || sortedCatalogs[0]?.id || '';
  }, [segmentCatalogs, sortedCatalogs, rankBaseId]);

  // Top 5 compatible quick-suggestions for Model A (shown in Cara a Cara)
  const topSuggestionsForA = useMemo(() => {
    if (viewMode !== 'head_to_head' || !effectiveModelAId) return [];
    const candIds = segmentCatalogs.map((c) => c.id);
    return computeCompatibleRanking(compIndex, maps.catalogMap, effectiveModelAId, candIds)
      .filter((r) => r.sharedCount > 0)
      .slice(0, 5);
  }, [viewMode, compIndex, maps.catalogMap, effectiveModelAId, segmentCatalogs]);

  // Mode 1: Head-to-Head computation (only when active)
  const headToHead = useMemo(() => {
    if (viewMode !== 'head_to_head' || !effectiveModelAId || !effectiveModelBId) return null;
    if (effectiveModelAId === effectiveModelBId) return null;
    return computeHeadToHeadComparison(compIndex, effectiveModelAId, effectiveModelBId);
  }, [viewMode, compIndex, effectiveModelAId, effectiveModelBId]);

  const abFilteredItems = useMemo(() => {
    if (!headToHead) return [];
    const source =
      abBucket === 'shared'
        ? headToHead.sharedItems
        : abBucket === 'onlyA'
          ? headToHead.onlyAItems
          : headToHead.onlyBItems;
    return filterHeadToHeadItems(source, abSystem, deferredAbQuery);
  }, [headToHead, abBucket, abSystem, deferredAbQuery]);

  // Mode 2: Compatible Ranking computation (only when active)
  const rankingRows = useMemo(() => {
    if (viewMode !== 'ranking' || !effectiveRankBaseId) return [];
    const candIds = segmentCatalogs.map((c) => c.id);
    return computeCompatibleRanking(compIndex, maps.catalogMap, effectiveRankBaseId, candIds, {
      systemFilter: rankSystem,
      partQuery: deferredRankQuery,
    });
  }, [viewMode, compIndex, maps.catalogMap, effectiveRankBaseId, segmentCatalogs, rankSystem, deferredRankQuery]);

  // Mode 3: Matrix computation (only when active — 0 CPU cost in Cara a Cara & Ranking!)
  const visibleMatrixIds = useMemo(() => {
    if (viewMode !== 'matrix') return [];
    const segAllowed = new Set(segmentCatalogs.map((c) => c.id));
    const filtered = selectedIds.filter((id) => segAllowed.has(id));
    return filtered.length >= 2 ? filtered : segmentCatalogs.slice(0, 12).map((c) => c.id);
  }, [viewMode, segmentCatalogs, selectedIds]);

  const effectiveMatrixBaseId = useMemo(() => {
    if (visibleMatrixIds.includes(matrixBaseId)) return matrixBaseId;
    return visibleMatrixIds[0] || '';
  }, [visibleMatrixIds, matrixBaseId]);

  const matrixTargetIds = useMemo(
    () => visibleMatrixIds.filter((id) => id !== effectiveMatrixBaseId),
    [visibleMatrixIds, effectiveMatrixBaseId],
  );

  const vsBaseMatrix = useMemo(() => {
    if (viewMode !== 'matrix' || matrixSubMode !== 'vs_base' || !effectiveMatrixBaseId) return null;
    return computeVsBaseMatrix(compIndex, effectiveMatrixBaseId, matrixTargetIds);
  }, [viewMode, matrixSubMode, compIndex, effectiveMatrixBaseId, matrixTargetIds]);

  const visibleVsBaseRows = useMemo(() => {
    if (!vsBaseMatrix) return [];
    if (!hideZeroRows) return vsBaseMatrix.rows;
    return vsBaseMatrix.rows.filter(
      (r) => r.baseCount > 0 || r.cells.some((c) => c.sharedCount > 0),
    );
  }, [vsBaseMatrix, hideZeroRows]);

  const pairwiseTruncated = visibleMatrixIds.length > MAX_PAIRWISE_COLUMNS;
  const pairwiseCatalogIds = useMemo(
    () => visibleMatrixIds.slice(0, MAX_PAIRWISE_COLUMNS),
    [visibleMatrixIds],
  );

  const pairwiseMatrix = useMemo(() => {
    if (viewMode !== 'matrix' || matrixSubMode !== 'pairwise' || pairwiseCatalogIds.length < 2) {
      return [];
    }
    return computePairwiseMatrix(compIndex, pairwiseCatalogIds, pairwiseSystem);
  }, [viewMode, matrixSubMode, compIndex, pairwiseCatalogIds, pairwiseSystem]);

  // Breakdown sheet items
  const breakdownItems = useMemo(() => {
    if (!breakdown) return [];
    return getSharedPartsBreakdown(
      compIndex,
      breakdown.catalogAId,
      breakdown.catalogBId,
      breakdown.systemFilter,
    );
  }, [compIndex, breakdown]);

  const filteredBreakdownItems = useMemo(() => {
    const q = breakdownQuery.trim();
    if (!q) return breakdownItems;
    const qCode = normalizePartCode(q);
    const qText = normalizeText(q);
    return breakdownItems.filter(
      (it) =>
        (qCode.length >= 2 && it.code.includes(qCode)) ||
        normalizeText(it.descEs).includes(qText) ||
        normalizeText(it.descEn).includes(qText),
    );
  }, [breakdownItems, breakdownQuery]);

  const filteredPickerCatalogs = useMemo(() => {
    const q = normalizeText(unitPickerQuery);
    if (!q) return sortedCatalogs;
    return sortedCatalogs.filter(
      (c) => normalizeText(c.name).includes(q) || normalizeText(c.segment).includes(q),
    );
  }, [sortedCatalogs, unitPickerQuery]);

  const handleSegmentTab = (nextSeg: SegmentFilter) => {
    onSegmentChange(nextSeg);
    if (nextSeg === '2R') setFuel('ALL');
  };

  const handleApplyPreset = (preset: CatalogPresetId | 'ALL') => {
    setActivePreset(preset);
    if (preset === 'ALL') {
      onSegmentChange('ALL');
      setSelectedIds(sortedCatalogs.map((c) => c.id));
      return;
    }
    const ids = getCatalogIdsForPreset(sortedCatalogs, preset, lpgCatalogs);
    if (
      preset === 'ALL_2R' ||
      preset === 'PULSAR' ||
      preset === 'AVENGER' ||
      preset === 'BOXER' ||
      preset === 'DISCOVER' ||
      preset === 'DOMINAR' ||
      preset === 'PLATINA'
    ) {
      onSegmentChange('2R');
      setFuel('ALL');
    } else if (preset === 'ALL_3R' || preset === 'RE' || preset === 'MAXIMA') {
      onSegmentChange('3R');
    } else if (preset === 'ALL_4R' || preset === 'QUTE') {
      onSegmentChange('4R');
    } else {
      onSegmentChange('ALL');
    }
    setSelectedIds(ids);
    if (ids.length > 0 && !ids.includes(matrixBaseId)) {
      setMatrixBaseId(ids[0]);
    }
  };

  const handleToggleCatalog = (id: string) => {
    setActivePreset('CUSTOM');
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 2) return prev;
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const openBreakdown = (catalogAId: string, catalogBId: string, systemFilter: VehicleSystemId | 'ALL') => {
    setBreakdownQuery('');
    setBreakdown({catalogAId, catalogBId, systemFilter});
  };

  const jumpToHeadToHead = (aId: string, bId: string, sys: VehicleSystemId | 'ALL' = 'ALL', queryText = '') => {
    setModelAId(aId);
    setModelBId(bId);
    setAbBucket('shared');
    setAbSystem(sys);
    setAbQuery(queryText);
    setViewMode('head_to_head');
  };

  const catA = maps.catalogMap.get(effectiveModelAId) || null;
  const catB = maps.catalogMap.get(effectiveModelBId) || null;
  const rankBaseCat = maps.catalogMap.get(effectiveRankBaseId) || null;
  const matrixBaseCat = maps.catalogMap.get(effectiveMatrixBaseId) || null;
  const breakdownCatA = breakdown ? maps.catalogMap.get(breakdown.catalogAId) : null;
  const breakdownCatB = breakdown ? maps.catalogMap.get(breakdown.catalogBId) : null;

  const handleCopyHeadToHead = async () => {
    if (!catA || !catB || abFilteredItems.length === 0) return;
    const bucketLabel =
      abBucket === 'shared'
        ? 'Compartidas'
        : abBucket === 'onlyA'
          ? `Solo en ${getShortCatalogLabel(catA)}`
          : `Solo en ${getShortCatalogLabel(catB)}`;
    const sysLabel = abSystem === 'ALL' ? 'Todos los sistemas' : VEHICLE_SYSTEM_MAP[abSystem].label;
    const text = formatHeadToHeadSummaryText(catA, catB, bucketLabel, sysLabel, abFilteredItems);
    const ok = await copyTextToClipboard(text);
    onNotify?.(ok ? `Comparativa copiada (${abFilteredItems.length} códigos).` : 'No se pudo copiar automáticamente.');
  };

  return (
    <div className="page-container">
      {/* Cabecera compacta + Selector de 3 Modos */}
      <div className="card blue" style={{padding: '13px 14px'}}>
        <div className="sec-head" style={{marginBottom: '10px', alignItems: 'center', flexWrap: 'wrap', gap: '8px'}}>
          <div style={{minWidth: 0, flex: '1 1 220px'}}>
            <h1 className="sec-title" style={{fontSize: '21px'}}>
              Comparar Modelos y Refacciones
            </h1>
            <p style={{margin: '2px 0 0 0', fontSize: '12.5px', color: 'var(--muted)'}}>
              {viewMode === 'head_to_head'
                ? 'Compara 2 modelos cara a cara: qué piezas comparten y cuáles son exclusivas.'
                : viewMode === 'ranking'
                  ? 'Elige una moto y descubre qué modelos comparten más refacciones.'
                  : 'Vista avanzada en matriz por sistemas o cruce por pares.'}
            </p>
          </div>

          <div className="seg-tabs compare-mode-tabs" role="tablist" aria-label="Modo de comparación">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'head_to_head'}
              className={`seg-tab${viewMode === 'head_to_head' ? ' active' : ''}`}
              onClick={() => setViewMode('head_to_head')}
            >
              Cara a Cara
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'ranking'}
              className={`seg-tab${viewMode === 'ranking' ? ' active' : ''}`}
              onClick={() => setViewMode('ranking')}
            >
              Ranking
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'matrix'}
              className={`seg-tab${viewMode === 'matrix' ? ' active' : ''}`}
              onClick={() => setViewMode('matrix')}
            >
              Matriz
            </button>
          </div>
        </div>

        {/* Segmento + Combustible (compacto) */}
        <div className="compare-controls-grid">
          <div className="seg-tabs" role="tablist" aria-label="Filtrar modelos por segmento">
            {(['ALL', '2R', '3R', '4R'] as const).map((seg) => (
              <button
                key={seg}
                type="button"
                role="tab"
                aria-selected={segment === seg}
                className={`seg-tab${segment === seg ? ' active' : ''}`}
                onClick={() => handleSegmentTab(seg)}
              >
                {seg === 'ALL' ? 'Todos' : seg}
              </button>
            ))}
          </div>

          {segment !== '2R' && (
            <div className="chip-scroll compare-fuel-chips">
              {([
                {id: 'ALL', label: 'Todo comb.'},
                {id: 'PET', label: 'PET'},
                {id: 'CNG', label: 'CNG'},
                {id: 'LPG_ONLY', label: 'Solo GLP'},
              ] as const).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip${
                    f.id === 'LPG_ONLY'
                      ? fuel === f.id
                        ? ' active-red'
                        : ' chip-lpg-hint'
                      : fuel === f.id
                        ? ' active'
                        : ''
                  }`}
                  onClick={() => setFuel(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          MODO 1: CARA A CARA (MODELO A vs MODELO B)
         ===================================================================== */}
      {viewMode === 'head_to_head' && (
        <>
          <div className="card" style={{padding: '12px 14px'}}>
            <div className="compare-ab-grid">
              <div className="compare-ab-box">
                <label htmlFor="compareModelA" className="field-lbl" style={{color: 'var(--primary)'}}>
                  Modelo A
                </label>
                <select
                  id="compareModelA"
                  className="sel"
                  value={effectiveModelAId}
                  onChange={(e) => setModelAId(e.target.value)}
                >
                  {segmentCatalogs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.segment} · {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="btn btn-sec compare-swap-btn"
                title="Intercambiar Modelo A y Modelo B"
                aria-label="Intercambiar Modelo A y Modelo B"
                onClick={() => {
                  const prevA = effectiveModelAId;
                  setModelAId(effectiveModelBId);
                  setModelBId(prevA);
                }}
              >
                ⇄
              </button>

              <div className="compare-ab-box">
                <label htmlFor="compareModelB" className="field-lbl">
                  Modelo B
                </label>
                <select
                  id="compareModelB"
                  className="sel"
                  value={effectiveModelBId}
                  onChange={(e) => setModelBId(e.target.value)}
                >
                  {segmentCatalogs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.segment} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {topSuggestionsForA.length > 0 && (
              <div style={{marginTop: '9px'}}>
                <div style={{fontSize: '11px', fontWeight: 700, color: 'var(--muted)', marginBottom: '5px'}}>
                  Más compatibles con {catA ? getShortCatalogLabel(catA) : 'Modelo A'} (toca para comparar):
                </div>
                <div className="chip-scroll" style={{justifyContent: 'flex-start'}}>
                  {topSuggestionsForA.map((s) => (
                    <button
                      key={s.catalogId}
                      type="button"
                      className={`chip${effectiveModelBId === s.catalogId ? ' active' : ''}`}
                      onClick={() => setModelBId(s.catalogId)}
                    >
                      {getShortCatalogLabel(s.catalog)} · {s.pctOfBase}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {!headToHead || !catA || !catB ? (
            <div className="card amber">
              <div className="sec-title" style={{marginBottom: '4px'}}>Selecciona dos modelos distintos</div>
              <p style={{margin: 0, fontSize: '13px', color: 'var(--muted)'}}>
                Elige un Modelo A y un Modelo B diferentes para ver sus piezas compartidas y diferencias.
              </p>
            </div>
          ) : (
            <>
              {/* Resumen visual de 3 tarjetas tocables */}
              <div className="compare-kpi-strip" role="tablist" aria-label="Filtrar por tipo de coincidencia">
                <button
                  type="button"
                  role="tab"
                  aria-selected={abBucket === 'shared'}
                  className={`compare-kpi-btn${abBucket === 'shared' ? ' is-active' : ''}`}
                  onClick={() => setAbBucket('shared')}
                >
                  <span className="compare-kpi-val tabular-nums" style={{color: 'var(--primary)'}}>
                    {headToHead.sharedCount}
                    <small style={{fontSize: '12px', fontWeight: 700, marginLeft: '4px'}}>
                      ({headToHead.pctOfA}%)
                    </small>
                  </span>
                  <span className="compare-kpi-lbl">Compartidas</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={abBucket === 'onlyA'}
                  className={`compare-kpi-btn${abBucket === 'onlyA' ? ' is-active' : ''}`}
                  onClick={() => setAbBucket('onlyA')}
                >
                  <span className="compare-kpi-val tabular-nums">{headToHead.onlyACount}</span>
                  <span className="compare-kpi-lbl">Solo en A ({getShortCatalogLabel(catA)})</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={abBucket === 'onlyB'}
                  className={`compare-kpi-btn${abBucket === 'onlyB' ? ' is-active' : ''}`}
                  onClick={() => setAbBucket('onlyB')}
                >
                  <span className="compare-kpi-val tabular-nums">{headToHead.onlyBCount}</span>
                  <span className="compare-kpi-lbl">Solo en B ({getShortCatalogLabel(catB)})</span>
                </button>
              </div>

              {/* Barras visuales de afinidad por Sistema */}
              {headToHead.bySystem.length > 0 && (
                <section className="card" style={{padding: '11px 13px'}}>
                  <div className="sec-head" style={{marginBottom: '8px'}}>
                    <h2 className="sec-title" style={{fontSize: '15px'}}>
                      Afinidad por Sistema
                    </h2>
                    <div style={{display: 'flex', gap: '6px', alignItems: 'center'}}>
                      {abSystem !== 'ALL' && (
                        <button
                          type="button"
                          className="btn btn-sec btn-sm"
                          style={{minHeight: '28px', padding: '0 8px', fontSize: '11.5px'}}
                          onClick={() => setAbSystem('ALL')}
                        >
                          Ver todos
                        </button>
                      )}
                      {headToHead.bySystem.length > 4 && (
                        <button
                          type="button"
                          className="btn btn-sec btn-sm"
                          style={{minHeight: '28px', padding: '0 8px', fontSize: '11.5px'}}
                          onClick={() => setShowAllSystems((v) => !v)}
                        >
                          {showAllSystems ? 'Compactar' : `Ver ${headToHead.bySystem.length} sistemas`}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="compare-sys-bars">
                    {(showAllSystems ? headToHead.bySystem : headToHead.bySystem.slice(0, 4)).map((st) => {
                      const isSel = abSystem === st.system.id;
                      const barColor =
                        st.pctOfA >= 65
                          ? '#0B5ED7'
                          : st.pctOfA >= 35
                            ? '#0096C7'
                            : '#60A5FA';
                      return (
                        <button
                          key={st.system.id}
                          type="button"
                          className={`compare-sys-bar-btn${isSel ? ' is-selected' : ''}`}
                          onClick={() => setAbSystem(isSel ? 'ALL' : st.system.id)}
                        >
                          <div className="compare-sys-bar-top">
                            <span className="compare-sys-bar-lbl">{st.system.label}</span>
                            <span className="mono tabular-nums compare-sys-bar-num">
                              {st.sharedCount}/{st.countA} ({st.pctOfA}%)
                            </span>
                          </div>
                          <div className="compare-bar-track">
                            <div
                              className="compare-bar-fill"
                              style={{width: `${Math.max(st.sharedCount > 0 ? 4 : 0, st.pctOfA)}%`, background: barColor}}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Listado interactivo y ligero de piezas */}
              <section className="card blue" style={{padding: '12px 14px'}}>
                <div className="sec-head" style={{marginBottom: '8px', flexWrap: 'wrap', gap: '8px'}}>
                  <div>
                    <h2 className="sec-title" style={{fontSize: '16px'}}>
                      {abBucket === 'shared'
                        ? 'Piezas compartidas'
                        : abBucket === 'onlyA'
                          ? `Exclusivas de ${getShortCatalogLabel(catA)}`
                          : `Exclusivas de ${getShortCatalogLabel(catB)}`}
                      {abSystem !== 'ALL' ? ` · ${VEHICLE_SYSTEM_MAP[abSystem].shortLabel}` : ''}
                    </h2>
                    <div className="tabular-nums" style={{fontSize: '12px', color: 'var(--muted)'}}>
                      {abFilteredItems.length} {abFilteredItems.length === 1 ? 'código' : 'códigos'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sec btn-sm"
                    disabled={abFilteredItems.length === 0}
                    onClick={() => void handleCopyHeadToHead()}
                  >
                    Copiar lista
                  </button>
                </div>

                <div style={{marginBottom: '10px'}}>
                  <input
                    type="search"
                    className="inp"
                    style={{minHeight: '40px', fontSize: '13.5px'}}
                    placeholder="Filtrar por código, descripción o sinónimo (ej. balata, reten, cloch)..."
                    value={abQuery}
                    onChange={(e) => setAbQuery(e.target.value)}
                    aria-label="Filtrar lista comparada"
                  />
                </div>

                {abFilteredItems.length === 0 ? (
                  <div className="subcard" style={{textAlign: 'center', fontSize: '13px', color: 'var(--muted)'}}>
                    Sin refacciones con estos filtros. Cambia de sistema o limpia el texto de búsqueda.
                  </div>
                ) : (
                  <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
                    {abFilteredItems.slice(0, abVisibleCount).map((item) => (
                      <article
                        key={`${abBucket}-${item.groupKey}`}
                        className={`breakdown-item${item.lpgOnly ? ' is-lpg' : ''}`}
                      >
                        <div className="breakdown-item-top">
                          <div style={{display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0}}>
                            <span
                              className="mono"
                              style={{
                                fontSize: '15px',
                                fontWeight: 800,
                                color: item.lpgOnly ? 'var(--red-text)' : 'var(--text)',
                              }}
                            >
                              {item.code}
                            </span>
                            <CopyCodeButton code={item.code} onNotify={onNotify} size="sm" />
                            {item.lpgOnly && <span className="badge b-err">Solo GLP</span>}
                            <span className="badge b-neutral">
                              {VEHICLE_SYSTEM_MAP[item.systemId]?.shortLabel || 'Sistema'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sec btn-sm"
                            style={{minHeight: '30px', padding: '2px 9px', fontSize: '11.5px'}}
                            onClick={() => onSearchCode(item.code)}
                          >
                            Ver en todos
                          </button>
                        </div>

                        <div style={{fontSize: '13.5px', fontWeight: 700, marginTop: '3px', color: 'var(--text)'}}>
                          {item.descEs}
                        </div>
                        {item.descEn && item.descEn !== item.descEs && (
                          <div style={{fontSize: '11.5px', color: 'var(--muted)'}}>EN: {item.descEn}</div>
                        )}

                        <div className="compare-occ-actions">
                          {item.occA && (
                            <button
                              type="button"
                              className="btn btn-pri btn-sm"
                              onClick={() => onOpenOccurrence(item.occA!, 'comparar')}
                            >
                              A · Lám. {item.occA.plate.plateNo}
                              {item.occA.entry.figNo ? ` #${item.occA.entry.figNo}` : ''}
                            </button>
                          )}
                          {item.occB && (
                            <button
                              type="button"
                              className={item.occA ? 'btn btn-sec btn-sm' : 'btn btn-pri btn-sm'}
                              onClick={() => onOpenOccurrence(item.occB!, 'comparar')}
                            >
                              B · Lám. {item.occB.plate.plateNo}
                              {item.occB.entry.figNo ? ` #${item.occB.entry.figNo}` : ''}
                            </button>
                          )}
                        </div>
                      </article>
                    ))}

                    {abFilteredItems.length > abVisibleCount && (
                      <button
                        type="button"
                        className="btn btn-sec btn-sm"
                        style={{width: '100%'}}
                        onClick={() => setAbVisibleCount((n) => n + INITIAL_PART_ROWS)}
                      >
                        Mostrar {Math.min(INITIAL_PART_ROWS, abFilteredItems.length - abVisibleCount)} más (restan{' '}
                        {abFilteredItems.length - abVisibleCount})
                      </button>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}

      {/* =====================================================================
          MODO 2: RANKING DE MODELOS COMPATIBLES (ZERO SCROLL HORIZONTAL)
         ===================================================================== */}
      {viewMode === 'ranking' && (
        <>
          <div className="card" style={{padding: '12px 14px'}}>
            <div className="grid-2" style={{gap: '8px', marginBottom: '8px'}}>
              <div>
                <label htmlFor="rankBaseSelect" className="field-lbl" style={{color: 'var(--primary)'}}>
                  Tu modelo base
                </label>
                <select
                  id="rankBaseSelect"
                  className="sel"
                  value={effectiveRankBaseId}
                  onChange={(e) => setRankBaseId(e.target.value)}
                >
                  {segmentCatalogs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.segment} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rankSystemSelect" className="field-lbl">
                  Sistema (opcional)
                </label>
                <select
                  id="rankSystemSelect"
                  className="sel"
                  value={rankSystem}
                  onChange={(e) => setRankSystem(e.target.value as VehicleSystemId | 'ALL')}
                >
                  <option value="ALL">Todos los sistemas</option>
                  {VEHICLE_SYSTEMS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="rankPartInput" className="field-lbl">
                Buscar qué motos comparten una pieza específica (opcional)
              </label>
              <input
                id="rankPartInput"
                type="search"
                className="inp"
                style={{minHeight: '40px', fontSize: '13.5px'}}
                placeholder="Ej. balata, reten, empaque, cloch, 39128321..."
                value={rankPartQuery}
                onChange={(e) => setRankPartQuery(e.target.value)}
              />
            </div>
          </div>

          <section className="card blue" style={{padding: '12px 14px'}}>
            <div className="sec-head" style={{marginBottom: '10px'}}>
              <div>
                <h2 className="sec-title" style={{fontSize: '16px'}}>
                  Modelos más compatibles con {rankBaseCat ? getShortCatalogLabel(rankBaseCat) : 'base'}
                </h2>
                <div style={{fontSize: '12px', color: 'var(--muted)'}}>
                  {rankingRows.length} {rankingRows.length === 1 ? 'modelo evaluado' : 'modelos evaluados'} · ordenados de mayor a menor afinidad
                </div>
              </div>
            </div>

            {rankingRows.length === 0 ? (
              <div className="subcard" style={{textAlign: 'center', fontSize: '13px', color: 'var(--muted)'}}>
                No se encontraron modelos con coincidencias para ese filtro. Prueba quitar la palabra clave o elegir "Todos los sistemas".
              </div>
            ) : (
              <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
                {rankingRows.map((row, idx) => {
                  const barColor =
                    row.pctOfBase >= 60 ? '#0B5ED7' : row.pctOfBase >= 30 ? '#0096C7' : '#60A5FA';
                  return (
                    <div key={row.catalogId} className="compare-rank-card">
                      <div className="compare-rank-top">
                        <div style={{minWidth: 0, flex: '1 1 180px'}}>
                          <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
                            <span className="mono" style={{fontSize: '12px', fontWeight: 800, color: 'var(--muted)'}}>
                              #{idx + 1}
                            </span>
                            <span style={{fontSize: '14.5px', fontWeight: 800, color: 'var(--text)'}}>
                              {row.catalog.name}
                            </span>
                            <span className="badge b-blue">{row.catalog.segment}</span>
                          </div>
                        </div>
                        <div className="mono tabular-nums" style={{textAlign: 'right', flexShrink: 0}}>
                          <div style={{fontSize: '15px', fontWeight: 800, color: 'var(--primary)'}}>
                            {row.pctOfBase}%
                          </div>
                          <div style={{fontSize: '11px', color: 'var(--muted)'}}>
                            {row.sharedCount} de {row.baseCount}
                          </div>
                        </div>
                      </div>

                      <div className="compare-bar-track" style={{margin: '6px 0 8px 0'}}>
                        <div
                          className="compare-bar-fill"
                          style={{width: `${Math.max(row.sharedCount > 0 ? 3 : 0, row.pctOfBase)}%`, background: barColor}}
                        />
                      </div>

                      <div style={{display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
                        <button
                          type="button"
                          className="btn btn-pri btn-sm"
                          style={{flex: 1}}
                          onClick={() =>
                            jumpToHeadToHead(effectiveRankBaseId, row.catalogId, rankSystem, rankPartQuery)
                          }
                        >
                          Comparar Cara a Cara
                        </button>
                        <button
                          type="button"
                          className="btn btn-sec btn-sm"
                          disabled={row.sharedCount === 0}
                          onClick={() => openBreakdown(effectiveRankBaseId, row.catalogId, rankSystem)}
                        >
                          Ver piezas ({row.sharedCount})
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* =====================================================================
          MODO 3: MATRIZ COMPLETA (VISTA AVANZADA OPCIONAL)
         ===================================================================== */}
      {viewMode === 'matrix' && (
        <>
          <div className="card" style={{padding: '12px 14px'}}>
            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '10px'}}>
              <div className="seg-tabs" role="tablist" aria-label="Tipo de matriz">
                <button
                  type="button"
                  role="tab"
                  aria-selected={matrixSubMode === 'vs_base'}
                  className={`seg-tab${matrixSubMode === 'vs_base' ? ' active' : ''}`}
                  onClick={() => setMatrixSubMode('vs_base')}
                >
                  Vs. unidad base
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={matrixSubMode === 'pairwise'}
                  className={`seg-tab${matrixSubMode === 'pairwise' ? ' active' : ''}`}
                  onClick={() => setMatrixSubMode('pairwise')}
                >
                  Por pares
                </button>
              </div>

              <button
                type="button"
                className="btn btn-sec btn-sm"
                aria-expanded={selectorOpen}
                onClick={() => setSelectorOpen((v) => !v)}
              >
                {selectorOpen
                  ? 'Ocultar unidades'
                  : `Elegir unidades (${visibleMatrixIds.length}/${sortedCatalogs.length})`}
              </button>
            </div>

            <div className="chip-scroll" style={{justifyContent: 'flex-start', marginBottom: '10px'}}>
              {PRESET_CHIPS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`chip${activePreset === p.id ? ' active' : ''}`}
                  onClick={() => handleApplyPreset(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="compare-subbar">
              {matrixSubMode === 'vs_base' ? (
                <div className="compare-select-group">
                  <label htmlFor="compareBaseSelect" className="field-lbl" style={{marginBottom: 0, whiteSpace: 'nowrap'}}>
                    Unidad base
                  </label>
                  <select
                    id="compareBaseSelect"
                    className="sel compare-select"
                    value={effectiveMatrixBaseId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setMatrixBaseId(id);
                      if (!selectedIds.includes(id)) {
                        setSelectedIds((prev) => [id, ...prev]);
                      }
                    }}
                  >
                    {sortedCatalogs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.segment} · {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="compare-select-group">
                  <label htmlFor="compareSystemSelect" className="field-lbl" style={{marginBottom: 0, whiteSpace: 'nowrap'}}>
                    Sistema
                  </label>
                  <select
                    id="compareSystemSelect"
                    className="sel compare-select"
                    value={pairwiseSystem}
                    onChange={(e) => setPairwiseSystem(e.target.value as VehicleSystemId | 'ALL')}
                  >
                    <option value="ALL">Todos los sistemas (códigos únicos)</option>
                    {VEHICLE_SYSTEMS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {matrixSubMode === 'vs_base' && (
                <label className="compare-check-inline">
                  <input
                    type="checkbox"
                    className="row-check"
                    checked={hideZeroRows}
                    onChange={(e) => setHideZeroRows(e.target.checked)}
                  />
                  <span>Ocultar sistemas sin piezas</span>
                </label>
              )}
            </div>

            {selectorOpen && (
              <div style={{marginTop: '10px'}}>
                <input
                  type="search"
                  className="inp"
                  style={{minHeight: '36px', fontSize: '13px', marginBottom: '8px'}}
                  placeholder="Filtrar lista de modelos..."
                  value={unitPickerQuery}
                  onChange={(e) => setUnitPickerQuery(e.target.value)}
                />
                <div className="compare-unit-picker" aria-label="Selector de unidades para matriz">
                  {filteredPickerCatalogs.map((cat) => {
                    const checked = selectedIds.includes(cat.id);
                    const sm = SEGMENT_META[cat.segment];
                    return (
                      <label
                        key={cat.id}
                        className={`compare-unit-opt${checked ? ' is-checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          className="row-check"
                          checked={checked}
                          onChange={() => handleToggleCatalog(cat.id)}
                        />
                        <span style={{color: sm.hex, fontWeight: 800, fontSize: '11px'}}>{sm.label}</span>
                        <span className="compare-unit-name">{cat.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {matrixSubMode === 'vs_base' && vsBaseMatrix && matrixBaseCat && (
            <div className="card blue" style={{padding: '12px 14px'}}>
              <div className="sec-head" style={{marginBottom: '8px'}}>
                <div style={{fontSize: '13px', fontWeight: 700, color: 'var(--text)'}}>
                  Base: <span style={{color: SEGMENT_META[matrixBaseCat.segment].hex}}>{matrixBaseCat.segment}</span> · {matrixBaseCat.name}{' '}
                  <span className="tabular-nums" style={{color: 'var(--muted)', fontWeight: 600}}>
                    ({vsBaseMatrix.baseTotalUnique.toLocaleString('es-MX')} códigos)
                  </span>
                </div>
                <div className="compare-legend" aria-label="Leyenda de compatibilidad">
                  <span><i className="heat-dot heat-1" />1–17%</span>
                  <span><i className="heat-dot heat-2" />18–39%</span>
                  <span><i className="heat-dot heat-3" />40–64%</span>
                  <span><i className="heat-dot heat-4" />65%+</span>
                </div>
              </div>

              <div className="cmp-matrix-wrap">
                <table className="cmp-matrix-table" aria-label={`Matriz comparativa frente a ${matrixBaseCat.name}`}>
                  <thead>
                    <tr>
                      <th className="matrix-sticky-col">Sistema principal</th>
                      <th className="matrix-base-col">
                        <span className="matrix-col-seg" style={{color: '#93C5FD'}}>
                          BASE · {matrixBaseCat.segment}
                        </span>
                        <span className="matrix-col-title">{getShortCatalogLabel(matrixBaseCat)}</span>
                      </th>
                      {matrixTargetIds.map((tId) => {
                        const cat = maps.catalogMap.get(tId);
                        if (!cat) return null;
                        return (
                          <th key={tId} title={cat.name}>
                            <span className="matrix-col-seg" style={{color: '#7DD3FC'}}>{cat.segment}</span>
                            <span className="matrix-col-title">{getShortCatalogLabel(cat)}</span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleVsBaseRows.map((row) => (
                      <tr key={row.system.id} className={row.baseCount === 0 ? 'is-empty-sys' : undefined}>
                        <th scope="row" className="matrix-sticky-col matrix-sys-cell" title={row.system.description}>
                          <div className="matrix-sys-name">{row.system.label}</div>
                          <div className="matrix-sys-sub">{row.system.description}</div>
                        </th>
                        <td className="matrix-base-col tabular-nums">
                          <strong>{row.baseCount}</strong>
                        </td>
                        {row.cells.map((cell) => {
                          const heat = getHeatLevel(cell.sharedCount, cell.pctOfBase);
                          return (
                            <td key={cell.catalogId} className="matrix-val-td">
                              <button
                                type="button"
                                className={`matrix-cell-btn heat-${heat}`}
                                disabled={cell.sharedCount === 0}
                                onClick={() => openBreakdown(matrixBaseCat.id, cell.catalogId, row.system.id)}
                              >
                                <span className="matrix-cell-num tabular-nums">{cell.sharedCount}</span>
                                {cell.sharedCount > 0 && row.baseCount > 0 && (
                                  <span className="matrix-cell-pct tabular-nums">{cell.pctOfBase}%</span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" className="matrix-sticky-col">Total único</th>
                      <td className="matrix-base-col tabular-nums">
                        <strong>{vsBaseMatrix.baseTotalUnique}</strong>
                      </td>
                      {matrixTargetIds.map((tId) => {
                        const shared = vsBaseMatrix.totalSharedByTarget[tId] || 0;
                        const pct =
                          vsBaseMatrix.baseTotalUnique > 0
                            ? Math.round((shared / vsBaseMatrix.baseTotalUnique) * 100)
                            : 0;
                        return (
                          <td key={tId} className="matrix-val-td">
                            <button
                              type="button"
                              className={`matrix-cell-btn matrix-total-btn heat-${getHeatLevel(shared, pct)}`}
                              disabled={shared === 0}
                              onClick={() => openBreakdown(matrixBaseCat.id, tId, 'ALL')}
                            >
                              <span className="matrix-cell-num tabular-nums">{shared}</span>
                              {shared > 0 && <span className="matrix-cell-pct tabular-nums">{pct}%</span>}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {matrixSubMode === 'pairwise' && (
            <div className="card blue" style={{padding: '12px 14px'}}>
              <div className="sec-head" style={{marginBottom: '8px'}}>
                <div style={{fontSize: '13px', fontWeight: 700, color: 'var(--text)'}}>
                  Cruce por pares ·{' '}
                  <span style={{color: 'var(--primary)'}}>
                    {pairwiseSystem === 'ALL' ? 'Todos los sistemas' : VEHICLE_SYSTEM_MAP[pairwiseSystem].label}
                  </span>
                </div>
                <div style={{fontSize: '11.5px', color: 'var(--muted)'}}>
                  Diagonal = códigos únicos de cada unidad.
                </div>
              </div>

              {pairwiseTruncated && (
                <div className="subcard" style={{fontSize: '12px', marginBottom: '8px', background: 'var(--amber-bg)', color: 'var(--amber-text)'}}>
                  Mostrando las primeras {MAX_PAIRWISE_COLUMNS} unidades seleccionadas. Usa un preset de familia (Pulsar, Boxer, etc.) para comparar grupos específicos.
                </div>
              )}

              {pairwiseCatalogIds.length < 2 ? (
                <div style={{padding: '14px', textAlign: 'center', fontSize: '13px', color: 'var(--muted)'}}>
                  Selecciona al menos 2 unidades para visualizar el cruce por pares.
                </div>
              ) : (
                <div className="cmp-matrix-wrap">
                  <table className="cmp-matrix-table" aria-label="Matriz por pares">
                    <thead>
                      <tr>
                        <th className="matrix-sticky-col">Unidad</th>
                        {pairwiseCatalogIds.map((colId) => {
                          const cat = maps.catalogMap.get(colId);
                          if (!cat) return null;
                          return (
                            <th key={colId} title={cat.name}>
                              <span className="matrix-col-seg" style={{color: '#7DD3FC'}}>{cat.segment}</span>
                              <span className="matrix-col-title">{getShortCatalogLabel(cat)}</span>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {pairwiseMatrix.map((row, rIdx) => {
                        const rowCat = maps.catalogMap.get(pairwiseCatalogIds[rIdx]);
                        if (!rowCat) return null;
                        return (
                          <tr key={rowCat.id}>
                            <th scope="row" className="matrix-sticky-col matrix-sys-cell" title={rowCat.name}>
                              <div className="matrix-sys-name">{getShortCatalogLabel(rowCat)}</div>
                              <div className="matrix-sys-sub" style={{color: SEGMENT_META[rowCat.segment].hex, fontWeight: 700}}>
                                {rowCat.segment} · {row[rIdx]?.rowCount || 0} cód.
                              </div>
                            </th>
                            {row.map((cell) => {
                              if (cell.isSelf) {
                                return (
                                  <td key={cell.colCatalogId} className="matrix-val-td">
                                    <div className="matrix-cell-self tabular-nums">{cell.sharedCount}</div>
                                  </td>
                                );
                              }
                              const heat = getHeatLevel(cell.sharedCount, cell.pctOfRow);
                              return (
                                <td key={cell.colCatalogId} className="matrix-val-td">
                                  <button
                                    type="button"
                                    className={`matrix-cell-btn heat-${heat}`}
                                    disabled={cell.sharedCount === 0}
                                    onClick={() => openBreakdown(rowCat.id, cell.colCatalogId, pairwiseSystem)}
                                  >
                                    <span className="matrix-cell-num tabular-nums">{cell.sharedCount}</span>
                                    {cell.sharedCount > 0 && (
                                      <span className="matrix-cell-pct tabular-nums">{cell.pctOfRow}%</span>
                                    )}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Desglose modal de piezas compartidas (desde Ranking o Matriz) */}
      {breakdown && breakdownCatA && breakdownCatB && (
        <div
          className="modal-backdrop compare-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Desglose de piezas compartidas"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBreakdown(null);
          }}
        >
          <div className="compare-sheet-card">
            <div className="sheet-handle hide-wide" aria-hidden="true" />
            <div className="compare-sheet-head">
              <div style={{minWidth: 0}}>
                <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '2px'}}>
                  <span className="badge b-info">
                    {breakdown.systemFilter === 'ALL'
                      ? 'Todos los sistemas'
                      : VEHICLE_SYSTEM_MAP[breakdown.systemFilter].label}
                  </span>
                  <span className="badge b-ok tabular-nums">
                    {breakdownItems.length} {breakdownItems.length === 1 ? 'pieza compartida' : 'piezas compartidas'}
                  </span>
                </div>
                <h2 className="head-font" style={{margin: 0, fontSize: '20px', fontWeight: 800, lineHeight: 1.15}}>
                  {getShortCatalogLabel(breakdownCatA)} ↔ {getShortCatalogLabel(breakdownCatB)}
                </h2>
                <div style={{fontSize: '12px', color: 'var(--muted)'}}>
                  {breakdownCatA.name} · {breakdownCatB.name}
                </div>
              </div>

              <div style={{display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
                <button
                  type="button"
                  className="btn btn-pri btn-sm"
                  onClick={() => {
                    const b = breakdown;
                    setBreakdown(null);
                    jumpToHeadToHead(b.catalogAId, b.catalogBId, b.systemFilter);
                  }}
                >
                  Abrir Cara a Cara
                </button>
                <button
                  type="button"
                  className="btn btn-sec btn-sm"
                  aria-label="Cerrar desglose"
                  onClick={() => setBreakdown(null)}
                >
                  Cerrar
                </button>
              </div>
            </div>

            <div style={{padding: '10px 14px', borderBottom: '1px solid var(--border)'}}>
              <input
                type="search"
                className="inp"
                style={{padding: '8px 12px', fontSize: '13.5px'}}
                aria-label="Filtrar piezas compartidas"
                placeholder="Filtrar por código o descripción..."
                value={breakdownQuery}
                onChange={(e) => setBreakdownQuery(e.target.value)}
              />
            </div>

            <div className="compare-sheet-body">
              {filteredBreakdownItems.length === 0 ? (
                <div style={{padding: '20px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px'}}>
                  Ninguna pieza coincide con “{breakdownQuery}”.
                </div>
              ) : (
                filteredBreakdownItems.slice(0, 120).map((item) => (
                  <article key={item.groupKey} className={`breakdown-item${item.lpgOnly ? ' is-lpg' : ''}`}>
                    <div className="breakdown-item-top">
                      <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0}}>
                        <span
                          className="mono"
                          style={{
                            fontSize: '15px',
                            fontWeight: 800,
                            color: item.lpgOnly ? 'var(--red-text)' : 'var(--text)',
                          }}
                        >
                          {item.code}
                        </span>
                        <CopyCodeButton code={item.code} onNotify={onNotify} size="sm" />
                        {item.lpgOnly && <span className="badge b-err">Solo GLP</span>}
                      </div>
                      <button
                        type="button"
                        className="breakdown-link-btn"
                        onClick={() => {
                          setBreakdown(null);
                          onSearchCode(item.code);
                        }}
                      >
                        Buscar en todos →
                      </button>
                    </div>

                    <div style={{fontSize: '13.5px', fontWeight: 700, marginTop: '3px', color: 'var(--text)'}}>
                      {item.descEs}
                    </div>
                    <div style={{fontSize: '11.5px', color: 'var(--muted)'}}>EN: {item.descEn}</div>

                    <div className="breakdown-occ-grid">
                      <div className="breakdown-occ-box">
                        <div className="breakdown-occ-head">
                          <strong>{getShortCatalogLabel(breakdownCatA)}</strong>
                          <span className="mono">{formatQtySummary(item.occA)}</span>
                        </div>
                        <div className="breakdown-occ-plate">
                          Lám. {item.occA.plate.plateNo} · {item.occA.plate.titleEs}
                          {item.occA.entry.figNo ? ` (Globo #${item.occA.entry.figNo})` : ''}
                        </div>
                        <button
                          type="button"
                          className="btn btn-pri btn-sm"
                          style={{width: '100%', marginTop: '6px'}}
                          onClick={() => {
                            setBreakdown(null);
                            onOpenOccurrence(item.occA, 'comparar');
                          }}
                        >
                          Abrir lámina
                        </button>
                      </div>

                      <div className="breakdown-occ-box">
                        <div className="breakdown-occ-head">
                          <strong>{getShortCatalogLabel(breakdownCatB)}</strong>
                          <span className="mono">{formatQtySummary(item.occB)}</span>
                        </div>
                        <div className="breakdown-occ-plate">
                          Lám. {item.occB.plate.plateNo} · {item.occB.plate.titleEs}
                          {item.occB.entry.figNo ? ` (Globo #${item.occB.entry.figNo})` : ''}
                        </div>
                        <button
                          type="button"
                          className="btn btn-sec btn-sm"
                          style={{width: '100%', marginTop: '6px'}}
                          onClick={() => {
                            setBreakdown(null);
                            onOpenOccurrence(item.occB, 'comparar');
                          }}
                        >
                          Abrir lámina
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
