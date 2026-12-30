import React, { useEffect, useState } from 'react';
import LineIcon from '../components/LineIcon';
import { authService } from '../services/authService';
import api from '../services/api';
import BackButton from '../components/BackButton';

export default function SettingsPage() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('profile');
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [pwMessage, setPwMessage] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);

  const user = authService.getCurrentUser();

  useEffect(() => {
    const fetchHistory = async () => {
      try {
        const data = await authService.getLoginHistory();
        setHistory(data);
      } catch (err) {
        setError('Could not load login history');
      } finally {
        setLoading(false);
      }
    };
    if (tab === 'activity') fetchHistory();
  }, [tab]);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwMessage('');
    if (pwForm.newPassword !== pwForm.confirm) { setPwError('New passwords do not match'); return; }
    if (pwForm.newPassword.length < 6) { setPwError('Password must be at least 6 characters'); return; }
    setPwLoading(true);
    try {
      await api.post('/auth/change-password', { currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword });
      setPwMessage('Password changed successfully');
      setPwForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      setPwError(err.response?.data?.message || 'Change failed');
    } finally {
      setPwLoading(false);
    }
  };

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

  const inputStyle = {
    width: '100%',
    padding: '12px 16px',
    background: 'var(--input-bg)',
    border: '1px solid var(--input-border)',
    borderRadius: '8px',
    color: 'var(--text-primary)',
    fontSize: '14px',
    outline: 'none',
    marginBottom: '12px',
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'Never';
    return new Date(dateStr).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div style={{ padding: '48px 24px', maxWidth: '900px', margin: '0 auto' }}>
      <BackButton />

      <h1 style={{ color: 'var(--text-primary)', fontSize: '32px', marginBottom: '12px' }}>Account Settings</h1>
      <p style={{ color: 'var(--text-secondary)', marginBottom: '32px' }}>Manage your profile, security, and login activity.</p>

      <div style={{ marginBottom: '24px' }}>
        <button style={tabStyle(tab === 'profile')} onClick={() => setTab('profile')}>Profile</button>
        <button style={tabStyle(tab === 'security')} onClick={() => setTab('security')}>Security</button>
        <button style={tabStyle(tab === 'activity')} onClick={() => setTab('activity')}>Login Activity</button>
      </div>

      {tab === 'profile' && (
        <div className="glass-panel" style={{ padding: '32px' }}>
          <h2 style={{ color: 'var(--text-primary)', fontSize: '20px', marginBottom: '20px' }}>Profile Information</h2>
          {[
            { label: 'Name', value: user?.name },
            { label: 'Email', value: user?.email },
            { label: 'Organization', value: user?.organization || 'Not set' },
            { label: 'Role', value: user?.role },
            { label: 'Member Since', value: formatDate(user?.createdAt) },
          ].map((row) => (
            <div key={row.label} style={{ marginBottom: '16px' }}>
              <div style={{ color: 'var(--text-secondary)', fontSize: '12px', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '1px' }}>{row.label}</div>
              <div style={{ color: 'var(--text-primary)', fontSize: '15px' }}>{row.value}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'security' && (
        <div className="glass-panel" style={{ padding: '32px' }}>
          <h2 style={{ color: 'var(--text-primary)', fontSize: '20px', marginBottom: '20px' }}>Change Password</h2>
          {pwMessage && (
            <div style={{ padding: '12px', background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '8px', color: '#6ee7b7', marginBottom: '16px', fontSize: '13px' }}>
              {pwMessage}
            </div>
          )}
          {pwError && (
            <div style={{ padding: '12px', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '8px', color: '#fca5a5', marginBottom: '16px', fontSize: '13px' }}>
              {pwError}
            </div>
          )}
          <form onSubmit={handleChangePassword}>
            <input type={showPw ? 'text' : 'password'} placeholder="Current password" value={pwForm.currentPassword} onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })} style={inputStyle} required />
            <input type={showPw ? 'text' : 'password'} placeholder="New password (min 6 chars)" value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} style={inputStyle} minLength={6} required />
            <input type={showPw ? 'text' : 'password'} placeholder="Confirm new password" value={pwForm.confirm} onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })} style={inputStyle} minLength={6} required />
            <button type="button" onClick={() => setShowPw(!showPw)} style={{ marginBottom: '12px', background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '12px' }}>
              <LineIcon name={showPw ? 'eyeOff' : 'eye'} size={15} /> {showPw ? 'Hide passwords' : 'Show passwords'}
            </button>
            <button type="submit" className="btn-primary" disabled={pwLoading} style={{ width: '100%' }}>
              {pwLoading ? 'Changing...' : 'Change Password'}
            </button>
          </form>
        </div>
      )}

      {tab === 'activity' && (
        <div className="glass-panel" style={{ padding: '32px' }}>
          <h2 style={{ color: 'var(--text-primary)', fontSize: '20px', marginBottom: '20px' }}>Login Activity</h2>
          {loading && <p style={{ color: 'var(--text-secondary)' }}>Loading...</p>}
          {error && <p style={{ color: '#fca5a5' }}>{error}</p>}
          {!loading && history.length === 0 && <p style={{ color: 'var(--text-secondary)' }}>No activity yet.</p>}
          {!loading && history.length > 0 && (
            <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
              {history.map((entry) => (
                <div key={entry._id} style={{ padding: '12px 16px', background: 'var(--input-bg)', borderRadius: '8px', marginBottom: '8px', borderLeft: `3px solid ${entry.status === 'failed' ? '#ef4444' : '#10b981'}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ color: 'var(--text-primary)', fontSize: '13px', fontWeight: 600, textTransform: 'capitalize' }}>{entry.action.replace('_', ' ')}</span>
                    <span style={{ color: entry.status === 'failed' ? '#ef4444' : '#10b981', fontSize: '11px', fontWeight: 600, textTransform: 'uppercase' }}>{entry.status}</span>
                  </div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '12px', marginBottom: '2px' }}>{formatDate(entry.timestamp)}</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '11px' }}>{entry.device} · {entry.ip}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}