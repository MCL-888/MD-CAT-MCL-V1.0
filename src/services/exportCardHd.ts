import {Capacitor} from '@capacitor/core';
import {Directory, Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import type {
  AdvisorContact,
  CatalogMeta,
  KitDefinition,
  PartEntry,
  PartReplacement,
  PartSearchGroup,
  PlateInfo,
  PlatePin,
} from '../types/catalog';
import {SEGMENT_META, TONE_HEX} from '../types/catalog';
import {hasAdvisorContactInfo} from './appSettings';
import {getPartQtyEntries, isQtyActive} from './searchLogic';
import {codesMatch, formatDiagramPartBadge} from './pinHelpers';
import {drawPinMarkerOnCanvas} from './drawPinCanvas';

export interface TechnicalCardPayload {
  entry: PartEntry;
  catalog: CatalogMeta;
  plate: PlateInfo;
  group?: PartSearchGroup | null;
  diagramUrl: string;
  pins?: PlatePin[];
  advisor?: AdvisorContact;
}

const FONT_HEAD = '"Barlow Semi Condensed", "Segoe UI", Arial, sans-serif';
const FONT_BODY = '"Barlow", "Segoe UI", Arial, sans-serif';
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

async function waitForFontsReady(timeoutMs = 1200): Promise<void> {
  try {
    if (typeof document === 'undefined' || !document.fonts?.ready) return;
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    // non-fatal
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | [number, number, number, number],
) {
  const [tl, tr, br, bl] = Array.isArray(r) ? r : [r, r, r, r];
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  const raw = String(text || '').trim();
  if (!raw || maxW <= 20) return '';
  if (ctx.measureText(raw).width <= maxW) return raw;
  const ell = '…';
  let lo = 0;
  let hi = raw.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(raw.slice(0, mid) + ell).width <= maxW) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? raw.slice(0, lo).trimEnd() + ell : ell;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return [''];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function sanitizeFile(str: string): string {
  return (
    String(str || 'Ficha_Refaccion_MD')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_\-]+/g, '_')
      .slice(0, 90) || 'Ficha_Refaccion_MD'
  );
}

/**
 * Renderiza una Ficha Técnica HD en Canvas 2D de 2000 px de ancho real (ideal para compartir en HD).
 */
export async function renderTechnicalCardPng(
  payload: TechnicalCardPayload,
): Promise<{dataUrl: string; filename: string}> {
  const {entry, catalog, plate, group, diagramUrl, pins, advisor} = payload;
  const [img] = await Promise.all([loadImage(diagramUrl), waitForFontsReady()]);

  const W = 1000;
  const SCALE = 2; // 2000 px reales de ancho
  const OUTER = 28;
  const CARD_X = OUTER;
  const CARD_W = W - OUTER * 2; // 944
  const PAD = 28;
  const IX = CARD_X + PAD; // 56
  const IW = CARD_W - PAD * 2; // 888

  const segMeta = SEGMENT_META[catalog.segment];
  const is2R = catalog.segment === '2R';
  const isLpgOnly = Boolean(entry.lpgOnly || group?.fuels.lpgOnly);
  const showAdvisor = hasAdvisorContactInfo(advisor);

  // Dynamic Blue (2R) vs Green (3R/4R) Canvas palette
  const PAL = is2R
    ? {
        bg: '#EEF2F7',
        border: '#CBD5E1',
        headerBg: '#091E3A',
        badgeGradA: '#0B5ED7',
        badgeGradB: '#00B4D8',
        brandSub: '#7DD3FC',
        headerSub: '#DBEAFE',
        pillBorder: 'rgba(125,211,252,0.45)',
        pillText: '#E0F2FE',
        specBg: '#F6F8FB',
        text: '#10223B',
        muted: '#5A6E89',
        chipOffBg: '#E2E8F0',
        advisorBg: '#EFF6FF',
        advisorBorder: '#93C5FD',
        advisorAccent: '#0B5ED7',
        shadow: 'rgba(9, 30, 58, 0.14)',
      }
    : {
        bg: '#F1F6F3',
        border: '#CBE0D4',
        headerBg: '#0A2E20',
        badgeGradA: '#15803D',
        badgeGradB: '#10B981',
        brandSub: '#34D399',
        headerSub: '#D1FAE5',
        pillBorder: 'rgba(110,231,183,0.45)',
        pillText: '#DCFCE7',
        specBg: '#F6FAF7',
        text: '#0F261C',
        muted: '#4B6B5B',
        chipOffBg: '#E4EFE8',
        advisorBg: '#ECFDF5',
        advisorBorder: '#86EFAC',
        advisorAccent: '#15803D',
        shadow: 'rgba(10, 46, 32, 0.14)',
      };

  const mCanvas = document.createElement('canvas');
  mCanvas.width = W;
  mCanvas.height = 100;
  const mctx = mCanvas.getContext('2d')!;

  // Diagram frame height (preserving real aspect ratio)
  const rawRatio = img && img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.56;
  const diagFrameH = Math.round(Math.min(540, Math.max(300, IW * rawRatio)));

  // Descriptions
  mctx.font = `700 22px ${FONT_BODY}`;
  const esLines = wrapText(mctx, entry.descEs || entry.descEn, IW - 220);
  mctx.font = `500 15px ${FONT_BODY}`;
  const enLines = wrapText(mctx, `EN: ${entry.descEn || entry.descEs}`, IW - 220);

  // Build quantity chips dynamically (PET/CNG/LPG for 3R/4R, model columns for 2R)
  const qtyChips: {label: string; active: boolean; bg: string; fg: string}[] = is2R
    ? getPartQtyEntries(entry).slice(0, 4).map((q) => ({
        label: `${q.label}: ${q.value}`,
        active: q.active,
        bg: '#DBEAFE',
        fg: '#0847A6',
      }))
    : [
        {
          label: `PET: ${isQtyActive(entry.qty.pet) ? entry.qty.pet : '—'}`,
          active: isQtyActive(entry.qty.pet),
          bg: '#CCFBF1',
          fg: '#0F766E',
        },
        {
          label: `CNG: ${isQtyActive(entry.qty.cng) ? entry.qty.cng : '—'}`,
          active: isQtyActive(entry.qty.cng),
          bg: '#DCFCE7',
          fg: '#15803D',
        },
        {
          label: `LPG: ${isQtyActive(entry.qty.lpg) ? entry.qty.lpg : '—'}`,
          active: isQtyActive(entry.qty.lpg),
          bg: isLpgOnly ? '#FEE2E2' : '#EDE9FE',
          fg: isLpgOnly ? '#DC2626' : '#6D28D9',
        },
      ];
  if (is2R && qtyChips.length === 0) {
    qtyChips.push({label: 'Cant.: —', active: false, bg: '#DBEAFE', fg: '#0847A6'});
  }

  const chipsHeight = 32 + qtyChips.length * 29 + 10;
  const specBoxH = Math.max(118, chipsHeight, 46 + esLines.length * 26 + enLines.length * 20 + 28);

  // Compatibility block
  const compatList = group?.occurrences || [{entry, catalog, plate}];
  const compatRows = compatList.slice(0, 6);
  const compatH = 44 + compatRows.length * 26 + (compatList.length > 6 ? 22 : 0);

  // Replacements block
  const reps: {dir: string; item: PartReplacement}[] = [
    ...(group?.replacedBy || []).map((item) => ({dir: 'REEMPLAZADO POR', item})),
    ...(group?.replaces || []).map((item) => ({dir: 'SUSTITUYE A', item})),
  ].slice(0, 5);
  const repH = reps.length ? 42 + reps.length * 30 : 0;

  // Kits block
  const kits: KitDefinition[] = [];
  if (group?.asKit) kits.push(group.asKit);
  if (group?.inKits?.length) {
    for (const k of group.inKits) {
      if (!kits.some((x) => x.kitCode === k.kitCode)) kits.push(k);
    }
  }
  const visibleKits = kits.slice(0, 4);
  const kitH = visibleKits.length ? 42 + visibleKits.length * 30 : 0;

  // Notes
  mctx.font = `600 13px ${FONT_BODY}`;
  const noteText = entry.notes ? `Nota técnica: ${entry.notes}` : '';
  const noteLines = noteText ? wrapText(mctx, noteText, IW - 28) : [];
  const noteH = noteLines.length ? noteLines.length * 18 + 20 : 0;

  // Advisor contact block
  const advisorH = showAdvisor ? 64 : 0;

  const headerH = 112;
  const footerH = 48;
  let innerCursor = headerH + 20 + diagFrameH + 16 + specBoxH + 14 + compatH + 14;
  if (repH) innerCursor += repH + 14;
  if (kitH) innerCursor += kitH + 14;
  if (noteH) innerCursor += noteH + 12;
  if (advisorH) innerCursor += advisorH + 12;
  const cardH = innerCursor + footerH;
  const totalH = OUTER * 2 + cardH;

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = totalH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  // Background
  ctx.fillStyle = PAL.bg;
  ctx.fillRect(0, 0, W, totalH);

  // Main Card
  ctx.save();
  ctx.shadowColor = PAL.shadow;
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, CARD_X, OUTER, CARD_W, cardH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  roundRect(ctx, CARD_X, OUTER, CARD_W, cardH, 20);
  ctx.strokeStyle = PAL.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // --- Header (Blue for 2R, Forest Green for 3R/4R) ---
  const top = OUTER;
  roundRect(ctx, CARD_X, top, CARD_W, headerH, [20, 20, 0, 0]);
  ctx.fillStyle = PAL.headerBg;
  ctx.fill();

  const grad = ctx.createLinearGradient(IX, top + 24, IX + 58, top + 82);
  grad.addColorStop(0, PAL.badgeGradA);
  grad.addColorStop(1, PAL.badgeGradB);
  roundRect(ctx, IX, top + 26, 58, 58, 14);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 26px ${FONT_HEAD}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MD', IX + 29, top + 56);

  // Right segment & date pills (measure first so header subtitle never collides)
  const segText = `${segMeta.label} · ${segMeta.fullLabel.toUpperCase()}`;
  ctx.font = `800 12px ${FONT_BODY}`;
  const sw = Math.max(120, ctx.measureText(segText).width + 26);
  const sx = CARD_X + CARD_W - PAD - sw;

  const dateStr = new Date().toLocaleDateString('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  ctx.font = `700 12px ${FONT_BODY}`;
  const dw = Math.max(118, ctx.measureText(dateStr).width + 24);
  const dx = CARD_X + CARD_W - PAD - dw;

  const rightPillStart = Math.min(sx, dx);
  const headerTextMaxW = Math.max(240, rightPillStart - (IX + 74) - 16);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PAL.brandSub;
  ctx.font = `800 12px ${FONT_BODY}`;
  ctx.fillText('REFACCIONES MD  ·  MD CATÁLOGOS', IX + 74, top + 34);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 27px ${FONT_HEAD}`;
  ctx.fillText('FICHA TÉCNICA DE REFACCIÓN', IX + 74, top + 64);

  ctx.fillStyle = PAL.headerSub;
  ctx.font = `500 14px ${FONT_BODY}`;
  const headerSub = truncateText(
    ctx,
    `${catalog.name}  ·  Lámina ${plate.plateNo} — ${plate.titleEs}`,
    headerTextMaxW,
  );
  ctx.fillText(headerSub, IX + 74, top + 88);

  // Draw right pills
  roundRect(ctx, sx, top + 24, sw, 28, 14);
  ctx.fillStyle = segMeta.hex;
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 12px ${FONT_BODY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(segText, sx + sw / 2, top + 38.5);

  roundRect(ctx, dx, top + 60, dw, 26, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();
  ctx.strokeStyle = PAL.pillBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = PAL.pillText;
  ctx.font = `700 12px ${FONT_BODY}`;
  ctx.fillText(dateStr, dx + dw / 2, top + 73.5);
  ctx.textBaseline = 'alphabetic';

  let y = top + headerH + 20;

  // --- Diagram Frame (pure white background) ---
  roundRect(ctx, IX, y, IW, diagFrameH, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = PAL.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (img && img.naturalWidth > 0) {
    const innerPad = 10;
    const availW = IW - innerPad * 2;
    const availH = diagFrameH - innerPad * 2;
    const scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
    const dwImg = img.naturalWidth * scale;
    const dhImg = img.naturalHeight * scale;
    const imgX = IX + (IW - dwImg) / 2;
    const imgY = y + (diagFrameH - dhImg) / 2;
    ctx.drawImage(img, imgX, imgY, dwImg, dhImg);
    if (pins && pins.length > 0) {
      const matchingPin = pins.find((p) => codesMatch(p.code, entry.code));
      if (matchingPin) {
        drawPinMarkerOnCanvas(ctx, {
          pin: {
            ...matchingPin,
            code: entry.code || matchingPin.code,
            figNo: matchingPin.figNo || entry.figNo || '',
          },
          drawX: imgX,
          drawY: imgY,
          drawW: dwImg,
          drawH: dhImg,
          color: matchingPin.color || (isLpgOnly ? TONE_HEX.red : segMeta.hex),
          scale: 0.9,
        });
      }
    }
  } else {
    ctx.fillStyle = PAL.muted;
    ctx.font = `600 16px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.fillText('Diagrama no disponible sin conexión', IX + IW / 2, y + diagFrameH / 2);
  }

  // Always show balloon reference + part number pill directly on the diagram corner
  const diagramBadge = formatDiagramPartBadge(entry);
  if (diagramBadge) {
    ctx.font = `800 13px ${FONT_MONO}`;
    const maxBadgeW = IW - 28;
    const fw = Math.min(maxBadgeW, ctx.measureText(diagramBadge).width + 26);
    roundRect(ctx, IX + 14, y + 14, fw, 32, 16);
    ctx.fillStyle = isLpgOnly ? TONE_HEX.red : PAL.headerBg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(diagramBadge, IX + 14 + fw / 2, y + 30.5, fw - 16);
    ctx.textBaseline = 'alphabetic';
  }
  y += diagFrameH + 16;

  // --- Spec Hero Block ---
  roundRect(ctx, IX, y, IW, specBoxH, 14);
  ctx.fillStyle = isLpgOnly ? '#FEF2F2' : PAL.specBg;
  ctx.fill();
  ctx.strokeStyle = isLpgOnly ? '#FCA5A5' : PAL.border;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  roundRect(ctx, IX, y, 7, specBoxH, [14, 0, 0, 14]);
  ctx.fillStyle = isLpgOnly ? TONE_HEX.red : segMeta.hex;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = PAL.muted;
  ctx.font = `800 11px ${FONT_BODY}`;
  ctx.fillText('CÓDIGO DE PIEZA', IX + 22, y + 22);

  ctx.fillStyle = isLpgOnly ? TONE_HEX.red : PAL.headerBg;
  ctx.font = `800 31px ${FONT_MONO}`;
  ctx.fillText(entry.code, IX + 22, y + 54);

  let dy = y + 80;
  ctx.fillStyle = PAL.text;
  ctx.font = `700 20px ${FONT_BODY}`;
  for (const ln of esLines) {
    ctx.fillText(ln, IX + 22, dy);
    dy += 25;
  }
  ctx.fillStyle = PAL.muted;
  ctx.font = `500 14.5px ${FONT_BODY}`;
  for (const ln of enLines) {
    ctx.fillText(ln, IX + 22, dy - 2);
    dy += 19;
  }

  // Right side: Dynamic quantity / fuel chips
  const fxRight = IX + IW - 22;
  ctx.textAlign = 'right';
  ctx.fillStyle = PAL.muted;
  ctx.font = `800 10.5px ${FONT_BODY}`;
  ctx.fillText(is2R ? 'CANTIDAD / VERSIÓN' : 'COMBUSTIBLE / CANT.', fxRight, y + 22);

  let fy = y + 32;
  for (const fl of qtyChips) {
    ctx.font = `800 12px ${FONT_BODY}`;
    const chipW = Math.max(92, ctx.measureText(fl.label).width + 20);
    roundRect(ctx, fxRight - chipW, fy, chipW, 24, 12);
    ctx.fillStyle = fl.active ? fl.bg : PAL.chipOffBg;
    ctx.fill();
    ctx.fillStyle = fl.active ? fl.fg : PAL.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fl.label, fxRight - chipW / 2, fy + 12.5);
    ctx.textBaseline = 'alphabetic';
    fy += 29;
  }

  y += specBoxH + 14;

  // --- Compatibility Block ---
  roundRect(ctx, IX, y, IW, compatH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = PAL.border;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  roundRect(ctx, IX, y, IW, 34, [12, 12, 0, 0]);
  ctx.fillStyle = PAL.headerBg;
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 12px ${FONT_BODY}`;
  const segParts = group
    ? (['2R', '3R', '4R'] as const)
        .filter((s) => group.segmentCounts[s] > 0)
        .map((s) => `${s}: ${group.segmentCounts[s]}`)
    : [];
  const segBadgeSuffix = segParts.length > 0 ? `  ·  ${segParts.join(' · ')}` : '';
  const compatHeader = `COMPATIBILIDAD EN CATÁLOGOS (${group ? group.catalogCount : 1} ${group && group.catalogCount === 1 ? 'CATÁLOGO' : group ? 'CATÁLOGOS' : 'CATÁLOGO'}${segBadgeSuffix})`;
  ctx.fillText(truncateText(ctx, compatHeader, IW - 28), IX + 14, y + 21);

  let cy = y + 54;
  for (const occ of compatRows) {
    const sm = SEGMENT_META[occ.catalog.segment];
    roundRect(ctx, IX + 14, cy - 13, 36, 19, 6);
    ctx.fillStyle = sm.hex;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 10.5px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.fillText(sm.label, IX + 32, cy + 0.5);

    const figLabel = occ.entry.figNo ? `Globo ${occ.entry.figNo}` : '';
    ctx.font = `700 12px ${FONT_MONO}`;
    const figW = figLabel ? ctx.measureText(figLabel).width + 16 : 0;

    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.text;
    ctx.font = `700 13px ${FONT_BODY}`;
    const rowLabel = truncateText(
      ctx,
      `${occ.catalog.name}  —  Lám. ${occ.plate.plateNo}: ${occ.plate.titleEs}`,
      IW - 60 - 14 - figW,
    );
    ctx.fillText(rowLabel, IX + 60, cy + 1);

    if (figLabel) {
      ctx.textAlign = 'right';
      ctx.fillStyle = PAL.muted;
      ctx.font = `700 12px ${FONT_MONO}`;
      ctx.fillText(figLabel, IX + IW - 14, cy + 1);
    }
    cy += 26;
  }
  if (compatList.length > 6) {
    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.muted;
    ctx.font = `600 12px ${FONT_BODY}`;
    ctx.fillText(`+ ${compatList.length - 6} coincidencias adicionales en índice`, IX + 14, cy);
  }
  y += compatH + 14;

  // --- Replacements (Amendment Sheet) ---
  if (repH) {
    roundRect(ctx, IX, y, IW, repH, 12);
    ctx.fillStyle = '#F5F3FF';
    ctx.fill();
    ctx.strokeStyle = '#C4B5FD';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    roundRect(ctx, IX, y, 6, repH, [12, 0, 0, 12]);
    ctx.fillStyle = TONE_HEX.purple;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = TONE_HEX.purple;
    ctx.font = `800 12px ${FONT_BODY}`;
    ctx.fillText('REEMPLAZOS (AMENDMENT SHEET)', IX + 18, y + 23);

    let ry = y + 48;
    for (const r of reps) {
      const pair = `${r.item.oldCode || '—'}  →  ${r.item.newCode || 'ELIMINADA'}`;
      const leftStr = `${r.dir}:  ${pair}`;
      ctx.fillStyle = PAL.text;
      ctx.font = `700 12.5px ${FONT_MONO}`;
      const leftW = ctx.measureText(leftStr).width;
      ctx.fillText(leftStr, IX + 18, ry);

      const rightRaw = [r.item.date, r.item.remarks].filter(Boolean).join(' · ');
      if (rightRaw) {
        const rightMaxW = Math.max(80, IW - 36 - leftW - 14);
        ctx.textAlign = 'right';
        ctx.fillStyle = PAL.muted;
        ctx.font = `600 11.5px ${FONT_BODY}`;
        ctx.fillText(truncateText(ctx, rightRaw, rightMaxW), IX + IW - 14, ry);
        ctx.textAlign = 'left';
      }
      ry += 28;
    }
    y += repH + 14;
  }

  // --- Kits (Kit List) ---
  if (kitH) {
    roundRect(ctx, IX, y, IW, kitH, 12);
    ctx.fillStyle = '#FFFBEB';
    ctx.fill();
    ctx.strokeStyle = '#FCD34D';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    roundRect(ctx, IX, y, 6, kitH, [12, 0, 0, 12]);
    ctx.fillStyle = TONE_HEX.amber;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#92400E';
    ctx.font = `800 12px ${FONT_BODY}`;
    ctx.fillText('KITS RELACIONADOS (KIT LIST)', IX + 18, y + 23);

    let ky = y + 48;
    for (const k of visibleKits) {
      ctx.fillStyle = '#78350F';
      ctx.font = `800 13px ${FONT_MONO}`;
      ctx.fillText(k.kitCode, IX + 18, ky);
      ctx.fillStyle = PAL.text;
      ctx.font = `600 12.5px ${FONT_BODY}`;
      const desc = truncateText(ctx, `${k.kitDescription} (${k.items.length} pzas.)`, IW - 144);
      ctx.fillText(desc, IX + 128, ky);
      ky += 28;
    }
    y += kitH + 14;
  }

  // --- Technical Note ---
  if (noteH) {
    roundRect(ctx, IX, y, IW, noteH, 10);
    ctx.fillStyle = PAL.bg;
    ctx.fill();
    ctx.strokeStyle = PAL.border;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.text;
    ctx.font = `600 12.5px ${FONT_BODY}`;
    noteLines.forEach((ln, i) => ctx.fillText(ln, IX + 14, y + 22 + i * 18));
    y += noteH + 12;
  }

  // --- Advisor Contact Strip (optional) ---
  if (showAdvisor && advisor) {
    roundRect(ctx, IX, y, IW, advisorH, 12);
    ctx.fillStyle = PAL.advisorBg;
    ctx.fill();
    ctx.strokeStyle = PAL.advisorBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    roundRect(ctx, IX, y, 6, advisorH, [12, 0, 0, 12]);
    ctx.fillStyle = PAL.advisorAccent;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.advisorAccent;
    ctx.font = `800 10.5px ${FONT_BODY}`;
    ctx.fillText('ASESOR DE CONTACTO', IX + 18, y + 18);

    const primaryLine = [advisor.name, advisor.role].filter(Boolean).join('  ·  ');
    const secondaryLine = [
      advisor.phone ? `Tel/WA: ${advisor.phone}` : '',
      advisor.email,
      advisor.branch,
    ]
      .filter(Boolean)
      .join('  ·  ');

    ctx.fillStyle = PAL.headerBg;
    ctx.font = `800 14.5px ${FONT_BODY}`;
    ctx.fillText(
      truncateText(ctx, primaryLine || secondaryLine, IW - 34),
      IX + 18,
      y + 37,
    );

    if (primaryLine && secondaryLine) {
      ctx.fillStyle = PAL.text;
      ctx.font = `600 12.5px ${FONT_BODY}`;
      ctx.fillText(truncateText(ctx, secondaryLine, IW - 34), IX + 18, y + 54);
    }

    y += advisorH + 12;
  }

  // --- Footer ---
  ctx.strokeStyle = PAL.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(IX, y + 6);
  ctx.lineTo(IX + IW, y + 6);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = PAL.muted;
  ctx.font = `700 12px ${FONT_BODY}`;
  ctx.fillText('MD Catálogos · Refacciones MD', IX, y + 28);

  ctx.textAlign = 'right';
  ctx.font = `500 11.5px ${FONT_BODY}`;
  ctx.fillText(`Generado el ${new Date().toLocaleString('es-MX')}`, IX + IW, y + 28);

  return {
    dataUrl: canvas.toDataURL('image/png', 1.0),
    filename: `${sanitizeFile(`FICHA_${entry.code}_LAM${plate.plateNo}_MD`)}.png`,
  };
}

async function dataUrlToBlobAsync(dataUrl: string): Promise<Blob> {
  try {
    const res = await fetch(dataUrl);
    return await res.blob();
  } catch {
    const [meta, b64] = dataUrl.split(',');
    const mime = /data:([^;]+)/.exec(meta)?.[1] || 'image/png';
    const bin = atob(b64 || '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], {type: mime});
  }
}

export async function downloadDataUrlPng(dataUrl: string, filename: string): Promise<void> {
  const blob = await dataUrlToBlobAsync(dataUrl);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function shareCardImage(
  dataUrl: string,
  filename: string,
  title: string,
  notify: (msg: string) => void,
  options?: {errorMsg?: string; fallbackMsg?: string},
): Promise<void> {
  const blob = await dataUrlToBlobAsync(dataUrl);
  const file = new File([blob], filename, {type: 'image/png'});
  const errorMsg = options?.errorMsg || 'No se pudo compartir la ficha en este dispositivo.';
  const fallbackMsg = options?.fallbackMsg || 'Ficha HD descargada — lista para compartir';

  if (Capacitor.isNativePlatform()) {
    try {
      const b64 = dataUrl.split(',')[1] || '';
      const written = await Filesystem.writeFile({
        path: filename,
        data: b64,
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({title, dialogTitle: `Compartir ${filename}`, files: [written.uri]});
      return;
    } catch (e: any) {
      if (e?.name === 'AbortError' || /cancel/i.test(String(e?.message || ''))) return;
      notify(errorMsg);
      return;
    }
  }

  const nav = navigator as Navigator & {canShare?: (d: ShareData) => boolean};
  if (nav.share && (!nav.canShare || nav.canShare({files: [file]}))) {
    try {
      await nav.share({title, files: [file]});
      return;
    } catch (e: any) {
      if (e?.name === 'AbortError' || /cancel/i.test(String(e?.message || ''))) return;
    }
  }

  await downloadDataUrlPng(dataUrl, filename);
  notify(fallbackMsg);
}
