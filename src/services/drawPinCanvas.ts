import type {PlatePin} from '../types/catalog';
import {formatPinCalloutLabel} from './pinHelpers';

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

export interface DrawPinOptions {
  pin: PlatePin;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  color: string;
  scale?: number;
}

/**
 * Draws a crisp arrow or circle callout marker onto a Canvas 2D context
 * using normalized (0..1) image coordinates relative to the drawn diagram rect.
 * Always includes both balloon number (#figNo) and part number (code) when available.
 */
export function drawPinMarkerOnCanvas(
  ctx: CanvasRenderingContext2D,
  opts: DrawPinOptions,
): void {
  const {pin, drawX, drawY, drawW, drawH, color, scale = 1} = opts;
  const px = drawX + pin.x * drawW;
  const py = drawY + pin.y * drawH;
  const label = formatPinCalloutLabel(pin);

  const fontSize = Math.round(14 * scale);
  const badgeH = Math.round(25 * scale);
  const badgePad = Math.round(16 * scale);
  const badgeMinW = Math.round(42 * scale);
  const badgeRadius = Math.round(6 * scale);

  if (pin.shape === 'circle') {
    const r = Math.round(24 * scale);
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = `${color}22`;
    ctx.fill();
    ctx.lineWidth = 4.5 * scale;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.lineWidth = 3.5 * scale;
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.font = `800 ${fontSize}px ui-monospace, Menlo, monospace`;
    const tw = ctx.measureText(label).width;
    const bw = Math.max(badgeMinW, tw + badgePad);
    const preferRight = px + 14 * scale + bw <= drawX + drawW - 6;
    const rawBx = preferRight ? px + 14 * scale : px - 14 * scale - bw;
    const bx = Math.min(drawX + drawW - bw - 4, Math.max(drawX + 4, rawBx));
    const rawBy = py - r - badgeH - 4 * scale;
    const by = rawBy >= drawY + 4
      ? rawBy
      : Math.min(drawY + drawH - badgeH - 4, py + r + 4 * scale);
    drawRoundedRect(ctx, bx, by, bw, badgeH, badgeRadius);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2 * scale;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + bw / 2, by + badgeH / 2 + 0.5);
    ctx.restore();
    return;
  }

  // Arrow pointing directly to (px, py), flipping away from tight edges
  const tailDx = pin.x < 0.28 ? 48 * scale : -48 * scale;
  const tailDy = pin.y < 0.2 ? 44 * scale : -44 * scale;
  const tx = px + tailDx;
  const ty = py + tailDy;

  const angle = Math.atan2(py - ty, px - tx);
  const headLen = 15 * scale;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(px, py);
  ctx.lineWidth = 8 * scale;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(px, py);
  ctx.lineWidth = 4.5 * scale;
  ctx.strokeStyle = color;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(
    px - headLen * Math.cos(angle - Math.PI / 6),
    py - headLen * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    px - headLen * Math.cos(angle + Math.PI / 6),
    py - headLen * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  ctx.font = `800 ${fontSize}px ui-monospace, Menlo, monospace`;
  const tw = ctx.measureText(label).width;
  const bw = Math.max(badgeMinW, tw + badgePad);
  const bh = Math.round(26 * scale);
  // Extend badge away from arrowhead so the full part number never obscures the part
  const rawBx = tailDx > 0 ? tx - 6 * scale : tx + 6 * scale - bw;
  const bx = Math.min(drawX + drawW - bw - 4, Math.max(drawX + 4, rawBx));
  const by = Math.min(drawY + drawH - bh - 4, Math.max(drawY + 4, ty - bh / 2));
  drawRoundedRect(ctx, bx, by, bw, bh, badgeRadius);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, bx + bw / 2, by + bh / 2 + 0.5);
  ctx.restore();
}
