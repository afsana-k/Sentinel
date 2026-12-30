// Shared building blocks for the scanner pages (URL, voice, email):
// the same look as the deepfake detection page — input card + "What gets
// checked" panel, then a result card with a headline, % badge and score bars.
import React, { useState } from 'react';
import api from '../services/api';

export const TONE = {
  danger: 'var(--danger, #ef4444)',
  warning: 'var(--warning, #f59e0b)',
  success: 'var(--success, #10b981)',
  neutral: 'var(--text-secondary)',
};

// ---------- layout ----------
export function ToolGrid({ children, side }) {
  return (
    <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'stretch', marginBottom: '20px' }}>
      <div className="glass-panel" style={{ flex: '1.6 1 380px', padding: '14px', minWidth: 0 }}>
        {children}
      </div>
      {side}
    </div>
  );
}

export function SidePanel({ title = 'What gets checked', items, footer }) {
  return (
    <div className="glass-panel" style={{ flex: '1 1 280px', padding: '20px 22px' }}>
      <div
        style={{
          color: 'var(--accent)',
          fontSize: '12px',
          fontWeight: 700,
          letterSpacing: '1.4px',
          textTransform: 'uppercase',
          marginBottom: '14px',
        }}
      >
        {title}
      </div>
      {items.map((it) => (
        <CheckItem key={it.title} {...it} />
      ))}
      {footer && (
        <>
          <div style={{ borderTop: '1px solid var(--border)', margin: '12px 0 10px' }} />
          {footer}
        </>
      )}
    </div>
  );
}

export function CheckItem({ icon, title, desc }) {
  return (
    <div style={{ display: 'flex', gap: '12px', marginBottom: '12px' }}>
      <IconBadge size={34}>{icon}</IconBadge>
      <div>
        <div style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: '14px' }}>{title}</div>
        <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '3px', lineHeight: 1.45 }}>{desc}</div>
      </div>
    </div>
  );
}

export function Chips({ label, items }) {
  return (
    <>
      <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginBottom: '10px' }}>{label}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {items.map((g) => (
          <span
            key={g}
            style={{
              border: '1px solid var(--border)',
              borderRadius: '999px',
              padding: '4px 10px',
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
            }}
          >
            {g}
          </span>
        ))}
      </div>
    </>
  );
}

export function IconBadge({ children, size = 36, round = false }) {
  return (
    <span
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: round ? '50%' : '10px',
        background: 'var(--accent-subtle)',
        color: 'var(--accent)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {children}
    </span>
  );
}

export function DashedArea({ active, children, minHeight = '240px', style }) {
  return (
    <div
      style={{
        height: '100%',
        minHeight,
        border: `2px dashed ${active ? 'var(--accent)' : 'var(--border-strong, var(--border))'}`,
        borderRadius: '16px',
        padding: '22px 20px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        background: active ? 'var(--accent-subtle)' : 'radial-gradient(circle at 50% 25%, var(--accent-subtle), transparent 65%)',
        transition: 'all 0.25s ease',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function BigIcon({ children }) {
  return (
    <div
      style={{
        width: '60px',
        height: '60px',
        borderRadius: '50%',
        background: 'var(--bg-elevated, var(--bg-input))',
        boxShadow: 'var(--shadow-md)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: '14px',
        color: 'var(--accent)',
      }}
    >
      {children}
    </div>
  );
}

export function OrDivider() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', maxWidth: '420px', margin: '0 auto 12px' }}>
      <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>or</span>
      <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
    </div>
  );
}

export function ActionTile({ icon, title, sub, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '10px 16px',
        minWidth: '180px',
        background: 'var(--bg-elevated, var(--bg-input))',
        border: '1px solid var(--border)',
        borderRadius: '12px',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        textAlign: 'left',
        fontFamily: 'inherit',
        transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
      }}
      onMouseEnter={(e) => {
        if (disabled) return;
        e.currentTarget.style.borderColor = 'var(--accent)';
        e.currentTarget.style.boxShadow = '0 4px 18px var(--accent-glow)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = 'var(--border)';
        e.currentTarget.style.boxShadow = 'none';
      }}
    >
      <IconBadge size={32}>{icon}</IconBadge>
      <span>
        <span style={{ display: 'block', color: 'var(--text-primary)', fontWeight: 700, fontSize: '14px' }}>{title}</span>
        {sub && <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '12px', marginTop: '2px' }}>{sub}</span>}
      </span>
    </button>
  );
}

export function SmallButton({ children, onClick, disabled, title }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 12px',
        background: 'var(--bg-elevated, var(--bg-input))',
        border: '1px solid var(--border)',
        borderRadius: '8px',
        color: 'var(--text-secondary)',
        fontSize: '12px',
        fontWeight: 600,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        fontFamily: 'inherit',
      }}
    >
      {children}
    </button>
  );
}

export function Kbd({ children }) {
  return (
    <span
      style={{
        border: '1px solid var(--border)',
        borderRadius: '4px',
        padding: '0 5px',
        fontSize: '11px',
        fontFamily: 'monospace',
        color: 'var(--text-secondary)',
      }}
    >
      {children}
    </span>
  );
}

export function ErrorBanner({ message }) {
  if (!message) return null;
  return (
    <div
      style={{
        padding: '14px 18px',
        background: 'rgba(239, 68, 68, 0.12)',
        border: '1px solid rgba(239, 68, 68, 0.3)',
        borderRadius: '10px',
        color: 'var(--danger, #ef4444)',
        marginBottom: '20px',
        fontSize: '14px',
      }}
    >
      {message}
    </div>
  );
}

// ---------- result pieces ----------
export function ResultCard({ children }) {
  return (
    <div className="glass-panel" style={{ padding: '22px 24px', marginBottom: '32px' }}>
      {children}
    </div>
  );
}

export function ResultColumns({ left, right }) {
  return (
    <div style={{ display: 'flex', gap: '36px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <div style={{ flex: '1 1 320px', minWidth: 0 }}>{left}</div>
      <div style={{ flex: '1.2 1 360px', minWidth: 0, textAlign: 'left' }}>{right}</div>
    </div>
  );
}

export function VerdictHeader({ headline, color, score, scoreTitle, notes = [], chip }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' }}>
      <div style={{ minWidth: 0 }}>
        <h2 style={{ color, fontSize: '22px', fontWeight: 800, lineHeight: 1.15, margin: 0, letterSpacing: '-0.01em' }}>
          {headline}
        </h2>
        {chip && (
          <span
            style={{
              display: 'inline-block',
              marginTop: '8px',
              background: color,
              color: '#fff',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '10px',
              fontWeight: 700,
              letterSpacing: '1px',
            }}
          >
            {chip}
          </span>
        )}
        {notes.filter(Boolean).map((n) => (
          <div key={n} style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '8px' }}>
            ⓘ {n}
          </div>
        ))}
      </div>
      {score != null && (
        <div
          style={{
            flexShrink: 0,
            minWidth: '104px',
            padding: '6px 12px',
            borderRadius: '14px',
            background: color,
            color: '#fff',
            fontSize: '30px',
            fontWeight: 400,
            textAlign: 'center',
            lineHeight: 1.1,
            boxShadow: 'var(--shadow-md)',
          }}
          title={scoreTitle}
        >
          {Math.round(score)}%
        </div>
      )}
    </div>
  );
}

export function ResultSection({ title, children, style }) {
  return (
    <div style={{ marginBottom: '16px', minWidth: 0, ...style }}>
      <div
        style={{
          color: 'var(--text-primary)',
          fontSize: '15px',
          fontWeight: 700,
          paddingBottom: '8px',
          marginBottom: '10px',
          borderBottom: '1px solid var(--border)',
        }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

// the reasons behind a result, in plain sentences
export function WhyList({ reasons, style }) {
  const items = (reasons || []).filter(Boolean);
  if (!items.length) return null;
  return (
    <ResultSection title="Why this result" style={{ marginTop: '18px', ...style }}>
      <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', fontSize: '13.5px', lineHeight: 1.55 }}>
        {items.map((r) => (
          <li key={r} style={{ marginBottom: '6px', overflowWrap: 'anywhere' }}>{r}</li>
        ))}
      </ul>
    </ResultSection>
  );
}

// a short line under a check: what it means and whether it counts
export function WhyLine({ children }) {
  if (!children) return null;
  return <div style={{ color: 'var(--text-muted)', fontSize: '11.5px', lineHeight: 1.45, paddingBottom: '6px' }}>{children}</div>;
}

export function ScoreBar({ why, ...bar }) {
  return (
    <>
      <ScoreBarRow {...bar} />
      <WhyLine>{why}</WhyLine>
    </>
  );
}

function ScoreBarRow({ label, value, compact, fill = TONE.danger, suffix }) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: compact ? '4px 0' : '6px 0', fontSize: compact ? '13px' : '14px' }}>
      <span style={{ flex: 1, minWidth: 0, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {label}
      </span>
      <span style={{ width: compact ? '80px' : '110px', height: '7px', borderRadius: '999px', background: 'var(--border)', overflow: 'hidden', flexShrink: 0 }}>
        <span
          style={{
            display: 'block',
            height: '100%',
            width: `${Math.max(v, v > 0 ? 3 : 0)}%`,
            background: fill,
            borderRadius: '999px',
            transition: 'width 0.6s ease',
          }}
        />
      </span>
      <span style={{ width: '48px', textAlign: 'right', color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
        {suffix ?? (v < 1 ? '<1%' : `${v}%`)}
      </span>
    </div>
  );
}

export function InfoRow({ why, ...row }) {
  return (
    <>
      <InfoRowLine {...row} />
      <WhyLine>{why}</WhyLine>
    </>
  );
}

function InfoRowLine({ label, value, color, mono }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '4px 0', fontSize: '13px' }}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span
        style={{
          color: color || 'var(--text-primary)',
          fontWeight: 600,
          fontFamily: mono ? 'monospace' : 'inherit',
          textAlign: 'right',
          wordBreak: 'break-all',
        }}
      >
        {value}
      </span>
    </div>
  );
}

export function Disclaimer({ children }) {
  return (
    <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '18px', lineHeight: 1.5 }}>
      {children}
    </div>
  );
}

export function ForensicMeta({ caseId, hash }) {
  const [copied, setCopied] = useState(null);
  if (!caseId && !hash) return null;
  const copy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };
  const row = (label, value, key, mono) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '8px 0' }}>
      <span style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase' }}>
        {label}
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <span
          style={{
            fontFamily: mono ? 'monospace' : 'inherit',
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--text-primary)',
            maxWidth: '320px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {value}
        </span>
        <SmallButton onClick={() => copy(value, key)}>{copied === key ? 'Copied' : 'Copy'}</SmallButton>
      </span>
    </div>
  );
  return (
    <div style={{ marginTop: '28px', paddingTop: '20px', borderTop: '1px solid var(--border)', textAlign: 'left' }}>
      <h4 style={{ color: 'var(--text-secondary)', marginBottom: '8px', fontSize: '11px', fontWeight: 700, letterSpacing: '1.2px', textTransform: 'uppercase' }}>
        Forensic Metadata
      </h4>
      {caseId && row('Case ID', caseId, 'caseId', false)}
      {hash && row('SHA-256', hash, 'hash', true)}
    </div>
  );
}

export async function downloadReport(result) {
  if (!result?.fileId) {
    alert('This scan was not saved, so a report cannot be downloaded.');
    return;
  }
  try {
    const response = await api.get(`/result/${result.fileId}/report`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `sentinel-report-${result.caseId || result.fileId}.docx`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  } catch {
    alert('Failed to download report.');
  }
}

export function ResultActions({ againLabel, onAgain, onHistory, result }) {
  return (
    <div style={{ marginTop: '28px', display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
      <button className="btn-primary" onClick={onAgain} style={{ minWidth: '160px' }}>
        {againLabel}
      </button>
      {result?.fileId && (
        <button className="btn-secondary" onClick={() => downloadReport(result)}>
          Download Report (.docx)
        </button>
      )}
      <button className="btn-secondary" onClick={onHistory}>
        View History →
      </button>
    </div>
  );
}

// ---------- icons ----------
const svgProps = (size) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
});
export const Icon = {
  Upload: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <path d="M12 15V3" />
      <path d="M7 8l5-5 5 5" />
      <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </svg>
  ),
  Clipboard: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    </svg>
  ),
  Link: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </svg>
  ),
  Mic: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10v1a7 7 0 0 0 14 0v-1" />
      <path d="M12 18v4" />
    </svg>
  ),
  Mail: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  ),
  Brain: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <path d="M9 3a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3V3z" />
      <path d="M15 3a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3V3z" />
    </svg>
  ),
  Search: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  ),
  Shield: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  ),
  Alert: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v4" />
      <path d="M12 17.5v.5" />
    </svg>
  ),
  Paperclip: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7" />
    </svg>
  ),
  Wave: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <path d="M2 12h2M6 8v8M10 5v14M14 8v8M18 10v4M22 12h-2" />
    </svg>
  ),
  Person: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  ),
  Clock: ({ size = 20 }) => (
    <svg {...svgProps(size)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  ),
};
