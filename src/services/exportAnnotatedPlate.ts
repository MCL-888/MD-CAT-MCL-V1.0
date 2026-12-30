import type {CatalogMeta, PartEntry, PlateInfo, PlatePin} from '../types/catalog';
import {isQtyActive} from './searchLogic';
import {codesMatch} from './pinHelpers';
import {drawPinMarkerOnCanvas} from './drawPinCanvas';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen del diagrama.'));
    img.src = src;
  });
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
}): Promise<{dataUrl: string; filename: string}> {
  const {catalog, plate, diagramUrl, selectedParts, pins, colorByCode} = params;
  const img = await loadImage(diagramUrl);

  const canvasW = 1400;
  const pad = 34;
  const headerH = 92;
  const innerW = canvasW - pad * 2;

  const scale = Math.min(innerW / img.naturalWidth, 820 / img.naturalHeight);
  const drawW = Math.round(img.naturalWidth * scale);
  const drawH = Math.round(img.naturalHeight * scale);
  const drawX = Math.round((canvasW - drawW) / 2);
  const drawY = headerH + 20;

  const rowH = 38;
  const legendHeaderH = selectedParts.length > 0 ? 44 : 0;
  const legendH = selectedParts.length > 0 ? legendHeaderH + selectedParts.length * rowH + 22 : 0;
  const canvasH = drawY + drawH + 24 + legendH + 24;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible.');

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Header bar
  ctx.fillStyle = '#0A2E20';
  ctx.fillRect(0, 0, canvasW, headerH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 30px Barlow Semi Condensed, system-ui, sans-serif';
  ctx.fillText(`MD CATÁLOGOS  ·  ${catalog.name}`, pad, 42);
  ctx.fillStyle = '#6EE7B7';
  ctx.font = '600 20px Barlow, system-ui, sans-serif';
  ctx.fillText(`Lámina ${plate.plateNo} — ${plate.titleEs}`, pad, 72);

  // Diagram border & image
  ctx.strokeStyle = '#CBE0D4';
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
      scale: 1,
    });
  }

  // Legend list of selected codes
  if (selectedParts.length > 0) {
    let ly = drawY + drawH + 28;
    ctx.fillStyle = '#F6FAF7';
    ctx.strokeStyle = '#CBE0D4';
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, pad, ly, innerW, legendHeaderH + selectedParts.length * rowH + 8, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0A2E20';
    ctx.font = '800 18px Barlow Semi Condensed, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`CÓDIGOS SELECCIONADOS (${selectedParts.length})`, pad + 18, ly + 24);

    ly += legendHeaderH;
    ctx.font = '800 16px ui-monospace, Menlo, monospace';
    const maxCodeW = selectedParts.reduce((max, p) => Math.max(max, ctx.measureText(p.code).width), 0);
    const descX = Math.max(pad + 220, pad + 82 + Math.ceil(maxCodeW) + 20);

    for (let i = 0; i < selectedParts.length; i++) {
      const part = selectedParts[i];
      const ry = ly + i * rowH;
      const color = colorByCode.get(part.code) || '#15803D';

      if (i > 0) {
        ctx.strokeStyle = '#DCEBE3';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad + 14, ry);
        ctx.lineTo(pad + innerW - 14, ry);
        ctx.stroke();
      }

      // Color dot + figNo
      const figTxt = part.figNo ? `#${part.figNo}` : '—';
      drawRoundedRect(ctx, pad + 18, ry + 7, 50, 24, 6);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 14px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(figTxt, pad + 43, ry + 19.5);

      // Part code
      ctx.textAlign = 'left';
      ctx.fillStyle = part.lpgOnly ? '#DC2626' : '#0F261C';
      ctx.font = '800 16px ui-monospace, Menlo, monospace';
      ctx.fillText(part.code, pad + 82, ry + 19.5);

      // Description
      ctx.fillStyle = '#1F4334';
      ctx.font = '600 15px Barlow, system-ui, sans-serif';
      const desc = (part.descEs || part.descEn).slice(0, 68);
      ctx.fillText(desc, descX, ry + 19.5);

      // Qty summary
      const qParts: string[] = [];
      if (isQtyActive(part.qty.pet)) qParts.push(`PET:${part.qty.pet}`);
      if (isQtyActive(part.qty.cng)) qParts.push(`CNG:${part.qty.cng}`);
      if (isQtyActive(part.qty.lpg)) qParts.push(`LPG:${part.qty.lpg}`);
      ctx.textAlign = 'right';
      ctx.fillStyle = part.lpgOnly ? '#DC2626' : '#4B6B5B';
      ctx.font = '700 14px ui-monospace, Menlo, monospace';
      ctx.fillText(qParts.join('  ') || '—', pad + innerW - 18, ry + 19.5);
    }
  }

  const cleanCat = catalog.id.replace(/[^a-z0-9_-]/gi, '_');
  const filename = `${cleanCat}_lamina_${plate.plateNo}_marcada.png`;
  return {dataUrl: canvas.toDataURL('image/png'), filename};
}
