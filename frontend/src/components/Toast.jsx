import React, { createContext, useContext, useState, useCallback } from 'react';

const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const push = useCallback((message, type = 'info', duration = 3000) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), duration);
  }, []);

  const colors = {
    info:    { bg: 'var(--info-bg)',    border: 'var(--info)',    color: 'var(--info)' },
    success: { bg: 'var(--success-bg)', border: 'var(--success)', color: 'var(--success)' },
    error:   { bg: 'var(--danger-bg)',  border: 'var(--danger)',  color: 'var(--danger)' },
    warning: { bg: 'var(--warning-bg)', border: 'var(--warning)', color: 'var(--warning)' },
  };

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div style={{
        position: 'fixed', bottom: '24px', right: '24px', zIndex: 9999,
        display: 'flex', flexDirection: 'column', gap: '10px',
        pointerEvents: 'none',
      }}>
        {toasts.map((t) => {
          const c = colors[t.type] || colors.info;
          return (
            <div key={t.id} style={{
              padding: '12px 18px',
              background: c.bg,
              border: `1px solid ${c.border}`,
              borderRadius: '12px',
              color: c.color,
              fontSize: '13px', fontWeight: 600,
              backdropFilter: 'blur(20px)',
              boxShadow: `0 8px 24px rgba(0,0,0,0.2), 0 0 20px ${c.border}33`,
              animation: 'toastIn 0.35s cubic-bezier(0.22,1,0.36,1)',
              pointerEvents: 'auto',
              maxWidth: '320px',
              display: 'flex', alignItems: 'center', gap: '10px',
            }}>
              <span style={{ fontSize: '14px' }}>
                {t.type === 'success' ? '✓' : t.type === 'error' ? '⚠' : t.type === 'warning' ? '⚠' : 'ℹ'}
              </span>
              {t.message}
            </div>
          );
        })}
      </div>
      <style>{`
        @keyframes toastIn {
          from { opacity: 0; transform: translateX(40px) scale(0.95); }
          to   { opacity: 1; transform: translateX(0) scale(1); }
        }
      `}</style>
    </ToastContext.Provider>
  );
}