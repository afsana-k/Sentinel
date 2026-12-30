import React from 'react';
import { Link } from 'react-router-dom';
import BackButton from '../components/BackButton';
import LineIcon, { IconTile } from '../components/LineIcon';
import { authService } from '../services/authService';

// Shows honestly what works today and what is still planned.
function StatusTag({ planned }) {
  const color = planned ? 'var(--text-muted)' : 'var(--success)';
  return (
    <span style={{ fontSize: '11px', fontWeight: 700, color, border: `1px solid ${planned ? 'var(--border-strong, var(--border))' : 'var(--success)'}`, borderRadius: '999px', padding: '2px 9px', whiteSpace: 'nowrap' }}>
      {planned ? 'Planned' : 'Available'}
    </span>
  );
}

export default function EnterprisePage() {
  const loggedIn = authService.isAuthenticated();
  const features = [
    { icon: 'users', title: 'Role-Based Access Control', desc: 'Admins manage users and see platform activity. Analyst and Viewer roles exist and currently have the same access.' },
    { icon: 'list', title: 'Audit Trail', desc: 'Sign-ins, failed sign-ins, sign-outs and password changes are logged with time, IP and device. Every scan is saved as a case.' },
    { icon: 'key', planned: true, title: 'API Keys', desc: 'Programmatic access with scoped permissions and revocation.' },
    { icon: 'chart', title: 'Usage Dashboard', desc: 'Admins see total scans, scans per user, and fake and real counts. Quota tracking is planned.' },
    { icon: 'gauge', planned: true, title: 'Rate Limiting', desc: 'Fair-use quotas per tier to prevent abuse and ensure availability.' },
    { icon: 'export', planned: true, title: 'Bulk Export', desc: 'CSV / JSON export of all case records for compliance and reporting.' },
    { icon: 'file', title: 'Forensic Reports', desc: 'Word (DOCX) reports with SHA-256 file hashes and case IDs. PDF export and digital signatures are planned.' },
    { icon: 'globe', title: 'UAE Reporting Links', desc: 'Links to the Ministry of Interior, Dubai Police and TDRA for official reporting. Not a compliance certification.' },
    { icon: 'bell', planned: true, title: 'Notifications', desc: 'In-app and email notifications for scan completion, quotas, and assignments. Password reset emails already work.' },
    { icon: 'webhook', planned: true, title: 'Webhooks', desc: 'Real-time event delivery to your SOC or ticketing system.' },
    { icon: 'building', planned: true, title: 'Multi-Tenant', desc: 'Organization isolation with shared case visibility controls.' },
    { icon: 'shield', title: 'Enterprise Security', desc: 'Hashed passwords, signed login tokens, restricted origins, and AES-256 encryption of kept files. 2FA is planned.' },
  ];

  const tiers = [
    {
      name: 'Free',
      price: '$0',
      period: '/forever',
      highlight: false,
      features: ['50 scans / month (no limit today)', 'Image & video detection', 'Case history', { text: 'Community support', planned: true }],
    },
    {
      name: 'Pro',
      price: '$29',
      period: '/month · planned price',
      highlight: true,
      features: [{ text: '1,000 scans / month', planned: true }, 'All detection types (free today)', 'Word forensic reports (free today)', { text: 'PDF reports', planned: true }, { text: 'API access', planned: true }, { text: 'Priority support', planned: true }],
    },
    {
      name: 'Enterprise',
      price: 'Custom',
      period: '· planned',
      highlight: false,
      features: ['Unlimited scans', 'SSO + SAML', 'Dedicated infrastructure', 'SLA + 24/7 support', 'Custom model training', 'On-premise deployment'].map((text) => ({ text, planned: true })),
    },
  ];

  return (
    <div style={{ padding: '60px 24px', maxWidth: '1280px', margin: '0 auto' }}>
      <BackButton />

      {/* HERO */}
      <div style={{ textAlign: 'center', marginBottom: '80px' }}>
        <div
          style={{
            display: 'inline-block',
            padding: '6px 16px',
            background: 'rgba(6, 182, 212, 0.15)',
            border: '1px solid rgba(6, 182, 212, 0.3)',
            borderRadius: '20px',
            color: 'var(--accent)',
            fontSize: '13px',
            fontWeight: 600,
            marginBottom: '20px',
          }}
        >
          FOR TEAMS
        </div>
        <h1
          style={{
            fontSize: 'clamp(36px, 5vw, 56px)',
            fontWeight: 800,
            marginBottom: '20px',
            background: 'linear-gradient(135deg, var(--accent), var(--accent-hover))',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
          }}
        >
          Built for Serious Teams
        </h1>
        <p
          style={{
            fontSize: 'clamp(16px, 2vw, 20px)',
            color: 'var(--text-secondary)',
            maxWidth: '720px',
            margin: '0 auto 32px',
            lineHeight: 1.6,
          }}
        >
          Analysts, investigators and security teams need more than a scanner.
          Sentinel AI has case records, sign-in logs, roles and Word reports today.
          Each feature below shows what is available and what is planned.
        </p>
        <div style={{ display: 'flex', gap: '16px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link to={loggedIn ? '/deepfake' : '/register'}>
            <button className="btn-primary">{loggedIn ? 'Start Scanning' : 'Try Free'}</button>
          </Link>
          <button className="btn-secondary" disabled title="The sales contact is not open yet" style={{ opacity: 0.6, cursor: 'not-allowed' }}>Contact Sales (coming soon)</button>
        </div>
      </div>

      {/* FEATURES */}
      <h2 style={{ color: 'var(--text-primary)', fontSize: '32px', marginBottom: '8px', textAlign: 'center' }}>
        Enterprise Features
      </h2>
      <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '48px' }}>
        Tools to investigate, document, and report
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '24px',
          marginBottom: '80px',
        }}
      >
        {features.map((f) => (
          <div key={f.title} className="glass-panel" style={{ padding: '28px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <IconTile name={f.icon} />
              <StatusTag planned={f.planned} />
            </div>
            <h3 style={{ color: 'var(--text-primary)', fontSize: '17px', marginBottom: '10px' }}>
              {f.title}
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: 1.6 }}>
              {f.desc}
            </p>
          </div>
        ))}
      </div>

      {/* PRICING */}
      <h2 style={{ color: 'var(--text-primary)', fontSize: '32px', marginBottom: '8px', textAlign: 'center' }}>
        Pricing
      </h2>
      <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '48px' }}>
        Every account is free today, with all scanners and no monthly limit. Paid plans are planned and not on sale yet.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '24px',
          marginBottom: '80px',
        }}
      >
        {tiers.map((t) => (
          <div
            key={t.name}
            className="glass-panel"
            style={{
              padding: '36px 28px',
              overflow: 'visible', // keeps the badge on the top edge from being cut off
              border: t.highlight
                ? '2px solid var(--accent)'
                : '1px solid var(--border)',
              position: 'relative',
            }}
          >
            {t.highlight && (
              <div
                style={{
                  position: 'absolute',
                  top: '-12px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '4px 14px',
                  background: 'linear-gradient(135deg, var(--accent), var(--accent-hover))',
                  borderRadius: '20px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#fff',
                }}
              >
                PLANNED NEXT
              </div>
            )}
            <h3 style={{ color: 'var(--text-primary)', fontSize: '22px', marginBottom: '8px' }}>{t.name}</h3>
            <div style={{ display: 'flex', alignItems: 'baseline', marginBottom: '24px' }}>
              <span style={{ fontSize: '36px', fontWeight: 800, color: 'var(--accent)' }}>
                {t.price}
              </span>
              <span style={{ color: 'var(--text-secondary)', fontSize: '14px', marginLeft: '6px' }}>
                {t.period}
              </span>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px' }}>
              {t.features.map((f) => (typeof f === 'string' ? { text: f } : f)).map((feat) => (
                <li
                  key={feat.text}
                  style={{
                    color: 'var(--text-secondary)',
                    fontSize: '14px',
                    padding: '8px 0',
                    display: 'flex',
                    gap: '8px',
                  }}
                >
                  <LineIcon name={feat.planned ? 'clock' : 'check'} size={16} style={{ color: feat.planned ? 'var(--text-muted)' : 'var(--success)', marginTop: 2 }} />
                  <span>{feat.text}{feat.planned && <span style={{ color: 'var(--text-muted)' }}> (planned)</span>}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* CTA */}
      <div className="glass-panel" style={{ padding: '56px 40px', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--text-primary)', fontSize: '30px', marginBottom: '16px' }}>
          Ready to secure your organization?
        </h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '32px', maxWidth: '560px', margin: '0 auto 32px' }}>
          Create a free account and try every scanner. Team plans and a sales contact will follow.
        </p>
        <div style={{ display: 'flex', gap: '16px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link to="/about">
            <button className="btn-primary">Learn More</button>
          </Link>
          <button className="btn-secondary" disabled title="The sales contact is not open yet" style={{ opacity: 0.6, cursor: 'not-allowed' }}>Email Sales (coming soon)</button>
        </div>
      </div>
    </div>
  );
}