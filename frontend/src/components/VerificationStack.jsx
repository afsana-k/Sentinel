import { motion } from 'framer-motion';

const DEFAULT_STAGES = [
  'Extracting frames (FFmpeg)',
  'Running ViT per-frame analysis',
  'Checking frames for face swaps',
  'Extracting audio track',
  'Lip-sync correlation',
  'Face and hand movement',
  'Ensemble fusion',
];

export default function VerificationStack({ activeStage = 0, stages = DEFAULT_STAGES }) {
  const list = stages && stages.length ? stages : DEFAULT_STAGES;

  return (
    <ol
      style={{
        listStyle: 'none',
        padding: 0,
        margin: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        fontSize: '0.9rem',
      }}
    >
      {list.map((s, i) => {
        const done = i < activeStage;
        const active = i === activeStage;
        return (
          <li
            key={s}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              color: done
                ? 'var(--text-muted)'
                : active
                ? 'var(--accent)'
                : 'var(--text-secondary)',
              opacity: done ? 0.6 : 1,
              transition: 'color 0.25s ease, opacity 0.25s ease',
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: done
                  ? 'var(--success)'
                  : active
                  ? 'var(--accent)'
                  : 'var(--border-strong)',
                boxShadow: active ? '0 0 12px var(--accent-glow)' : 'none',
                flexShrink: 0,
                transition: 'background 0.25s ease, box-shadow 0.25s ease',
              }}
            />
            {active ? (
              <motion.span
                initial={{ opacity: 0.4 }}
                animate={{ opacity: [0.4, 1, 0.4] }}
                transition={{ duration: 1.4, repeat: Infinity }}
              >
                {s}
              </motion.span>
            ) : (
              <span style={{ textDecoration: done ? 'line-through' : 'none' }}>
                {s}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}