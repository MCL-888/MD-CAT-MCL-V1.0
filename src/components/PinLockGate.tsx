import React, {useEffect, useState} from 'react';
import {hashPin, isLegacyPinHash, verifyPin} from '../services/appSettings';

interface PinLockGateProps {
  expectedHash: string;
  onUnlock: (upgradedHash?: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const LOCKOUT_KEY = 'md_catalogos_pin_lockout_v2';
const MAX_ATTEMPTS = 5;
const LOCKOUT_STEPS_MS = [30_000, 120_000, 300_000];

interface LockoutState {
  attempts: number;
  lockedUntil: number;
  strikes: number;
}

function readLockoutState(): LockoutState {
  try {
    const raw = localStorage.getItem(LOCKOUT_KEY);
    if (!raw) return {attempts: 0, lockedUntil: 0, strikes: 0};
    const parsed = JSON.parse(raw) as Partial<LockoutState>;
    return {
      attempts: typeof parsed.attempts === 'number' && parsed.attempts >= 0 ? parsed.attempts : 0,
      lockedUntil: typeof parsed.lockedUntil === 'number' && parsed.lockedUntil >= 0 ? parsed.lockedUntil : 0,
      strikes: typeof parsed.strikes === 'number' && parsed.strikes >= 0 ? parsed.strikes : 0,
    };
  } catch {
    return {attempts: 0, lockedUntil: 0, strikes: 0};
  }
}

function saveLockoutState(attempts: number, lockedUntil: number, strikes: number): void {
  try {
    localStorage.setItem(LOCKOUT_KEY, JSON.stringify({attempts, lockedUntil, strikes}));
  } catch {
    // ignore storage quota errors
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
  const [lockState, setLockState] = useState<LockoutState>(() => readLockoutState());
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
        saveLockoutState(0, 0, 0);
        setLockState({attempts: 0, lockedUntil: 0, strikes: 0});
        // Silently upgrade legacy SHA-256 hash to PBKDF2-SHA256 upon valid login
        let upgraded: string | undefined;
        if (isLegacyPinHash(expectedHash)) {
          upgraded = await hashPin(pin);
        }
        onUnlock(upgraded);
      } else {
        const nextAttempts = lockState.attempts + 1;
        if (nextAttempts >= MAX_ATTEMPTS) {
          const strikeIdx = Math.min(lockState.strikes, LOCKOUT_STEPS_MS.length - 1);
          const durationMs = LOCKOUT_STEPS_MS[strikeIdx];
          const nextStrikes = lockState.strikes + 1;
          const until = Date.now() + durationMs;
          saveLockoutState(0, until, nextStrikes);
          setLockState({attempts: 0, lockedUntil: until, strikes: nextStrikes});
          setNowTs(Date.now());
          const waitText = durationMs >= 60_000 ? `${Math.round(durationMs / 60_000)} min` : `${Math.round(durationMs / 1000)} s`;
          setError(`Demasiados intentos fallidos. Espera ${waitText} para intentar de nuevo.`);
        } else {
          saveLockoutState(nextAttempts, 0, lockState.strikes);
          setLockState({attempts: nextAttempts, lockedUntil: 0, strikes: lockState.strikes});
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
            <div style={{fontSize: '12.5px', color: '#7DD3FC', fontWeight: 500}}>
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
