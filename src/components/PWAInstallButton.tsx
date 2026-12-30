import React, {useEffect, useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showIOSGuide]);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Instalar aplicación MD Catálogos"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          minHeight: compact ? '36px' : '42px',
          padding: compact ? '0 10px' : '0 14px',
          borderRadius: '999px',
          border: '1px solid rgba(125,211,252,0.55)',
          background: 'linear-gradient(135deg, #0B5ED7, #00B4D8)',
          color: '#FFFFFF',
          fontSize: '12px',
          fontWeight: 800,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        <span>{compact ? 'Instalar' : 'Instalar App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Agregar MD Catálogos a Pantalla de Inicio en iOS Safari"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            minHeight: compact ? '36px' : '42px',
            padding: compact ? '0 10px' : '0 14px',
            borderRadius: '999px',
            border: '1px solid rgba(125,211,252,0.5)',
            background: 'rgba(11,94,215,0.32)',
            color: '#E0F2FE',
            fontSize: '12px',
            fontWeight: 800,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <span>{compact ? 'iOS App' : 'Instalar en iOS'}</span>
        </button>

        {showIOSGuide && (
          <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && setShowIOSGuide(false)}>
            <div className="modal-card" style={{maxWidth: '400px'}}>
              <div className="sec-head">
                <h3 className="sec-title">Instalar MD Catálogos en iPhone / iPad</h3>
                <button type="button" className="btn btn-sec btn-sm" onClick={() => setShowIOSGuide(false)}>
                  Cerrar
                </button>
              </div>
              <p style={{fontSize: '13.5px', lineHeight: 1.5, color: 'var(--text)', margin: '0 0 12px 0'}}>
                Para instalar MD Catálogos y consultarlo desde tu pantalla de inicio:
              </p>
              <div className="subcard" style={{fontSize: '13px', lineHeight: 1.55}}>
                <div>
                  1. Toca el botón <strong>Compartir</strong> en la barra de Safari.
                </div>
                <div style={{marginTop: '6px'}}>
                  2. Desplázate y toca <strong>Agregar a inicio</strong>.
                </div>
                <div style={{marginTop: '6px'}}>
                  3. Confirma con <strong>Agregar</strong>.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-pri"
                style={{width: '100%', marginTop: '8px'}}
                onClick={() => setShowIOSGuide(false)}
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
