import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {
  AdvisorContact,
  CatalogMeta,
  MarkerShape,
  PartEntry,
  PartSearchGroup,
  PlateInfo,
  PlatePin,
} from '../types/catalog';
import {SEGMENT_META} from '../types/catalog';
import {getCachedDiagramObjectUrl, getPlatePins, savePlatePins} from '../services/catalogStore';
import {renderAnnotatedPlatePng} from '../services/exportAnnotatedPlate';
import {exportImageDataUrlAsPdf} from '../services/exportPdf';
import {
  clampNormalized,
  codesMatch,
  findNextUnpinnedCode,
  formatPinCalloutLabel,
  formatSelectionSummaryText,
  getPinColor,
  removePlatePin,
  toggleSelectedCode,
  upsertPlatePin,
} from '../services/pinHelpers';
import {
  formatPartQtyInline,
  formatQtyColumnLabel,
  getPlateQtyColumns,
  isQtyActive,
  normalizePartCode,
  stripLeadingZeros,
} from '../services/searchLogic';
import {copyTextToClipboard} from '../services/clipboard';
import {CopyCodeButton} from './CopyCodeButton';
import {HdCardModal} from './HdCardModal';

interface PlateViewerProps {
  catalog: CatalogMeta | null;
  plate: PlateInfo | null;
  plateParts: PartEntry[];
  catalogPlates: PlateInfo[];
  highlightCode: string;
  activeGroup: PartSearchGroup | null;
  catalogBaseUrl: string;
  lruMaxMb: number;
  advisor?: AdvisorContact;
  onSelectPlate: (plate: PlateInfo) => void;
  onSelectPartCode: (code: string) => void;
  onExportCard: (entry: PartEntry, diagramUrl: string, pins?: PlatePin[]) => void;
  onAddPartsToFollowUp?: (entries: PartEntry[], catalog: CatalogMeta, plate: PlateInfo) => void;
  activeFollowUpLabel?: string;
  backLabel?: string;
  onBackToCatalogs: () => void;
  onCacheUpdated: () => void;
  onNotify?: (msg: string) => void;
}

export const PlateViewer: React.FC<PlateViewerProps> = ({
  catalog,
  plate,
  plateParts,
  catalogPlates,
  highlightCode,
  activeGroup,
  catalogBaseUrl,
  lruMaxMb,
  advisor,
  onSelectPlate,
  onSelectPartCode,
  onExportCard,
  onAddPartsToFollowUp,
  activeFollowUpLabel,
  backLabel = 'Volver a catálogos',
  onBackToCatalogs,
  onCacheUpdated,
  onNotify,
}) => {
  const [imgUrl, setImgUrl] = useState<string>('');
  const [fromCache, setFromCache] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [imgError, setImgError] = useState<string>('');
  const [tableFilter, setTableFilter] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Multi-selection & diagram callout annotation state
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [pins, setPins] = useState<PlatePin[]>([]);
  const [pinMode, setPinMode] = useState<boolean>(false);
  const [markerShape, setMarkerShape] = useState<MarkerShape>('arrow');
  const [activePinTarget, setActivePinTarget] = useState<string>('');
  const [exportingPlate, setExportingPlate] = useState<boolean>(false);
  const [annotatedPreview, setAnnotatedPreview] = useState<{
    dataUrl: string;
    filename: string;
    title: string;
    plateNo: string | number;
  } | null>(null);

  // Zoom / Pan state
  const [scale, setScale] = useState<number>(1);
  const [offset, setOffset] = useState<{x: number; y: number}>({x: 0, y: 0});
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pinching: boolean;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    pinchStartDist: number;
    pinchStartScale: number;
  }>({
    active: false,
    moved: false,
    pinching: false,
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
    pinchStartDist: 0,
    pinchStartScale: 1,
  });
  const lastTapRef = useRef<{time: number; x: number; y: number}>({time: 0, x: 0, y: 0});
  const pointersRef = useRef<Map<number, {x: number; y: number}>>(new Map());
  const imgWrapRef = useRef<HTMLDivElement | null>(null);
  const viewerStageRef = useRef<HTMLDivElement | null>(null);
  const matchRowRef = useRef<HTMLTableRowElement | null>(null);
  const tableWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  // Reset view & load saved pins when changing plate
  useEffect(() => {
    setScale(1);
    setOffset({x: 0, y: 0});
    setTableFilter('');
    setPinMode(false);
    setIsFullscreen(false);
    setActivePinTarget('');
    setAnnotatedPreview(null);
    const initialNorm = normalizePartCode(highlightCode);
    setSelectedCodes(initialNorm ? [initialNorm] : []);

    if (!plate?.id) {
      setPins([]);
      return;
    }
    let cancelled = false;
    void getPlatePins(plate.id).then((saved) => {
      if (cancelled) return;
      setPins(saved);
      if (saved.length > 0) {
        setSelectedCodes((prev) => {
          const next = [...prev];
          for (const pin of saved) {
            const norm = normalizePartCode(pin.code);
            if (norm && !next.some((c) => codesMatch(c, norm))) {
              next.push(norm);
            }
          }
          return next;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [plate?.id]);

  // Ensure highlightCode pushed from Search is included in selection
  useEffect(() => {
    const norm = normalizePartCode(highlightCode);
    if (!norm) return;
    setSelectedCodes((prev) => (prev.some((c) => codesMatch(c, norm)) ? prev : [...prev, norm]));
  }, [highlightCode]);

  // Load diagram WebP from IndexedDB cache or network
  useEffect(() => {
    if (!plate) return;
    let cancelled = false;
    setLoading(true);
    setImgError('');
    void getCachedDiagramObjectUrl(catalogBaseUrl, plate.imagePath, lruMaxMb)
      .then((res) => {
        if (cancelled) return;
        setImgUrl(res.url);
        setFromCache(res.fromCache);
        onCacheUpdated();
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setImgUrl('');
        setImgError(err?.message || 'No se pudo cargar la lámina WebP.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [plate?.id, catalogBaseUrl, lruMaxMb]);

  useEffect(() => {
    const wrap = tableWrapRef.current;
    const row = matchRowRef.current;
    if (!wrap || !row) return;
    const targetTop = Math.max(0, row.offsetTop - wrap.clientHeight / 2 + row.clientHeight / 2);
    wrap.scrollTo({top: targetTop, behavior: 'smooth'});
  }, [plate?.id, highlightCode]);

  const normHighlight = normalizePartCode(highlightCode);
  const strippedHighlight = stripLeadingZeros(normHighlight);

  const selectedParts = useMemo(() => {
    const out: PartEntry[] = [];
    for (const code of selectedCodes) {
      const found = plateParts.find((p) => codesMatch(p.code, code));
      if (found) out.push(found);
    }
    return out;
  }, [plateParts, selectedCodes]);

  const colorByCode = useMemo(() => {
    const map = new Map<string, string>();
    selectedParts.forEach((p, idx) => {
      map.set(p.code, getPinColor(idx));
    });
    return map;
  }, [selectedParts]);

  // Active entry for single-part Ficha HD export
  const selectedEntry = useMemo(() => {
    if (!plateParts.length) return null;
    if (normHighlight) {
      const exact = plateParts.find(
        (p) => p.code === normHighlight || stripLeadingZeros(p.code) === strippedHighlight,
      );
      if (exact) return exact;
    }
    if (selectedParts.length > 0) return selectedParts[0];
    return plateParts[0];
  }, [plateParts, normHighlight, strippedHighlight, selectedParts]);

  const filteredParts = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    if (!q) return plateParts;
    const qCode = normalizePartCode(q);
    return plateParts.filter(
      (p) =>
        p.figNo.toLowerCase().includes(q) ||
        (qCode && p.code.includes(qCode)) ||
        p.descEs.toLowerCase().includes(q) ||
        p.descEn.toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q),
    );
  }, [plateParts, tableFilter]);

  const allFilteredSelected =
    filteredParts.length > 0 &&
    filteredParts.every((p) => selectedCodes.some((c) => codesMatch(c, p.code)));

  const visiblePins = useMemo(() => {
    if (selectedParts.length === 0) return [];
    return pins.filter((pin) => selectedParts.some((p) => codesMatch(p.code, pin.code)));
  }, [pins, selectedParts]);

  // Ensure activePinTarget stays valid while pinMode is active
  useEffect(() => {
    if (!pinMode) return;
    if (selectedCodes.length === 0) {
      setPinMode(false);
      setActivePinTarget('');
      return;
    }
    if (!activePinTarget || !selectedCodes.some((c) => codesMatch(c, activePinTarget))) {
      const next = findNextUnpinnedCode(selectedCodes, pins) || selectedCodes[0];
      setActivePinTarget(next);
    }
  }, [pinMode, selectedCodes, activePinTarget, pins]);

  const qtyCols = useMemo(
    () => (plate && catalog ? getPlateQtyColumns(plate, catalog) : ['pet', 'cng', 'lpg']),
    [plate, catalog],
  );

  if (!plate || !catalog) {
    return (
      <div className="page-container">
        <div className="card cyan">
          <h1 className="sec-title" style={{marginBottom: '6px'}}>Visor Interactivo de Lámina</h1>
          <p style={{fontSize: '13.5px', color: 'var(--muted)', margin: '0 0 12px 0'}}>
            Selecciona una refacción desde el Buscador Global o elige una lámina desde el Explorador de Catálogos para abrir el diagrama WebP HD.
          </p>
          <button type="button" className="btn btn-pri" onClick={onBackToCatalogs}>
            Ir a Catálogos
          </button>
        </div>
      </div>
    );
  }

  const plateIdx = catalogPlates.findIndex((p) => p.id === plate.id);
  const prevPlate = plateIdx > 0 ? catalogPlates[plateIdx - 1] : null;
  const nextPlate = plateIdx >= 0 && plateIdx < catalogPlates.length - 1 ? catalogPlates[plateIdx + 1] : null;
  const segMeta = SEGMENT_META[catalog.segment];

  const handleToggleCode = (code: string) => {
    const next = toggleSelectedCode(selectedCodes, code);
    setSelectedCodes(next);
    const added = next.length > selectedCodes.length;
    if (added) {
      onSelectPartCode(code);
      if (pinMode) setActivePinTarget(normalizePartCode(code));
    } else if (codesMatch(activePinTarget, code)) {
      const fallback = findNextUnpinnedCode(next, pins) || next[0] || '';
      setActivePinTarget(fallback);
    }
  };

  const handleToggleAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedCodes((prev) =>
        prev.filter((c) => !filteredParts.some((p) => codesMatch(p.code, c))),
      );
      return;
    }
    setSelectedCodes((prev) => {
      const next = [...prev];
      for (const p of filteredParts) {
        if (!next.some((c) => codesMatch(c, p.code))) {
          next.push(normalizePartCode(p.code));
        }
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedCodes([]);
    setPinMode(false);
    setActivePinTarget('');
  };

  const scrollViewerIntoView = () => {
    viewerStageRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
  };

  const handleTogglePinMode = () => {
    if (!pinMode) {
      if (selectedCodes.length === 0 && selectedEntry) {
        const c = normalizePartCode(selectedEntry.code);
        setSelectedCodes([c]);
        setActivePinTarget(c);
      } else {
        const next = findNextUnpinnedCode(selectedCodes, pins) || selectedCodes[0] || '';
        setActivePinTarget(next);
      }
      setPinMode(true);
      requestAnimationFrame(scrollViewerIntoView);
    } else {
      setPinMode(false);
    }
  };

  const handleUpdatePins = (nextPins: PlatePin[]) => {
    setPins(nextPins);
    void savePlatePins(plate.id, nextPins);
  };

  const handleRemoveSinglePin = (code: string) => {
    handleUpdatePins(removePlatePin(pins, code));
  };

  const handleClearVisiblePins = () => {
    const remaining = pins.filter((pin) => !selectedParts.some((p) => codesMatch(p.code, pin.code)));
    handleUpdatePins(remaining);
    onNotify?.('Marcas quitadas de los códigos seleccionados.');
  };

  const handleCopyList = async () => {
    if (selectedParts.length === 0) return;
    const text = formatSelectionSummaryText(catalog.name, plate.plateNo, plate.titleEs, selectedParts);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      onNotify?.(`Copiados ${selectedParts.length} códigos al portapapeles.`);
    } else {
      onNotify?.('No se pudo copiar automáticamente.');
    }
  };

  const handleExportAnnotatedPlate = async (format: 'png' | 'pdf' = 'png') => {
    if (!imgUrl || exportingPlate || selectedParts.length === 0) return;
    setExportingPlate(true);
    try {
      const {dataUrl, filename} = await renderAnnotatedPlatePng({
        catalog,
        plate,
        diagramUrl: imgUrl,
        selectedParts,
        pins,
        colorByCode,
        advisor,
      });
      const title = `${catalog.name} · Lámina ${plate.plateNo} — ${plate.titleEs}`;
      if (format === 'pdf') {
        await exportImageDataUrlAsPdf(dataUrl, filename, title, onNotify);
      } else {
        setAnnotatedPreview({dataUrl, filename, title, plateNo: plate.plateNo});
      }
    } catch (err: any) {
      onNotify?.(`Error al exportar lámina: ${err?.message || 'Canvas'}`);
    } finally {
      setExportingPlate(false);
    }
  };

  const clampOffset = (x: number, y: number, targetScale: number) => {
    const stage = viewerStageRef.current;
    if (!stage || targetScale <= 1) return {x: 0, y: 0};
    const maxX = Math.max(80, (stage.clientWidth * (targetScale - 1)) / 2 + 40);
    const maxY = Math.max(80, (stage.clientHeight * (targetScale - 1)) / 2 + 40);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const adjustZoom = (delta: number) => {
    setScale((prev) => {
      const next = Math.min(4, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next === 1) {
        setOffset({x: 0, y: 0});
      } else {
        setOffset((o) => clampOffset(o.x, o.y, next));
      }
      return next;
    });
  };

  const resetView = () => {
    setScale(1);
    setOffset({x: 0, y: 0});
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragRef.current.active = false;
      dragRef.current.pinching = true;
      dragRef.current.moved = true;
      dragRef.current.pinchStartDist = Math.max(1, dist);
      dragRef.current.pinchStartScale = scale;
      return;
    }

    if (pointersRef.current.size === 1) {
      dragRef.current = {
        // Allow panning whenever zoomed in — even in pinMode (short taps still place pins)
        active: scale > 1,
        moved: false,
        pinching: false,
        startX: e.clientX,
        startY: e.clientY,
        baseX: offset.x,
        baseY: offset.y,
        pinchStartDist: 0,
        pinchStartScale: scale,
      };
      if (dragRef.current.active && !pinMode) {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    }

    if (pointersRef.current.size >= 2 && dragRef.current.pinching) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / Math.max(1, dragRef.current.pinchStartDist);
      const nextScale = Math.min(4, Math.max(1, Number((dragRef.current.pinchStartScale * ratio).toFixed(2))));
      setScale(nextScale);
      if (nextScale === 1) {
        setOffset({x: 0, y: 0});
      } else {
        setOffset((o) => clampOffset(o.x, o.y, nextScale));
      }
      return;
    }

    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 7) {
      dragRef.current.moved = true;
    }
    if (!dragRef.current.active || !dragRef.current.moved) return;
    setOffset(clampOffset(dragRef.current.baseX + dx, dragRef.current.baseY + dy, scale));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasSingleTap =
      pointersRef.current.size === 1 &&
      !dragRef.current.moved &&
      !dragRef.current.pinching &&
      e.pointerType === 'touch';

    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2 && dragRef.current.pinching) {
      dragRef.current.pinching = false;
    }
    if (pointersRef.current.size === 0) {
      dragRef.current.active = false;
    }

    // Reliable double-tap zoom on mobile touch screens (touch-action: none suppresses native dblclick)
    if (wasSingleTap && !pinMode) {
      const now = Date.now();
      const prev = lastTapRef.current;
      const dist = Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
      if (now - prev.time < 300 && dist < 28) {
        lastTapRef.current = {time: 0, x: 0, y: 0};
        scale > 1 ? resetView() : adjustZoom(1.25);
      } else {
        lastTapRef.current = {time: now, x: e.clientX, y: e.clientY};
      }
    }
  };

  const onDiagramClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinMode || dragRef.current.moved || dragRef.current.pinching || !imgWrapRef.current || !activePinTarget) return;
    const targetPart = plateParts.find((p) => codesMatch(p.code, activePinTarget));
    if (!targetPart) return;

    const rect = imgWrapRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = clampNormalized((e.clientX - rect.left) / rect.width);
    const ny = clampNormalized((e.clientY - rect.top) / rect.height);
    const color = colorByCode.get(targetPart.code) || getPinColor(0);

    const nextPin: PlatePin = {
      code: targetPart.code,
      figNo: targetPart.figNo || '',
      x: nx,
      y: ny,
      shape: markerShape,
      color,
    };
    const nextPins = upsertPlatePin(pins, nextPin);
    handleUpdatePins(nextPins);

    // Auto-advance to next unpinned selected code for rapid tagging
    const nextUnpinned = findNextUnpinnedCode(selectedCodes, nextPins, targetPart.code);
    if (nextUnpinned) {
      setActivePinTarget(nextUnpinned);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || scale > 1 || e.deltaY < 0) {
      e.preventDefault();
      adjustZoom(e.deltaY < 0 ? 0.35 : -0.35);
    }
  };

  const activeTargetPart = activePinTarget
    ? plateParts.find((p) => codesMatch(p.code, activePinTarget)) || null
    : null;

  return (
    <div className="page-container">
      {/* Header de lámina */}
      <div className={`card ${segMeta.cardClass}`} style={{marginBottom: '12px'}}>
        <div className="plates-view-head" style={{marginBottom: '8px', justifyContent: 'space-between'}}>
          <button
            type="button"
            className="btn btn-sec btn-sm"
            onClick={onBackToCatalogs}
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
            {backLabel}
          </button>

          <div style={{display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
            <button
              type="button"
              className="btn btn-sec btn-sm"
              disabled={!prevPlate}
              onClick={() => prevPlate && onSelectPlate(prevPlate)}
            >
              Anterior
            </button>
            <button
              type="button"
              className="btn btn-sec btn-sm"
              disabled={!nextPlate}
              onClick={() => nextPlate && onSelectPlate(nextPlate)}
            >
              Siguiente
            </button>
            <button
              type="button"
              className="btn btn-pri btn-sm"
              disabled={!selectedEntry}
              onClick={() => selectedEntry && onExportCard(selectedEntry, imgUrl, pins)}
            >
              Exportar Imagen HD
            </button>
          </div>
        </div>

        <div className="sec-head" style={{marginBottom: 0}}>
          <div style={{minWidth: 0, flex: '1 1 260px'}}>
            <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '2px'}}>
              <span className={`badge ${segMeta.badgeClass}`}>{segMeta.label} · {catalog.name}</span>
              <span className="badge b-neutral tabular-nums">Lámina {plate.plateNo}</span>
              {plate.lpgRedCount ? (
                <span className="badge b-err tabular-nums">Rojo = GLP ({plate.lpgRedCount})</span>
              ) : null}
              {imgUrl && (
                <span style={{fontSize: '11.5px', color: 'var(--muted)'}}>
                  {fromCache ? 'En caché local' : 'WebP HD cargado'}
                </span>
              )}
            </div>
            <h1 className="head-font" style={{margin: 0, fontSize: '23px', fontWeight: 800, lineHeight: 1.15}}>
              {plate.titleEs}
            </h1>
            <div style={{fontSize: '12.5px', color: 'var(--muted)'}}>
              {plate.titleEn} · Pliegos PDF: {plate.pdfSpreadPages.join(', ')}
            </div>
          </div>
        </div>
      </div>

      {/* Stage WebP HD con zoom, paneo y marcadores de flecha/círculo */}
      <div
        ref={viewerStageRef}
        className={`viewer-stage${pinMode ? ' pin-mode-active' : ''}${isFullscreen ? ' is-fullscreen' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onDoubleClick={() => {
          if (pinMode) return;
          scale > 1 ? resetView() : adjustZoom(1);
        }}
        style={{cursor: pinMode ? 'crosshair' : scale > 1 ? 'grab' : 'zoom-in', marginBottom: '12px'}}
        aria-label={`Diagrama interactivo Lámina ${plate.plateNo}`}
      >
        {pinMode && activeTargetPart && (() => {
          const isAlreadyPinned = pins.some((pin) => codesMatch(pin.code, activeTargetPart.code));
          return (
            <div className="pin-mode-banner" onClick={(e) => e.stopPropagation()}>
              <span
                className="pin-color-dot"
                style={{background: colorByCode.get(activeTargetPart.code) || '#DC2626'}}
              />
              <span>
                Toca el número <strong>{activeTargetPart.figNo ? `#${activeTargetPart.figNo}` : activeTargetPart.code}</strong> en la lámina para {isAlreadyPinned ? 'mover' : 'colocar'}{' '}
                {markerShape === 'arrow' ? 'flecha' : 'círculo'}
              </span>
            </div>
          );
        })()}

        {loading && (
          <div className="skeleton" style={{width: '92%', height: '86%'}} aria-label="Cargando diagrama" />
        )}

        {!loading && imgError && (
          <div style={{padding: '24px', textAlign: 'center', color: '#475569', maxWidth: '420px'}}>
            <div style={{fontWeight: 800, fontSize: '15px', marginBottom: '6px'}}>Diagrama no disponible</div>
            <div style={{fontSize: '13px'}}>{imgError}</div>
          </div>
        )}

        {!loading && !imgError && imgUrl && (
          <div
            className="viewer-canvas"
            style={{
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            }}
          >
            <div
              ref={imgWrapRef}
              className="viewer-img-wrap"
              onClick={onDiagramClick}
            >
              <img
                src={imgUrl}
                alt={`Diagrama explosivo Lámina ${plate.plateNo} — ${plate.titleEs}`}
                draggable={false}
                decoding="async"
                referrerPolicy="no-referrer"
              />

              {/* Persistent callout markers anchored to exact image coordinates */}
              {visiblePins.map((pin) => {
                const matchedPart = selectedParts.find((p) => codesMatch(p.code, pin.code));
                const color = colorByCode.get(pin.code) || pin.color || '#DC2626';
                const label = formatPinCalloutLabel({
                  code: matchedPart?.code || pin.code,
                  figNo: pin.figNo || matchedPart?.figNo || '',
                });
                const invScale = 1 / Math.pow(scale, 0.55);
                const pointRight = pin.x < 0.28;
                const pointDown = pin.y < 0.2;
                const flipCircleLeft = pin.x > 0.72;

                return (
                  <div
                    key={`pin-${pin.code}`}
                    className="pin-anchor"
                    style={{
                      left: `${pin.x * 100}%`,
                      top: `${pin.y * 100}%`,
                      transform: `scale(${invScale})`,
                    }}
                  >
                    {pin.shape === 'circle' ? (
                      <div
                        className={`pin-circle-wrap${flipCircleLeft ? ' from-right' : ''}`}
                        title={label}
                      >
                        <span
                          className="pin-ring"
                          style={{borderColor: color, background: `${color}22`}}
                        />
                        <span className="pin-tag" style={{background: color}}>
                          {label}
                          <button
                            type="button"
                            className="pin-tag-x"
                            aria-label={`Quitar marca de ${pin.code}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveSinglePin(pin.code);
                            }}
                          >
                            ×
                          </button>
                        </span>
                      </div>
                    ) : (
                      <div
                        className={`pin-arrow-wrap${pointRight ? ' from-right' : ''}${pointDown ? ' from-bottom' : ''}`}
                        title={`${label} · ${pin.code}`}
                      >
                        <svg
                          width="42"
                          height="38"
                          viewBox="0 0 42 38"
                          className="pin-arrow-svg"
                          aria-hidden="true"
                        >
                          <line
                            x1="4"
                            y1="4"
                            x2="37"
                            y2="33"
                            stroke="#FFFFFF"
                            strokeWidth="6.5"
                            strokeLinecap="round"
                          />
                          <line
                            x1="4"
                            y1="4"
                            x2="37"
                            y2="33"
                            stroke={color}
                            strokeWidth="3.6"
                            strokeLinecap="round"
                          />
                          <polygon
                            points="41,37 29,34 36,25"
                            fill={color}
                            stroke="#FFFFFF"
                            strokeWidth="1.4"
                          />
                        </svg>
                        <span className="pin-tag pin-tag-arrow" style={{background: color}}>
                          {label}
                          <button
                            type="button"
                            className="pin-tag-x"
                            aria-label={`Quitar marca de ${pin.code}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveSinglePin(pin.code);
                            }}
                          >
                            ×
                          </button>
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="viewer-controls" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="viewer-ctrl-btn"
            aria-label="Alejar diagrama"
            onClick={() => adjustZoom(-0.5)}
          >
            −
          </button>
          <span className="viewer-zoom-lbl">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            className="viewer-ctrl-btn"
            aria-label="Acercar diagrama"
            onClick={() => adjustZoom(0.5)}
          >
            +
          </button>
          <button
            type="button"
            className="viewer-ctrl-btn"
            aria-label="Restablecer vista"
            onClick={resetView}
          >
            1:1
          </button>
          <button
            type="button"
            className="viewer-ctrl-btn"
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Ver diagrama en pantalla completa'}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            onClick={() => setIsFullscreen((v) => !v)}
          >
            {isFullscreen ? '✕' : '⛶'}
          </button>
        </div>
      </div>

      {/* Barra de selección múltiple y señaladores */}
      <div className={`card ${selectedParts.length > 0 ? '' : segMeta.cardClass}`} style={{padding: '12px 14px', marginBottom: '12px'}}>
        <div className="sel-toolbar-top">
          <div style={{minWidth: 0, flex: '1 1 260px'}}>
            <div style={{fontSize: '12.5px', fontWeight: 800, color: 'var(--text)'}}>
              {selectedParts.length === 0
                ? 'Selección múltiple'
                : `${selectedParts.length} ${selectedParts.length === 1 ? 'código seleccionado' : 'códigos seleccionados'}`}
              {visiblePins.length > 0 && (
                <span className="tabular-nums" style={{color: 'var(--muted)', fontWeight: 600}}>
                  {' '}· {visiblePins.length} {visiblePins.length === 1 ? 'marca' : 'marcas'} en lámina
                </span>
              )}
            </div>
            <div style={{fontSize: '11.5px', color: 'var(--muted)', marginTop: '1px'}}>
              {selectedParts.length === 0
                ? 'Marca varias casillas en la tabla para agrupar códigos y señalar sus números en el diagrama.'
                : 'Pulsa “Señalar en lámina” y toca cada número en el dibujo para poner flecha o círculo (se guarda en tu dispositivo).'}
            </div>
          </div>

          <div className="sel-toolbar-actions">
            <button
              type="button"
              className={`btn btn-sm ${pinMode ? 'btn-red' : 'btn-pri'}`}
              disabled={!imgUrl}
              onClick={handleTogglePinMode}
            >
              {pinMode ? 'Salir de señalar' : 'Señalar en lámina'}
            </button>

            <div className="marker-shape-toggle" role="group" aria-label="Estilo de señalador">
              <button
                type="button"
                className={`marker-shape-btn${markerShape === 'arrow' ? ' active' : ''}`}
                onClick={() => setMarkerShape('arrow')}
              >
                Flecha
              </button>
              <button
                type="button"
                className={`marker-shape-btn${markerShape === 'circle' ? ' active' : ''}`}
                onClick={() => setMarkerShape('circle')}
              >
                Círculo
              </button>
            </div>

            {selectedParts.length > 0 && (
              <>
                <button
                  type="button"
                  className="btn btn-pri btn-sm"
                  disabled={!imgUrl || exportingPlate}
                  onClick={() => void handleExportAnnotatedPlate('png')}
                >
                  {exportingPlate ? 'Exportando…' : 'Lámina marcada PNG'}
                </button>
                <button
                  type="button"
                  className="btn btn-sec btn-sm"
                  disabled={!imgUrl || exportingPlate}
                  onClick={() => void handleExportAnnotatedPlate('pdf')}
                >
                  Lámina PDF
                </button>
                <button
                  type="button"
                  className="btn btn-sec btn-sm"
                  onClick={() => void handleCopyList()}
                >
                  Copiar lista
                </button>
                {onAddPartsToFollowUp && (
                  <button
                    type="button"
                    className="btn btn-sec btn-sm"
                    onClick={() => onAddPartsToFollowUp(selectedParts, catalog, plate)}
                    title={activeFollowUpLabel ? `Agregar a ${activeFollowUpLabel}` : 'Agregar a seguimiento de cliente'}
                  >
                    + Cliente ({selectedParts.length})
                  </button>
                )}
                {visiblePins.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sec btn-sm"
                    onClick={handleClearVisiblePins}
                  >
                    Quitar marcas
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sec btn-sm"
                  onClick={handleClearSelection}
                >
                  Limpiar
                </button>
              </>
            )}
          </div>
        </div>

        {selectedParts.length > 0 && (
          <div className="sel-chips-row">
            {selectedParts.map((part) => {
              const color = colorByCode.get(part.code) || '#0B5ED7';
              const isPinned = pins.some((pin) => codesMatch(pin.code, part.code));
              const isTarget = pinMode && codesMatch(activePinTarget, part.code);
              return (
                <div
                  key={`sel-${part.code}`}
                  className={`sel-chip${isTarget ? ' is-target' : ''}`}
                  style={{borderColor: isTarget ? color : undefined}}
                >
                  <button
                    type="button"
                    className="sel-chip-main"
                    onClick={() => {
                      onSelectPartCode(part.code);
                      setActivePinTarget(part.code);
                      if (!pinMode) setPinMode(true);
                      requestAnimationFrame(scrollViewerIntoView);
                    }}
                    title="Clic para señalar o mover su flecha/círculo en la lámina"
                  >
                    <span className="pin-color-dot" style={{background: color}} />
                    {part.figNo && <span className="mono sel-chip-fig">#{part.figNo}</span>}
                    <span className="mono sel-chip-code">{part.code}</span>
                    {isPinned && <span className="sel-chip-pin" aria-label="Marcado en lámina">●</span>}
                  </button>
                  <button
                    type="button"
                    className="sel-chip-x"
                    aria-label={`Quitar ${part.code} de la selección`}
                    onClick={() => handleToggleCode(part.code)}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pieza activa seleccionada para exportación rápida */}
      {selectedEntry && (
        <div
          className={`card ${selectedEntry.lpgOnly ? 'red' : 'blue'}`}
          style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', padding: '10px 14px', marginBottom: '12px'}}
        >
          <div style={{minWidth: 0, flex: '1 1 240px'}}>
            <div style={{fontSize: '11px', fontWeight: 700, color: 'var(--muted)'}}>
              Refacción activa para Ficha HD{selectedEntry.figNo ? ` · Globo No. ${selectedEntry.figNo}` : ''}
            </div>
            <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '2px'}}>
              <span className="mono" style={{fontSize: '16px', fontWeight: 800, color: selectedEntry.lpgOnly ? 'var(--red-text)' : 'var(--text)'}}>
                {selectedEntry.code}
              </span>
              {selectedEntry.lpgOnly && <span className="badge b-err">Solo GLP</span>}
              {activeGroup && activeGroup.code === selectedEntry.code && activeGroup.replacedBy.length > 0 && (
                <span className="badge b-purple">Tiene reemplazo</span>
              )}
              {activeGroup && activeGroup.code === selectedEntry.code && activeGroup.inKits.length > 0 && (
                <span className="badge b-warn">En kit</span>
              )}
            </div>
            <div style={{fontSize: '13px', fontWeight: 600, marginTop: '1px'}}>
              {selectedEntry.descEs} <span style={{color: 'var(--muted)', fontWeight: 500}}>· {selectedEntry.descEn}</span>
            </div>
          </div>

          <div style={{display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
            {onAddPartsToFollowUp && (
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={() => onAddPartsToFollowUp([selectedEntry], catalog, plate)}
                title={activeFollowUpLabel ? `Agregar a ${activeFollowUpLabel}` : 'Agregar a seguimiento de cliente'}
              >
                + Cliente
              </button>
            )}
            <button
              type="button"
              className="btn btn-pri btn-sm"
              onClick={() => onExportCard(selectedEntry, imgUrl, pins)}
            >
              Generar Ficha HD
            </button>
          </div>
        </div>
      )}

      {/* Tabla bilingüe interactiva (escritorio) + Tarjetas táctiles (móvil) */}
      <section aria-label="Lista de piezas de la lámina">
        <div className="sec-head" style={{marginBottom: '8px'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
            <h2 className="sec-title">Despiece bilingüe ({plateParts.length} filas)</h2>
            <button
              type="button"
              className="btn btn-sec btn-sm hide-wide"
              style={{minHeight: '32px', padding: '3px 9px', fontSize: '11.5px'}}
              onClick={handleToggleAllFiltered}
            >
              {allFilteredSelected ? 'Quitar todas' : 'Marcar todas'}
            </button>
          </div>
          <div style={{width: '240px', maxWidth: '100%'}}>
            <input
              type="search"
              className="inp"
              style={{padding: '7px 10px', fontSize: '13px'}}
              placeholder="Filtrar en esta lámina..."
              aria-label="Filtrar filas de la lámina"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
            />
          </div>
        </div>

        <div ref={tableWrapRef} className="tbl-wrap cmp-desktop-only" style={{maxHeight: '520px', overflowY: 'auto'}}>
          <table className="md-table">
            <thead>
              <tr>
                <th style={{width: '38px', textAlign: 'center'}}>
                  <input
                    type="checkbox"
                    className="row-check"
                    checked={allFilteredSelected}
                    aria-label="Seleccionar o quitar todas las filas visibles"
                    onChange={handleToggleAllFiltered}
                  />
                </th>
                <th>No.</th>
                <th>No. Parte</th>
                <th>Descripción (ES) / Description (EN)</th>
                {qtyCols.map((col) => (
                  <th key={col} style={{textAlign: 'center'}}>
                    {formatQtyColumnLabel(col)}
                  </th>
                ))}
                <th>Notas</th>
              </tr>
            </thead>
            <tbody>
              {filteredParts.map((part, idx) => {
                const isSelected = selectedCodes.some((c) => codesMatch(c, part.code));
                const isMatch =
                  Boolean(normHighlight) &&
                  (part.code === normHighlight || stripLeadingZeros(part.code) === strippedHighlight);
                const rowColor = colorByCode.get(part.code);

                return (
                  <tr
                    key={`${part.code}-${part.figNo}-${idx}`}
                    ref={isMatch && idx === filteredParts.findIndex((p) => p.code === part.code) ? matchRowRef : undefined}
                    className={`${isSelected ? 'is-selected' : ''} ${isMatch ? 'is-match' : ''} ${part.lpgOnly ? 'is-lpg' : ''}`.trim()}
                    onClick={() => handleToggleCode(part.code)}
                  >
                    <td style={{textAlign: 'center'}} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="row-check"
                        checked={isSelected}
                        aria-label={`Seleccionar código ${part.code}`}
                        onChange={() => handleToggleCode(part.code)}
                        style={rowColor ? {accentColor: rowColor} : undefined}
                      />
                    </td>
                    <td className="mono tabular-nums" style={{fontWeight: 700, whiteSpace: 'nowrap'}}>
                      {isSelected && rowColor ? (
                        <span className="fig-selected-badge" style={{background: rowColor}}>
                          {part.figNo || '—'}
                        </span>
                      ) : (
                        part.figNo || '—'
                      )}
                    </td>
                    <td className="mono code-cell" style={{fontWeight: 800, whiteSpace: 'nowrap'}}>
                      <div className="code-copy-cell">
                        <span>{part.code}</span>
                        <CopyCodeButton code={part.code} onNotify={onNotify} size="xs" />
                      </div>
                    </td>
                    <td>
                      <div style={{fontWeight: 600, color: 'var(--text)'}}>{part.descEs}</div>
                      <div style={{fontSize: '11.5px', color: 'var(--muted)'}}>{part.descEn}</div>
                    </td>
                    {qtyCols.map((col) => {
                      const val = part.qty?.[col];
                      return (
                        <td
                          key={col}
                          className={`tabular-nums${col === 'lpg' ? ' lpg-cell' : ''}`}
                          style={{textAlign: 'center'}}
                        >
                          {isQtyActive(val) ? val : '—'}
                        </td>
                      );
                    })}
                    <td style={{fontSize: '11.5px', color: 'var(--muted)', maxWidth: '170px'}}>
                      {part.notes || ''}
                    </td>
                  </tr>
                );
              })}
              {filteredParts.length === 0 && (
                <tr>
                  <td colSpan={5 + qtyCols.length} style={{textAlign: 'center', padding: '18px', color: 'var(--muted)'}}>
                    Ninguna fila coincide con “{tableFilter}”.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Vista móvil en tarjetas sin scroll horizontal ni vertical atrapado */}
        <div className="cmp-mobile-only">
          {filteredParts.length === 0 ? (
            <div className="card amber" style={{textAlign: 'center', fontSize: '13px', color: 'var(--muted)'}}>
              Ninguna fila coincide con “{tableFilter}”.
            </div>
          ) : (
            filteredParts.map((part, idx) => {
              const isSelected = selectedCodes.some((c) => codesMatch(c, part.code));
              const isMatch =
                Boolean(normHighlight) &&
                (part.code === normHighlight || stripLeadingZeros(part.code) === strippedHighlight);
              const rowColor = colorByCode.get(part.code);
              const qtyText = formatPartQtyInline(part);

              return (
                <div
                  key={`m-part-${part.code}-${part.figNo}-${idx}`}
                  className={`pv-part-card${isSelected ? ' is-selected' : ''}${isMatch ? ' is-match' : ''}${part.lpgOnly ? ' is-lpg' : ''}`}
                  onClick={() => handleToggleCode(part.code)}
                >
                  <div className="pv-part-top">
                    <div style={{display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexWrap: 'wrap'}}>
                      <input
                        type="checkbox"
                        className="row-check"
                        checked={isSelected}
                        aria-label={`Seleccionar código ${part.code}`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => handleToggleCode(part.code)}
                        style={rowColor ? {accentColor: rowColor} : undefined}
                      />
                      {isSelected && rowColor ? (
                        <span className="fig-selected-badge mono" style={{background: rowColor}}>
                          #{part.figNo || '—'}
                        </span>
                      ) : (
                        <span className="badge b-neutral mono tabular-nums">
                          #{part.figNo || '—'}
                        </span>
                      )}
                      <span
                        className="mono"
                        style={{
                          fontSize: '15px',
                          fontWeight: 800,
                          color: part.lpgOnly ? 'var(--red-text)' : 'var(--text)',
                        }}
                      >
                        {part.code}
                      </span>
                      <CopyCodeButton code={part.code} onNotify={onNotify} size="xs" />
                      {part.lpgOnly && <span className="badge b-err">GLP</span>}
                    </div>
                  </div>

                  <div style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--text)', lineHeight: 1.25}}>
                    {part.descEs}
                  </div>
                  <div style={{fontSize: '11.5px', color: 'var(--muted)'}}>
                    {part.descEn}
                  </div>

                  <div className="pv-part-foot">
                    <div className="mono tabular-nums" style={{fontSize: '11.5px', fontWeight: 700, color: part.lpgOnly ? 'var(--red-text)' : 'var(--muted)'}}>
                      {qtyText || '—'}
                      {part.notes ? ` · ${part.notes}` : ''}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sec btn-sm"
                      style={{minHeight: '32px', padding: '3px 10px', fontSize: '11.5px'}}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPartCode(part.code);
                        onExportCard(part, imgUrl, pins);
                      }}
                    >
                      Ficha HD
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {annotatedPreview && (
        <HdCardModal
          dataUrl={annotatedPreview.dataUrl}
          filename={annotatedPreview.filename}
          partCode={`Lámina ${annotatedPreview.plateNo}`}
          heading={`Lámina marcada · Lámina ${annotatedPreview.plateNo}`}
          subtitle="Comparte mediante el menú nativo o descarga la imagen PNG HD o PDF"
          shareLabel="Compartir"
          shareTitle={annotatedPreview.title}
          downloadLabel="Descargar PNG"
          pdfTitle={annotatedPreview.title}
          imageAlt={`Vista previa de ${annotatedPreview.title}`}
          shareFallbackMsg={`Lámina descargada: ${annotatedPreview.filename}`}
          shareErrorMsg="No se pudo compartir la lámina en este dispositivo."
          onClose={() => setAnnotatedPreview(null)}
          notify={(msg) => onNotify?.(msg)}
        />
      )}
    </div>
  );
};
