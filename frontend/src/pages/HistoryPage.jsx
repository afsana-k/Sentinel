import React, { useEffect, useState } from 'react';
import LineIcon from '../components/LineIcon';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import api from '../services/api';
import BackButton from '../components/BackButton';

export default function HistoryPage() {
  const [scans, setScans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(null);
  const [viewing, setViewing] = useState(null); // { scan, url, text, kind, loading, error }

  // open the case's own file (only its owner can; the server checks)
  const handleView = async (s) => {
    if (s.scanType === 'url') {
      setViewing({ scan: s, kind: 'url' });
      return;
    }
    setViewing({ scan: s, loading: true });
    try {
      const res = await api.get(`/result/${s._id}/file`, { responseType: 'blob' });
      const type = res.data.type || '';
      const kind = type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video'
        : type.startsWith('audio/') ? 'audio' : type.startsWith('text/') ? 'text' : 'file';
      const text = kind === 'text' ? await res.data.text() : null;
      setViewing({ scan: s, kind, text, url: URL.createObjectURL(res.data) });
    } catch (err) {
      let msg = 'The file could not be opened.';
      try {
        const body = JSON.parse(await err.response?.data?.text());
        if (body?.message) msg = body.message;
      } catch { /* keep the default message */ }
      setViewing({ scan: s, error: msg });
    }
  };

  const closeView = () => {
    if (viewing?.url) URL.revokeObjectURL(viewing.url);
    setViewing(null);
  };

  useEffect(() => {
    if (!viewing) return undefined;
    const onKey = (e) => e.key === 'Escape' && closeView();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const fetchHistory = async () => {
    try {
      const res = await api.get('/history');
      setScans(res.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this scan? This cannot be undone.')) return;
    try {
      await api.delete(`/result/${id}`);
      setScans((prev) => prev.filter((s) => s._id !== id));
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete');
    }
  };

  const handleDownload = async (id, caseId) => {
    setDownloading(id);
    try {
      const res = await api.get(`/result/${id}/report`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `sentinel-report-${caseId || id}.docx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to download report');
    } finally {
      setDownloading(null);
    }
  };

  const verdictColor = (v) =>
    v === 'fake' || v === 'malicious'
      ? '#ef4444'
      : v === 'real' || v === 'safe'
      ? '#10b981'
      : '#f59e0b';

  return (
    <div style={{ padding: '48px 24px', maxWidth: '1400px', margin: '0 auto' }}>
      <BackButton />

      <div style={{ marginBottom: '40px' }}>
        <h1 style={{ color: 'var(--text-primary)', fontSize: '36px', marginBottom: '8px' }}>
          Scan History
        </h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          Your past detections and case records.
        </p>
      </div>

      {loading && (
        <div className="glass-panel" style={{ padding: '48px', textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading...
        </div>
      )}

      {error && (
        <div style={{ padding: '16px 20px', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '10px', color: '#fca5a5', marginBottom: '24px' }}>
          {error}
        </div>
      )}

      {!loading && !error && scans.length === 0 && (
        <div className="glass-panel" style={{ padding: '60px 24px', textAlign: 'center' }}>
          <LineIcon name="inbox" size={44} style={{ color: 'var(--accent)', marginBottom: 16 }} />
          <h3 style={{ color: 'var(--text-primary)', marginBottom: '8px' }}>No scans yet</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '24px' }}>
            Start by uploading an image, video, audio, or URL to scan.
          </p>
          <Link to="/deepfake">
            <button className="btn-primary">Start Scanning</button>
          </Link>
        </div>
      )}

      {!loading && scans.length > 0 && (
        <div className="glass-panel" style={{ padding: '8px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th style={th}>Case ID</th>
                <th style={th}>File</th>
                <th style={th}>Type</th>
                <th style={th}>Verdict</th>
                <th style={th}>Confidence</th>
                <th style={th}>Date</th>
                <th style={th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {scans.map((s) => (
                <tr key={s._id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ ...td, fontFamily: 'monospace', fontSize: '12px' }}>
                    {s.caseId || '—'}
                  </td>
                  <td style={td}>{s.originalName}</td>
                  <td style={td}>{s.fileType}</td>
                  <td style={td}>
                    <span style={{ color: verdictColor(s.verdict), fontWeight: 600 }}>
                      {s.verdict}
                    </span>
                  </td>
                  <td style={td}>{s.confidence}%</td>
                  <td style={td}>{new Date(s.createdAt).toLocaleString()}</td>
                  <td style={td}>
                    <button
                      onClick={() => handleView(s)}
                      style={{ ...actionBtn, opacity: s.hasFile || s.scanType === 'url' ? 1 : 0.55 }}
                      title={s.hasFile || s.scanType === 'url' ? 'View the scanned file (only you can see it)' : 'The file for this case is no longer kept'}
                    >
                      <LineIcon name="eye" size={14} /> View
                    </button>
                    <button
                      onClick={() => handleDownload(s._id, s.caseId)}
                      disabled={downloading === s._id}
                      style={actionBtn}
                      title="Download forensic report (Word)"
                    >
                      {downloading === s._id ? '…' : <><LineIcon name="file" size={14} /> Report</>}
                    </button>
                    <button
                      onClick={() => handleDelete(s._id)}
                      style={{ ...actionBtn, color: '#ef4444', borderColor: 'rgba(239,68,68,0.3)' }}
                      title="Delete this scan"
                      aria-label="Delete this scan"
                    >
                      <LineIcon name="trash" size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {viewing && createPortal(
        <div
          onMouseDown={(e) => e.target === e.currentTarget && closeView()}
          style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}
        >
          <div role="dialog" aria-label="Scanned file" style={{ width: 'min(820px, 100%)', maxHeight: '88vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-card, var(--bg-elevated, #111827))', border: '1px solid var(--border)', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,0.35)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: '16px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {viewing.scan.originalName}
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '3px', fontFamily: 'monospace' }}>
                  {viewing.scan.caseId} · <span style={{ color: verdictColor(viewing.scan.verdict), fontWeight: 600 }}>{viewing.scan.verdict}</span> {viewing.scan.confidence}% · {new Date(viewing.scan.createdAt).toLocaleString()}
                </div>
              </div>
              <button onClick={closeView} aria-label="Close" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>

            <div style={{ padding: '18px 20px', overflow: 'auto', display: 'flex', justifyContent: 'center' }}>
              {viewing.loading && <div style={{ color: 'var(--text-muted)', padding: '30px' }}>Opening the file…</div>}
              {viewing.error && <div style={{ color: 'var(--text-secondary)', padding: '30px', textAlign: 'center' }}>{viewing.error}</div>}
              {viewing.kind === 'image' && <img src={viewing.url} alt="Scanned file" style={{ maxWidth: '100%', maxHeight: '64vh', borderRadius: '10px' }} />}
              {viewing.kind === 'video' && <video src={viewing.url} controls style={{ maxWidth: '100%', maxHeight: '64vh', borderRadius: '10px', background: '#000' }} />}
              {viewing.kind === 'audio' && <audio src={viewing.url} controls style={{ width: '100%' }} />}
              {viewing.kind === 'text' && (
                <pre style={{ margin: 0, width: '100%', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '13px', lineHeight: 1.55, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono, monospace)' }}>{viewing.text}</pre>
              )}
              {viewing.kind === 'url' && (
                <div style={{ width: '100%' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginBottom: '8px' }}>Scanned link (shown as text only, so it can&apos;t be opened by accident):</div>
                  <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: '13px', color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)' }}>{viewing.scan.originalName}</pre>
                </div>
              )}
              {viewing.kind === 'file' && <div style={{ color: 'var(--text-secondary)', padding: '30px' }}>This file type can&apos;t be previewed.</div>}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '12px 20px', borderTop: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '12px' }}>
              <span><LineIcon name="lock" size={13} /> Only you can see this file. It is deleted automatically 30 days after the scan.</span>
              {viewing.url && (
                <a href={viewing.url} download={viewing.scan.originalName} style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' }}>Download</a>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

const th = {
  textAlign: 'left',
  padding: '14px 16px',
  color: 'var(--text-secondary)',
  fontSize: '13px',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
};

const td = {
  padding: '14px 16px',
  color: 'var(--text-primary)',
  fontSize: '14px',
};

const actionBtn = {
  padding: '6px 12px',
  background: 'var(--input-bg)',
  border: '1px solid var(--input-border)',
  borderRadius: '6px',
  color: 'var(--text-secondary)',
  fontSize: '12px',
  fontWeight: 600,
  cursor: 'pointer',
  marginRight: '6px',
  transition: 'all 0.2s ease',
};