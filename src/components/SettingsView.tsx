import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {
  AdvisorContact,
  AppSettings,
  DiagramCacheStats,
  MasterCatalogIndex,
  OfflineDownloadState,
  Segment,
} from '../types/catalog';
import {
  hashPin,
  hasAdvisorContactInfo,
  isSafeHttpOrRelativeUrl,
  sanitizeAdvisorContact,
  sanitizeBaseUrl,
  sanitizeSuiteUrl,
  verifyPin,
} from '../services/appSettings';
import {
  collectSegmentAssetPaths,
  computeOfflineCoverage,
  computeOfflinePercent,
} from '../services/offlineHelpers';
import {formatBytes} from '../services/searchLogic';

interface SettingsViewProps {
  index: MasterCatalogIndex;
  settings: AppSettings;
  cacheStats: DiagramCacheStats;
  offlineTotal: number;
  offlineCachedCount: number;
  cachedKeys: Set<string>;
  offlineDownload: OfflineDownloadState;
  storagePersisted: boolean | null;
  onDownloadAllOffline: () => void;
  onDownloadSegmentOffline: (segments: Segment[], label: string) => void;
  onCancelOfflineDownload: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onReloadFromUrl: (url: string) => Promise<void>;
  onImportJsonFile: (file: File, mode: 'merge' | 'replace') => Promise<void>;
  onClearDiagramCache: () => Promise<void>;
  onLockNow: () => void;
  followUpCount: number;
  onExportFieldBackup: (share: boolean) => Promise<void>;
  onImportFieldBackup: (file: File, mode: 'merge' | 'replace') => Promise<void>;
  notify: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  index,
  settings,
  cacheStats,
  offlineTotal,
  offlineCachedCount,
  cachedKeys,
  offlineDownload,
  storagePersisted,
  onDownloadAllOffline,
  onDownloadSegmentOffline,
  onCancelOfflineDownload,
  onUpdateSettings,
  onReloadFromUrl,
  onImportJsonFile,
  onClearDiagramCache,
  onLockNow,
  followUpCount,
  onExportFieldBackup,
  onImportFieldBackup,
  notify,
}) => {
  const [baseUrlInput, setBaseUrlInput] = useState(settings.catalogBaseUrl);
  const [suiteUrlInput, setSuiteUrlInput] = useState(settings.mdSuiteUrl);
  const [lruMbInput, setLruMbInput] = useState(String(settings.lruMaxMb));
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [backupImportMode, setBackupImportMode] = useState<'merge' | 'replace'>('merge');

  // Advisor contact state
  const [advisorDraft, setAdvisorDraft] = useState<AdvisorContact>(settings.advisor);

  // PIN management state (require current PIN when modifying/disabling an active PIN)
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const backupFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLruMbInput(String(settings.lruMaxMb));
  }, [settings.lruMaxMb]);

  useEffect(() => {
    setAdvisorDraft(settings.advisor);
  }, [settings.advisor]);

  const cachePct =
    cacheStats.maxBytes > 0
      ? Math.min(100, Math.round((cacheStats.bytes / cacheStats.maxBytes) * 100))
      : 0;

  const moduleStats = useMemo(() => {
    const count2R = index.catalogs.filter((c) => c.segment === '2R').length;
    const count3R = index.catalogs.filter((c) => c.segment === '3R').length;
    const count4R = index.catalogs.filter((c) => c.segment === '4R').length;
    const paths2R = collectSegmentAssetPaths(index, ['2R']);
    const paths34 = collectSegmentAssetPaths(index, ['3R', '4R']);
    const cov2R = computeOfflineCoverage(paths2R, settings.catalogBaseUrl, cachedKeys);
    const cov34 = computeOfflineCoverage(paths34, settings.catalogBaseUrl, cachedKeys);
    return {
      count2R,
      count3R,
      count4R,
      cov2R,
      cov34,
      est2RMb: Math.max(1, Math.round((cov2R.total * 24) / 1024)),
      est34Mb: Math.max(1, Math.round((cov34.total * 27) / 1024)),
    };
  }, [index, settings.catalogBaseUrl, cachedKeys]);

  const estimatedTotalMb = Math.max(1, Math.round((offlineTotal * 25) / 1024));

  const handleSaveAndReload = async () => {
    const raw = baseUrlInput.trim();
    if (raw && !isSafeHttpOrRelativeUrl(raw)) {
      notify('URL inválida. Usa https://, http://, ./ o una ruta relativa válida.');
      return;
    }
    const clean = sanitizeBaseUrl(raw || './catalog-data/');
    setBaseUrlInput(clean);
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
      await onImportJsonFile(file, importMode);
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
    const raw = suiteUrlInput.trim();
    if (raw && !isSafeHttpOrRelativeUrl(raw)) {
      notify('URL de MD Suite inválida. Debe iniciar con https://, http:// o /.');
      return;
    }
    const clean = sanitizeSuiteUrl(raw);
    setSuiteUrlInput(clean);
    onUpdateSettings({mdSuiteUrl: clean});
    notify(clean ? 'URL de retorno a MD Suite guardada' : 'Enlace a MD Suite borrado');
  };

  const handleSaveLru = () => {
    const n = Math.max(10, Math.min(1000, parseInt(lruMbInput, 10) || 120));
    setLruMbInput(String(n));
    onUpdateSettings({lruMaxMb: n});
    notify(`Límite de caché LRU ajustado a ${n} MB`);
  };

  const handleSaveAdvisor = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeAdvisorContact(advisorDraft);
    setAdvisorDraft(cleaned);
    onUpdateSettings({advisor: cleaned});
    notify(
      hasAdvisorContactInfo(cleaned)
        ? 'Datos del asesor guardados — aparecerán en tus Fichas HD'
        : 'Preferencias de contacto guardadas',
    );
  };

  const handleEnableOrChangePin = async () => {
    const clean = newPin.replace(/\D/g, '');
    if (clean.length < 4 || clean.length > 8) {
      notify('El PIN debe tener entre 4 y 8 dígitos.');
      return;
    }
    setSavingPin(true);
    try {
      if (settings.pinEnabled) {
        const validCurrent = await verifyPin(currentPin, settings.pinHash);
        if (!validCurrent) {
          notify('Ingresa primero tu PIN actual correcto para cambiarlo.');
          return;
        }
      }
      const pinHash = await hashPin(clean);
      onUpdateSettings({pinEnabled: true, pinHash});
      setCurrentPin('');
      setNewPin('');
      notify(settings.pinEnabled ? 'PIN actualizado con cifrado PBKDF2.' : 'PIN de acceso activado.');
    } finally {
      setSavingPin(false);
    }
  };

  const handleDisablePin = async () => {
    setSavingPin(true);
    try {
      const validCurrent = await verifyPin(currentPin, settings.pinHash);
      if (!validCurrent) {
        notify('Ingresa tu PIN actual para poder desactivarlo.');
        return;
      }
      onUpdateSettings({pinEnabled: false, pinHash: ''});
      setCurrentPin('');
      setNewPin('');
      notify('PIN desactivado.');
    } finally {
      setSavingPin(false);
    }
  };

  const advisorPreviewParts = [
    advisorDraft.name,
    advisorDraft.role,
    advisorDraft.phone ? `Tel/WA: ${advisorDraft.phone}` : '',
    advisorDraft.email,
    advisorDraft.branch,
  ].filter(Boolean);

  return (
    <div className="page-container">
      <div className="split-50">
        {/* Perfil del Asesor para Fichas HD */}
        <section className="card blue">
          <div className="sec-head">
            <h1 className="sec-title">Datos del Asesor (Fichas HD)</h1>
            <span className={`badge ${hasAdvisorContactInfo(settings.advisor) ? 'b-ok' : 'b-neutral'}`}>
              {hasAdvisorContactInfo(settings.advisor) ? 'Visible en fichas' : 'Opcional'}
            </span>
          </div>
          <p style={{fontSize: '12.5px', color: 'var(--muted)', margin: '0 0 10px 0'}}>
            Agrega tu nombre, teléfono y correo para que aparezcan automáticamente al pie de las Fichas Técnicas HD y láminas marcadas que envíes a clientes.
          </p>

          <form onSubmit={handleSaveAdvisor}>
            <label className="compare-check-inline" style={{marginBottom: '10px', color: 'var(--text)'}}>
              <input
                type="checkbox"
                className="row-check"
                checked={advisorDraft.enabled}
                onChange={(e) => setAdvisorDraft((prev) => ({...prev, enabled: e.target.checked}))}
              />
              <span>Incluir mis datos de contacto en Fichas HD y Láminas</span>
            </label>

            <div className="grid-2" style={{marginBottom: '8px'}}>
              <div>
                <label htmlFor="advName" className="field-lbl">Nombre del asesor</label>
                <input
                  id="advName"
                  type="text"
                  className="inp"
                  maxLength={80}
                  placeholder="Ej. Carlos Mendoza"
                  value={advisorDraft.name}
                  onChange={(e) => setAdvisorDraft((prev) => ({...prev, name: e.target.value}))}
                />
              </div>
              <div>
                <label htmlFor="advRole" className="field-lbl">Puesto / Área</label>
                <input
                  id="advRole"
                  type="text"
                  className="inp"
                  maxLength={80}
                  placeholder="Ej. Asesor de Refacciones"
                  value={advisorDraft.role}
                  onChange={(e) => setAdvisorDraft((prev) => ({...prev, role: e.target.value}))}
                />
              </div>
            </div>

            <div className="grid-2" style={{marginBottom: '8px'}}>
              <div>
                <label htmlFor="advPhone" className="field-lbl">Teléfono / WhatsApp</label>
                <input
                  id="advPhone"
                  type="tel"
                  className="inp mono"
                  maxLength={40}
                  placeholder="Ej. 55 1234 5678"
                  value={advisorDraft.phone}
                  onChange={(e) => setAdvisorDraft((prev) => ({...prev, phone: e.target.value}))}
                />
              </div>
              <div>
                <label htmlFor="advEmail" className="field-lbl">Correo electrónico</label>
                <input
                  id="advEmail"
                  type="email"
                  className="inp"
                  maxLength={90}
                  placeholder="asesor@refaccionesmd.com"
                  value={advisorDraft.email}
                  onChange={(e) => setAdvisorDraft((prev) => ({...prev, email: e.target.value}))}
                />
              </div>
            </div>

            <div style={{marginBottom: '10px'}}>
              <label htmlFor="advBranch" className="field-lbl">Sucursal / Zona (opcional)</label>
              <input
                id="advBranch"
                type="text"
                className="inp"
                maxLength={80}
                placeholder="Ej. Matriz CDMX · Ruta Sur"
                value={advisorDraft.branch}
                onChange={(e) => setAdvisorDraft((prev) => ({...prev, branch: e.target.value}))}
              />
            </div>

            {advisorDraft.enabled && advisorPreviewParts.length > 0 && (
              <div className="subcard" style={{fontSize: '12px', marginBottom: '10px'}}>
                <div style={{fontSize: '10.5px', fontWeight: 800, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '2px'}}>
                  Vista previa en Ficha HD
                </div>
                <div style={{fontWeight: 700, color: 'var(--text)'}}>
                  {advisorPreviewParts.join(' · ')}
                </div>
              </div>
            )}

            <button type="submit" className="btn btn-pri btn-sm" style={{width: '100%'}}>
              Guardar datos de contacto
            </button>
          </form>
        </section>

        {/* Caché LRU y Modo Offline */}
        <section className="card cyan">
          <div className="sec-head">
            <h2 className="sec-title">Modo Offline y Caché WebP</h2>
            <span className="badge b-cyan tabular-nums">
              {cacheStats.count} archivos
            </span>
          </div>
          <p style={{fontSize: '12.5px', color: 'var(--muted)', margin: '0 0 10px 0'}}>
            Guarda las láminas en tu dispositivo para trabajar en campo sin señal. Limpiar esta caché <strong>no borra</strong> el índice ni tus marcas.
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
            {storagePersisted !== null && (
              <div style={{fontSize: '11px', color: 'var(--muted)', marginTop: '5px'}}>
                Almacenamiento persistente:{' '}
                <strong style={{color: storagePersisted ? 'var(--green-text)' : 'var(--amber-text)'}}>
                  {storagePersisted ? 'Protegido contra limpieza automática' : 'Estándar del navegador'}
                </strong>
              </div>
            )}
          </div>

          <div style={{display: 'flex', gap: '8px', alignItems: 'flex-end', marginBottom: '10px'}}>
            <div style={{flex: 1}}>
              <label htmlFor="lruLimitInput" className="field-lbl">Límite LRU (10 – 1000 MB)</label>
              <input
                id="lruLimitInput"
                type="number"
                min={10}
                max={1000}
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
              <span>Modo offline por módulo: {offlineCachedCount} / {offlineTotal}</span>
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
                      background: 'var(--primary)',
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
              <div style={{display: 'flex', flexDirection: 'column', gap: '6px'}}>
                <div className="grid-2" style={{gap: '6px'}}>
                  {moduleStats.count2R > 0 && (
                    <button
                      type="button"
                      className="btn btn-sec btn-sm tabular-nums"
                      style={{
                        borderColor: 'var(--primary)',
                        color: moduleStats.cov2R.cached >= moduleStats.cov2R.total && moduleStats.cov2R.total > 0 ? 'var(--muted)' : 'var(--primary)',
                      }}
                      disabled={moduleStats.cov2R.total === 0 || moduleStats.cov2R.cached >= moduleStats.cov2R.total}
                      onClick={() => onDownloadSegmentOffline(['2R'], `Módulo 2R (${moduleStats.count2R} catálogos)`)}
                    >
                      {moduleStats.cov2R.total > 0 && moduleStats.cov2R.cached >= moduleStats.cov2R.total
                        ? `2R listo (${moduleStats.cov2R.cached})`
                        : `2R (${moduleStats.cov2R.cached}/${moduleStats.cov2R.total} · ~${moduleStats.est2RMb} MB)`}
                    </button>
                  )}
                  {(moduleStats.count3R + moduleStats.count4R) > 0 && (
                    <button
                      type="button"
                      className="btn btn-sec btn-sm tabular-nums"
                      style={{
                        borderColor: 'var(--primary)',
                        color: moduleStats.cov34.cached >= moduleStats.cov34.total && moduleStats.cov34.total > 0 ? 'var(--muted)' : 'var(--primary)',
                      }}
                      disabled={moduleStats.cov34.total === 0 || moduleStats.cov34.cached >= moduleStats.cov34.total}
                      onClick={() =>
                        onDownloadSegmentOffline(
                          ['3R', '4R'],
                          `Módulo 3R y 4R (${moduleStats.count3R + moduleStats.count4R} catálogos)`,
                        )
                      }
                    >
                      {moduleStats.cov34.total > 0 && moduleStats.cov34.cached >= moduleStats.cov34.total
                        ? `3R/4R listo (${moduleStats.cov34.cached})`
                        : `3R/4R (${moduleStats.cov34.cached}/${moduleStats.cov34.total} · ~${moduleStats.est34Mb} MB)`}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className={`btn ${offlineTotal > 0 && offlineCachedCount >= offlineTotal ? 'btn-sec' : 'btn-pri'} btn-sm`}
                  style={{width: '100%'}}
                  disabled={offlineTotal === 0 || offlineCachedCount >= offlineTotal}
                  onClick={onDownloadAllOffline}
                >
                  {offlineTotal > 0 && offlineCachedCount >= offlineTotal
                    ? 'Todos los catálogos guardados offline'
                    : offlineCachedCount > 0
                      ? `Descargar faltantes (${offlineTotal - offlineCachedCount})`
                      : `Descargar todo para modo offline (~${estimatedTotalMb} MB)`}
                </button>
              </div>
            )}
            <div style={{fontSize: '11px', color: 'var(--muted)', marginTop: '6px'}}>
              Tip: también puedes descargar solo un catálogo específico o un segmento desde <strong>Catálogos</strong>.
            </div>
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

        {/* Fuente de índice */}
        <section className="card">
          <div className="sec-head">
            <h2 className="sec-title">Índice de Catálogos (IndexedDB)</h2>
            <span className="badge b-ok tabular-nums">{index.catalogs.length} cargado(s)</span>
          </div>
          <p style={{fontSize: '12.5px', color: 'var(--muted)', margin: '0 0 10px 0'}}>
            El índice se guarda en IndexedDB por módulos (2R y 3R/4R) y verifica actualizaciones automáticamente cuando hay conexión.
          </p>

          <div className="subcard tabular-nums" style={{fontSize: '12.5px'}}>
            <div>
              <strong>2R:</strong> {moduleStats.count2R} · <strong>3R:</strong> {moduleStats.count3R} · <strong>4R:</strong> {moduleStats.count4R}
            </div>
            <div><strong>Láminas:</strong> {index.plates.length.toLocaleString('es-MX')} · <strong>Piezas:</strong> {index.parts.length.toLocaleString('es-MX')}</div>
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

          <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
            <button
              type="button"
              className="btn btn-pri btn-sm"
              style={{width: '100%'}}
              disabled={loadingUrl}
              onClick={() => void handleSaveAndReload()}
            >
              {loadingUrl ? 'Actualizando…' : 'Actualizar desde URL (manifiesto 2R + 3R/4R)'}
            </button>
            <div className="grid-2" style={{gap: '6px'}}>
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={() => {
                  setImportMode('merge');
                  fileRef.current?.click();
                }}
              >
                + Agregar / Combinar JSON
              </button>
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={() => {
                  setImportMode('replace');
                  fileRef.current?.click();
                }}
              >
                Reemplazar índice JSON
              </button>
            </div>
            <div style={{fontSize: '11px', color: 'var(--muted)'}}>
              Usa <strong>+ Agregar / Combinar JSON</strong> para cargar catálogos nuevos sin borrar los ya existentes.
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleFileChange(e)}
            />
          </div>
        </section>

        {/* Integración MD Suite, Apariencia & PIN */}
        <section className="card amber">
          <div className="sec-head">
            <h2 className="sec-title">Apariencia, MD Suite y PIN</h2>
            <span className={`badge ${settings.pinEnabled ? 'b-ok' : 'b-neutral'}`}>
              PIN {settings.pinEnabled ? 'activo' : 'desactivado'}
            </span>
          </div>

          <div className="seg-tabs" role="group" aria-label="Tema visual" style={{marginBottom: '12px'}}>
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

          <label htmlFor="suiteUrlInput" className="field-lbl">
            URL para regresar a MD Suite
          </label>
          <div style={{display: 'flex', gap: '8px', marginBottom: '14px'}}>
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

          <div style={{borderTop: '1px solid var(--border)', paddingTop: '12px'}}>
            <div style={{fontSize: '12.5px', color: 'var(--muted)', marginBottom: '8px'}}>
              Protege el acceso en dispositivos compartidos con un PIN local cifrado (PBKDF2-SHA256 con salt aleatorio).
            </div>

            {settings.pinEnabled && (
              <div style={{marginBottom: '8px'}}>
                <label htmlFor="currentPinInput" className="field-lbl">
                  PIN actual (requerido para cambiar o desactivar)
                </label>
                <input
                  id="currentPinInput"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  className="inp mono"
                  placeholder="••••"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                />
              </div>
            )}

            <label htmlFor="newPinInput" className="field-lbl">
              {settings.pinEnabled ? 'Nuevo PIN (4 a 8 dígitos)' : 'Definir PIN de acceso (4 a 8 dígitos)'}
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
              <button
                type="button"
                className="btn btn-pri"
                disabled={savingPin}
                onClick={() => void handleEnableOrChangePin()}
              >
                {savingPin ? '…' : settings.pinEnabled ? 'Cambiar' : 'Activar'}
              </button>
            </div>

            {settings.pinEnabled && (
              <div className="grid-2">
                <button type="button" className="btn btn-sec btn-sm" onClick={onLockNow}>
                  Bloquear ahora
                </button>
                <button
                  type="button"
                  className="btn btn-sec btn-sm"
                  disabled={savingPin}
                  onClick={() => void handleDisablePin()}
                >
                  Desactivar PIN
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Respaldo y Restauración en Campo */}
        <section className="card blue">
          <div className="sec-head">
            <h2 className="sec-title">Respaldo y Restauración (Campo)</h2>
            <span className="badge b-info tabular-nums">{followUpCount} {followUpCount === 1 ? 'cliente' : 'clientes'}</span>
          </div>
          <p style={{fontSize: '12.5px', color: 'var(--muted)', margin: '0 0 10px 0'}}>
            Exporta en un solo archivo <strong>.json</strong> tus seguimientos de clientes, datos del asesor, marcas en láminas y favoritos para respaldarlos en Drive/WhatsApp o pasarlos a otro celular. Por seguridad, el PIN local nunca se exporta.
          </p>

          <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
            <div className="grid-2" style={{gap: '6px'}}>
              <button
                type="button"
                className="btn btn-pri btn-sm"
                onClick={() => void onExportFieldBackup(true)}
              >
                Compartir respaldo
              </button>
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={() => void onExportFieldBackup(false)}
              >
                Descargar JSON
              </button>
            </div>
            <div className="grid-2" style={{gap: '6px'}}>
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={() => {
                  setBackupImportMode('merge');
                  backupFileRef.current?.click();
                }}
              >
                + Combinar respaldo
              </button>
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={() => {
                  setBackupImportMode('replace');
                  backupFileRef.current?.click();
                }}
              >
                Restaurar respaldo
              </button>
            </div>
            <div style={{fontSize: '11px', color: 'var(--muted)'}}>
              Usa <strong>+ Combinar respaldo</strong> para unir seguimientos de tus compañeros o de otro equipo sin perder los tuyos.
            </div>
            <input
              ref={backupFileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void onImportFieldBackup(file, backupImportMode).finally(() => {
                  e.target.value = '';
                });
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
