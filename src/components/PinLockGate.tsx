import React, {useEffect, useState} from 'react';
import {hashPin, isLegacyPinHash, verifyPin} from '../services/appSettings';

interface PinLockGateProps {
  expectedHash: string;
  onUnlock: (upgradedHash?: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const LOCKOUT_KEY = 'md_catalogos_pin_lockout_v1';
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

function readLockoutState(): {attempts: number; lockedUntil: number} {
  try {
    const raw = sessionStorage.getItem(LOCKOUT_KEY);
    if (!raw) return {attempts: 0, lockedUntil: 0};
    const parsed = JSON.parse(raw) as {attempts?: number; lockedUntil?: number};
    return {
      attempts: typeof parsed.attempts === 'number' ? parsed.attempts : 0,
      lockedUntil: typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
    };
  } catch {
    return {attempts: 0, lockedUntil: 0};
  }
}

function saveLockoutState(attempts: number, lockedUntil: number): void {
  try {
    sessionStorage.setItem(LOCKOUT_KEY, JSON.stringify({attempts, lockedUntil}));
  } catch {
    // ignore
  }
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
  const [lockState, setLockState] = useState(() => readLockoutState());
  const [nowTs, setNowTs] = useState(() => Date.now());

  const remainingSec = Math.max(0, Math.ceil((lockState.lockedUntil - nowTs) / 1000));
  const isLockedOut = remainingSec > 0;

  useEffect(() => {
    if (!isLockedOut) return;
    const t = window.setInterval(() => setNowTs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [isLockedOut]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut) return;
    if (!pin.trim()) {
      setError('Ingresa tu PIN de acceso.');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const ok = await verifyPin(pin, expectedHash);
      if (ok) {
        saveLockoutState(0, 0);
        setLockState({attempts: 0, lockedUntil: 0});
        // Silently upgrade legacy SHA-256 hash to PBKDF2-SHA256 upon valid login
        let upgraded: string | undefined;
        if (isLegacyPinHash(expectedHash)) {
          upgraded = await hashPin(pin);
        }
        onUnlock(upgraded);
      } else {
        const nextAttempts = lockState.attempts + 1;
        if (nextAttempts >= MAX_ATTEMPTS) {
          const until = Date.now() + LOCKOUT_MS;
          saveLockoutState(0, until);
          setLockState({attempts: 0, lockedUntil: until});
          setNowTs(Date.now());
          setError('Demasiados intentos fallidos. Espera 30 segundos para intentar de nuevo.');
        } else {
          saveLockoutState(nextAttempts, 0);
          setLockState({attempts: nextAttempts, lockedUntil: 0});
          const left = MAX_ATTEMPTS - nextAttempts;
          setError(`PIN incorrecto. Te quedan ${left} ${left === 1 ? 'intento' : 'intentos'}.`);
        }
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
            <div style={{fontSize: '12.5px', color: '#6EE7B7', fontWeight: 500}}>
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
            disabled={isLockedOut}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            style={{marginBottom: error || isLockedOut ? '8px' : '12px', letterSpacing: '0.35em', fontSize: '18px'}}
          />

          {(error || isLockedOut) && (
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
              {isLockedOut
                ? `Acceso pausado por seguridad. Intenta nuevamente en ${remainingSec} s.`
                : error}
            </div>
          )}

          <button type="submit" className="btn btn-pri" style={{width: '100%'}} disabled={checking || isLockedOut}>
            {checking ? 'Verificando…' : isLockedOut ? `Espera ${remainingSec} s` : 'Entrar a MD Catálogos'}
          </button>
        </form>
      </div>
    </div>
  );
};
