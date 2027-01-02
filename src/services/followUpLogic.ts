import type {
  AdvisorContact,
  ClientFollowUp,
  FollowUpPartItem,
  FollowUpStatus,
  PartOccurrence,
} from '../types/catalog';
import {hasAdvisorContactInfo} from './appSettings';
import {normalizePartCode} from './searchLogic';

export const FOLLOWUP_STATUS_META: Record<
  FollowUpStatus,
  {label: string; badgeClass: string; order: number}
> = {
  pendiente: {label: 'Pendiente', badgeClass: 'b-warn', order: 0},
  cotizado: {label: 'Cotizado', badgeClass: 'b-info', order: 1},
  pedido: {label: 'En pedido', badgeClass: 'b-purple', order: 2},
  entregado: {label: 'Entregado', badgeClass: 'b-ok', order: 3},
};

export const FOLLOWUP_STATUS_LIST: FollowUpStatus[] = [
  'pendiente',
  'cotizado',
  'pedido',
  'entregado',
];

function cleanStr(raw: unknown, maxLen: number): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen) : '';
}

export function generateFollowUpId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fu_${crypto.randomUUID()}`;
  }
  return `fu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyFollowUp(seed?: Partial<ClientFollowUp>): ClientFollowUp {
  const now = new Date().toISOString();
  return {
    id: seed?.id || generateFollowUpId(),
    clientName: cleanStr(seed?.clientName, 90),
    clientPhone: cleanStr(seed?.clientPhone, 40),
    vehicleModel: cleanStr(seed?.vehicleModel, 90),
    unitRef: cleanStr(seed?.unitRef, 60),
    status: isValidStatus(seed?.status) ? seed.status : 'pendiente',
    notes: cleanStr(seed?.notes, 500),
    items: Array.isArray(seed?.items) ? seed.items.map(sanitizeFollowUpItem).filter((x): x is FollowUpPartItem => Boolean(x)) : [],
    createdAt: typeof seed?.createdAt === 'string' && seed.createdAt ? seed.createdAt : now,
    updatedAt: typeof seed?.updatedAt === 'string' && seed.updatedAt ? seed.updatedAt : now,
  };
}

function isValidStatus(raw: unknown): raw is FollowUpStatus {
  return raw === 'pendiente' || raw === 'cotizado' || raw === 'pedido' || raw === 'entregado';
}

export function sanitizeFollowUpItem(raw: unknown): FollowUpPartItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<FollowUpPartItem>;
  const code = normalizePartCode(String(obj.code || ''));
  if (!code) return null;
  const seg = obj.segment === '2R' || obj.segment === '3R' || obj.segment === '4R' ? obj.segment : '2R';
  const qtyNum = Math.max(1, Math.min(999, Math.round(Number(obj.qty) || 1)));
  return {
    code,
    descEs: cleanStr(obj.descEs, 180) || code,
    descEn: cleanStr(obj.descEn, 180) || undefined,
    qty: qtyNum,
    catalogId: cleanStr(obj.catalogId, 120),
    catalogName: cleanStr(obj.catalogName, 120),
    segment: seg,
    plateId: cleanStr(obj.plateId, 160),
    plateNo: cleanStr(obj.plateNo, 24),
    plateTitle: cleanStr(obj.plateTitle, 160),
    figNo: cleanStr(obj.figNo, 24),
    notes: cleanStr(obj.notes, 200) || undefined,
  };
}

export function sanitizeFollowUp(raw: unknown): ClientFollowUp | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ClientFollowUp>;
  const id = cleanStr(obj.id, 80);
  if (!id) return null;
  const now = new Date().toISOString();
  const items = Array.isArray(obj.items)
    ? obj.items.map(sanitizeFollowUpItem).filter((x): x is FollowUpPartItem => Boolean(x))
    : [];
  return {
    id,
    clientName: cleanStr(obj.clientName, 90) || 'Cliente sin nombre',
    clientPhone: cleanStr(obj.clientPhone, 40),
    vehicleModel: cleanStr(obj.vehicleModel, 90),
    unitRef: cleanStr(obj.unitRef, 60),
    status: isValidStatus(obj.status) ? obj.status : 'pendiente',
    notes: cleanStr(obj.notes, 500),
    items,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
  };
}

export function occurrenceToFollowUpItem(occ: PartOccurrence, qty = 1): FollowUpPartItem {
  return {
    code: normalizePartCode(occ.entry.code),
    descEs: occ.entry.descEs || occ.entry.descEn || occ.entry.code,
    descEn: occ.entry.descEn || undefined,
    qty: Math.max(1, Math.min(999, Math.round(qty || 1))),
    catalogId: occ.catalog.id,
    catalogName: occ.catalog.name,
    segment: occ.catalog.segment,
    plateId: occ.plate.id,
    plateNo: occ.plate.plateNo,
    plateTitle: occ.plate.titleEs || occ.plate.titleEn,
    figNo: occ.entry.figNo || '',
    notes: occ.entry.notes || undefined,
  };
}

export function upsertItemInFollowUp(
  followUp: ClientFollowUp,
  item: FollowUpPartItem,
): ClientFollowUp {
  const cleanItem = sanitizeFollowUpItem(item);
  if (!cleanItem) return followUp;
  const idx = followUp.items.findIndex(
    (it) => it.code === cleanItem.code && it.plateId === cleanItem.plateId,
  );
  const nextItems = [...followUp.items];
  if (idx >= 0) {
    nextItems[idx] = {
      ...nextItems[idx],
      qty: Math.min(999, nextItems[idx].qty + cleanItem.qty),
    };
  } else {
    nextItems.push(cleanItem);
  }
  return {
    ...followUp,
    vehicleModel: followUp.vehicleModel || cleanItem.catalogName,
    items: nextItems,
    updatedAt: new Date().toISOString(),
  };
}

export function updateItemQtyInFollowUp(
  followUp: ClientFollowUp,
  code: string,
  plateId: string,
  qty: number,
): ClientFollowUp {
  const safeQty = Math.max(1, Math.min(999, Math.round(qty || 1)));
  return {
    ...followUp,
    items: followUp.items.map((it) =>
      it.code === code && it.plateId === plateId ? {...it, qty: safeQty} : it,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function removeItemFromFollowUp(
  followUp: ClientFollowUp,
  code: string,
  plateId: string,
): ClientFollowUp {
  return {
    ...followUp,
    items: followUp.items.filter((it) => !(it.code === code && it.plateId === plateId)),
    updatedAt: new Date().toISOString(),
  };
}

export function mergeFollowUpLists(
  existing: ClientFollowUp[],
  incoming: ClientFollowUp[],
): ClientFollowUp[] {
  const byId = new Map<string, ClientFollowUp>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    const prev = byId.get(item.id);
    if (!prev || item.updatedAt >= prev.updatedAt) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function formatFollowUpWhatsAppText(
  followUp: ClientFollowUp,
  advisor?: AdvisorContact | null,
): string {
  const statusLabel = FOLLOWUP_STATUS_META[followUp.status]?.label || followUp.status;
  const lines: string[] = [
    `*MD CATÁLOGOS · SEGUIMIENTO DE REFACCIONES*`,
    `Cliente: ${followUp.clientName || 'Sin nombre'}`,
  ];
  if (followUp.vehicleModel) lines.push(`Unidad / Modelo: ${followUp.vehicleModel}`);
  if (followUp.unitRef) lines.push(`Placa / Serie: ${followUp.unitRef}`);
  lines.push(`Estatus: ${statusLabel}`);
  lines.push(`Fecha: ${new Date(followUp.updatedAt).toLocaleDateString('es-MX')}`);
  lines.push('');

  if (followUp.items.length === 0) {
    lines.push('Sin piezas agregadas todavía.');
  } else {
    lines.push(`*Refacciones (${followUp.items.length}):*`);
    followUp.items.forEach((it, idx) => {
      const loc = [
        it.catalogName,
        it.plateNo ? `Lám. ${it.plateNo}` : '',
        it.figNo ? `Globo #${it.figNo}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      lines.push(`${idx + 1}. *${it.code}* (x${it.qty}) — ${it.descEs}`);
      if (loc) lines.push(`   ${loc}`);
    });
  }

  if (followUp.notes) {
    lines.push('');
    lines.push(`Notas: ${followUp.notes}`);
  }

  if (hasAdvisorContactInfo(advisor) && advisor) {
    const contactLine = [
      advisor.name,
      advisor.role,
      advisor.phone ? `Tel/WA: ${advisor.phone}` : '',
      advisor.email,
      advisor.branch,
    ]
      .filter(Boolean)
      .join(' · ');
    if (contactLine) {
      lines.push('');
      lines.push(`Asesor: ${contactLine}`);
    }
  }

  return lines.join('\n');
}

export function buildWhatsAppUrl(phoneRaw: string, text: string): string {
  const digits = String(phoneRaw || '').replace(/\D/g, '');
  const encoded = encodeURIComponent(text);
  if (digits.length === 10) {
    return `https://wa.me/52${digits}?text=${encoded}`;
  }
  if (digits.length >= 11) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
