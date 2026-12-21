import React, {useRef, useState} from 'react';
import type {AppSettings, DiagramCacheStats, MasterCatalogIndex, OfflineDownloadState} from '../types/catalog';
import {hashPin} from '../services/appSettings';
import {computeOfflinePercent} from '../services/offlineHelpers';
import {formatBytes} from '../services/searchLogic';

interface SettingsViewProps {
  index: MasterCatalogIndex;
  settings: AppSettings;
  cacheStats: DiagramCacheStats;
  offlineTotal: number;
  offlineCachedCount: number;
  offlineDownload: OfflineDownloadState;
  onDownloadAllOffline: () => void;
  onCancelOfflineDownload: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onReloadFromUrl: (url: string) => Promise<void>;
  onImportJsonFile: (file: File) => Promise<void>;
  onClearDiagramCache: () => Promise<void>;
  onLockNow: () => void;
  notify: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  index,
  settings,
  cacheStats,
  offlineTotal,
  offlineCachedCount,
  offlineDownload,
  onDownloadAllOffline,
  onCancelOfflineDownload,
  onUpdateSettings,
  onReloadFromUrl,
  onImportJsonFile,
  onClearDiagramCache,
  onLockNow,
  notify,
}) => {
  const [baseUrlInput, setBaseUrlInput] = useState(settings.catalogBaseUrl);
  const [suiteUrlInput, setSuiteUrlInput] = useState(settings.mdSuiteUrl);
  const [lruMbInput, setLruMbInput] = useState(String(settings.lruMaxMb));
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [newPin, setNewPin] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const cachePct =
    cacheStats.maxBytes > 0
      ? Math.min(100, Math.round((cacheStats.bytes / cacheStats.maxBytes) * 100))
      : 0;

  const handleSaveAndReload = async () => {
    const clean = baseUrlInput.trim() || './catalog-data/';
    onUpdateSettings({catalogBaseUrl: clean});
    setLoadingUrl(true);
    try {
      await onReloadFromUrl(clean);
    } finally {
      setLoadingUrl(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await onImportJsonFile(file);
    } finally {
      e.target.value = '';
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      await onClearDiagramCache();
    } finally {
      setClearingCache(false);
    }
  };

  const handleSaveSuiteUrl = () => {
    onUpdateSettings({mdSuiteUrl: suiteUrlInput.trim()});
    notify('URL de retorno a MD Suite guardada');
  };

  const handleSaveLru = () => {
    const n = Math.max(10, Math.min(500, parseInt(lruMbInput, 10) || 60));
    setLruMbInput(String(n));
    onUpdateSettings({lruMaxMb: n});
    notify(`Límite de caché LRU ajustado a ${n} MB`);
  };

  const handleEnablePin = async () => {
    const clean = newPin.replace(/\D/g, '');
    if (clean.length < 4 || clean.length > 8) {
      notify('El PIN debe tener entre 4 y 8 dígitos.');
      return;
    }
    const pinHash = await hashPin(clean);
    onUpdateSettings({pinEnabled: true, pinHash});
    setNewPin('');
    notify('PIN de acceso activado.');
  };

  const handleDisablePin = () => {
    onUpdateSettings({pinEnabled: false, pinHash: ''});
    notify('PIN desactivado.');
  };

  return (
    <div className="page-container">
      <div className="split-50">
        {/* Fuente de índice */}
        <section className="card">
          <div className="sec-head">
            <h1 className="sec-title">Índice de Catálogos (IndexedDB)</h1>
            <span className="badge b-ok tabular-nums">{index.catalogs.length} cargado(s)</span>
          </div>
          <p style={{fontSize: '12.5px', color: 'var(--muted)', margin: '0 0 10px 0'}}>
            Los datos se guardan en IndexedDB (nunca en <span className="mono">localStorage</span>). Compatible con Cloudflare Pages hoy y Cloudflare R2 mañana.
          </p>

          <div className="subcard tabular-nums" style={{fontSize: '12.5px'}}>
            <div><strong>Láminas:</strong> {index.plates.length} · <strong>Piezas:</strong> {index.parts.length.toLocaleString('es-MX')}</div>
            <div><strong>Reemplazos:</strong> {index.replacements.length} · <strong>Kits:</strong> {index.kits.length}</div>
            <div style={{color: 'var(--muted)', marginTop: '2px'}}>
              Actualizado: {new Date(index.generatedAt).toLocaleString('es-MX')}
            </div>
          </div>

          <label htmlFor="baseUrlInput" className="field-lbl">
            URL base de catálogos (VITE_CATALOG_BASE_URL)
          </label>
          <input
            id="baseUrlInput"
            type="text"
            className="inp mono"
            style={{fontSize: '12.5px', marginBottom: '8px'}}
            value={baseUrlInput}
            onChange={(e) => setBaseUrlInput(e.target.value)}
            placeholder="./catalog-data/"
          />

          <div className="grid-2">
            <button
              type="button"
              className="btn btn-pri btn-sm"
              disabled={loadingUrl}
              onClick={() => void handleSaveAndReload()}
            >
              {loadingUrl ? 'Actualizando…' : 'Actualizar desde URL'}
            </button>
            <button
              type="button"
              className="btn btn-sec btn-sm"
              onClick={() => fileRef.current?.click()}
            >
              Importar JSON local
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleFileChange(e)}
            />
          </div>
        </section>

        {/* Caché LRU de Diagramas WebP */}
        <section className="card cyan">
          <div className="sec-head">
            <h2 className="sec-title">Caché de diagramas WebP (LRU)</h2>
            <span className="badge b-cyan tabular-nums">
              {cacheStats.count} archivos
            </span>
          </div>
          <p style={{fontSize: '12.5px', color: 'var(--muted)', margin: '0 0 10px 0'}}>
            Las láminas WebP HD se descargan bajo demanda y se guardan localmente hasta el límite LRU. Limpiar esta caché <strong>no borra</strong> el índice de piezas.
          </p>

          <div className="subcard">
            <div style={{display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px'}} className="tabular-nums">
              <span>Espacio usado: {formatBytes(cacheStats.bytes)}</span>
              <span style={{color: 'var(--muted)'}}>Límite: {settings.lruMaxMb} MB</span>
            </div>
            <div style={{height: '8px', background: 'var(--border)', borderRadius: '999px', overflow: 'hidden'}}>
              <div
                style={{
                  width: `${cachePct}%`,
                  height: '100%',
                  background: 'var(--cyan)',
                  borderRadius: '999px',
                  transition: 'width 200ms ease',
                }}
              />
            </div>
          </div>

          <div style={{display: 'flex', gap: '8px', alignItems: 'flex-end', marginBottom: '10px'}}>
            <div style={{flex: 1}}>
              <label htmlFor="lruLimitInput" className="field-lbl">Límite LRU (MB)</label>
              <input
                id="lruLimitInput"
                type="number"
                min={10}
                max={500}
                className="inp tabular-nums"
                value={lruMbInput}
                onChange={(e) => setLruMbInput(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-sec" onClick={handleSaveLru}>
              Guardar
            </button>
          </div>

          <div className="subcard" style={{marginBottom: '10px'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px'}} className="tabular-nums">
              <span>Modo offline completo: {offlineCachedCount} / {offlineTotal}</span>
              <span className={`badge ${offlineTotal > 0 && offlineCachedCount >= offlineTotal ? 'b-ok' : 'b-neutral'}`}>
                {offlineTotal > 0 && offlineCachedCount >= offlineTotal
                  ? 'Todo listo offline'
                  : offlineDownload.running
                    ? `${computeOfflinePercent(offlineDownload.done, offlineDownload.total)}%`
                    : `${Math.max(0, offlineTotal - offlineCachedCount)} pendientes`}
              </span>
            </div>
            {offlineDownload.running && (
              <div style={{marginBottom: '8px'}}>
                <div style={{height: '8px', background: 'var(--border)', borderRadius: '999px', overflow: 'hidden', marginBottom: '4px'}}>
                  <div
                    style={{
                      width: `${computeOfflinePercent(offlineDownload.done, offlineDownload.total)}%`,
                      height: '100%',
                      background: 'var(--green)',
                      borderRadius: '999px',
                      transition: 'width 150ms ease',
                    }}
                  />
                </div>
                <div className="tabular-nums" style={{fontSize: '11.5px', color: 'var(--muted)'}}>
                  Descargando {offlineDownload.done} / {offlineDownload.total}
                  {offlineDownload.bytesDownloaded > 0 ? ` · ${formatBytes(offlineDownload.bytesDownloaded)} bajados` : ''}
                  {offlineDownload.failed > 0 ? ` · ${offlineDownload.failed} errores` : ''}
                </div>
              </div>
            )}
            {offlineDownload.running ? (
              <button
                type="button"
                className="btn btn-sec btn-sm"
                style={{width: '100%'}}
                onClick={onCancelOfflineDownload}
              >
                Cancelar descarga
              </button>
            ) : (
              <button
                type="button"
                className={`btn ${offlineTotal > 0 && offlineCachedCount >= offlineTotal ? 'btn-sec' : 'btn-green'} btn-sm`}
                style={{width: '100%'}}
                disabled={offlineTotal === 0 || offlineCachedCount >= offlineTotal}
                onClick={onDownloadAllOffline}
              >
                {offlineTotal > 0 && offlineCachedCount >= offlineTotal
                  ? 'Todos los catálogos guardados offline'
                  : offlineCachedCount > 0
                    ? `Descargar faltantes para modo offline (${offlineTotal - offlineCachedCount})`
                    : 'Descargar todo para modo offline (~13 MB)'}
              </button>
            )}
          </div>

          <button
            type="button"
            className="btn btn-red"
            style={{width: '100%'}}
            disabled={clearingCache || cacheStats.count === 0}
            onClick={() => void handleClearCache()}
          >
            {clearingCache ? 'Limpiando caché…' : 'Limpiar caché de diagramas'}
          </button>
        </section>

        {/* Integración MD Suite & Apariencia */}
        <section className="card green">
          <div className="sec-head">
            <h2 className="sec-title">Enlace con MD Suite y Tema</h2>
          </div>

          <label htmlFor="suiteUrlInput" className="field-lbl">
            URL para regresar a MD Suite
          </label>
          <div style={{display: 'flex', gap: '8px', marginBottom: '12px'}}>
            <input
              id="suiteUrlInput"
              type="url"
              className="inp"
              value={suiteUrlInput}
              onChange={(e) => setSuiteUrlInput(e.target.value)}
              placeholder="https://mdsuite.tu-dominio.com"
            />
            <button type="button" className="btn btn-sec" onClick={handleSaveSuiteUrl}>
              Guardar
            </button>
          </div>

          <div className="seg-tabs" role="group" aria-label="Tema visual">
            <button
              type="button"
              className={`seg-tab${settings.theme === 'light' ? ' active' : ''}`}
              onClick={() => onUpdateSettings({theme: 'light'})}
            >
              Modo claro
            </button>
            <button
              type="button"
              className={`seg-tab${settings.theme === 'dark' ? ' active' : ''}`}
              onClick={() => onUpdateSettings({theme: 'dark'})}
            >
              Modo oscuro
            </button>
          </div>
        </section>

        {/* Acceso por PIN opcional */}
        <section className="card amber">
          <div className="sec-head">
            <h2 className="sec-title">Acceso por PIN (Opcional)</h2>
            <span className={`badge ${settings.pinEnabled ? 'b-ok' : 'b-neutral'}`}>
              {settings.pinEnabled ? 'Activo' : 'Desactivado'}
            </span>
          </div>
          <p style={{fontSize: '12.5px', color: 'var(--muted)', margin: '0 0 10px 0'}}>
            Protege el acceso en dispositivos compartidos con un PIN local cifrado (SHA-256).
          </p>

          <label htmlFor="newPinInput" className="field-lbl">
            {settings.pinEnabled ? 'Cambiar PIN (4 a 8 dígitos)' : 'Definir nuevo PIN (4 a 8 dígitos)'}
          </label>
          <div style={{display: 'flex', gap: '8px', marginBottom: '10px'}}>
            <input
              id="newPinInput"
              type="password"
              inputMode="numeric"
              maxLength={8}
              className="inp mono"
              placeholder="••••"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            />
            <button type="button" className="btn btn-pri" onClick={() => void handleEnablePin()}>
              Activar
            </button>
          </div>

          {settings.pinEnabled && (
            <div className="grid-2">
              <button type="button" className="btn btn-sec btn-sm" onClick={onLockNow}>
                Bloquear ahora
              </button>
              <button type="button" className="btn btn-sec btn-sm" onClick={handleDisablePin}>
                Desactivar PIN
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
