import React, { useEffect, useState } from 'react';
import LineIcon from '../components/LineIcon';
import { useParams } from 'react-router-dom';
import api from '../services/api';
import BackButton from '../components/BackButton';

export default function UserDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const res = await api.get(`/admin/users/${id}`);
        setData(res.data);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load user detail');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [id]);

  const formatDate = (d) => (d ? new Date(d).toLocaleString('en-GB') : 'Never');

  if (loading) {
    return (
      <div style={{ padding: '48px 24px', maxWidth: '1200px', margin: '0 auto' }}>
        <BackButton />
        <div className="glass-panel" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: '48px 24px', maxWidth: '1200px', margin: '0 auto' }}>
        <BackButton />
        <div style={{ padding: '20px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '8px', color: '#fca5a5' }}>
          {error}
        </div>
      </div>
    );
  }

  const { user, scans } = data;

  return (
    <div style={{ padding: '48px 24px', maxWidth: '1200px', margin: '0 auto' }}>
      <BackButton />

      <div className="glass-panel" style={{ padding: '32px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '20px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
              <h1 style={{ color: 'var(--text-primary)', fontSize: '28px', margin: 0 }}>
                {user.name}
              </h1>
              <span
                style={{
                  padding: '3px 10px',
                  background: user.isOnline ? 'rgba(16,185,129,0.15)' : 'rgba(128,128,128,0.1)',
                  border: `1px solid ${user.isOnline ? 'rgba(16,185,129,0.3)' : 'var(--border)'}`,
                  borderRadius: '12px',
                  color: user.isOnline ? '#10b981' : 'var(--text-secondary)',
                  fontSize: '11px',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                }}
              >
                {user.isOnline ? '● Online' : '○ Offline'}
              </span>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '12px' }}>
              {user.email}
            </p>
            <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', fontSize: '13px' }}>
              <InfoCell label="Role" value={user.role} />
              <InfoCell label="Total Scans" value={scans.length} />
              <InfoCell label="Current IP" value={user.currentLoginIp || '—'} mono />
              <InfoCell label="Last IP" value={user.lastLoginIp || '—'} mono />
              <InfoCell label="Last Seen" value={formatDate(user.lastSeenAt)} />
            </div>
          </div>
          <div
            style={{
              padding: '12px 16px',
              background: 'rgba(6, 182, 212, 0.08)',
              border: '1px solid rgba(6, 182, 212, 0.2)',
              borderRadius: '8px',
              maxWidth: '320px',
            }}
          >
            <div style={{ color: 'var(--accent)', fontSize: '11px', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '6px' }}>
              <LineIcon name="lock" size={13} /> Privacy Protected
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: '12px', lineHeight: 1.5 }}>
              File content is user-private. Only SHA-256 hashes and metadata are shown for forensic audit.
            </div>
          </div>
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '24px' }}>
        <h2 style={{ color: 'var(--text-primary)', fontSize: '18px', marginBottom: '16px' }}>
          Scan Evidence ({scans.length})
        </h2>

        {scans.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', padding: '20px 0', textAlign: 'center' }}>
            This user has no scans yet.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  <th style={th}>Case ID</th>
                  <th style={th}>SHA-256 Hash</th>
                  <th style={th}>Type</th>
                  <th style={th}>Verdict</th>
                  <th style={th}>Conf.</th>
                  <th style={th}>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {scans.map((s, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: '12px' }}>
                      {s.caseId || '—'}
                    </td>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: '11px', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.sha256 || 'Not hashed'}
                    </td>
                    <td style={td}>{s.fileType}</td>
                    <td style={td}>
                      <span
                        style={{
                          color:
                            s.verdict === 'fake' || s.verdict === 'malicious'
                              ? '#ef4444'
                              : s.verdict === 'real' || s.verdict === 'safe'
                              ? '#10b981'
                              : '#f59e0b',
                          fontWeight: 600,
                          fontSize: '12px',
                        }}
                      >
                        {s.verdict}
                      </span>
                    </td>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: '12px' }}>{s.confidence}%</td>
                    <td style={{ ...td, fontSize: '12px' }}>{formatDate(s.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function InfoCell({ label, value, mono }) {
  return (
    <div>
      <div style={{ color: 'var(--text-secondary)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
        {label}
      </div>
      <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontFamily: mono ? 'monospace' : 'inherit', textTransform: label === 'Role' ? 'capitalize' : 'none' }}>
        {value}
      </div>
    </div>
  );
}

const th = {
  textAlign: 'left',
  padding: '10px 12px',
  color: 'var(--text-secondary)',
  fontSize: '11px',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
};

const td = {
  padding: '12px 12px',
  color: 'var(--text-primary)',
  fontSize: '13px',
};
