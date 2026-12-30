import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SentinelLogo, { SentinelWordmark } from './SentinelLogo';
import api from '../services/api';

// Really asks the Sentinel server whether it is running (no fixed "operational" label).
function useServerStatus() {
  const [status, setStatus] = useState('checking');
  useEffect(() => {
    let alive = true;
    const base = api.defaults.baseURL;
    const url = base.startsWith('http') ? base.replace(/\/api\/?$/, '/health') : `${base}/auth/me`;
    fetch(url)
      .then((r) => alive && setStatus(r.status < 500 ? 'online' : 'offline'))
      .catch(() => alive && setStatus('offline'));
    return () => { alive = false; };
  }, []);
  return status;
}

const STATUS = {
  checking: { label: 'Checking server…', color: '#94a3b8' },
  online: { label: 'Server online', color: '#10b981' },
  offline: { label: 'Server offline', color: '#ef4444' },
};

export default function Footer() {
  const currentYear = new Date().getFullYear();
  const status = STATUS[useServerStatus()];

  const columns = [
    {
      title: 'Detection Suite',
      links: [
        { label: 'Image Deepfake', to: '/deepfake' },
        { label: 'Video Deepfake', to: '/deepfake' },
        { label: 'Voice Clone', to: '/voice' },
        { label: 'URL Scanner', to: '/url' },
        { label: 'Phishing Email', to: '/phishing' },
      ],
    },
    {
      title: 'Platform',
      links: [
        { label: 'Home', to: '/' },
        { label: 'Case History', to: '/history' },
        { label: 'Settings', to: '/settings' },
        { label: 'About', to: '/about' },
        { label: 'Enterprise', to: '/enterprise' },
      ],
    },
    {
      title: 'UAE Resources',
      links: [
        { label: 'Ministry of Interior', to: 'https://www.moi.gov.ae', external: true },
        { label: 'Dubai Police', to: 'https://www.dubaipolice.gov.ae', external: true },
        { label: 'TDRA / aeCERT', to: 'https://www.tdra.gov.ae', external: true },
        { label: 'Emergency: 999', to: 'tel:999', external: true },
      ],
    },
  ];

  return (
    <footer
      style={{
        marginTop: 'auto',
        background: 'var(--navbar-bg)',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        borderTop: '1px solid var(--border)',
      }}
    >
      <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '56px 24px 28px' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '48px',
            marginBottom: '48px',
          }}
        >
          <div style={{ maxWidth: '320px' }}>
            <Link
              to="/"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                textDecoration: 'none',
                marginBottom: '18px',
              }}
            >
              <SentinelLogo size={38} />
              <SentinelWordmark size={17} />
            </Link>
            <p style={{ color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.7, margin: 0 }}>
              Multi-modal deepfake detection and digital forensics, using our own
              vision and voice models together with a commercial detector.
            </p>
          </div>

          {columns.map((col) => (
            <div key={col.title}>
              <h4
                style={{
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                  fontWeight: 700,
                  letterSpacing: '1.2px',
                  textTransform: 'uppercase',
                  marginBottom: '18px',
                }}
              >
                {col.title}
              </h4>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {col.links.map((link) => (
                  <li key={link.label} style={{ marginBottom: '12px' }}>
                    {link.external ? (
                      <a
                        href={link.to}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          color: 'var(--text-secondary)',
                          textDecoration: 'none',
                          fontSize: '13px',
                        }}
                      >
                        {link.label}
                      </a>
                    ) : (
                      <Link
                        to={link.to}
                        style={{
                          color: 'var(--text-secondary)',
                          textDecoration: 'none',
                          fontSize: '13px',
                        }}
                      >
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div style={{ height: '1px', background: 'var(--border)', marginBottom: '24px' }} />

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <p style={{ color: 'var(--text-secondary)', fontSize: '12px', margin: 0 }}>
            © {currentYear} Sentinel AI. All rights reserved.
          </p>
          <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', fontSize: '12px' }}>
            <span style={{ color: 'var(--text-secondary)' }}>
              UAE Federal Decree-Law No. 34 of 2021
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                color: 'var(--text-secondary)',
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: status.color,
                  boxShadow: `0 0 8px ${status.color}`,
                }}
              />
              {status.label}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}