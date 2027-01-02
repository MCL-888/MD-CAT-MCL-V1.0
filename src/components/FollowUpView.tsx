import React, {useMemo, useState} from 'react';
import type {
  AdvisorContact,
  ClientFollowUp,
  FollowUpStatus,
} from '../types/catalog';
import {copyTextToClipboard} from '../services/clipboard';
import {
  buildWhatsAppUrl,
  createEmptyFollowUp,
  FOLLOWUP_STATUS_LIST,
  FOLLOWUP_STATUS_META,
  formatFollowUpWhatsAppText,
  removeItemFromFollowUp,
  updateItemQtyInFollowUp,
} from '../services/followUpLogic';
import {normalizeText} from '../services/searchLogic';

interface FollowUpViewProps {
  followUps: ClientFollowUp[];
  activeFollowUpId: string;
  advisor: AdvisorContact;
  onSelectActiveFollowUp: (id: string) => void;
  onSaveFollowUp: (record: ClientFollowUp) => Promise<void>;
  onDeleteFollowUp: (id: string) => Promise<void>;
  onOpenPlateByIds: (catalogId: string, plateId: string, code: string) => void;
  onExportBackup: (share: boolean) => Promise<void>;
  onGoSearch: () => void;
  onNotify: (msg: string) => void;
}

export const FollowUpView: React.FC<FollowUpViewProps> = ({
  followUps,
  activeFollowUpId,
  advisor,
  onSelectActiveFollowUp,
  onSaveFollowUp,
  onDeleteFollowUp,
  onOpenPlateByIds,
  onExportBackup,
  onGoSearch,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | FollowUpStatus>('ALL');
  const [filterText, setFilterText] = useState('');
  const [editing, setEditing] = useState<ClientFollowUp | null>(null);
  const [expandedId, setExpandedId] = useState<string>(activeFollowUpId || '');

  const counts = useMemo(() => {
    const map: Record<'ALL' | FollowUpStatus, number> = {
      ALL: followUps.length,
      pendiente: 0,
      cotizado: 0,
      pedido: 0,
      entregado: 0,
    };
    for (const f of followUps) {
      map[f.status] = (map[f.status] || 0) + 1;
    }
    return map;
  }, [followUps]);

  const filtered = useMemo(() => {
    const q = normalizeText(filterText);
    return followUps.filter((f) => {
      if (statusFilter !== 'ALL' && f.status !== statusFilter) return false;
      if (!q) return true;
      const hay = normalizeText(
        `${f.clientName} ${f.clientPhone} ${f.vehicleModel} ${f.unitRef} ${f.notes} ${f.items.map((i) => `${i.code} ${i.descEs}`).join(' ')}`,
      );
      return hay.includes(q);
    });
  }, [followUps, statusFilter, filterText]);

  const handleStartNew = () => {
    const fresh = createEmptyFollowUp();
    setEditing(fresh);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const cleaned: ClientFollowUp = {
      ...editing,
      clientName: editing.clientName.trim() || 'Cliente en campo',
      clientPhone: editing.clientPhone.trim(),
      vehicleModel: editing.vehicleModel.trim(),
      unitRef: editing.unitRef.trim(),
      notes: editing.notes.trim(),
      updatedAt: new Date().toISOString(),
    };
    await onSaveFollowUp(cleaned);
    onSelectActiveFollowUp(cleaned.id);
    setExpandedId(cleaned.id);
    setEditing(null);
    onNotify(`Seguimiento guardado: ${cleaned.clientName}`);
  };

  const handleChangeStatus = async (fu: ClientFollowUp, status: FollowUpStatus) => {
    const next: ClientFollowUp = {...fu, status, updatedAt: new Date().toISOString()};
    await onSaveFollowUp(next);
    onNotify(`Estatus actualizado a "${FOLLOWUP_STATUS_META[status].label}"`);
  };

  const handleQtyStep = async (fu: ClientFollowUp, code: string, plateId: string, nextQty: number) => {
    const next = updateItemQtyInFollowUp(fu, code, plateId, nextQty);
    await onSaveFollowUp(next);
  };

  const handleRemoveItem = async (fu: ClientFollowUp, code: string, plateId: string) => {
    const next = removeItemFromFollowUp(fu, code, plateId);
    await onSaveFollowUp(next);
    onNotify(`Pieza ${code} retirada del seguimiento`);
  };

  const handleCopySummary = async (fu: ClientFollowUp) => {
    const txt = formatFollowUpWhatsAppText(fu, advisor);
    const ok = await copyTextToClipboard(txt);
    onNotify(ok ? 'Resumen copiado listo para pegar en WhatsApp.' : 'No se pudo copiar automáticamente.');
  };

  const handleShareWhatsApp = (fu: ClientFollowUp) => {
    const txt = formatFollowUpWhatsAppText(fu, advisor);
    const url = buildWhatsAppUrl(fu.clientPhone, txt);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="page-container">
      <section className="search-hero" style={{marginBottom: '12px'}}>
        <div style={{display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap'}}>
          <div>
            <h1 className="head-font" style={{margin: 0, fontSize: '24px', fontWeight: 800, letterSpacing: '0.3px', lineHeight: 1.1}}>
              Seguimiento a Clientes (Offline)
            </h1>
            <p style={{margin: '4px 0 0 0', fontSize: '12.5px', color: '#CBD5E1'}}>
              Recaba refacciones en campo sin señal, actualiza estatus y respalda o comparte por WhatsApp.
            </p>
          </div>
          <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
            <button type="button" className="btn btn-pri btn-sm" onClick={handleStartNew}>
              + Nuevo cliente
            </button>
            <button
              type="button"
              className="suite-link-btn"
              onClick={() => void onExportBackup(true)}
              title="Respaldar todos tus seguimientos, marcas y ajustes en un archivo JSON"
            >
              Respaldar JSON
            </button>
          </div>
        </div>
      </section>

      {/* Formulario rápido crear/editar caso */}
      {editing && (
        <form className="card blue" onSubmit={(e) => void handleSubmitForm(e)} style={{marginBottom: '12px'}}>
          <div className="sec-head" style={{marginBottom: '8px'}}>
            <h2 className="sec-title">
              {followUps.some((f) => f.id === editing.id) ? 'Editar seguimiento' : 'Nuevo seguimiento de cliente'}
            </h2>
            <button type="button" className="btn btn-sec btn-sm" onClick={() => setEditing(null)}>
              Cancelar
            </button>
          </div>

          <div className="grid-2" style={{marginBottom: '8px'}}>
            <div>
              <label htmlFor="fuClient" className="field-lbl">Cliente / Taller</label>
              <input
                id="fuClient"
                type="text"
                className="inp"
                maxLength={90}
                required
                placeholder="Ej. Taller Los Arcos / Juan Pérez"
                value={editing.clientName}
                onChange={(e) => setEditing((prev) => (prev ? {...prev, clientName: e.target.value} : prev))}
              />
            </div>
            <div>
              <label htmlFor="fuPhone" className="field-lbl">WhatsApp / Teléfono</label>
              <input
                id="fuPhone"
                type="tel"
                className="inp mono"
                maxLength={40}
                placeholder="Ej. 55 1234 5678"
                value={editing.clientPhone}
                onChange={(e) => setEditing((prev) => (prev ? {...prev, clientPhone: e.target.value} : prev))}
              />
            </div>
          </div>

          <div className="grid-2" style={{marginBottom: '8px'}}>
            <div>
              <label htmlFor="fuModel" className="field-lbl">Unidad / Modelo</label>
              <input
                id="fuModel"
                type="text"
                className="inp"
                maxLength={90}
                placeholder="Ej. Pulsar NS 200 / Torito RE 205"
                value={editing.vehicleModel}
                onChange={(e) => setEditing((prev) => (prev ? {...prev, vehicleModel: e.target.value} : prev))}
              />
            </div>
            <div>
              <label htmlFor="fuRef" className="field-lbl">Placa / Serie / Folio (opcional)</label>
              <input
                id="fuRef"
                type="text"
                className="inp mono"
                maxLength={60}
                placeholder="Ej. VIN / Placa / Ruta"
                value={editing.unitRef}
                onChange={(e) => setEditing((prev) => (prev ? {...prev, unitRef: e.target.value} : prev))}
              />
            </div>
          </div>

          <div style={{marginBottom: '8px'}}>
            <span className="field-lbl">Estatus</span>
            <div className="chip-scroll" style={{justifyContent: 'flex-start'}}>
              {FOLLOWUP_STATUS_LIST.map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`chip${editing.status === st ? ' active' : ''}`}
                  onClick={() => setEditing((prev) => (prev ? {...prev, status: st} : prev))}
                >
                  {FOLLOWUP_STATUS_META[st].label}
                </button>
              ))}
            </div>
          </div>

          <div style={{marginBottom: '10px'}}>
            <label htmlFor="fuNotes" className="field-lbl">Notas de campo</label>
            <textarea
              id="fuNotes"
              className="inp"
              rows={2}
              maxLength={500}
              placeholder="Ej. Urgente para mañana, cliente pide confirmar existencia y precio..."
              value={editing.notes}
              onChange={(e) => setEditing((prev) => (prev ? {...prev, notes: e.target.value} : prev))}
              style={{resize: 'vertical', minHeight: '64px'}}
            />
          </div>

          <button type="submit" className="btn btn-pri" style={{width: '100%'}}>
            Guardar y dejar como cliente activo
          </button>
        </form>
      )}

      {/* Filtros y buscador de casos */}
      <div className="card" style={{padding: '10px 12px', marginBottom: '10px'}}>
        <div className="filter-bar-layout">
          <input
            type="search"
            className="inp"
            style={{flex: '1 1 200px', minHeight: '38px'}}
            placeholder="Filtrar por cliente, modelo, código o nota..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            aria-label="Filtrar seguimientos"
          />
          <div className="chip-scroll">
            <button
              type="button"
              className={`chip${statusFilter === 'ALL' ? ' active' : ''}`}
              onClick={() => setStatusFilter('ALL')}
            >
              Todos ({counts.ALL})
            </button>
            {FOLLOWUP_STATUS_LIST.map((st) => (
              <button
                key={st}
                type="button"
                className={`chip${statusFilter === st ? ' active' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {FOLLOWUP_STATUS_META[st].label} ({counts[st]})
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Lista de expedientes */}
      {filtered.length === 0 ? (
        <div className="card cyan">
          <h2 className="sec-title" style={{marginBottom: '6px'}}>
            {followUps.length === 0 ? 'Aún no tienes seguimientos registrados' : 'Sin casos con ese filtro'}
          </h2>
          <p style={{fontSize: '13px', color: 'var(--muted)', margin: '0 0 12px 0'}}>
            Crea un caso de cliente o toca <strong>+ Cliente</strong> en cualquier resultado del Buscador o del Visor de Láminas para ir armando su pedido sin perder ningún código aunque trabajes sin internet.
          </p>
          <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
            <button type="button" className="btn btn-pri btn-sm" onClick={handleStartNew}>
              + Crear primer seguimiento
            </button>
            <button type="button" className="btn btn-sec btn-sm" onClick={onGoSearch}>
              Ir al Buscador
            </button>
          </div>
        </div>
      ) : (
        filtered.map((fu) => {
          const isActive = fu.id === activeFollowUpId;
          const isExpanded = expandedId === fu.id || filtered.length === 1;
          const stMeta = FOLLOWUP_STATUS_META[fu.status];
          const totalUnits = fu.items.reduce((s, it) => s + it.qty, 0);

          return (
            <article key={fu.id} className={`card ${isActive ? 'blue' : ''}`}>
              <div className="result-head" style={{alignItems: 'center'}}>
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? '' : fu.id)}
                  style={{
                    background: 'transparent',
                    border: 0,
                    padding: 0,
                    textAlign: 'left',
                    cursor: 'pointer',
                    flex: '1 1 220px',
                    minWidth: 0,
                  }}
                >
                  <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
                    <span className="head-font" style={{fontSize: '18px', fontWeight: 800, color: 'var(--text)'}}>
                      {fu.clientName}
                    </span>
                    <span className={`badge ${stMeta.badgeClass}`}>{stMeta.label}</span>
                    {isActive && <span className="badge b-info">Activo</span>}
                  </div>
                  <div style={{fontSize: '12.5px', color: 'var(--muted)', marginTop: '2px'}}>
                    {[
                      fu.vehicleModel,
                      fu.unitRef,
                      fu.clientPhone ? `Tel: ${fu.clientPhone}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Sin detalles de unidad'}
                  </div>
                </button>

                <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
                  <span className="badge b-neutral tabular-nums">
                    {fu.items.length} {fu.items.length === 1 ? 'código' : 'códigos'} ({totalUnits} pzas.)
                  </span>
                  {!isActive && (
                    <button
                      type="button"
                      className="btn btn-sec btn-sm"
                      onClick={() => {
                        onSelectActiveFollowUp(fu.id);
                        setExpandedId(fu.id);
                        onNotify(`"${fu.clientName}" seleccionado para recibir piezas`);
                      }}
                    >
                      Usar activo
                    </button>
                  )}
                </div>
              </div>

              {isExpanded && (
                <div style={{marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border)'}}>
                  {fu.notes && (
                    <div className="subcard" style={{fontSize: '12.5px', marginBottom: '10px'}}>
                      <strong>Notas:</strong> {fu.notes}
                    </div>
                  )}

                  {/* Cambio rápido de estatus */}
                  <div style={{marginBottom: '10px'}}>
                    <div className="field-lbl" style={{marginBottom: '4px'}}>Cambiar estatus</div>
                    <div className="chip-scroll" style={{justifyContent: 'flex-start'}}>
                      {FOLLOWUP_STATUS_LIST.map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`chip${fu.status === st ? ' active' : ''}`}
                          onClick={() => void handleChangeStatus(fu, st)}
                        >
                          {FOLLOWUP_STATUS_META[st].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Lista de piezas */}
                  {fu.items.length === 0 ? (
                    <div className="subcard" style={{fontSize: '12.5px', color: 'var(--muted)', marginBottom: '10px'}}>
                      Sin piezas todavía. Ve al <strong>Buscador</strong> o al <strong>Visor de Láminas</strong> y pulsa <strong>+ Cliente</strong> para agregarlas aquí.
                    </div>
                  ) : (
                    <div style={{display: 'flex', flexDirection: 'column', gap: '7px', marginBottom: '10px'}}>
                      {fu.items.map((it) => (
                        <div key={`${it.code}-${it.plateId}`} className="followup-item-row">
                          <div style={{minWidth: 0, flex: '1 1 180px'}}>
                            <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
                              <span className="mono" style={{fontWeight: 800, fontSize: '14px'}}>
                                {it.code}
                              </span>
                              <span className="badge b-blue">{it.segment}</span>
                            </div>
                            <div style={{fontSize: '13px', fontWeight: 600, color: 'var(--text)'}}>
                              {it.descEs}
                            </div>
                            <div style={{fontSize: '11.5px', color: 'var(--muted)'}}>
                              {[
                                it.catalogName,
                                it.plateNo ? `Lám. ${it.plateNo}` : '',
                                it.figNo ? `Globo #${it.figNo}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>

                          <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
                            <div className="qty-stepper" aria-label={`Cantidad para ${it.code}`}>
                              <button
                                type="button"
                                className="btn btn-sec btn-sm"
                                style={{minHeight: '32px', padding: '0 9px'}}
                                onClick={() => void handleQtyStep(fu, it.code, it.plateId, it.qty - 1)}
                                disabled={it.qty <= 1}
                                aria-label="Disminuir cantidad"
                              >
                                −
                              </button>
                              <span className="mono tabular-nums" style={{minWidth: '24px', textAlign: 'center', fontWeight: 800}}>
                                {it.qty}
                              </span>
                              <button
                                type="button"
                                className="btn btn-sec btn-sm"
                                style={{minHeight: '32px', padding: '0 9px'}}
                                onClick={() => void handleQtyStep(fu, it.code, it.plateId, it.qty + 1)}
                                aria-label="Aumentar cantidad"
                              >
                                +
                              </button>
                            </div>
                            {it.plateId && (
                              <button
                                type="button"
                                className="btn btn-sec btn-sm"
                                onClick={() => onOpenPlateByIds(it.catalogId, it.plateId, it.code)}
                              >
                                Lámina
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sec btn-sm"
                              style={{color: 'var(--red-text)'}}
                              onClick={() => void handleRemoveItem(fu, it.code, it.plateId)}
                              aria-label={`Quitar ${it.code}`}
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Acciones del caso */}
                  <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                    <button
                      type="button"
                      className="btn btn-pri btn-sm"
                      style={{flex: '1 1 150px'}}
                      onClick={() => handleShareWhatsApp(fu)}
                    >
                      Enviar por WhatsApp
                    </button>
                    <button
                      type="button"
                      className="btn btn-sec btn-sm"
                      onClick={() => void handleCopySummary(fu)}
                    >
                      Copiar texto
                    </button>
                    <button
                      type="button"
                      className="btn btn-sec btn-sm"
                      onClick={() => setEditing(fu)}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn-sec btn-sm"
                      onClick={() => {
                        onSelectActiveFollowUp(fu.id);
                        onGoSearch();
                      }}
                    >
                      + Agregar piezas
                    </button>
                    <button
                      type="button"
                      className="btn btn-sec btn-sm"
                      style={{color: 'var(--red-text)'}}
                      onClick={() => {
                        if (window.confirm(`¿Eliminar el seguimiento de "${fu.clientName}"?`)) {
                          void onDeleteFollowUp(fu.id);
                        }
                      }}
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })
      )}
    </div>
  );
};
