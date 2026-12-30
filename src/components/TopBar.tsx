import React from 'react';
import {sanitizeSuiteUrl} from '../services/appSettings';
import {PWAInstallButton} from './PWAInstallButton';

interface TopBarProps {
  catalogCount: number;
  partCount: number;
  theme: 'light' | 'dark';
  mdSuiteUrl: string;
  pinEnabled: boolean;
  onToggleTheme: () => void;
  onLockNow: () => void;
  onGoHome: () => void;
  onOpenSettings: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  catalogCount,
  partCount,
  theme,
  mdSuiteUrl,
  pinEnabled,
  onToggleTheme,
  onLockNow,
  onGoHome,
  onOpenSettings,
}) => {
  const safeSuiteUrl = sanitizeSuiteUrl(mdSuiteUrl);
  return (
    <header className="topbar">
      <button
        type="button"
        className="brand-row"
        onClick={onGoHome}
        aria-label="Ir al buscador principal de MD Catálogos"
        style={{background: 'transparent', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer', color: '#fff'}}
      >
        <div className="md-badge" aria-hidden="true">
          MD
        </div>
        <div style={{minWidth: 0}}>
          <div className="brand-title">MD CATÁLOGOS</div>
          <div className="brand-sub">Refacciones MD</div>
        </div>
      </button>

      <div className="topbar-actions">
        {partCount > 0 && (
          <div className="stats-pill tabular-nums" title="Catálogos y refacciones en IndexedDB">
            <span>{catalogCount} {catalogCount === 1 ? 'catálogo' : 'catálogos'}</span>
            <span aria-hidden="true">·</span>
            <span>{partCount.toLocaleString('es-MX')} pzas.</span>
          </div>
        )}

        <PWAInstallButton compact />

        {safeSuiteUrl ? (
          <a
            href={safeSuiteUrl}
            className="suite-link-btn"
            rel="noopener noreferrer"
            title="Regresar a MD Suite"
            aria-label="Volver a MD Suite"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
            <span className="suite-link-label">MD Suite</span>
          </a>
        ) : (
          <button
            type="button"
            className="suite-link-btn is-unconfigured"
            onClick={onOpenSettings}
            title="Configurar URL de MD Suite en Ajustes"
            aria-label="Configurar enlace a MD Suite"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
            <span className="suite-link-label">MD Suite</span>
          </button>
        )}

        {pinEnabled && (
          <button
            type="button"
            className="icon-circle-btn"
            onClick={onLockNow}
            title="Bloquear con PIN"
            aria-label="Bloquear con PIN"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </button>
        )}

        <button
          type="button"
          className="icon-circle-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
        >
          {theme === 'dark' ? (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
            </svg>
          ) : (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
};
