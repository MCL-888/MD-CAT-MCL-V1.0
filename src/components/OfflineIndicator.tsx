import React, {useEffect, useState} from 'react';

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 'calc(env(safe-area-inset-bottom) + 70px)',
        left: '12px',
        zIndex: 45,
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '6px 12px',
        borderRadius: '999px',
        background: '#D97706',
        color: '#FFFFFF',
        fontSize: '11.5px',
        fontWeight: 700,
        maxWidth: 'calc(100vw - 24px)',
        pointerEvents: 'none',
        boxShadow: '0 8px 20px rgba(0,0,0,0.25)',
      }}
    >
      <span
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          background: '#FFFFFF',
        }}
      />
      <span>Sin conexión — Datos locales en uso</span>
    </div>
  );
};
