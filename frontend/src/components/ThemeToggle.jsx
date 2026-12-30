import React from 'react';
import { useTheme } from '../context/ThemeContext';

const labels = {
  light: ' Light',
  dark: ' Dark',
};

export default function ThemeToggle() {
  const { theme, setTheme, themes } = useTheme();

  return (
    <select
      value={theme}
      onChange={(e) => setTheme(e.target.value)}
      aria-label="Select theme"
      style={{
        padding: '8px 14px',
        borderRadius: '8px',
        background: 'var(--input-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--border)',
        backdropFilter: 'blur(10px)',
        cursor: 'pointer',
        fontSize: '13px',
        fontWeight: 500,
        outline: 'none',
        transition: 'all 0.2s ease',
      }}
    >
      {themes.map((t) => (
        <option key={t} value={t} style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
          {labels[t]}
        </option>
      ))}
    </select>
  );
}