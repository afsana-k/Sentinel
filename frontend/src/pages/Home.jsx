import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import ScrollReveal from '../components/ScrollReveal';
import AnimatedCounter from '../components/AnimatedCounter';
import LiveActivityFeed from '../components/LiveActivityFeed';
import QuickScan from '../components/QuickScan';
import LineIcon from '../components/LineIcon';
import { authService } from '../services/authService';

// Example results that show what a scan returns (not live scans). `to` is the scanner that makes that result.
const SAMPLE_SCANS = {
  real_image:   { label: 'Real Photo',   type: 'image', to: '/deepfake', verdict: 'REAL',      confidence: 98, color: '#4ade80', icon: 'check', desc: 'No face swap and no AI-generator traces found.' },
  fake_image:   { label: 'AI Image',     type: 'image', to: '/deepfake', verdict: 'FAKE',      confidence: 96, color: '#f87171', icon: 'alert', desc: 'Matches the patterns left by AI image generators.' },
  safe_url:     { label: 'Safe URL',     type: 'url',   to: '/url',      verdict: 'SAFE',      confidence: 99, color: '#4ade80', icon: 'check', desc: 'Known domain with no warning signs in the link.' },
  phish_url:    { label: 'Phishing URL', type: 'url',   to: '/url',      verdict: 'MALICIOUS', confidence: 94, color: '#f87171', icon: 'alert', desc: 'Brand impersonation and a low-reputation domain ending.' },
  real_voice:   { label: 'Real Voice',   type: 'audio', to: '/voice',    verdict: 'REAL',      confidence: 87, color: '#4ade80', icon: 'check', desc: 'The voice pattern matches human speech.' },
  cloned_voice: { label: 'Cloned Voice', type: 'audio', to: '/voice',    verdict: 'FAKE',      confidence: 79, color: '#f87171', icon: 'alert', desc: 'The voice pattern matches AI speech generators.' },
};

// Example situations Sentinel is built for (not customer quotes).
const USE_CASES = [
  { quote: 'Check a video call recording or voice note before acting on an urgent payment request.', author: 'Security teams', org: 'Fraud and impersonation', initials: 'ST' },
  { quote: 'Attach a case ID, a SHA-256 file hash and a Word report to an investigation file.', author: 'Investigators', org: 'Evidence and reporting', initials: 'IN' },
  { quote: 'Run a suspicious clip or photo through a second check before publishing it.', author: 'Newsrooms', org: 'Media verification', initials: 'NR' },
];

const Icon = ({ name, size = 16 }) => {
  const paths = {
    image:       <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></>,
    video:       <><rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4V8Z"/></>,
    mic:         <><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></>,
    link:        <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></>,
    mail:        <><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 7L2 7"/></>,
    folder:      <><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></>,
    hash:        <><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></>,
    users:       <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></>,
    activity:    <><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></>,
    fingerprint: <><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></>,
    arrow:       <><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></>,
    zap:         <><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></>,
    convert:     <><path d="M4 8h13l-3.5-3.5"/><path d="M20 16H7l3.5 3.5"/></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
};

function SpotlightCard({ children, className = '', style = {}, onClick, tilt = true, maxTilt = 5 }) {
  const ref = useRef(null);
  const handleMove = useCallback((e) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const k = el.offsetWidth / (rect.width || 1); // page zoom (compact layout) correction
    const x = (e.clientX - rect.left) * k;
    const y = (e.clientY - rect.top) * k;
    el.style.setProperty('--mx', `${x}px`);
    el.style.setProperty('--my', `${y}px`);
    if (tilt) {
      const cx = el.offsetWidth / 2, cy = el.offsetHeight / 2;
      el.style.transform = `perspective(900px) rotateX(${((y - cy) / cy) * -maxTilt}deg) rotateY(${((x - cx) / cx) * maxTilt}deg) translateY(-2px)`;
    }
  }, [tilt, maxTilt]);
  const handleLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (tilt) el.style.transform = 'perspective(900px) rotateX(0) rotateY(0) translateY(0)';
  }, [tilt]);
  return (
    <div ref={ref} onPointerMove={handleMove} onPointerLeave={handleLeave} onClick={onClick}
      className={`spotlight ${className}`}
      style={{
        transition: 'transform 0.25s cubic-bezier(0.22,1,0.36,1), box-shadow 0.3s ease, border-color 0.3s ease',
        transformStyle: 'preserve-3d', willChange: 'transform',
        ...style,
      }}>
      {children}
    </div>
  );
}

// Reusable compact panel header (matches QuickScan / LiveActivity look)
function PanelHeader({ icon, label, meta, centered = false }) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: centered ? 'center' : 'space-between',
      gap: '10px',
      marginBottom: '4px',
    }}>
      <div style={{
        fontSize: '13px', fontWeight: 800, letterSpacing: '1.4px',
        textTransform: 'uppercase', color: 'var(--accent)',
        display: 'flex', alignItems: 'center', gap: '8px',
      }}>
        {icon && <LineIcon name={icon} size={17} />}
        {label}
      </div>
      {meta && (
        <span style={{
          fontSize: '12px', fontFamily: 'var(--font-mono)',
          color: 'var(--text-muted)', fontWeight: 600,
        }}>
          {meta}
        </span>
      )}
    </div>
  );
}

function PanelSubtitle({ children, centered = false }) {
  return (
    <div style={{
      fontSize: '13px', color: 'var(--text-muted)',
      marginBottom: '14px',
      textAlign: centered ? 'center' : 'left',
    }}>
      {children}
    </div>
  );
}

export default function Home() {
  const [scrollY, setScrollY] = useState(0);
  const [mousePos, setMousePos] = useState({ x: 50, y: 50 });
  const [expandedCapability, setExpandedCapability] = useState(null);
  const [expandedPipeline, setExpandedPipeline] = useState('01');
  const [activeSample, setActiveSample] = useState('fake_image');
  const [activeTestimonial, setActiveTestimonial] = useState(0);
  const [typedText, setTypedText] = useState('');
  const heroRef = useRef(null);

  const heroOpacity = Math.max(1 - scrollY / 1400, 0.75);
  const nx = (mousePos.x - 50) / 50;
  const ny = (mousePos.y - 50) / 50;

  useEffect(() => {
    const onScroll = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      if (heroRef.current) {
        const rect = heroRef.current.getBoundingClientRect();
        setMousePos({
          x: ((e.clientX - rect.left) / rect.width) * 100,
          y: ((e.clientY - rect.top) / rect.height) * 100,
        });
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useEffect(() => {
    const words = ['deepfakes.', 'phishing emails.', 'voice clones.', 'malicious URLs.', 'AI-generated media.'];
    let wi = 0, ci = 0, del = false;
    const tick = () => {
      const w = words[wi];
      if (!del) {
        setTypedText(w.substring(0, ci + 1));
        ci++;
        if (ci === w.length) { setTimeout(() => { del = true; tick(); }, 2000); return; }
      } else {
        setTypedText(w.substring(0, ci - 1));
        ci--;
        if (ci === 0) { del = false; wi = (wi + 1) % words.length; }
      }
      setTimeout(tick, del ? 40 : 80);
    };
    const t = setTimeout(tick, 500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const i = setInterval(() => setActiveTestimonial((p) => (p + 1) % USE_CASES.length), 5000);
    return () => clearInterval(i);
  }, []);

  const stats = [
    { value: 95, suffix: '%', label: 'Accuracy',      desc: 'Own model, 40 unseen test videos' },
    { value: 8,  suffix: '+', label: 'AI Models',     desc: 'Own, public and commercial' },
    { value: 5,  suffix: '',  label: 'Modalities',    desc: 'Image · Video · Voice · URL · Email' },
    { value: 97, suffix: '%', label: 'AI Voices Caught', desc: 'Voices the model never heard before' },
  ];

  const pipelineSteps = [
    { step: '01', title: 'Upload',  desc: 'Submit image, video, audio, or URL', detail: 'The file type and size are checked, and the file is hashed with SHA-256 for evidence integrity.' },
    { step: '02', title: 'Extract', desc: 'FFmpeg isolates frames, audio, metadata', detail: 'For videos, we take 20 to 48 frames spread across the clip. Audio is converted to 16 kHz mono WAV.' },
    { step: '03', title: 'Analyze', desc: 'Several models check the file', detail: 'Images and videos go through Sightengine and our own Vision Transformer. Voices go through our XLS-R voice model. Links use a Random Forest.' },
    { step: '04', title: 'Fuse',    desc: 'Weighted ensemble produces verdict', detail: 'For images and videos the score is 70% Sightengine and 30% our own model. Scores close to the middle are shown as Uncertain, not guessed.' },
    { step: '05', title: 'Report',  desc: 'Case ID + SHA-256 hash generated', detail: 'Every scan receives a unique case ID. Reports export to Word with the file hash, timestamps and scores.' },
  ];

  const capabilities = [
    { icon: 'image', title: 'Image Deepfake', desc: 'Our Vision Transformer (92.5% on 200 test images) works with Sightengine to find face swaps and AI-generated pictures.', endpoint: '/deepfake', tag: 'ViT + API' },
    { icon: 'video', title: 'Video Deepfake', desc: 'Frames across the whole clip are scored, with face behaviour checks (twitching, flicker, lip-sync, hands) and a voice check of the soundtrack.', endpoint: '/deepfake', tag: 'Frames + voice' },
    { icon: 'mic',   title: 'Voice Clone',    desc: 'Our own XLS-R voice model decides if a voice is AI-made, with two public speech models as second opinions.', endpoint: '/voice', tag: 'XLS-R' },
    { icon: 'link',  title: 'URL Threat',     desc: 'A Random Forest reads 52 clues in the link itself, plus 14 warning patterns and Google Safe Browsing.', endpoint: '/url', tag: 'Random Forest' },
    { icon: 'mail',  title: 'Phishing Email', desc: 'Checks 12 pressure phrases, brand impersonation, every link and risky attachments. An AI text model can raise the risk score.', endpoint: '/phishing', tag: 'Rules + AI' },
    { icon: 'folder',title: 'Case Management',desc: 'Your scan history with unique case IDs and SHA-256 hashes. Kept files are encrypted and only you can open them.', endpoint: '/history', tag: 'Private' },
  ];

  const trustPoints = [
    { icon: 'hash',        label: 'SHA-256',     desc: 'File integrity verification' },
    { icon: 'fingerprint', label: 'Case IDs',    desc: 'Unique forensic reference' },
    { icon: 'users',       label: 'RBAC',        desc: 'Separate admin and user access' },
    { icon: 'activity',    label: 'Audit Trail', desc: 'Sign-ins and scans recorded' },
  ];

  const techStack = ['React 19', 'Vite 8', 'Node.js 24', 'Express 4', 'MongoDB 8', 'JWT', 'Hugging Face', 'FFmpeg', 'Random Forest', 'PyTorch', 'Flask', 'Python'];
  const sample = SAMPLE_SCANS[activeSample];
  const loggedIn = authService.isAuthenticated();

  return (
    <div className="home-page" style={{ position: 'relative', overflow: 'hidden' }}>
      <style>{`
        .home-page .hero-section { padding: 48px 24px 56px; }
        .home-page .page-section { max-width: 1200px; padding: 20px 24px; }
        .home-page .section-panel { padding: 30px 32px !important; }
        .home-page .inner-card, .home-page .stat-card { padding: 20px !important; }
        .home-page .tech-chip { padding: 8px 16px !important; }
        .home-page .btn-primary, .home-page .btn-secondary { padding: 12px 24px; font-size: 15px; }
        @media (max-width: 768px) {
          .home-page .page-section { padding: 12px 14px; }
          .home-page .section-panel { padding: 22px 18px !important; }
          .home-page .hero-section { padding: 32px 16px 36px; }
        }
      `}</style>

      {/* ========== HERO ========== */}
      <section ref={heroRef} className="hero-section" style={{ opacity: heroOpacity, transition: 'opacity 0.1s linear' }}>
        <div aria-hidden="true" style={{
          position: 'absolute', top: '15%', left: '5%',
          width: '400px', height: '400px', borderRadius: '50%',
          background: 'radial-gradient(circle, var(--accent-glow) 0%, transparent 70%)',
          filter: 'blur(70px)', opacity: 0.4, pointerEvents: 'none', zIndex: 0,
          transform: `translate3d(${nx * -25}px, ${ny * -25}px, 0)`,
          transition: 'transform 0.35s cubic-bezier(0.22,1,0.36,1)',
        }} />
        <div aria-hidden="true" style={{
          position: 'absolute', bottom: '10%', right: '5%',
          width: '340px', height: '340px', borderRadius: '50%',
          background: 'radial-gradient(circle, var(--accent-2-glow) 0%, transparent 70%)',
          filter: 'blur(80px)', opacity: 0.35, pointerEvents: 'none', zIndex: 0,
          transform: `translate3d(${nx * 20}px, ${ny * 20}px, 0)`,
          transition: 'transform 0.4s cubic-bezier(0.22,1,0.36,1)',
        }} />

        <div style={{ position: 'relative', zIndex: 1, maxWidth: '760px', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <ScrollReveal delay={100}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: '8px',
              padding: '6px 13px',
              background: 'var(--bg-glass-hi)', backdropFilter: 'blur(20px)',
              border: '1px solid var(--glass-border-hi)',
              borderRadius: 'var(--radius-full)',
              color: 'var(--accent)',
              fontSize: '12px', fontWeight: 700, letterSpacing: '1.4px',
              marginBottom: '20px', textTransform: 'uppercase',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.1), 0 0 20px var(--accent-glow)',
            }}>
              <span className="pulse-dot" style={{
                width: '5px', height: '5px', borderRadius: '50%',
                background: 'var(--accent)', boxShadow: '0 0 10px var(--accent)',
                display: 'inline-block',
              }} />
              Forensic AI · Made for the UAE
            </div>
          </ScrollReveal>

          <ScrollReveal delay={200}>
            <h1 className="gradient-text" style={{
              fontSize: 'clamp(38px, 5.2vw, 68px)',
              fontWeight: 900, lineHeight: 1.05,
              marginBottom: '16px', letterSpacing: '-0.03em',
              filter: 'drop-shadow(0 6px 30px var(--accent-glow))',
              textAlign: 'center',
            }}>
              Detect what<br />others miss.
            </h1>
          </ScrollReveal>

          <ScrollReveal delay={350}>
            <div style={{
              fontSize: 'clamp(15px, 1.5vw, 18px)',
              color: 'var(--text-secondary)',
              maxWidth: '560px', margin: '0 auto 28px',
              lineHeight: 1.6, minHeight: '24px',
              textAlign: 'center',
            }}>
              AI-powered checks for{' '}
              <span style={{
                color: 'var(--accent)', fontWeight: 700,
                borderRight: '2px solid var(--accent)', paddingRight: '3px',
              }}>
                {typedText}
              </span>
            </div>
          </ScrollReveal>

          <ScrollReveal delay={500}>
            <div style={{
              display: 'flex', gap: '10px', justifyContent: 'center',
              flexWrap: 'wrap', marginBottom: '22px',
            }}>
              <Link to="/deepfake" style={{ textDecoration: 'none' }}>
                <button className="btn-primary">
                  Start Analysis <Icon name="arrow" size={13} />
                </button>
              </Link>
              <Link to="/enterprise" style={{ textDecoration: 'none' }}>
                <button className="btn-secondary">Enterprise</button>
              </Link>
            </div>
          </ScrollReveal>

          <ScrollReveal delay={650}>
            <div style={{
              display: 'inline-flex', gap: '16px', justifyContent: 'center',
              flexWrap: 'wrap', color: 'var(--text-secondary)',
              fontSize: '12px', letterSpacing: '1.1px', textTransform: 'uppercase',
              fontWeight: 700, padding: '8px 16px',
              background: 'var(--bg-glass-hi)', backdropFilter: 'blur(20px)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--glass-border-hi)',
            }}>
              {['No Installation', 'Free to Use', 'UAE Resources'].map((t) => (
                <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{
                    width: '4px', height: '4px', borderRadius: '50%',
                    background: 'var(--success)', boxShadow: '0 0 6px var(--success)',
                  }} />
                  {t}
                </span>
              ))}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* ========== INTERACTIVE ZONE — Quick Scan + Live Activity ========== */}
      <section className="page-section">
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '16px',
          maxWidth: '1000px',
          margin: '0 auto',
          width: '100%',
        }}>
          <QuickScan />
          <LiveActivityFeed />
        </div>
      </section>

      {/* ========== LIVE DEMO ========== */}
      <section className="page-section">
        <div className="section-panel" style={{ padding: '22px 20px' }}>
          <PanelHeader icon="chart" label="Demo" meta={`${Object.keys(SAMPLE_SCANS).length} examples`} />
          <PanelSubtitle>Example results that show what a scan returns. Press Try it to scan your own.</PanelSubtitle>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '14px' }}>
            {Object.entries(SAMPLE_SCANS).map(([key, s]) => (
              <button
                key={key}
                onClick={() => setActiveSample(key)}
                className={`demo-sample-btn ${activeSample === key ? 'is-active' : ''}`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div
            key={activeSample}
            className="fade-in"
            style={{
              padding: '18px 16px',
              background: 'var(--bg-glass)',
              border: `1px solid ${sample.color}40`,
              borderRadius: '12px',
              position: 'relative',
              overflow: 'hidden',
              backdropFilter: 'blur(16px)',
            }}
          >
            <div aria-hidden="true" style={{
              position: 'absolute', top: '-50%', left: '50%', transform: 'translateX(-50%)',
              width: '60%', height: '200%',
              background: `radial-gradient(circle, ${sample.color}18, transparent 65%)`,
              pointerEvents: 'none',
            }} />

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              {/* Icon */}
              <div style={{
                width: '44px', height: '44px', flexShrink: 0,
                borderRadius: '50%',
                background: `${sample.color}15`,
                border: `2px solid ${sample.color}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '22px', color: sample.color,
                boxShadow: `0 0 24px ${sample.color}40`,
              }}>
                <LineIcon name={sample.icon} size={22} />
              </div>

              {/* Text */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap', marginBottom: '4px' }}>
                  <span style={{
                    color: sample.color, fontSize: '17px', fontWeight: 900,
                    letterSpacing: '0.8px',
                  }}>
                    {sample.verdict}
                  </span>
                  <span style={{
                    fontSize: '13px', color: 'var(--text-muted)',
                    fontFamily: 'var(--font-mono)', fontWeight: 700,
                  }}>
                    {sample.confidence}% · {sample.type.toUpperCase()}
                  </span>
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '13.5px', lineHeight: 1.5 }}>
                  {sample.desc}
                </div>
              </div>

              {/* Action */}
              <Link to={sample.to} style={{ textDecoration: 'none', flexShrink: 0 }}>
                <button className="btn-primary" style={{ padding: '8px 14px', fontSize: '13.5px' }}>
                  Try it <Icon name="arrow" size={11} />
                </button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ========== MARQUEE ========== */}
      <section style={{ padding: '20px 0 12px', overflow: 'hidden' }}>
        <p style={{
          textAlign: 'center', color: 'var(--text-muted)',
          fontSize: '11.5px', letterSpacing: '2.2px', textTransform: 'uppercase',
          fontWeight: 700, marginBottom: '12px',
        }}>
          Built with modern technology
        </p>
        <div style={{
          display: 'flex', gap: '8px',
          animation: 'marquee 40s linear infinite',
          whiteSpace: 'nowrap', padding: '4px 0',
        }}>
          {[...techStack, ...techStack, ...techStack].map((tech, i) => (
            <div key={i} className="tech-chip" style={{ flexShrink: 0, padding: '6px 13px', fontSize: '13px' }}>{tech}</div>
          ))}
        </div>
      </section>

      {/* ========== STATS ========== */}
      <section className="page-section">
        <div className="section-panel" style={{ padding: '22px 20px' }}>
          <PanelHeader icon="trend" label="By The Numbers" meta="Our own tests" />
          <PanelSubtitle>Measured on small test sets the models were not trained on. Real-world results vary.</PanelSubtitle>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
            {stats.map((stat, i) => (
              <ScrollReveal key={stat.label} delay={i * 80} direction="scale">
                <SpotlightCard className="stat-card" style={{ padding: '16px' }}>
                  <div className="gradient-text" style={{
                    fontSize: 'clamp(22px, 2.6vw, 30px)', fontWeight: 900,
                    fontFamily: 'var(--font-mono)',
                    marginBottom: '6px', lineHeight: 1, letterSpacing: '-0.02em',
                  }}>
                    <AnimatedCounter end={stat.value} suffix={stat.suffix} />
                  </div>
                  <div style={{ color: 'var(--text-primary)', fontSize: '14px', fontWeight: 700, marginBottom: '2px' }}>
                    {stat.label}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '12.5px' }}>
                    {stat.desc}
                  </div>
                </SpotlightCard>
              </ScrollReveal>
            ))}
          </div>
        </div>
      </section>

      {/* ========== PIPELINE ========== */}
      <section className="page-section">
        <div className="section-panel" style={{ padding: '22px 20px' }}>
          <PanelHeader icon="gear" label="How It Works" meta="5 stages" />
          <PanelSubtitle>Click any stage to see what happens behind the scenes.</PanelSubtitle>

          <div style={{ display: 'flex', gap: '4px', marginBottom: '14px' }}>
            {pipelineSteps.map((p) => {
              const isActive = expandedPipeline === p.step;
              return (
                <div
                  key={p.step}
                  onClick={() => setExpandedPipeline(p.step)}
                  style={{
                    flex: 1, height: '3px', borderRadius: '2px',
                    background: isActive ? 'linear-gradient(90deg, var(--accent), var(--accent-2))' : 'var(--border-strong)',
                    cursor: 'pointer',
                    transition: 'all 0.3s cubic-bezier(0.22,1,0.36,1)',
                    boxShadow: isActive ? '0 0 10px var(--accent-glow)' : 'none',
                  }}
                />
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px', marginBottom: '12px' }}>
            {pipelineSteps.map((p) => {
              const isActive = expandedPipeline === p.step;
              return (
                <SpotlightCard
                  key={p.step}
                  onClick={() => setExpandedPipeline(p.step)}
                  className={`inner-card ${isActive ? 'is-active' : ''}`}
                  style={{ textAlign: 'center', padding: '12px 8px' }}
                >
                  <div style={{
                    fontSize: '22px', fontWeight: 900,
                    fontFamily: 'var(--font-mono)',
                    color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                    marginBottom: '4px', lineHeight: 1,
                    textShadow: isActive ? '0 0 14px var(--accent-glow)' : 'none',
                  }}>
                    {p.step}
                  </div>
                  <div style={{ color: 'var(--text-primary)', fontSize: '13.5px', fontWeight: 700, marginBottom: '2px' }}>
                    {p.title}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '11.5px', lineHeight: 1.4 }}>
                    {p.desc}
                  </div>
                </SpotlightCard>
              );
            })}
          </div>

          <div
            key={expandedPipeline}
            className="fade-in"
            style={{
              padding: '12px 14px',
              background: 'var(--bg-glass)',
              border: '1px solid var(--accent-border)',
              borderRadius: '10px',
              display: 'flex', gap: '12px', alignItems: 'flex-start',
            }}
          >
            <div style={{
              width: '30px', height: '30px', borderRadius: '7px',
              background: 'linear-gradient(135deg, var(--accent), var(--accent-deep))',
              color: 'var(--text-inverse)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontWeight: 900, fontFamily: 'var(--font-mono)', fontSize: '13px',
              flexShrink: 0, boxShadow: '0 4px 12px var(--accent-glow)',
            }}>
              {expandedPipeline}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ color: 'var(--text-primary)', fontSize: '14px', fontWeight: 700, marginBottom: '2px' }}>
                {pipelineSteps.find((p) => p.step === expandedPipeline)?.title}
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.6 }}>
                {pipelineSteps.find((p) => p.step === expandedPipeline)?.detail}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ========== CAPABILITIES ========== */}
      <section className="page-section">
        <div className="section-panel" style={{ padding: '22px 20px' }}>
          <PanelHeader icon="shield" label="Detection Suite" meta="6 modules" />
          <PanelSubtitle>Click any module to see how it works and open it.</PanelSubtitle>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
            {capabilities.map((c, i) => {
              const isExpanded = expandedCapability === c.title;
              return (
                <ScrollReveal key={c.title} delay={(i % 3) * 80} direction="up">
                  <SpotlightCard
                    onClick={() => setExpandedCapability(isExpanded ? null : c.title)}
                    className={`inner-card ${isExpanded ? 'is-active' : ''}`}
                    style={{ height: '100%', display: 'flex', flexDirection: 'column', padding: '14px' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '10px' }}>
                      <div style={{
                        width: '38px', height: '38px',
                        borderRadius: '10px',
                        background: 'linear-gradient(135deg, var(--accent-subtle), var(--bg-glass-hi))',
                        border: '1px solid var(--accent-border)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: 'var(--accent)',
                        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.1), 0 0 14px var(--accent-glow)',
                      }}>
                        <Icon name={c.icon} size={18} />
                      </div>
                      <span style={{
                        fontSize: '11px', fontWeight: 700,
                        color: 'var(--accent)',
                        background: 'var(--accent-subtle)',
                        border: '1px solid var(--accent-border)',
                        borderRadius: '999px',
                        padding: '2px 7px',
                        letterSpacing: '0.4px',
                        fontFamily: 'var(--font-mono)',
                      }}>
                        {c.tag}
                      </span>
                    </div>

                    <div style={{
                      color: 'var(--text-primary)',
                      fontSize: '15px', fontWeight: 700,
                      marginBottom: '5px',
                    }}>
                      {c.title}
                    </div>

                    <div style={{
                      color: 'var(--text-secondary)',
                      fontSize: '13px', lineHeight: 1.5,
                      flex: 1,
                    }}>
                      {isExpanded ? c.desc : c.desc.substring(0, 80) + '…'}
                    </div>

                    {isExpanded && (
                      <Link
                        to={c.endpoint}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          marginTop: '10px',
                          color: 'var(--accent)',
                          fontSize: '12.5px', fontWeight: 700,
                          textDecoration: 'none',
                          display: 'inline-flex', alignItems: 'center', gap: '4px',
                        }}
                      >
                        Open module <Icon name="arrow" size={10} />
                      </Link>
                    )}
                  </SpotlightCard>
                </ScrollReveal>
              );
            })}
          </div>

          {/* File Converter service: goes straight to the converter page */}
          <Link to="/convert" style={{ textDecoration: 'none', display: 'block', marginTop: '12px' }}>
            <div className="glass-panel" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '16px 20px', flexWrap: 'wrap' }}>
              <div style={{
                width: '40px', height: '40px', borderRadius: '10px', flexShrink: 0,
                background: 'var(--accent-subtle)', border: '1px solid var(--accent-border)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)',
              }}>
                <Icon name="convert" size={20} />
              </div>
              <div style={{ flex: '1 1 280px' }}>
                <div style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 700 }}>File Converter</div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '3px', lineHeight: 1.5 }}>
                  Got a file we can&apos;t open? Convert any photo, video, audio or email (HEIC, MKV, WhatsApp voice notes, Outlook .msg, PDF…) into a scan-ready format, then scan it in one click.
                </div>
              </div>
              <span style={{ color: 'var(--accent)', fontSize: '13px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                Open converter <Icon name="arrow" size={12} />
              </span>
            </div>
          </Link>
        </div>
      </section>

      {/* ========== USE_CASES ========== */}
      <section className="page-section">
        <div className="section-panel" style={{ padding: '22px 20px' }}>
          <PanelHeader icon="chat" label="Who It Helps" meta={`${activeTestimonial + 1} / ${USE_CASES.length}`} />
          <PanelSubtitle>Example situations Sentinel is built for.</PanelSubtitle>

          <div style={{ minHeight: '70px', display: 'flex', alignItems: 'center', padding: '6px 0' }}>
            <p
              key={activeTestimonial}
              className="fade-in"
              style={{
                color: 'var(--text-primary)',
                fontSize: '15px', lineHeight: 1.55,
                fontWeight: 500, margin: 0,
              }}
            >
              {USE_CASES[activeTestimonial].quote}
            </p>
          </div>

          <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <div
              key={`author-${activeTestimonial}`}
              className="fade-in"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '8px',
                padding: '6px 12px',
                background: 'var(--bg-glass)',
                border: '1px solid var(--glass-border-hi)',
                borderRadius: '999px',
              }}
            >
              <div style={{
                width: '26px', height: '26px', borderRadius: '50%',
                background: 'linear-gradient(135deg, var(--accent), var(--accent-2))',
                color: 'var(--text-inverse)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontWeight: 800, fontSize: '11px',
                boxShadow: '0 4px 12px var(--accent-glow)',
                flexShrink: 0,
              }}>
                {USE_CASES[activeTestimonial].initials}
              </div>
              <div>
                <div style={{ color: 'var(--text-primary)', fontSize: '13px', fontWeight: 700, lineHeight: 1.2 }}>
                  {USE_CASES[activeTestimonial].author}
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>
                  {USE_CASES[activeTestimonial].org}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '5px' }}>
              {USE_CASES.map((_, i) => (
                <div
                  key={i}
                  onClick={() => setActiveTestimonial(i)}
                  style={{
                    width: activeTestimonial === i ? '16px' : '6px',
                    height: '6px', borderRadius: '3px',
                    background: activeTestimonial === i ? 'var(--accent)' : 'var(--border-strong)',
                    cursor: 'pointer',
                    transition: 'all 0.4s cubic-bezier(0.22,1,0.36,1)',
                    boxShadow: activeTestimonial === i ? '0 0 8px var(--accent-glow)' : 'none',
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ========== FORENSIC INTEGRITY ========== */}
      <section className="page-section">
        <div className="section-panel" style={{ padding: '22px 20px' }}>
          <PanelHeader icon="lock" label="Forensic Integrity" meta="SHA-256 · Audit" />
          <PanelSubtitle>Files are hashed on intake. Every scan is timestamped and case-tracked.</PanelSubtitle>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
            {trustPoints.map((point) => (
              <div key={point.label} style={{
                display: 'flex', gap: '8px', alignItems: 'flex-start',
                padding: '10px 12px',
                background: 'var(--bg-glass)',
                border: '1px solid var(--glass-border)',
                borderRadius: '10px',
              }}>
                <div style={{
                  width: '26px', height: '26px', borderRadius: '7px',
                  background: 'var(--accent-subtle)',
                  border: '1px solid var(--accent-border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--accent)', flexShrink: 0,
                }}>
                  <Icon name={point.icon} size={12} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{
                    color: 'var(--text-primary)', fontSize: '13px',
                    fontWeight: 700, marginBottom: '2px',
                    fontFamily: 'var(--font-mono)',
                  }}>
                    {point.label}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '12px', lineHeight: 1.4 }}>
                    {point.desc}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ========== FINAL CTA ========== */}
      <section className="page-section" style={{ paddingTop: '30px', paddingBottom: '50px' }}>
        <div className="section-panel" style={{ padding: '28px 22px', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
          <div aria-hidden="true" style={{
            position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
            width: 'min(500px, 80vw)', height: 'min(500px, 80vw)', borderRadius: '50%',
            background: 'radial-gradient(circle, var(--accent-glow) 0%, transparent 60%)',
            filter: 'blur(80px)', opacity: 0.3, pointerEvents: 'none',
          }} />
          <div style={{ position: 'relative' }}>
            <h2 className="gradient-text" style={{
              fontSize: 'clamp(22px, 3vw, 34px)',
              fontWeight: 900, letterSpacing: '-0.03em',
              lineHeight: 1.05, margin: '0 auto 10px',
              filter: 'drop-shadow(0 6px 24px var(--accent-glow))',
            }}>
              Ready to verify?
            </h2>
            <p style={{
              color: 'var(--text-secondary)', fontSize: '15px',
              maxWidth: '400px', margin: '0 auto 20px', lineHeight: 1.55,
            }}>
              Upload a file and get a clear result, a case ID and a Word report you can keep.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link to="/deepfake" style={{ textDecoration: 'none' }}>
                <button className="btn-primary">
                  Start Analysis <Icon name="arrow" size={13} />
                </button>
              </Link>
              <Link to={loggedIn ? '/history' : '/register'} style={{ textDecoration: 'none' }}>
                <button className="btn-secondary">{loggedIn ? 'My Case History' : 'Create Account'}</button>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}