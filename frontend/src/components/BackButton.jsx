import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function BackButton({ label = 'Back', to = null }) {
  const navigate = useNavigate();
  const [hover, setHover] = useState(false);

  const handleClick = () => {
    if (to) navigate(to);
    else navigate(-1);
  };

  return (
    <button
      onClick={handleClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        padding: '10px 18px',
        background: hover ? 'rgba(6, 182, 212, 0.12)' : 'var(--glass-bg)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: hover ? '1px solid var(--accent)' : '1px solid var(--glass-border)',
        borderRadius: '10px',
        color: hover ? 'var(--accent)' : 'var(--text-primary)',
        fontSize: '13px',
        fontWeight: 600,
        letterSpacing: '0.3px',
        cursor: 'pointer',
        transition: 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        marginBottom: '24px',
        transform: hover ? 'translateX(-3px)' : 'translateX(0)',
        boxShadow: hover ? '0 8px 24px var(--shadow-glow)' : '0 2px 8px rgba(0, 0, 0, 0.04)',
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>
      {label}
    </button>
  );
}