import type {AdvisorContact, CatalogMeta, PartEntry, PlateInfo, PlatePin} from '../types/catalog';
import {hasAdvisorContactInfo} from './appSettings';
import {formatPartQtyInline} from './searchLogic';
import {codesMatch} from './pinHelpers';
import {drawPinMarkerOnCanvas} from './drawPinCanvas';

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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen del diagrama.'));
    img.src = src;
  });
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

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderAnnotatedPlatePng(params: {
  catalog: CatalogMeta;
  plate: PlateInfo;
  diagramUrl: string;
  selectedParts: PartEntry[];
  pins: PlatePin[];
  colorByCode: Map<string, string>;
  advisor?: AdvisorContact;
}): Promise<{dataUrl: string; filename: string}> {
  const {catalog, plate, diagramUrl, selectedParts, pins, colorByCode, advisor} = params;
  const [img] = await Promise.all([loadImage(diagramUrl), waitForFontsReady()]);

  const canvasW = 1800;
  const pad = 40;
  const headerH = 108;
  const innerW = canvasW - pad * 2;
  const showAdvisor = hasAdvisorContactInfo(advisor);

  const scale = Math.min(innerW / img.naturalWidth, 1020 / img.naturalHeight);
  const drawW = Math.round(img.naturalWidth * scale);
  const drawH = Math.round(img.naturalHeight * scale);
  const drawX = Math.round((canvasW - drawW) / 2);
  const drawY = headerH + 24;

  const rowH = 44;
  const legendHeaderH = selectedParts.length > 0 ? 50 : 0;
  const legendH = selectedParts.length > 0 ? legendHeaderH + selectedParts.length * rowH + 22 : 0;
  const advisorH = showAdvisor ? 74 : 0;
  const canvasH =
    drawY + drawH + 26 + legendH + (advisorH ? advisorH + 18 : 0) + 34;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible.');

  const is2R = catalog.segment === '2R';
  const pal = is2R
    ? {
        headerBg: '#091E3A',
        headerSub: '#7DD3FC',
        border: '#CBD5E1',
        legendBg: '#F6F8FB',
        text: '#10223B',
        muted: '#5A6E89',
        advBg: '#EFF6FF',
        advBorder: '#93C5FD',
        advAccent: '#0B5ED7',
      }
    : {
        headerBg: '#0A2E20',
        headerSub: '#6EE7B7',
        border: '#CBE0D4',
        legendBg: '#F6FAF7',
        text: '#0F261C',
        muted: '#4B6B5B',
        advBg: '#ECFDF5',
        advBorder: '#86EFAC',
        advAccent: '#15803D',
      };

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Header bar
  ctx.fillStyle = pal.headerBg;
  ctx.fillRect(0, 0, canvasW, headerH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px "Barlow Semi Condensed", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, `MD CATÁLOGOS  ·  ${catalog.segment} · ${catalog.name}`, innerW), pad, 48);
  ctx.fillStyle = pal.headerSub;
  ctx.font = '600 22px "Barlow", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, `Lámina ${plate.plateNo} — ${plate.titleEs}`, innerW), pad, 84);

  // Diagram border & image
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(drawX - 1, drawY - 1, drawW + 2, drawH + 2);
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  // Draw visible pins for selected parts
  const activePins = pins.filter((pin) =>
    selectedParts.some((p) => codesMatch(p.code, pin.code)),
  );

  for (const pin of activePins) {
    const matchedPart = selectedParts.find((p) => codesMatch(p.code, pin.code));
    const color = colorByCode.get(pin.code) || pin.color || '#DC2626';
    drawPinMarkerOnCanvas(ctx, {
      pin: {
        ...pin,
        code: matchedPart?.code || pin.code,
        figNo: pin.figNo || matchedPart?.figNo || '',
      },
      drawX,
      drawY,
      drawW,
      drawH,
      color,
      scale: 1.2,
    });
  }

  let cursorY = drawY + drawH + 28;

  // Legend list of selected codes
  if (selectedParts.length > 0) {
    const boxH = legendHeaderH + selectedParts.length * rowH + 10;
    ctx.fillStyle = pal.legendBg;
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, pad, cursorY, innerW, boxH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.headerBg;
    ctx.font = '800 21px "Barlow Semi Condensed", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`CÓDIGOS SELECCIONADOS (${selectedParts.length})`, pad + 22, cursorY + 26);

    const ly = cursorY + legendHeaderH;
    ctx.font = '800 18px ui-monospace, Menlo, monospace';
    const maxCodeW = selectedParts.reduce((max, p) => Math.max(max, ctx.measureText(p.code).width), 0);
    const descX = Math.max(pad + 260, pad + 96 + Math.ceil(maxCodeW) + 24);

    for (let i = 0; i < selectedParts.length; i++) {
      const part = selectedParts[i];
      const ry = ly + i * rowH;
      const color = colorByCode.get(part.code) || pal.advAccent;

      if (i > 0) {
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad + 18, ry);
        ctx.lineTo(pad + innerW - 18, ry);
        ctx.stroke();
      }

      // Color dot + figNo
      const figTxt = part.figNo ? `#${part.figNo}` : '—';
      drawRoundedRect(ctx, pad + 22, ry + 8, 58, 28, 7);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 16px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(figTxt, pad + 51, ry + 22.5);

      // Part code
      ctx.textAlign = 'left';
      ctx.fillStyle = part.lpgOnly ? '#DC2626' : pal.text;
      ctx.font = '800 18px ui-monospace, Menlo, monospace';
      ctx.fillText(part.code, pad + 96, ry + 22.5);

      // Dynamic Qty summary (measure first so description truncates safely)
      const qtyStr = formatPartQtyInline(part) || '—';
      ctx.font = '700 16px ui-monospace, Menlo, monospace';
      const qtyW = ctx.measureText(qtyStr).width + 24;

      // Description
      ctx.fillStyle = pal.text;
      ctx.font = '600 17px "Barlow", system-ui, sans-serif';
      const descMaxW = Math.max(120, pad + innerW - 22 - qtyW - descX);
      ctx.fillText(truncateText(ctx, part.descEs || part.descEn, descMaxW), descX, ry + 22.5);

      // Qty right-aligned
      ctx.textAlign = 'right';
      ctx.fillStyle = part.lpgOnly ? '#DC2626' : pal.muted;
      ctx.font = '700 16px ui-monospace, Menlo, monospace';
      ctx.fillText(qtyStr, pad + innerW - 22, ry + 22.5);
    }

    cursorY += boxH + 18;
  }

  // Optional Advisor Contact Strip
  if (showAdvisor && advisor) {
    drawRoundedRect(ctx, pad, cursorY, innerW, advisorH, 12);
    ctx.fillStyle = pal.advBg;
    ctx.fill();
    ctx.strokeStyle = pal.advBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = pal.advAccent;
    ctx.font = '800 13px "Barlow", system-ui, sans-serif';
    ctx.fillText('ASESOR DE CONTACTO', pad + 22, cursorY + 23);

    const primaryLine = [advisor.name, advisor.role].filter(Boolean).join('  ·  ');
    const secondaryLine = [
      advisor.phone ? `Tel/WA: ${advisor.phone}` : '',
      advisor.email,
      advisor.branch,
    ]
      .filter(Boolean)
      .join('  ·  ');

    ctx.fillStyle = pal.headerBg;
    ctx.font = '800 18px "Barlow", system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, primaryLine || secondaryLine, innerW - 44), pad + 22, cursorY + 46);

    if (primaryLine && secondaryLine) {
      ctx.fillStyle = pal.text;
      ctx.font = '600 15px "Barlow", system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, secondaryLine, innerW - 44), pad + 22, cursorY + 66);
    }
  }

  const cleanCat = catalog.id.replace(/[^a-z0-9_-]/gi, '_');
  const filename = `${cleanCat}_lamina_${plate.plateNo}_marcada.png`;
  return {dataUrl: canvas.toDataURL('image/png'), filename};
}
