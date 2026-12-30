import React, { useId } from 'react';

/**
 * Sentinel AI logo: shield with an "S" and a check mark.
 * Colours come from the active theme (--accent / --accent-hover), so it
 * matches Light, Dark, Blue, Green and Red automatically.
 */
export default function SentinelLogo({ size = 40, glow = true, title = 'Sentinel AI' }) {
  const id = useId().replace(/:/g, '');
  const shell = `sl-shell-${id}`;
  const face = `sl-face-${id}`;
  const metal = `sl-metal-${id}`;
  const shine = `sl-shine-${id}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title}
      style={{
        flexShrink: 0,
        overflow: 'visible',
        filter: glow ? 'drop-shadow(0 3px 10px var(--accent-glow))' : 'none',
      }}
    >
      <defs>
        {/* outer rim: bright accent fading to the darker accent */}
        <linearGradient id={shell} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" style={{ stopColor: 'var(--accent)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--accent-hover)' }} />
        </linearGradient>
        {/* inner face: deep tone of the accent */}
        <linearGradient id={face} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: 'var(--accent-hover)' }} />
          <stop offset="100%" style={{ stopColor: '#0b1220' }} />
        </linearGradient>
        {/* silver "S" */}
        <linearGradient id={metal} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#dbe4ee" />
          <stop offset="100%" stopColor="#9fb0c4" />
        </linearGradient>
        <linearGradient id={shine} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" style={{ stopColor: 'var(--accent)' }} />
        </linearGradient>
      </defs>

      {/* shield rim */}
      <path
        d="M32 2.5 L57 10.5 V29.5 C57 45.5 46.5 56 32 61.5 C17.5 56 7 45.5 7 29.5 V10.5 Z"
        fill={`url(#${shell})`}
      />
      {/* shield face */}
      <path
        d="M32 7.5 L52.5 14 V30 C52.5 43.2 44 52 32 56.6 C20 52 11.5 43.2 11.5 30 V14 Z"
        fill={`url(#${face})`}
      />
      {/* thin inner line */}
      <path
        d="M32 10.8 L49.5 16.3 V30 C49.5 41.4 42.4 49.2 32 53.3 C21.6 49.2 14.5 41.4 14.5 30 V16.3 Z"
        fill="none"
        style={{ stroke: 'var(--accent)' }}
        strokeOpacity="0.45"
        strokeWidth="0.9"
      />

      {/* S */}
      <path
        d="M41.5 21.5 C38.8 17.6 25.6 16.8 24.2 24 C22.8 31.4 41.4 29.6 40.4 38.6 C39.5 46.2 26.2 46.4 22.4 41.2"
        fill="none"
        stroke={`url(#${metal})`}
        strokeWidth="6.2"
        strokeLinecap="round"
      />

      {/* check mark, crossing the S */}
      <path
        d="M22.5 33.5 L30.5 42 L48 19.5"
        fill="none"
        stroke="#0b1220"
        strokeOpacity="0.55"
        strokeWidth="7.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M22.5 33.5 L30.5 42 L48 19.5"
        fill="none"
        stroke={`url(#${shine})`}
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* node dot at the check tip */}
      <circle cx="48" cy="19.5" r="2.3" style={{ fill: 'var(--accent)' }} stroke="#ffffff" strokeWidth="1" />
    </svg>
  );
}

/** Wordmark like the logo artwork: "SENTINEL" + "-AI" in the accent colour. */
export function SentinelWordmark({ size = 18, subtitle }) {
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', lineHeight: 1 }}>
      <span
        style={{
          fontSize: `${size}px`,
          fontWeight: 800,
          letterSpacing: '0.06em',
          color: 'var(--text-primary)',
          whiteSpace: 'nowrap',
        }}
      >
        SENTINEL<span style={{ color: 'var(--accent)' }}>-AI</span>
      </span>
      {subtitle && (
        <span
          style={{
            fontSize: '10.5px',
            fontWeight: 600,
            letterSpacing: '1.4px',
            textTransform: 'uppercase',
            color: 'var(--text-muted)',
            marginTop: '5px',
            whiteSpace: 'nowrap',
          }}
        >
          {subtitle}
        </span>
      )}
    </span>
  );
}
