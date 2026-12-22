import React, {useEffect, useRef, useState} from 'react';
import {copyTextToClipboard} from '../services/clipboard';

interface CopyCodeButtonProps {
  code: string;
  onNotify?: (msg: string) => void;
  size?: 'xs' | 'sm';
  showLabel?: boolean;
  className?: string;
}

export const CopyCodeButton: React.FC<CopyCodeButtonProps> = ({
  code,
  onNotify,
  size = 'xs',
  showLabel = false,
  className = '',
}) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopied(true);
      onNotify?.(`Código copiado: ${code}`);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } else {
      onNotify?.(`No se pudo copiar automáticamente: ${code}`);
    }
  };

  return (
    <button
      type="button"
      className={`copy-code-btn copy-code-${size}${copied ? ' is-copied' : ''}${showLabel ? ' with-label' : ''}${className ? ` ${className}` : ''}`}
      onClick={(e) => void handleCopy(e)}
      aria-label={copied ? `Código ${code} copiado` : `Copiar código ${code}`}
      title={copied ? '¡Copiado!' : `Copiar ${code}`}
    >
      {copied ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      )}
      {showLabel && <span>{copied ? 'Copiado' : 'Copiar'}</span>}
    </button>
  );
};
