import { useEffect, useState } from 'react';

// Class demo only: the place in the waiting line, and what happens to uploaded files.
export default function ClassNotice() {
  const [line, setLine] = useState(null);
  const [open, setOpen] = useState(() => sessionStorage.getItem('sentinel-class-notice') !== 'seen');

  useEffect(() => {
    const onLine = (e) => setLine(e.detail);
    window.addEventListener('sentinel-line', onLine);
    return () => window.removeEventListener('sentinel-line', onLine);
  }, []);

  // solid page colour: the background videos are left out of the class demo (too heavy for 30 phones)
  const backdrop = <div aria-hidden="true" style={{ position: 'fixed', inset: 0, zIndex: -4, background: 'var(--bg-primary)' }} />;
  if (!line && !open) return backdrop;
  const minutes = line ? Math.max(1, Math.round(line.seconds / 60)) : 0;
  return (
    <>
    {backdrop}
    <div
      role="status"
      style={{
        position: 'fixed', left: '50%', bottom: '16px', transform: 'translateX(-50%)', zIndex: 9000,
        width: 'min(92vw, 460px)', padding: '14px 18px', borderRadius: '14px', fontSize: '13.5px', lineHeight: 1.5,
        background: 'var(--bg-secondary, #fff)', color: 'var(--text-primary)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-lg)',
      }}
    >
      {line ? (
        line.position > 0 ? (
          <>
            <strong>You are number {line.position} in line</strong>
            <div style={{ color: 'var(--text-secondary)' }}>About {minutes} minute{minutes === 1 ? '' : 's'}. Keep this page open.</div>
          </>
        ) : (
          <strong>It&apos;s your turn: your file is being checked now</strong>
        )
      ) : (
        <>
          <strong>Class demo</strong>
          <div style={{ color: 'var(--text-secondary)', margin: '4px 0 10px' }}>
            Only upload files you are allowed to share. Files are checked on the presenter&apos;s laptop, and images and
            moments from videos are also sent to outside detection services (Sightengine, or Reality Defender as a backup).
            Your files are kept encrypted for up to 30 days; you can delete them any time in My Case History.
          </div>
          <button className="btn-primary" onClick={() => { sessionStorage.setItem('sentinel-class-notice', 'seen'); setOpen(false); }}>OK</button>
        </>
      )}
    </div>
    </>
  );
}
