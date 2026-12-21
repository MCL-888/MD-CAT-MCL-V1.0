import React, {useState} from 'react';
import {hashPin} from '../services/appSettings';

interface PinLockGateProps {
  expectedHash: string;
  onUnlock: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const PinLockGate: React.FC<PinLockGateProps> = ({
  expectedHash,
  onUnlock,
  theme,
  onToggleTheme,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) {
      setError('Ingresa tu PIN de acceso.');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const h = await hashPin(pin);
      if (h === expectedHash) {
        onUnlock();
      } else {
        setError('PIN incorrecto. Verifica e intenta de nuevo.');
        setPin('');
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-col">
        <div className="hero-navy">
          <div className="md-badge" aria-hidden="true">
            MD
          </div>
          <div style={{flex: 1, minWidth: 0}}>
            <div className="head-font" style={{fontSize: '22px', fontWeight: 800, letterSpacing: '0.4px'}}>
              MD CATÁLOGOS
            </div>
            <div style={{fontSize: '12.5px', color: '#93C5FD', fontWeight: 500}}>
              Refacciones MD · Acceso protegido
            </div>
          </div>
          <button
            type="button"
            className="icon-circle-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
        </div>

        <form className="card" onSubmit={handleSubmit}>
          <div className="sec-head">
            <h1 className="sec-title">Desbloquear catálogos</h1>
            <span className="badge b-info">PIN activo</span>
          </div>
          <p style={{fontSize: '13px', color: 'var(--muted)', margin: '0 0 12px 0'}}>
            Ingresa tu PIN local para consultar las láminas y fichas técnicas.
          </p>

          <label htmlFor="pinGateInput" className="field-lbl">
            PIN (4 a 8 dígitos)
          </label>
          <input
            id="pinGateInput"
            className="inp mono"
            type="password"
            inputMode="numeric"
            maxLength={8}
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            style={{marginBottom: error ? '8px' : '12px', letterSpacing: '0.35em', fontSize: '18px'}}
          />

          {error && (
            <div
              role="alert"
              style={{
                background: 'var(--red-bg)',
                color: 'var(--red-text)',
                fontSize: '12.5px',
                fontWeight: 700,
                padding: '8px 10px',
                borderRadius: '10px',
                marginBottom: '12px',
              }}
            >
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-pri" style={{width: '100%'}} disabled={checking}>
            {checking ? 'Verificando…' : 'Entrar a MD Catálogos'}
          </button>
        </form>
      </div>
    </div>
  );
};
