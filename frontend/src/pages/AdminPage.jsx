import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { authService } from '../services/authService';
import BackButton from '../components/BackButton';

export default function AdminPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [currentUser] = useState(() => authService.getCurrentUser());

  useEffect(() => {
    if (currentUser?.role !== 'admin') {
      navigate('/');
      return;
    }

    const fetchData = async () => {
      setLoading(true);
      setError('');
      try {
        const [s, u, a] = await Promise.all([
          api.get('/admin/stats'),
          api.get('/admin/users'),
          api.get('/admin/login-activity?limit=50'),
        ]);
        setStats(s.data);
        setUsers(u.data);
        setActivity(a.data);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load admin data');
      } finally {
        setLoading(false);
      }
    };

    if (currentUser?.role === 'admin') fetchData();
  }, [currentUser?.role, navigate]);

  const tabStyle = (active) => ({
    padding: '10px 20px',
    background: active ? 'var(--accent)' : 'transparent',
    color: active ? '#fff' : 'var(--text-secondary)',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: 600,
    marginRight: '8px',
  });

  const formatDate = (d) => (d ? new Date(d).toLocaleString('en-GB') : 'Never');

  const handleRoleChange = async (userId, newRole) => {
    try {
      await api.patch(`/admin/users/${userId}/role`, { role: newRole });
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u))
      );
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update role');
    }
  };

  if (currentUser?.role !== 'admin') return null;

  return (
    <div style={{ padding: '48px 24px', maxWidth: '1400px', margin: '0 auto' }}>
      <BackButton />

      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ color: 'var(--text-primary)', fontSize: '32px', marginBottom: '8px' }}>
          Admin Dashboard
        </h1>
        <p style={{ color: 'var(--text-secondary)' }}>
          Platform overview, user management, and login activity.
        </p>
      </div>

      <div
        className="glass-panel"
        style={{
          padding: '14px 18px',
          marginBottom: '24px',
          borderLeft: '3px solid var(--accent)',
        }}
      >
        <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
          <strong style={{ color: 'var(--text-primary)' }}>Privacy notice:</strong>{' '}
          File content, filenames, and detailed analysis are user-private. As admin
          you can see metadata (hash, verdict, timestamps) for audit purposes only.
        </p>
      </div>

      <div style={{ marginBottom: '24px' }}>
        <button style={tabStyle(tab === 'overview')} onClick={() => setTab('overview')}>Overview</button>
        <button style={tabStyle(tab === 'users')} onClick={() => setTab('users')}>Users</button>
        <button style={tabStyle(tab === 'activity')} onClick={() => setTab('activity')}>Login Activity</button>
      </div>

      {error && (
        <div
          style={{
            padding: '14px 18px',
            background: 'rgba(239,68,68,0.12)',
            border: '1px solid rgba(239,68,68,0.3)',
            borderRadius: '8px',
            color: '#fca5a5',
            marginBottom: '20px',
          }}
        >
          {error}
        </div>
      )}

      {loading && (
        <div className="glass-panel" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading...
        </div>
      )}

      {!loading && tab === 'overview' && stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
          <StatCard label="Total Users" value={stats.totalUsers} />
          <StatCard label="Active Users" value={stats.activeUsers} />
          <StatCard label="Online Now" value={stats.onlineNow} color="#10b981" />
          <StatCard label="Total Scans" value={stats.totalScans} />
          <StatCard label="Successful Logins" value={stats.totalLogins} />
          <StatCard label="Failed Logins" value={stats.failedLogins} color="#ef4444" />
          <StatCard label="Scans (24h)" value={stats.recentScans} />
          <StatCard label="Logins (24h)" value={stats.recentLogins} />
          <StatCard label="Fake Detections" value={stats.verdicts?.fake || 0} color="#ef4444" />
          <StatCard label="Real Detections" value={stats.verdicts?.real || 0} color="#10b981" />
        </div>
      )}

      {!loading && tab === 'users' && (
        <div className="glass-panel" style={{ padding: '8px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th style={th}>Name</th>
                <th style={th}>Email</th>
                <th style={th}>Role</th>
                <th style={th}>Status</th>
                <th style={th}>IP Address</th>
                <th style={th}>Scans</th>
                <th style={th}>Last Activity</th>
                <th style={th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={td}>{u.name}</td>
                  <td style={td}>{u.email}</td>
                  <td style={td}>
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u.id, e.target.value)}
                      style={{
                        padding: '4px 8px',
                        background: 'var(--input-bg)',
                        border: '1px solid var(--input-border)',
                        borderRadius: '6px',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        fontSize: '12px',
                      }}
                    >
                      <option value="viewer">Viewer</option>
                      <option value="analyst">Analyst</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                  <td style={td}>
                    <OnlineBadge isOnline={u.isOnline} lastSeenAt={u.lastSeenAt} />
                  </td>
                  <td style={{ ...td, fontFamily: 'monospace', fontSize: '12px' }}>
                    {u.currentLoginIp || u.lastLoginIp || '—'}
                  </td>
                  <td style={td}>{u.scanCount}</td>
                  <td style={{ ...td, fontSize: '12px' }}>
                    {u.lastSeenAt ? formatRelative(u.lastSeenAt) : 'Never'}
                  </td>
                  <td style={td}>
                    <button
                      onClick={() => navigate(`/admin/user/${u.id}`)}
                      style={{
                        padding: '6px 12px',
                        background: 'var(--accent)',
                        border: 'none',
                        borderRadius: '6px',
                        color: '#fff',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      View →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === 'activity' && (
        <div className="glass-panel" style={{ padding: '8px' }}>
          <div style={{ maxHeight: '600px', overflowY: 'auto' }}>
            {activity.map((a) => (
              <div
                key={a._id}
                style={{
                  padding: '12px 16px',
                  background: 'var(--input-bg)',
                  borderLeft: `3px solid ${a.status === 'failed' ? '#ef4444' : 'var(--accent)'}`,
                  borderRadius: '6px',
                  marginBottom: '6px',
                  fontSize: '13px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                    {a.email} · {a.action}
                  </span>
                  <span
                    style={{
                      color: a.status === 'failed' ? '#ef4444' : '#10b981',
                      fontSize: '11px',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    {a.status}
                  </span>
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>
                  {formatDate(a.timestamp)} · {a.device} · {a.ip}
                </div>
              </div>
            ))}
            {activity.length === 0 && (
              <p style={{ color: 'var(--text-secondary)', padding: '20px', textAlign: 'center' }}>
                No activity yet.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, color }) {
  return (
    <div className="glass-panel" style={{ padding: '24px', textAlign: 'center' }}>
      <div style={{ color: 'var(--text-secondary)', fontSize: '11px', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '8px' }}>
        {label}
      </div>
      <div style={{ color: color || 'var(--text-primary)', fontSize: '32px', fontWeight: 700, fontFamily: 'monospace' }}>
        {value}
      </div>
    </div>
  );
}

function OnlineBadge({ isOnline, lastSeenAt }) {
  if (isOnline) {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '3px 10px',
          background: 'rgba(16, 185, 129, 0.15)',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          borderRadius: '12px',
          color: '#10b981',
          fontSize: '11px',
          fontWeight: 600,
        }}
      >
        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px #10b981' }} />
        Online
      </span>
    );
  }
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '3px 10px',
        background: 'rgba(128, 128, 128, 0.1)',
        border: '1px solid var(--border)',
        borderRadius: '12px',
        color: 'var(--text-secondary)',
        fontSize: '11px',
        fontWeight: 600,
      }}
    >
      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--text-secondary)' }} />
      Offline
    </span>
  );
}

function formatRelative(dateStr) {
  if (!dateStr) return 'Never';
  const diff = Date.now() - new Date(dateStr).getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return new Date(dateStr).toLocaleDateString('en-GB');
}

const th = {
  textAlign: 'left',
  padding: '12px 14px',
  color: 'var(--text-secondary)',
  fontSize: '12px',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
};

const td = {
  padding: '12px 14px',
  color: 'var(--text-primary)',
  fontSize: '13px',
};
