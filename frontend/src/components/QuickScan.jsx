import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { setPendingUpload } from '../utils/pendingUpload';
import { useToast } from './Toast';
import LineIcon from './LineIcon';

export default function QuickScan() {
  const [mode, setMode] = useState('url');
  const [value, setValue] = useState('');
  const [file, setFile] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);
  const navigate = useNavigate();
  const toast = useToast();

  const resetAll = () => {
    setValue('');
    setFile(null);
    setResult(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleScan = async () => {
    setError(null);
    setResult(null);

    // --- URL mode: call real Random Forest backend ---
    if (mode === 'url') {
      if (!value.trim()) {
        toast?.('Enter a URL first', 'warning');
        return;
      }
      setScanning(true);
      try {
        const res = await api.post('/detect/url', { url: value.trim() });
        // Expected backend shape: { verdict, confidence, fake_score, real_score, details }
        const v = (res.data.verdict || '').toUpperCase();
        const color =
          v === 'MALICIOUS' ? 'var(--danger)' :
          v === 'SAFE' ? 'var(--success)' :
          'var(--warning)';
        setResult({
          verdict: v || 'UNKNOWN',
          confidence: Math.round(res.data.confidence || 0),
          color,
          raw: res.data,
        });
        toast?.(`${v} — ${Math.round(res.data.confidence || 0)}%`, v === 'SAFE' ? 'success' : 'error');
      } catch (err) {
        const msg = err?.response?.data?.message || err.message || 'Scan failed';
        if (err?.response?.status === 401) {
          setError('Sign in required — redirecting…');
          setTimeout(() => navigate('/login'), 1200);
        } else {
          setError(msg);
          toast?.(msg, 'error');
        }
      } finally {
        setScanning(false);
      }
      return;
    }

    // --- File mode: route to the real detection page which has the full pipeline ---
    if (!file) {
      toast?.('Choose a file first', 'warning');
      return;
    }
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isVideo && !isImage) {
      toast?.('Only image or video for this widget', 'warning');
      return;
    }
    // Preserve the file across navigation via sessionStorage
    try {
      // We pass the file via the Deepfake page — it has proper upload UI.
      // Simplest reliable path: just navigate, user re-drops (fast).
      navigate(isVideo ? '/deepfake?type=video&autostart=true' : '/deepfake?type=image&autostart=true');
      toast?.('Opening full detection pipeline…', 'info', 1600);
    } catch (e) {
      setError('Could not route to detection page');
    }
  };

  const handleFileChange = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith('image/') && !f.type.startsWith('video/')) {
      toast?.('Only image or video for this widget', 'warning');
      return;
    }
    // Hand the file to the deepfake page; the user starts it with Enter, Space or the button.
    setPendingUpload(f);
    navigate('/deepfake');
  };

  return (
    <div style={{
      background: 'var(--bg-glass-hi)',
      border: '1px solid var(--glass-border-hi)',
      borderRadius: '16px',
      padding: '20px',
      backdropFilter: 'blur(20px)',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06), 0 0 40px var(--accent-glow)',
      maxWidth: '480px', width: '100%', margin: '0 auto',
    }}>
      <div style={{
        fontSize: '11px', fontWeight: 800, letterSpacing: '1.4px',
        textTransform: 'uppercase', color: 'var(--accent)', marginBottom: '4px',
        display: 'flex', alignItems: 'center', gap: '8px',
      }}>
        <LineIcon name="zap" size={15} />
        Quick Scan
      </div>
      <div style={{
        fontSize: '10.5px', color: 'var(--text-muted)',
        marginBottom: '12px', fontFamily: 'var(--font-mono)',
      }}>
        {mode === 'url'
          ? 'Random Forest model · warning patterns · Safe Browsing'
          : 'Opens the full image and video scanner'}
      </div>

      {/* Mode toggle */}
      <div style={{
        display: 'flex', gap: '4px', padding: '3px',
        background: 'var(--bg-input)', borderRadius: '10px',
        marginBottom: '12px',
      }}>
        {[
          { key: 'url', label: 'URL' },
          { key: 'file', label: 'File' },
        ].map((m) => (
          <button
            key={m.key}
            onClick={() => { setMode(m.key); resetAll(); }}
            style={{
              flex: 1, padding: '7px 12px',
              background: mode === m.key ? 'var(--accent)' : 'transparent',
              color: mode === m.key ? 'var(--text-inverse)' : 'var(--text-secondary)',
              border: 'none', borderRadius: '7px',
              fontSize: '11.5px', fontWeight: 700,
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Input */}
      <div style={{ display: 'flex', gap: '8px' }}>
        {mode === 'url' ? (
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleScan()}
            placeholder="https://suspicious-site.com/login"
            style={{
              flex: 1, padding: '10px 14px',
              background: 'var(--bg-input)',
              border: '1px solid var(--glass-border)',
              borderRadius: '10px',
              color: 'var(--text-primary)',
              fontSize: '12px', fontFamily: 'var(--font-mono)',
              outline: 'none',
            }}
          />
        ) : (
          <label style={{
            flex: 1, padding: '10px 14px',
            background: 'var(--bg-input)',
            border: '1px dashed var(--glass-border-hi)',
            borderRadius: '10px',
            color: file ? 'var(--text-primary)' : 'var(--text-secondary)',
            fontSize: '12px',
            cursor: 'pointer', textAlign: 'center',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(2)} MB` : 'Click to select image or video'}
            <input
              ref={fileInputRef}
              type="file"
              hidden
              accept="image/*,video/*"
              onChange={handleFileChange}
            />
          </label>
        )}
        <button
          onClick={handleScan}
          disabled={scanning}
          className="btn-primary"
          style={{ padding: '10px 20px', fontSize: '12px', minWidth: '76px' }}
        >
          {scanning ? '…' : 'Scan'}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div style={{
          marginTop: '12px', padding: '10px 14px',
          background: 'var(--danger-bg)',
          border: '1px solid var(--danger)',
          borderRadius: '10px',
          color: 'var(--danger)', fontSize: '11.5px',
        }}>
          {error}
        </div>
      )}

      {/* Result — only shown for URL scans (file routes away) */}
      {result && (
        <div className="fade-in" style={{
          marginTop: '14px', padding: '12px 16px',
          background: 'var(--bg-glass)',
          border: `1px solid ${result.color}`,
          borderRadius: '10px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontSize: '13px', fontWeight: 800, color: result.color,
              letterSpacing: '0.8px', marginBottom: '2px',
            }}>
              {result.verdict}
            </div>
            <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
              {result.confidence}% confidence
            </div>
          </div>
          <button
            onClick={() => navigate(`/url?q=${encodeURIComponent(value)}`)}
            style={{
              padding: '7px 14px',
              background: 'var(--accent)', color: 'var(--text-inverse)',
              border: 'none', borderRadius: '8px',
              fontSize: '11px', fontWeight: 700,
              cursor: 'pointer', whiteSpace: 'nowrap',
            }}
          >
            Full report →
          </button>
        </div>
      )}
    </div>
  );
}