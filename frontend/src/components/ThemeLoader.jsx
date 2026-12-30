export default function ThemeLoader({ label = 'Analyzing…', size = 64 }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '16px',
      }}
    >
      <div style={{ width: size, height: size, position: 'relative' }}>
        <span
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            border: '3px solid var(--border)',
          }}
        />
        <span
          className="theme-loader-arc"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            border: '3px solid transparent',
            borderTopColor: 'var(--accent)',
            boxShadow: '0 0 24px var(--accent-glow)',
          }}
        />
      </div>
      <span
        style={{
          fontSize: '0.9rem',
          color: 'var(--text-secondary)',
          letterSpacing: '0.04em',
        }}
      >
        {label}
      </span>
    </div>
  );
}