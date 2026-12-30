import React, { useEffect, useState } from 'react';
import axios from 'axios';
import api from '../services/api';
import { authService } from '../services/authService';

// Logged in: the person's own latest scans (private to them).
// Logged out, or when the server can't be reached: fixed examples, labelled as examples.
const EXAMPLES = [
  { type: 'IMAGE', name: 'profile_photo.jpg', verdict: 'REAL' },
  { type: 'VIDEO', name: 'interview.mp4', verdict: 'FAKE' },
  { type: 'VOICE', name: 'voice_note.wav', verdict: 'FAKE' },
  { type: 'URL', name: 'example-login.tk', verdict: 'MALICIOUS' },
  { type: 'EMAIL', name: 'invoice_request.msg', verdict: 'SUSPICIOUS' },
  { type: 'URL', name: 'wikipedia.org', verdict: 'SAFE' },
].map((e, i) => ({ ...e, id: `example-${i}`, age: '' }));

const colorOf = (v) =>
  ['REAL', 'SAFE'].includes(v) ? 'var(--success)' : ['FAKE', 'MALICIOUS'].includes(v) ? 'var(--danger)' : 'var(--warning)';

function ageOf(date) {
  const s = Math.max(0, (Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function typeOf(scan) {
  if (scan.scanType === 'url') return 'URL';
  if (scan.scanType === 'phishing') return 'EMAIL';
  if (scan.fileType === 'audio') return 'VOICE';
  return (scan.fileType || 'file').toUpperCase();
}

export default function LiveActivityFeed() {
  const [mine, setMine] = useState(null); // null = show examples

  useEffect(() => {
    if (!authService.isAuthenticated()) return undefined;
    let alive = true;
    // plain axios: an expired login must not push people off the public home page
    axios
      .get(`${api.defaults.baseURL}/history`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('sentinel-token')}` },
      })
      .then((res) => {
        if (!alive || !Array.isArray(res.data)) return;
        setMine(
          res.data.slice(0, 6).map((s) => ({
            id: s._id,
            type: typeOf(s),
            name: s.originalName,
            verdict: s.verdict === 'inconclusive' ? 'UNCERTAIN' : (s.verdict || '').toUpperCase(),
            age: ageOf(s.createdAt),
          }))
        );
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const events = mine || EXAMPLES;

  return (
    <div style={{
      background: 'var(--bg-glass-hi)',
      border: '1px solid var(--glass-border-hi)',
      borderRadius: '16px',
      padding: '18px',
      backdropFilter: 'blur(20px)',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)',
      maxWidth: '480px',
      width: '100%',
      margin: '0 auto',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        marginBottom: '14px', paddingBottom: '12px',
        borderBottom: '1px solid var(--border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="pulse-dot" style={{
            width: '7px', height: '7px', borderRadius: '50%',
            background: 'var(--success)', boxShadow: '0 0 10px var(--success)',
            display: 'inline-block',
          }} />
          <span style={{
            fontSize: '10.5px', fontWeight: 800, letterSpacing: '1.4px',
            textTransform: 'uppercase', color: 'var(--success)',
          }}>
            {mine ? 'Your Recent Scans' : 'Example Activity'}
          </span>
        </div>
        <span style={{
          fontSize: '10px', fontFamily: 'var(--font-mono)',
          color: 'var(--text-muted)', fontWeight: 600,
        }}>
          {mine ? `${events.length} latest` : 'examples'}
        </span>
      </div>

      {/* Feed */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {events.length === 0 && (
          <div style={{ color: 'var(--text-muted)', fontSize: '12.5px', padding: '14px 4px' }}>
            No scans yet. Your latest results will appear here, visible only to you.
          </div>
        )}
        {events.map((ev, i) => (
          <div
            key={ev.id}
            style={{
              display: 'flex', alignItems: 'center', gap: '10px',
              padding: '8px 10px',
              background: 'var(--bg-glass)',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              fontSize: '11.5px',
              animation: i === 0 ? 'slideInEvent 0.4s cubic-bezier(0.22,1,0.36,1)' : 'none',
              opacity: Math.max(1 - i * 0.1, 0.5),
            }}
          >
            <span style={{
              fontSize: '9px', fontWeight: 800,
              color: 'var(--text-muted)', fontFamily: 'var(--font-mono)',
              minWidth: '40px', letterSpacing: '0.3px',
            }}>
              {ev.type}
            </span>
            <span style={{
              flex: 1, color: 'var(--text-secondary)',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {ev.name}
            </span>
            <span style={{
              fontSize: '10px', fontWeight: 800,
              color: colorOf(ev.verdict), fontFamily: 'var(--font-mono)',
              letterSpacing: '0.5px',
            }}>
              {ev.verdict}
            </span>
            <span style={{
              fontSize: '9px', color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)', minWidth: '34px', textAlign: 'right',
            }}>
              {ev.age}
            </span>
          </div>
        ))}
      </div>

      <style>{`
        @keyframes slideInEvent {
          from { opacity: 0; transform: translateY(-8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}

