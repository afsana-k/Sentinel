import React from 'react';
import { Link } from 'react-router-dom';
import BackButton from '../components/BackButton';
import SentinelLogo from '../components/SentinelLogo';
import LineIcon, { IconTile } from '../components/LineIcon';

export default function AboutPage() {
  const stats = [
    { label: 'AI Models and Detectors', value: '8+' },
    { label: 'Detection Modalities', value: '5' },
    { label: 'AI Voices Caught (unheard voices)', value: '97%' },
    { label: 'Own Model on 40 Unseen Videos', value: '95%' },
  ];

  const features = [
    { icon: 'image', title: 'Image Deepfake Detection', desc: 'Our own Vision Transformer and Sightengine\'s commercial detector look for face swaps and AI-generated pictures, with a confidence score.' },
    { icon: 'video', title: 'Video Temporal Analysis', desc: 'Frames across the whole clip are scored, and the face is checked for flicker, twitching and lips that do not match the voice. Hands are checked for merging or vanishing.' },
    { icon: 'mic', title: 'Voice Clone Detection', desc: 'Our own voice model, built on XLS-R speech features, recognises AI-generated speech. Two public models give a second opinion.' },
    { icon: 'link', title: 'URL Threat Scanning', desc: 'A Random Forest model, 14 warning patterns and Google Safe Browsing check each link.' },
    { icon: 'mail', title: 'Phishing Email Analysis', desc: 'Pressure language, brand impersonation, links and risky attachments are checked in the email text.' },
    { icon: 'chart', title: 'Forensic Reporting', desc: 'Export Word reports with the case ID, file hash, and confidence breakdown.' },
  ];

  const values = [
    { icon: 'search', title: 'Transparency', desc: 'We show confidence scores, say Uncertain when we are not sure, and record sign-ins and scans.' },
    { icon: 'lock', title: 'Privacy', desc: 'Kept files are encrypted, visible only to the person who uploaded them, and deleted after 30 days. Images and video frames are sent to Sightengine (or Reality Defender) for checking.' },
    { icon: 'scale', title: 'Defensibility', desc: 'SHA-256 file hashes, case IDs and timestamps help show that a file has not changed.' },
    { icon: 'globe', title: 'Accessibility', desc: 'Free to use, runs in the browser, and needs no installation.' },
  ];

  const tech = [
    { name: 'React 19', role: 'Frontend UI' },
    { name: 'Vite 8', role: 'Build tool' },
    { name: 'Node.js 24', role: 'Backend runtime' },
    { name: 'Express 4', role: 'API framework' },
    { name: 'MongoDB 8', role: 'Database' },
    { name: 'JWT', role: 'Authentication' },
    { name: 'Hugging Face', role: 'AI inference' },
    { name: 'FFmpeg', role: 'Video and audio processing' },
    { name: 'Random Forest', role: 'URL classifier' },
    { name: 'Python Flask', role: 'Model server' },
  ];

  return (
    <div style={{ padding: '60px 24px', maxWidth: '1200px', margin: '0 auto' }}>
      <BackButton />

      <div style={{ textAlign: 'center', marginBottom: '80px' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '18px' }}>
          <SentinelLogo size={96} />
        </div>
        <h1 style={{
          fontSize: 'clamp(36px, 5vw, 56px)',
          fontWeight: 800,
          marginBottom: '20px',
          background: 'linear-gradient(135deg, var(--accent), var(--accent-hover))',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
        }}>
          About Sentinel AI
        </h1>
        <p style={{ fontSize: 'clamp(16px, 2vw, 20px)', color: 'var(--text-secondary)', maxWidth: '760px', margin: '0 auto', lineHeight: 1.6 }}>
          A deepfake detection and digital forensics platform designed to help
          organizations and individuals check suspicious media, links and emails.
        </p>
      </div>

      <div className="glass-panel" style={{ padding: '48px 40px', marginBottom: '60px' }}>
        <h2 style={{ color: 'var(--text-primary)', fontSize: '28px', marginBottom: '20px' }}><LineIcon name="target" size={22} style={{ marginRight: 10, color: 'var(--accent)' }} />Our Mission</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '17px', lineHeight: 1.8 }}>
          To democratize deepfake detection by providing transparent and auditable
          tools to organizations and individuals across the
          UAE and broader region. As synthetic media becomes increasingly
          indistinguishable from reality, we believe verification should be
          fast, accessible, and honest about its limitations.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '20px', marginBottom: '80px' }}>
        {stats.map((s) => (
          <div key={s.label} className="glass-panel" style={{ padding: '32px 24px', textAlign: 'center' }}>
            <div style={{
              fontSize: '36px',
              fontWeight: 800,
              background: 'linear-gradient(135deg, var(--accent), var(--accent-hover))',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
              marginBottom: '8px',
            }}>
              {s.value}
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>{s.label}</div>
          </div>
        ))}
      </div>

      <h2 style={{ color: 'var(--text-primary)', fontSize: '32px', marginBottom: '8px', textAlign: 'center' }}>What We Detect</h2>
      <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '40px' }}>Multi-modal analysis across five threat vectors</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px', marginBottom: '80px' }}>
        {features.map((f) => (
          <div key={f.title} className="glass-panel" style={{ padding: '28px 24px' }}>
            <IconTile name={f.icon} />
            <h3 style={{ color: 'var(--text-primary)', fontSize: '18px', marginBottom: '10px' }}>{f.title}</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: 1.6 }}>{f.desc}</p>
          </div>
        ))}
      </div>

      <h2 style={{ color: 'var(--text-primary)', fontSize: '32px', marginBottom: '8px', textAlign: 'center' }}>Our Values</h2>
      <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '40px' }}>The principles that guide every design decision</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '24px', marginBottom: '80px' }}>
        {values.map((v) => (
          <div key={v.title} className="glass-panel" style={{ padding: '28px 24px' }}>
            <IconTile name={v.icon} />
            <h3 style={{ color: 'var(--text-primary)', fontSize: '17px', marginBottom: '10px' }}>{v.title}</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: 1.6 }}>{v.desc}</p>
          </div>
        ))}
      </div>

      <h2 style={{ color: 'var(--text-primary)', fontSize: '32px', marginBottom: '8px', textAlign: 'center' }}>Technology Stack</h2>
      <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '40px' }}>Built with modern, widely used tools</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '80px' }}>
        {tech.map((t) => (
          <div key={t.name} className="glass-panel" style={{ padding: '20px 24px' }}>
            <div style={{ color: 'var(--accent)', fontSize: '15px', fontWeight: 600 }}>{t.name}</div>
            <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '4px' }}>{t.role}</div>
          </div>
        ))}
      </div>

      <div className="glass-panel" style={{ padding: '48px 40px', marginBottom: '60px' }}>
        <h2 style={{ color: 'var(--text-primary)', fontSize: '26px', marginBottom: '20px' }}><LineIcon name="scale" size={22} style={{ marginRight: 10, color: 'var(--accent)' }} />UAE Legal Framework</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '16px', lineHeight: 1.8, marginBottom: '16px' }}>
          Sentinel AI is designed with UAE cybercrime law in mind,
          particularly <strong style={{ color: 'var(--accent)' }}>Federal Decree-Law No. 34 of 2021</strong> on
          countering rumours and cybercrimes. It covers online fraud and altering someone's photos or recordings to harm them.
          Sentinel AI is not an official or government-approved service.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '20px' }}>
          {[
            { label: 'Ministry of Interior', url: 'https://www.moi.gov.ae' },
            { label: 'Dubai Police', url: 'https://www.dubaipolice.gov.ae' },
            { label: 'TDRA / aeCERT', url: 'https://www.tdra.gov.ae' },
            { label: 'Emergency: 999', url: 'tel:999' },
          ].map((link) => (
            <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ textDecoration: 'none', fontSize: '14px', padding: '10px 20px' }}>
              {link.label} ↗
            </a>
          ))}
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '32px 40px', marginBottom: '60px', borderLeft: '3px solid var(--warning)' }}>
        <h3 style={{ color: 'var(--warning)', fontSize: '18px', marginBottom: '12px' }}><LineIcon name="alert" size={22} style={{ marginRight: 10, color: 'var(--accent)' }} />Important Disclaimer</h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '15px', lineHeight: 1.7 }}>
          Sentinel AI provides probabilistic assessments based on machine learning models.
          Results are not legal determinations of authenticity. False positives and false negatives
          are possible. Users should consult official UAE authorities for formal cybercrime reporting.
        </p>
      </div>

      <div style={{ textAlign: 'center' }}>
        <h2 style={{ color: 'var(--text-primary)', fontSize: '28px', marginBottom: '16px' }}>Ready to verify?</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '28px' }}>Start scanning images and videos in seconds.</p>
        <div style={{ display: 'flex', gap: '16px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link to="/deepfake"><button className="btn-primary">Start Scanning</button></Link>
          <Link to="/enterprise"><button className="btn-secondary">Enterprise Features</button></Link>
        </div>
      </div>
    </div>
  );
}