import React, { useEffect, useRef, useState } from 'react';
import VerificationStack from './VerificationStack';

/**
 * Inline "analysing" panel: spinner, what is being checked, elapsed time and a
 * step-by-step list. Same look as the Deepfake page's analysing step, so every
 * scan page shows progress the same way (instead of a dark pop-up box).
 * The steps advance on a timer: they show what the pipeline does, not live
 * server progress; the last step stays active until the result arrives.
 */
export default function ScanProgress({ title = 'Analyzing…', subtitle, stages = [], stageMs = 1500, expected }) {
  const [active, setActive] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const tick = setInterval(() => setElapsed((e) => e + 1), 1000);
    const step = setInterval(() => setActive((s) => Math.min(s + 1, Math.max(stages.length - 1, 0))), stageMs);
    return () => {
      clearInterval(tick);
      clearInterval(step);
    };
  }, [stageMs, stages.length]);

  return (
    <div
      ref={ref}
      className="glass-panel"
      role="status"
      aria-live="polite"
      style={{ padding: '24px 20px', textAlign: 'center', maxWidth: '520px', margin: '0 auto 28px' }}
    >
      <div style={{ width: '48px', height: '48px', margin: '0 auto 16px', position: 'relative' }}>
        <span style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '3px solid var(--border)' }} />
        <span
          className="theme-loader-arc"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            border: '3px solid transparent',
            borderTopColor: 'var(--accent)',
            boxShadow: '0 0 20px var(--accent-glow)',
          }}
        />
      </div>
      <div style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 700, marginBottom: '4px' }}>{title}</div>
      {subtitle && <div style={{ color: 'var(--text-secondary)', fontSize: '12px', marginBottom: '4px' }}>{subtitle}</div>}
      <div style={{ color: 'var(--text-muted)', fontSize: '11px', fontFamily: 'monospace', marginBottom: '20px' }}>
        Elapsed: {elapsed}s{expected ? ` · Expected: ${expected}` : ''}
      </div>
      {stages.length > 0 && (
        <div style={{ maxWidth: '360px', margin: '0 auto', textAlign: 'left' }}>
          <VerificationStack activeStage={active} stages={stages} />
        </div>
      )}
    </div>
  );
}
